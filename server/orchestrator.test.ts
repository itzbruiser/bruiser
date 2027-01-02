import test from 'node:test';
import assert from 'node:assert/strict';
import type { PersonalityPreset, ServerWsEvent } from '../src/types/bruiser.ts';
import { buildSystemInstruction } from './ai.ts';
import { db } from './db.ts';
import { BruiserOrchestrator } from './orchestrator.ts';
import { buildObsSceneCollectionJson } from './platforms/obsBridge.ts';

test('buildSystemInstruction injects distinct mode, guidance, default expression, and stream context for all 8 personalities', () => {
  const base = db.getSettings();
  const presets: PersonalityPreset[] = [
    'funny',
    'sarcastic',
    'friendly',
    'chaotic',
    'intelligent',
    'competitive',
    'savage',
    'custom',
  ];

  const instructions = new Set<string>();
  for (const preset of presets) {
    const prompt = buildSystemInstruction(
      {
        ...base,
        personalityPreset: preset,
        customPersonalityPrompt: 'Speak like a hyped esports caster from 2099.',
        streamGame: 'Valorant',
        streamTopic: 'Ranked Immortal grind',
      },
      'bruiser_channel',
    );
    assert.ok(prompt.includes('Valorant'));
    assert.ok(prompt.includes('Ranked Immortal grind'));
    assert.ok(prompt.includes('#bruiser_channel'));
    if (preset === 'sarcastic') {
      assert.ok(prompt.includes('Active personality mode: Sarcastic.'));
      assert.ok(prompt.includes('[SARCASTIC]'));
    }
    if (preset === 'custom') {
      assert.ok(prompt.includes('hyped esports caster from 2099'));
    }
    instructions.add(prompt);
  }

  assert.equal(instructions.size, 8);
});

test('BruiserOrchestrator clips via voice/chat, respects permissions and cooldown, and persists to SQLite', async () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  const events: ServerWsEvent[] = [];
  const replies: string[] = [];
  const unsub = orch.subscribe((ev) => events.push(ev));

  let clipCounter = 0;
  orch.setClipHandler(async () => {
    clipCounter += 1;
    return {
      id: `test_clip_${Date.now()}_${clipCounter}`,
      url: `https://clips.twitch.tv/test_clip_${clipCounter}`,
      editUrl: `https://clips.twitch.tv/test_clip_${clipCounter}/edit`,
    };
  });

  try {
    db.updateSettings({
      clipCommandEnabled: true,
      clipBroadcasterOnly: true,
      clipCooldownSec: 30,
      ttsEnabled: false,
    });

    // Regular viewer blocked when clipBroadcasterOnly is enabled
    await assert.rejects(
      () =>
        orch.triggerClip({
          requestedBy: 'RandomViewer',
          source: 'chat',
          channel: 'test_channel',
          role: 'viewer',
        }),
      /broadcaster and moderators/i,
    );
    assert.equal(clipCounter, 0);

    // Broadcaster "clip that" natural phrase via chat succeeds
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'test_channel',
      userId: 'broadcaster-1',
      username: 'streamer',
      displayName: 'Streamer',
      role: 'broadcaster',
      text: 'Hey Bruiser, clip that!',
      replyFn: async (txt) => {
        replies.push(txt);
      },
    });

    assert.equal(clipCounter, 1);
    assert.ok(replies.some((r) => r.includes('https://clips.twitch.tv/test_clip_1')));
    assert.ok(events.some((e) => e.type === 'clip:created'));
    assert.ok(db.listClips(10).some((c) => c.url === 'https://clips.twitch.tv/test_clip_1'));

    // Immediate second chat clip blocked by cooldown
    await assert.rejects(
      () =>
        orch.triggerClip({
          requestedBy: 'Streamer',
          source: 'chat',
          channel: 'test_channel',
          role: 'broadcaster',
        }),
      /cooldown active/i,
    );
  } finally {
    unsub();
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator tracks live -> offline transition and stream-end acknowledgement', () => {
  const orch = new BruiserOrchestrator();
  const events: ServerWsEvent[] = [];
  const unsub = orch.subscribe((ev) => events.push(ev));

  try {
    const live = orch.updateStreamLiveState({
      platform: 'twitch',
      channel: 'bruiser_live',
      isLive: true,
      title: 'Late Night Ranked',
      gameName: 'Apex Legends',
      viewerCount: 42,
    });
    assert.equal(live.isLive, true);
    assert.equal(live.justEnded, false);
    assert.equal(live.viewerCount, 42);

    const ended = orch.updateStreamLiveState({
      platform: 'twitch',
      isLive: false,
    });
    assert.equal(ended.isLive, false);
    assert.equal(ended.justEnded, true);
    assert.ok(ended.endedAt);
    assert.ok(events.some((e) => e.type === 'overlay:event' && e.notification.title === 'Stream Ended'));

    const acked = orch.acknowledgeStreamEnded();
    assert.equal(acked.justEnded, false);
  } finally {
    unsub();
  }
});

test('BruiserOrchestrator getPacingStatus reflects model profile and overlay-synced cooldown', () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  try {
    db.updateSettings({
      aiProvider: 'gemini',
      model: 'gemini-4-hydrogen',
      globalCooldownSec: 3,
      overlayDurationSec: 22,
      syncCooldownToOverlay: true,
      maxRepliesPerMinute: 2,
      maxRepliesPerHour: 40,
      minViewerMessagesBetweenSpontaneous: 5,
    });

    const status = orch.getPacingStatus();
    assert.equal(status.effectiveGlobalCooldownSec, 22);
    assert.equal(status.modelMinSpacingSec, 15);
    assert.equal(status.maxRepliesPerMinute, 2);
    assert.equal(status.maxRepliesPerHour, 40);
    assert.equal(status.minViewerMessagesBetweenSpontaneous, 5);
    assert.ok(status.modelNote.includes('Gemini 4 Hydrogen'));
  } finally {
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator runs live polls, accepts chat votes, and announces winner', async () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  const replies: string[] = [];
  const events: ServerWsEvent[] = [];
  const unsub = orch.subscribe((e) => events.push(e));

  try {
    db.updateSettings({ ttsEnabled: false, aiEnabled: false });
    const poll = await orch.startPoll('Next game?', ['Valorant', 'Helldivers 2'], 'poll_room', async (t) => {
      replies.push(t);
    });
    assert.equal(poll.options.length, 2);

    // Vote via bare digit "2" and via !vote 1
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'poll_room',
      userId: 'voter-1',
      username: 'alice',
      displayName: 'Alice',
      role: 'viewer',
      text: '2',
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'poll_room',
      userId: 'voter-2',
      username: 'bob',
      displayName: 'Bob',
      role: 'viewer',
      text: '!vote 2',
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'poll_room',
      userId: 'voter-3',
      username: 'carol',
      displayName: 'Carol',
      role: 'viewer',
      text: '1',
      replyFn: async (t) => {
        replies.push(t);
      },
    });

    const active = orch.getActivePoll();
    assert.ok(active);
    assert.equal(active.totalVotes, 3);
    assert.equal(active.options[1].votes, 2);

    const closed = await orch.endPoll('poll_room', async (t) => {
      replies.push(t);
    });
    assert.ok(closed?.closed);
    assert.equal(closed?.winnerLabel, 'Helldivers 2');
    assert.ok(replies.some((r) => r.includes('Helldivers 2')));
    assert.ok(events.some((e) => e.type === 'poll:updated'));
  } finally {
    unsub();
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator runs Word Scramble, Boss Raid, and Viewer Duels end-to-end', async () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  const replies: string[] = [];

  try {
    db.updateSettings({ ttsEnabled: false, aiEnabled: false });

    // 1. Word Scramble
    const scramble = await orch.startScrambleRound('arcade_room', async (t) => {
      replies.push(t);
    });
    assert.ok(scramble.answer.length >= 5);
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'arcade_room',
      userId: 'scramble-winner-1',
      username: 'wordsmith',
      displayName: 'WordSmith',
      role: 'viewer',
      text: scramble.answer.toLowerCase(),
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    assert.equal(orch.getActiveScramble()?.solvedBy, 'WordSmith');

    // 2. Boss Raid (low HP so single or two hits finish it)
    const raid = await orch.startBossRaid('arcade_room', async (t) => {
      replies.push(t);
    }, 'Test Hydra', 100);
    assert.equal(raid.bossName, 'Test Hydra');
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'arcade_room',
      userId: 'hero-1',
      username: 'hero1',
      displayName: 'HeroOne',
      role: 'viewer',
      text: '!attack',
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'arcade_room',
      userId: 'hero-2',
      username: 'hero2',
      displayName: 'HeroTwo',
      role: 'viewer',
      text: '!attack',
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'arcade_room',
      userId: 'hero-3',
      username: 'hero3',
      displayName: 'HeroThree',
      role: 'viewer',
      text: '!attack',
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    assert.ok((orch.getActiveBoss()?.currentHp ?? 100) < 100);

    // 3. Viewer Duel (!duel @opponent 50 + !accept)
    const u1 = `duelist_a_${Date.now()}`;
    const u2 = `duelist_b_${Date.now()}`;
    db.upsertViewerActivity({ platform: 'twitch', userId: u1, username: u1, displayName: 'DuelistA', role: 'viewer', pointsDelta: 200 });
    db.upsertViewerActivity({ platform: 'twitch', userId: u2, username: u2, displayName: 'DuelistB', role: 'viewer', pointsDelta: 200 });

    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'arcade_room',
      userId: u1,
      username: u1,
      displayName: 'DuelistA',
      role: 'viewer',
      text: `!duel @${u2} 50`,
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'arcade_room',
      userId: u2,
      username: u2,
      displayName: 'DuelistB',
      role: 'viewer',
      text: '!accept',
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    assert.ok(replies.some((r) => r.includes('DUEL RESULT:')));
  } finally {
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator auto-learns viewer facts and honors !forgetme opt-out', async () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  const uid = `mem_viewer_${Date.now()}`;
  const replies: string[] = [];

  try {
    db.updateSettings({ ttsEnabled: false, aiEnabled: false, autoLearnViewerMemory: true });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'mem_room',
      userId: uid,
      username: uid,
      displayName: 'MemViewer',
      role: 'viewer',
      text: 'Hey chat, I main Jett and I play on PC',
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    const learned = db.getViewer('twitch', uid);
    assert.ok(learned?.notes.includes('Jett'));

    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'mem_room',
      userId: uid,
      username: uid,
      displayName: 'MemViewer',
      role: 'viewer',
      text: '!forgetme',
      replyFn: async (t) => {
        replies.push(t);
      },
    });
    const cleared = db.getViewer('twitch', uid);
    assert.equal(cleared?.notes, '');
    assert.ok(replies.some((r) => r.toLowerCase().includes('cleared')));
  } finally {
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator enforces EventSub minThreshold, Channel Points mappings, and OBS scene rules', async () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  const events: ServerWsEvent[] = [];
  const unsub = orch.subscribe((e) => events.push(e));
  let switchedLayout = '';
  orch.setLayoutSwitchHandler((id) => {
    switchedLayout = id;
  });

  const mapping = db.upsertTwitchRewardMapping({
    rewardTitle: 'Trigger Airhorn Test',
    actionType: 'play_sfx',
    actionTarget: 'airhorn',
    enabled: true,
  });
  const sceneRule = db.upsertObsSceneRule({
    sceneName: 'BRB Test Scene',
    layoutId: 'fps-minimap-safe',
    muteAi: true,
    sfxId: 'chime',
    announcement: 'Taking a quick breather!',
    enabled: true,
  });

  try {
    db.updateSettings({
      ttsEnabled: false,
      aiEnabled: false,
      twitchEventSubEnabled: true,
      eventSubConfig: {
        ...originalSettings.eventSubConfig,
        cheer: {
          ...originalSettings.eventSubConfig.cheer,
          enabled: true,
          minThreshold: 100,
        },
      },
    });

    // Cheer below threshold should be ignored (no overlay:event)
    await orch.handleTwitchStreamEvent(
      { kind: 'cheer', userName: 'SmallCheer', bits: 25, message: 'hi' },
      'events_room',
    );
    assert.equal(
      events.filter((e) => e.type === 'overlay:event' && e.notification.title.includes('25')).length,
      0,
    );

    // Channel Points redemption mapped to play_sfx triggers airhorn SFX
    await orch.handleTwitchStreamEvent(
      {
        kind: 'redemption',
        userName: 'PointSpender',
        rewardTitle: 'Trigger Airhorn Test',
        userInput: '',
      },
      'events_room',
    );
    assert.ok(events.some((e) => e.type === 'sfx:play' && e.sfxId === 'airhorn'));

    // OBS Scene Rule switches layout, mutes AI, plays SFX, and posts announcement
    db.updateSettings({ aiEnabled: true });
    await orch.handleObsSceneChange('BRB Test Scene', 'events_room');
    assert.equal(switchedLayout, 'fps-minimap-safe');
    assert.equal(db.getSettings().aiEnabled, false);
    assert.ok(events.some((e) => e.type === 'sfx:play' && e.sfxId === 'chime'));

    // Switching away restores AI automatically
    await orch.handleObsSceneChange('Main Gameplay', 'events_room');
    assert.equal(db.getSettings().aiEnabled, true);
  } finally {
    unsub();
    db.deleteTwitchRewardMapping(mapping.id);
    db.deleteObsSceneRule(sceneRule.id);
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator runs Quotes, Counters, Predictions, Giveaways, Song Requests, and Mini-Games end-to-end', async () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  const replies: string[] = [];
  const replyFn = async (t: string) => {
    replies.push(t);
  };
  const suffix = Date.now();
  const viewerA = `v06_viewer_a_${suffix}`;
  const viewerB = `v06_viewer_b_${suffix}`;

  try {
    db.updateSettings({
      ttsEnabled: false,
      aiEnabled: false,
      botName: 'Nova',
      songRequestsEnabled: true,
      automodBlockLinks: true,
      shieldModeActive: false,
    });

    db.upsertViewerActivity({
      platform: 'twitch',
      userId: viewerA,
      username: viewerA,
      displayName: 'ViewerA',
      role: 'viewer',
      pointsDelta: 500,
    });
    db.upsertViewerActivity({
      platform: 'twitch',
      userId: viewerB,
      username: viewerB,
      displayName: 'ViewerB',
      role: 'subscriber',
      pointsDelta: 500,
    });

    // 1. Quotes (!addquote & !quote)
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: 'mod-1',
      username: 'modone',
      displayName: 'ModOne',
      role: 'moderator',
      text: '!addquote "Never give up on round 12" - Streamer',
      replyFn,
    });
    assert.ok(replies.some((r) => r.includes('Saved Quote #')));

    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerA,
      username: viewerA,
      displayName: 'ViewerA',
      role: 'viewer',
      text: '!quote',
      replyFn,
    });
    assert.ok(replies.some((r) => r.includes('Quote #')));

    // 2. Live Counters (!deaths+ & !deaths)
    const beforeDeaths = db.getCounter('deaths')?.value ?? 0;
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: 'mod-1',
      username: 'modone',
      displayName: 'ModOne',
      role: 'moderator',
      text: '!deaths+',
      replyFn,
    });
    assert.equal(db.getCounter('deaths')?.value, beforeDeaths + 1);

    // 3. Predictions (!predict, !bet, resolve payout)
    const pred = await orch.startPrediction('Clutch this 1v3?', 'Yes', 'No', 'v06_room', replyFn);
    assert.equal(pred.status, 'open');

    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerA,
      username: viewerA,
      displayName: 'ViewerA',
      role: 'viewer',
      text: '!bet 1 100',
      replyFn,
    });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerB,
      username: viewerB,
      displayName: 'ViewerB',
      role: 'subscriber',
      text: '!bet 2 100',
      replyFn,
    });
    const resolved = await orch.resolvePrediction(1, 'v06_room', replyFn);
    assert.equal(resolved?.status, 'resolved');
    assert.equal(resolved?.winnerOptionId, 1);

    // 4. Giveaways (!raffle, !enter, draw)
    const giveaway = await orch.startGiveaway('Gift Sub Drop', 'enter', 2, 'v06_room', replyFn);
    assert.equal(giveaway.active, true);

    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerA,
      username: viewerA,
      displayName: 'ViewerA',
      role: 'viewer',
      text: '!enter',
      replyFn,
    });
    const drawn = await orch.drawGiveawayWinner('v06_room', replyFn);
    assert.equal(drawn?.winner?.displayName, 'ViewerA');

    // 5. Song Requests (!sr, !song, !skip)
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerA,
      username: viewerA,
      displayName: 'ViewerA',
      role: 'viewer',
      text: '!sr Synthwave Boss Theme',
      replyFn,
    });
    assert.ok(db.listSongQueue().some((s) => s.title.includes('Synthwave Boss Theme')));

    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: 'mod-1',
      username: 'modone',
      displayName: 'ModOne',
      role: 'moderator',
      text: '!skip',
      replyFn,
    });
    assert.ok(replies.some((r) => r.includes('Skipped') || r.includes('Now Playing')));

    // 6. Zero-AI-Quota Arcade Games (!slots, !roulette, !heist)
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerA,
      username: viewerA,
      displayName: 'ViewerA',
      role: 'viewer',
      text: '!slots 25',
      replyFn,
    });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerB,
      username: viewerB,
      displayName: 'ViewerB',
      role: 'subscriber',
      text: '!roulette 25',
      replyFn,
    });
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerA,
      username: viewerA,
      displayName: 'ViewerA',
      role: 'viewer',
      text: '!heist 25',
      replyFn,
    });
    assert.ok(replies.some((r) => r.includes('spun [')));
    assert.ok(replies.some((r) => r.includes('chamber #')));
    assert.ok(orch.getActiveHeist() !== null);

    // 7. AutoMod link block + !permit bypass
    const replyCountBeforeLink = replies.length;
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: viewerA,
      username: viewerA,
      displayName: 'ViewerA',
      role: 'viewer',
      text: 'visit https://unapproved.example.com',
      replyFn,
    });
    assert.ok(
      replies.slice(replyCountBeforeLink).some((r) => r.toLowerCase().includes('permit')),
    );

    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'v06_room',
      userId: 'mod-1',
      username: 'modone',
      displayName: 'ModOne',
      role: 'moderator',
      text: `!permit @${viewerA}`,
      replyFn,
    });
    assert.ok(replies.some((r) => r.toLowerCase().includes('permitted')));

    // 8. Custom Bot Name in OBS Scene Collection export
    const scenePack = buildObsSceneCollectionJson('http://localhost:3000', 'Nova');
    assert.equal(scenePack['name'], 'Bruiser AI — Nova Stage');
    assert.ok(JSON.stringify(scenePack).includes('Nova Full Overlay'));
  } finally {
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator filters and tags TTS events according to ttsReadMode, categories, and cooldown', async () => {
  const originalSettings = db.getSettings();
  const originalGeminiKey = process.env['GEMINI_API_KEY'];
  delete process.env['GEMINI_API_KEY'];

  const orch = new BruiserOrchestrator();
  const events: ServerWsEvent[] = [];
  const unsub = orch.subscribe((ev) => events.push(ev));
  const replies: string[] = [];
  const replyFn = async (t: string) => {
    replies.push(t);
  };

  try {
    // 1. Streamer Only: alerts emit tts:speak privately to studio; games stay silent while still posting chat
    db.updateSettings({
      ttsEnabled: true,
      emergencyMuted: false,
      aiEnabled: false,
      audioOutputTarget: 'both',
      ttsReadMode: 'streamer_only',
      ttsCooldownSec: 30,
      twitchEventSubEnabled: true,
      eventSubConfig: {
        ...originalSettings.eventSubConfig,
        follow: {
          ...originalSettings.eventSubConfig.follow,
          enabled: true,
        },
      },
    });

    await orch.handleTwitchStreamEvent(
      { kind: 'follow', userName: 'NewFollower1' },
      'tts_filter_room',
      replyFn,
    );
    const alertTts = events.filter((e) => e.type === 'tts:speak');
    assert.equal(alertTts.length, 1);
    assert.equal(alertTts[0].category, 'alerts');
    assert.equal(alertTts[0].audience, 'studio');
    assert.equal(alertTts[0].privateStreamerOnly, true);

    await orch.startPoll('Quiet poll?', ['A', 'B'], 'tts_filter_room', replyFn);
    assert.equal(events.filter((e) => e.type === 'tts:speak').length, 1);
    assert.ok(replies.some((r) => r.includes('Quiet poll?')));

    // 2. Selective with games ON & cooldown elapsed / disabled speaks to configured target
    events.length = 0;
    db.updateSettings({
      ttsReadMode: 'selective',
      audioOutputTarget: 'obs',
      ttsCooldownSec: 0,
      ttsReadCategories: {
        streamerDirect: true,
        alerts: true,
        mentions: false,
        spontaneous: false,
        games: true,
        community: false,
      },
    });
    await orch.endPoll('tts_filter_room', replyFn);
    const gameTts = events.filter((e) => e.type === 'tts:speak');
    assert.equal(gameTts.length, 1);
    assert.equal(gameTts[0].category, 'games');
    assert.equal(gameTts[0].audience, 'obs');
    assert.equal(gameTts[0].privateStreamerOnly, false);

    // 3. Everything mode honors cooldown for games while still speaking alerts immediately
    events.length = 0;
    db.updateSettings({
      ttsReadMode: 'everything',
      audioOutputTarget: 'both',
      ttsCooldownSec: 30,
    });
    await orch.startPoll('Cooldown poll?', ['X', 'Y'], 'tts_filter_room', replyFn);
    assert.equal(events.filter((e) => e.type === 'tts:speak').length, 0);

    await orch.handleTwitchStreamEvent(
      { kind: 'follow', userName: 'NewFollower2' },
      'tts_filter_room',
      replyFn,
    );
    const urgentAlert = events.filter((e) => e.type === 'tts:speak');
    assert.equal(urgentAlert.length, 1);
    assert.equal(urgentAlert[0].category, 'alerts');
    assert.equal(urgentAlert[0].audience, 'both');
    assert.equal(urgentAlert[0].privateStreamerOnly, false);
  } finally {
    unsub();
    if (originalGeminiKey === undefined) {
      delete process.env['GEMINI_API_KEY'];
    } else {
      process.env['GEMINI_API_KEY'] = originalGeminiKey;
    }
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator strips repeated inline and multiline emotion tags before chat and TTS', async () => {
  const originalSettings = db.getSettings();
  const originalGeminiKey = process.env['GEMINI_API_KEY'];
  delete process.env['GEMINI_API_KEY'];

  const orch = new BruiserOrchestrator();
  const events: ServerWsEvent[] = [];
  const replies: string[] = [];
  const unsub = orch.subscribe((ev) => events.push(ev));

  try {
    db.updateSettings({
      ttsEnabled: true,
      emergencyMuted: false,
      ttsReadMode: 'everything',
      ttsCooldownSec: 0,
    });

    await orch.sayAsBruiser({
      channel: 'tag_clean_room',
      text: '[SPEAKING] Line one.\n[SPEAKING] Line two! [HYPED] Go!',
      expression: 'speaking',
      replyFn: async (t: string) => {
        replies.push(t);
      },
    });

    assert.equal(replies.length, 1);
    assert.equal(replies[0].includes('['), false);
    assert.ok(replies[0].includes('Line one.'));
    assert.ok(replies[0].includes('Line two!'));
    const tts = events.find((e) => e.type === 'tts:speak');
    assert.ok(tts && !tts.text.includes('[SPEAKING]') && !tts.text.includes('[HYPED]'));
  } finally {
    unsub();
    if (originalGeminiKey === undefined) {
      delete process.env['GEMINI_API_KEY'];
    } else {
      process.env['GEMINI_API_KEY'] = originalGeminiKey;
    }
    db.updateSettings(originalSettings);
  }
});

test('buildObsSceneCollectionJson supports 2560x1440 browser source dimensions and defaults to 1920x1080', () => {
  const scene1440 = buildObsSceneCollectionJson('http://localhost:3000', 'Nova', 2560, 1440);
  const sources1440 = scene1440['sources'] as Array<{ id?: string; settings?: { width?: number; height?: number } }>;
  const browser1440 = sources1440.find((s) => s.id === 'browser_source');
  assert.ok(browser1440);
  assert.equal(browser1440.settings?.width, 2560);
  assert.equal(browser1440.settings?.height, 1440);

  const sceneDefault = buildObsSceneCollectionJson('http://localhost:3000', 'Nova', 1234, 567);
  const sourcesDefault = sceneDefault['sources'] as Array<{ id?: string; settings?: { width?: number; height?: number } }>;
  const browserDefault = sourcesDefault.find((s) => s.id === 'browser_source');
  assert.ok(browserDefault);
  assert.equal(browserDefault.settings?.width, 1920);
  assert.equal(browserDefault.settings?.height, 1080);
});

test('BruiserOrchestrator supports ending Word Scramble, Boss Raid, and cancelling Heist with refunds', async () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  const replies: string[] = [];
  const replyFn = async (t: string) => {
    replies.push(t);
  };
  const uid = `refund_raider_${Date.now()}`;

  try {
    db.updateSettings({ ttsEnabled: false, aiEnabled: false, pointsPerMessage: 1 });
    const ppm = db.getSettings().pointsPerMessage;

    // End Word Scramble reveals answer and clears active state
    const scramble = await orch.startScrambleRound('end_room', replyFn);
    const endedScramble = await orch.endScrambleRound('end_room', replyFn, true);
    assert.equal(endedScramble?.answer, scramble.answer);
    assert.equal(orch.getActiveScramble(), null);
    assert.ok(replies.some((r) => r.includes(scramble.answer)));

    // End Boss Raid clears active state
    await orch.startBossRaid('end_room', replyFn, 'Cancel Dragon', 300);
    const endedBoss = await orch.endBossRaid('end_room', replyFn);
    assert.equal(endedBoss?.bossName, 'Cancel Dragon');
    assert.equal(orch.getActiveBoss(), null);
    assert.ok(replies.some((r) => r.includes('retreated')));

    // Cancel Heist refunds wagered points to participants
    db.upsertViewerActivity({
      platform: 'twitch',
      userId: uid,
      username: uid,
      displayName: 'RefundRaider',
      role: 'viewer',
      pointsDelta: 500,
    });
    const beforePts = db.getViewer('twitch', uid)?.points ?? 0;
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'end_room',
      userId: uid,
      username: uid,
      displayName: 'RefundRaider',
      role: 'viewer',
      text: '!heist 120',
      replyFn,
    });
    assert.equal(db.getViewer('twitch', uid)?.points, beforePts + ppm - 120);
    const cancelRes = await orch.cancelHeist('end_room', replyFn);
    assert.equal(cancelRes?.refundedCount, 1);
    assert.equal(cancelRes?.refundedTotal, 120);
    assert.equal(orch.getActiveHeist(), null);
    assert.equal(db.getViewer('twitch', uid)?.points, beforePts + ppm);
  } finally {
    db.updateSettings(originalSettings);
  }
});

test('BruiserOrchestrator runs interactive chat challenges and refundable reward challenges', async () => {
  const originalSettings = db.getSettings();
  const orch = new BruiserOrchestrator();
  const replies: string[] = [];
  const replyFn = async (t: string) => {
    replies.push(t);
  };
  const suffix = Date.now();
  const playerId = `challenge_player_${suffix}`;
  const rewardTitle = `TestDare_${suffix}`;

  const createdReward = db.createReward({
    title: rewardTitle,
    cost: 150,
    description: 'Do a quick celebratory emote on cam',
    type: 'challenge',
    enabled: true,
  });

  try {
    db.updateSettings({ ttsEnabled: false, aiEnabled: false, pointsPerMessage: 1 });
    const ppm = db.getSettings().pointsPerMessage;
    db.upsertViewerActivity({
      platform: 'twitch',
      userId: playerId,
      username: playerId,
      displayName: 'Challenger',
      role: 'viewer',
      pointsDelta: 500,
    });

    // 1. Trigger interactive chat challenge & satisfy exact response until completion
    const challenge = await orch.triggerRandomEvent('challenge_room', replyFn);
    assert.equal(challenge.kind, 'chat');
    assert.ok(challenge.expectedResponse.length > 0);
    const ptsBeforeWin = db.getViewer('twitch', playerId)?.points ?? 0;

    for (let i = 0; i < challenge.goalCount; i += 1) {
      await orch.processIncomingMessage({
        platform: 'twitch',
        channel: 'challenge_room',
        userId: playerId,
        username: playerId,
        displayName: 'Challenger',
        role: 'viewer',
        text: challenge.expectedResponse,
        replyFn,
      });
    }
    assert.equal(orch.getActiveChallenge()?.status, 'completed');
    assert.equal(orch.getActiveChallenge()?.completedBy, 'Challenger');
    assert.ok((db.getViewer('twitch', playerId)?.points ?? 0) >= ptsBeforeWin + challenge.rewardPoints);

    // 2. Redeem challenge reward -> creates active reward challenge -> cancel & refund restores points
    const ptsBeforeRedeem = db.getViewer('twitch', playerId)?.points ?? 0;
    await orch.processIncomingMessage({
      platform: 'twitch',
      channel: 'challenge_room',
      userId: playerId,
      username: playerId,
      displayName: 'Challenger',
      role: 'viewer',
      text: `!redeem ${rewardTitle}`,
      replyFn,
    });
    assert.equal(orch.getActiveChallenge()?.kind, 'reward');
    assert.equal(orch.getActiveChallenge()?.refundCost, 150);
    assert.equal(db.getViewer('twitch', playerId)?.points, ptsBeforeRedeem + ppm - 150);

    const refund = await orch.cancelOrRefundChallenge('challenge_room', replyFn);
    assert.equal(refund?.refunded, true);
    assert.equal(refund?.amount, 150);
    assert.equal(orch.getActiveChallenge(), null);
    assert.equal(db.getViewer('twitch', playerId)?.points, ptsBeforeRedeem + ppm);
  } finally {
    db.deleteReward(createdReward.id);
    db.updateSettings(originalSettings);
  }
});
