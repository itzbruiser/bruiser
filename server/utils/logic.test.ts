import test from 'node:test';
import assert from 'node:assert/strict';
import type { BruiserSettings, PersonalityPreset, TtsVoiceName } from '../../src/types/bruiser.ts';
import {
  DEFAULT_EVENTSUB_CONFIG,
  DEFAULT_OVERLAY_LAYOUTS,
  DEFAULT_TTS_READ_CATEGORIES,
  SAFETY_PROFILE_GUIDANCE,
  computeEffectiveGlobalCooldownSec,
  computeStageTransform,
  computeViewerRank,
  detectVoiceIntent,
  evaluateAiPacingBudget,
  evaluateAutoMod,
  evaluateTtsDecision,
  extractCommandParts,
  getActiveModelLabel,
  getBrowserVoiceParams,
  getModelRateProfile,
  getPersonalityGuidance,
  isTimerDue,
  isValidAudioDataUrl,
  isValidAvatarDataUrl,
  normalizeSettingsPatch,
  percentToPixelCoords,
  resolveRouletteSpin,
  resolveSlotsSpin,
  sanitizeCommandPrefix,
  sanitizeImportedBundle,
  sanitizeOverlayDimensions,
  sanitizeOverlayLayout,
  sanitizeWidgetPosition,
  scrambleWord,
  shouldPlayAudioOnTarget,
} from './logic.ts';

const BASE_SETTINGS: BruiserSettings = {
  botName: 'Bruiser',
  commandPrefix: '!',
  aiEnabled: true,
  emergencyMuted: false,
  aiProvider: 'gemini',
  model: 'gemma-4-26b-a4b-it',
  ollamaModel: 'llama3.2',
  personalityPreset: 'funny',
  customPersonalityPrompt: 'Test prompt',
  spontaneousChance: 0.2,
  responseLength: 'short',
  streamGame: '',
  streamTopic: '',
  ttsEnabled: true,
  ttsVoice: 'Fenrir',
  ttsStyle: 'Energetic',
  ttsSpeakingFreq: 1,
  audioOutputTarget: 'studio',
  ttsReadMode: 'selective',
  ttsReadCategories: DEFAULT_TTS_READ_CATEGORIES,
  ttsCooldownSec: 4,
  avatarId: 'cyber-live',
  customAvatarIdleUrl: '',
  customAvatarTalkingUrl: '',
  customAvatarHypedUrl: '',
  customAvatarSarcasticUrl: '',
  customAvatarAlertUrl: '',
  overlayDurationSec: 19.5,
  overlayFontSize: 'md',
  overlayAccentColor: 'violet',
  overlayAvatarPosition: 'bottom-left',
  activeOverlayLayoutId: 'default-stage',
  currencyName: 'Bruiser Bucks',
  pointsPerMessage: 10,
  globalCooldownSec: 3,
  userCooldownSec: 8,
  syncCooldownToOverlay: true,
  maxRepliesPerMinute: 3,
  maxRepliesPerHour: 60,
  minViewerMessagesBetweenSpontaneous: 4,
  clipCommandEnabled: true,
  clipCooldownSec: 30,
  clipBroadcasterOnly: false,
  floodMaxMessages: 5,
  floodWindowSec: 10,
  blockedWords: '',
  restrictedTopics: '',
  safetyProfile: 'chill',
  modApprovalMode: false,
  autoLearnViewerMemory: true,
  voiceWakeWord: '',
  voiceCmdCooldownSec: 4,
  onboardingCompleted: true,
  obsBridgeType: 'obs',
  obsHost: '127.0.0.1',
  obsPort: 4455,
  obsAutoConnect: false,
  eventSubConfig: DEFAULT_EVENTSUB_CONFIG,
  twitchChannel: '',
  twitchAutoConnect: false,
  twitchEventSubEnabled: true,
  youtubeVideoId: '',
  youtubeAutoConnect: false,
  tiktokHandle: '',
  automodBlockLinks: false,
  automodBlockCaps: false,
  automodBlockSpam: false,
  shieldModeActive: false,
  greetFirstTimeChatters: true,
  greetReturningVips: true,
  autoShoutoutOnRaid: true,
  songRequestsEnabled: true,
  songMaxQueueSize: 15,
  multistreamRelayEnabled: false,
  multistreamBroadcastReplies: false,
  discordNotifyGoLive: false,
  discordNotifyClips: false,
  discordNotifyRecap: false,
};

test('normalizeSettingsPatch resets stale model when switching providers', () => {
  const toOpenAi = normalizeSettingsPatch(BASE_SETTINGS, { aiProvider: 'openai' });
  assert.equal(toOpenAi.model, 'gpt-4o-mini');

  const openaiSettings: BruiserSettings = {
    ...BASE_SETTINGS,
    aiProvider: 'openai',
    model: 'gpt-4o-mini',
  };
  const backToGemini = normalizeSettingsPatch(openaiSettings, { aiProvider: 'gemini' });
  assert.equal(backToGemini.model, 'gemma-4-26b-a4b-it');
});

test('normalizeSettingsPatch clamps smart pacing, clipping, and rejects invalid enums', () => {
  const patched = normalizeSettingsPatch(BASE_SETTINGS, {
    maxRepliesPerMinute: 999,
    maxRepliesPerHour: 1,
    minViewerMessagesBetweenSpontaneous: -5,
    clipCooldownSec: 2,
    personalityPreset: 'unknown_mode' as PersonalityPreset,
    ttsVoice: 'BadVoice' as TtsVoiceName,
  });

  assert.equal(patched.maxRepliesPerMinute, 20);
  assert.equal(patched.maxRepliesPerHour, 5);
  assert.equal(patched.minViewerMessagesBetweenSpontaneous, 0);
  assert.equal(patched.clipCooldownSec, 10);
  assert.equal(patched.personalityPreset, undefined);
  assert.equal(patched.ttsVoice, undefined);
});

test('getPersonalityGuidance covers all 8 presets with distinct descriptions and expressions', () => {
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

  const seenGuidance = new Set<string>();
  for (const preset of presets) {
    const profile = getPersonalityGuidance(
      preset,
      preset === 'custom' ? 'Pirate captain who speaks in nautical metaphors.' : '',
    );
    assert.ok(profile.label.length > 0, `Missing label for ${preset}`);
    assert.ok(profile.guidance.length > 15, `Missing guidance for ${preset}`);
    assert.equal(profile.guidance, profile.description);
    seenGuidance.add(profile.guidance);
  }
  assert.equal(seenGuidance.size, 8);
  assert.equal(getPersonalityGuidance('sarcastic').defaultExpression, 'sarcastic');
  assert.equal(getPersonalityGuidance('chaotic').defaultExpression, 'hyped');
  assert.equal(getPersonalityGuidance('savage').defaultExpression, 'sarcastic');

  const emptyCustom = getPersonalityGuidance('custom', '   ');
  assert.ok(emptyCustom.guidance.length > 20);
  assert.equal(emptyCustom.label, 'Custom');
});

test('getBrowserVoiceParams returns distinct voice profiles and responds to style keywords', () => {
  const voices: TtsVoiceName[] = ['Fenrir', 'Puck', 'Kore', 'Charon', 'Zephyr'];
  const signatures = new Set<string>();
  for (const voice of voices) {
    const params = getBrowserVoiceParams(voice, '');
    assert.ok(params.rate >= 0.8 && params.rate <= 1.3);
    assert.ok(params.pitch >= 0.65 && params.pitch <= 1.3);
    assert.ok(params.preferredVoiceHints.length >= 3);
    signatures.add(`${params.rate}:${params.pitch}`);
  }
  assert.equal(signatures.size, 5);

  const hypeCharon = getBrowserVoiceParams('Charon', 'Fast energetic upbeat');
  const slowCharon = getBrowserVoiceParams('Charon', 'Slow deadpan deep baritone');
  assert.ok(hypeCharon.rate > slowCharon.rate);
  assert.ok(hypeCharon.pitch > slowCharon.pitch);
});

test('detectVoiceIntent accurately distinguishes clips, wake-word questions, and dictation', () => {
  assert.equal(detectVoiceIntent('clip that', 'Bruiser').kind, 'clip');
  assert.equal(detectVoiceIntent('Hey Bruiser, clip it!', 'Bruiser').kind, 'clip');
  assert.equal(detectVoiceIntent('yo bruiser make a clip right now', 'Bruiser').kind, 'clip');

  const ask = detectVoiceIntent('Hey Bruiser what weapon should I craft next?', 'Bruiser');
  assert.equal(ask.kind, 'ask');
  if (ask.kind === 'ask') {
    assert.equal(ask.prompt, 'what weapon should I craft next?');
  }

  const customBotAsk = detectVoiceIntent('Nova, tell chat hello', 'Nova');
  assert.equal(customBotAsk.kind, 'ask');
  if (customBotAsk.kind === 'ask') {
    assert.equal(customBotAsk.prompt, 'tell chat hello');
  }

  const dictate = detectVoiceIntent('Good game everyone in chat', 'Bruiser');
  assert.deepEqual(dictate, { kind: 'dictate', text: 'Good game everyone in chat' });
});

test('computeEffectiveGlobalCooldownSec accounts for overlay duration and model rate profiles', () => {
  const hydrogenProfile = getModelRateProfile({ aiProvider: 'gemini', model: 'gemini-4-hydrogen' });
  const flashProfile = getModelRateProfile({ aiProvider: 'gemini', model: 'gemini-3.5-flash-lite' });
  assert.ok(hydrogenProfile.minSpacingSec > flashProfile.minSpacingSec);

  const synced = computeEffectiveGlobalCooldownSec({
    ...BASE_SETTINGS,
    globalCooldownSec: 4,
    overlayDurationSec: 19.5,
    syncCooldownToOverlay: true,
    model: 'gemma-4-26b-a4b-it',
  });
  assert.equal(synced.overlayFloorSec, 20);
  assert.equal(synced.effectiveGlobalCooldownSec, 20);

  const unsynced = computeEffectiveGlobalCooldownSec({
    ...BASE_SETTINGS,
    globalCooldownSec: 4,
    overlayDurationSec: 19.5,
    syncCooldownToOverlay: false,
    model: 'gemini-4-hydrogen',
  });
  assert.equal(unsynced.overlayFloorSec, 0);
  assert.equal(unsynced.effectiveGlobalCooldownSec, 15);
});

test('evaluateAiPacingBudget enforces quota backoff, RPM/RPH caps, overlay hold, and viewer gap', () => {
  const now = 1_700_000_000_000;

  // 1. Quota backoff
  const backoff = evaluateAiPacingBudget({
    settings: BASE_SETTINGS,
    nowMs: now,
    lastGlobalReplyAtMs: 0,
    overlayBusyUntilMs: 0,
    quotaBackoffUntilMs: now + 35_000,
    recentAiReplyTimestampsMs: [],
    viewerMessagesSinceLastReply: 10,
    directTrigger: true,
    isBroadcaster: true,
  });
  assert.equal(backoff.allowed, false);
  assert.equal(backoff.reason, 'quota_backoff');

  // 2. Per-minute budget reached
  const rpmHit = evaluateAiPacingBudget({
    settings: { ...BASE_SETTINGS, maxRepliesPerMinute: 2 },
    nowMs: now,
    lastGlobalReplyAtMs: now - 30_000,
    overlayBusyUntilMs: 0,
    quotaBackoffUntilMs: 0,
    recentAiReplyTimestampsMs: [now - 50_000, now - 30_000],
    viewerMessagesSinceLastReply: 10,
    directTrigger: true,
    isBroadcaster: false,
  });
  assert.equal(rpmHit.allowed, false);
  assert.equal(rpmHit.reason, 'rate_limit_minute');

  // 3. Per-hour budget reached
  const hourTimestamps = Array.from({ length: 5 }, (_, i) => now - (i + 2) * 120_000);
  const rphHit = evaluateAiPacingBudget({
    settings: { ...BASE_SETTINGS, maxRepliesPerMinute: 5, maxRepliesPerHour: 5 },
    nowMs: now,
    lastGlobalReplyAtMs: now - 120_000,
    overlayBusyUntilMs: 0,
    quotaBackoffUntilMs: 0,
    recentAiReplyTimestampsMs: hourTimestamps,
    viewerMessagesSinceLastReply: 10,
    directTrigger: true,
    isBroadcaster: false,
  });
  assert.equal(rphHit.allowed, false);
  assert.equal(rphHit.reason, 'rate_limit_hour');

  // 4. Overlay busy blocks viewer while broadcaster direct trigger is allowed after model spacing
  const viewerBlockedByOverlay = evaluateAiPacingBudget({
    settings: { ...BASE_SETTINGS, syncCooldownToOverlay: true, overlayDurationSec: 20 },
    nowMs: now,
    lastGlobalReplyAtMs: now - 25_000,
    overlayBusyUntilMs: now + 10_000,
    quotaBackoffUntilMs: 0,
    recentAiReplyTimestampsMs: [],
    viewerMessagesSinceLastReply: 10,
    directTrigger: true,
    isBroadcaster: false,
  });
  assert.equal(viewerBlockedByOverlay.allowed, false);
  assert.equal(viewerBlockedByOverlay.reason, 'overlay_busy');

  const broadcasterAllowed = evaluateAiPacingBudget({
    settings: { ...BASE_SETTINGS, syncCooldownToOverlay: true, overlayDurationSec: 20 },
    nowMs: now,
    lastGlobalReplyAtMs: now - 15_000,
    overlayBusyUntilMs: now + 10_000,
    quotaBackoffUntilMs: 0,
    recentAiReplyTimestampsMs: [],
    viewerMessagesSinceLastReply: 10,
    directTrigger: true,
    isBroadcaster: true,
  });
  assert.equal(broadcasterAllowed.allowed, true);

  // 5. Anti-takeover spontaneous viewer gap
  const spontaneousBlocked = evaluateAiPacingBudget({
    settings: { ...BASE_SETTINGS, minViewerMessagesBetweenSpontaneous: 4 },
    nowMs: now,
    lastGlobalReplyAtMs: now - 60_000,
    overlayBusyUntilMs: 0,
    quotaBackoffUntilMs: 0,
    recentAiReplyTimestampsMs: [],
    viewerMessagesSinceLastReply: 2,
    directTrigger: false,
    isBroadcaster: false,
  });
  assert.equal(spontaneousBlocked.allowed, false);
  assert.equal(spontaneousBlocked.reason, 'spontaneous_viewer_gap');
});

test('getActiveModelLabel returns provider-accurate model names', () => {
  assert.equal(getActiveModelLabel(BASE_SETTINGS), 'gemma-4-26b-a4b-it');
  assert.equal(
    getActiveModelLabel({ ...BASE_SETTINGS, aiProvider: 'ollama', ollamaModel: 'mistral' }),
    'ollama:mistral',
  );
  assert.equal(
    getActiveModelLabel({ ...BASE_SETTINGS, aiProvider: 'openai', model: 'gemma-4-26b-a4b-it' }),
    'gpt-4o-mini',
  );
});

test('shouldPlayAudioOnTarget prevents OBS and dashboard double-audio echo', () => {
  assert.equal(shouldPlayAudioOnTarget({ target: 'studio', surface: 'studio' }), true);
  assert.equal(shouldPlayAudioOnTarget({ target: 'studio', surface: 'obs', overlayMode: 'all' }), false);

  assert.equal(shouldPlayAudioOnTarget({ target: 'obs', surface: 'studio' }), false);
  assert.equal(shouldPlayAudioOnTarget({ target: 'obs', surface: 'obs', overlayMode: 'all' }), true);
  assert.equal(shouldPlayAudioOnTarget({ target: 'obs', surface: 'obs', overlayMode: 'avatar' }), false);
  assert.equal(shouldPlayAudioOnTarget({ target: 'obs', surface: 'obs', overlayMode: 'events' }), false);
  assert.equal(
    shouldPlayAudioOnTarget({
      target: 'studio',
      surface: 'obs',
      overlayMode: 'avatar',
      urlAudioParam: '1',
    }),
    true,
  );
  assert.equal(
    shouldPlayAudioOnTarget({
      target: 'both',
      surface: 'obs',
      overlayMode: 'all',
      urlAudioParam: '0',
    }),
    false,
  );
});

test('sanitizeCommandPrefix and extractCommandParts handle custom prefixes', () => {
  assert.equal(sanitizeCommandPrefix('  ?  '), '?');
  assert.equal(sanitizeCommandPrefix(''), '!');
  assert.deepEqual(extractCommandParts('?bot hello world', '?'), {
    cmd: 'bot',
    args: 'hello world',
  });
  assert.equal(extractCommandParts('!bot hello', '?'), null);
});

test('isValidAvatarDataUrl allows raster images and blocks SVG/XSS schemes', () => {
  assert.equal(isValidAvatarDataUrl(''), true);
  assert.equal(isValidAvatarDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isValidAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isValidAvatarDataUrl('javascript:alert(1)'), false);
});

test('isTimerDue respects enabled flag, interval, and chat activity threshold', () => {
  const now = Date.parse('2027-01-01T12:30:00Z');
  assert.equal(
    isTimerDue({
      enabled: true,
      intervalMin: 15,
      minChatLines: 5,
      lastTriggeredAt: '2027-01-01T12:10:00Z',
      chatLinesSinceLast: 6,
      nowMs: now,
    }),
    true,
  );
  assert.equal(
    isTimerDue({
      enabled: true,
      intervalMin: 15,
      minChatLines: 5,
      lastTriggeredAt: '2027-01-01T12:20:00Z',
      chatLinesSinceLast: 10,
      nowMs: now,
    }),
    false,
  );
  assert.equal(
    isTimerDue({
      enabled: true,
      intervalMin: 15,
      minChatLines: 5,
      lastTriggeredAt: null,
      chatLinesSinceLast: 2,
      nowMs: now,
    }),
    false,
  );
});

test('sanitizeImportedBundle filters unsafe fields and normalizes commands/rewards/timers', () => {
  const sanitized = sanitizeImportedBundle(
    {
      settings: {
        botName: '  TurboBruiser  ',
        commandPrefix: '?',
        overlayDurationSec: 999,
        customAvatarIdleUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
        twitchAutoConnect: true,
      },
      commands: [{ name: '!discord', response: 'Join our Discord!', cooldownSec: 12, enabled: false }],
      rewards: [{ title: 'Hydrate', cost: 100, description: 'Drink water', type: 'challenge' }],
      timers: [{ name: 'Socials', message: 'Follow the stream!', intervalMin: 20, minChatLines: 4 }],
    },
    BASE_SETTINGS,
  );

  assert.equal(sanitized.settings.botName, 'TurboBruiser');
  assert.equal(sanitized.settings.commandPrefix, '?');
  assert.equal(sanitized.settings.overlayDurationSec, 45);
  assert.equal(sanitized.settings.customAvatarIdleUrl, undefined);
  assert.equal(sanitized.settings.twitchAutoConnect, undefined);
  assert.equal(sanitized.commands.length, 1);
  assert.equal(sanitized.commands[0].name, 'discord');
  assert.equal(sanitized.commands[0].enabled, false);
  assert.equal(sanitized.rewards.length, 1);
  assert.equal(sanitized.timers.length, 1);
});

test('sanitizeWidgetPosition and sanitizeOverlayLayout clamp coordinates and preserve defaults', () => {
  const pos = sanitizeWidgetPosition(
    { x: -12, y: 140, scale: 3.5, widthPct: 5, visible: false },
    DEFAULT_OVERLAY_LAYOUTS[0].avatar,
  );
  assert.equal(pos.x, 0);
  assert.equal(pos.y, 92);
  assert.equal(pos.scale, 1.65);
  assert.equal(pos.widthPct, 14);
  assert.equal(pos.visible, false);

  const layout = sanitizeOverlayLayout({
    id: 'My Custom! Layout',
    name: '  Boss Fight HUD  ',
    accentColor: 'emerald',
    fontSize: 'lg',
    durationSec: 99,
    poll: { x: 10, y: 20, scale: 1.1, widthPct: 30, visible: true },
  });
  assert.equal(layout.id, 'my-custom--layout');
  assert.equal(layout.name, 'Boss Fight HUD');
  assert.equal(layout.accentColor, 'emerald');
  assert.equal(layout.fontSize, 'lg');
  assert.equal(layout.durationSec, 45);
  assert.equal(layout.poll.x, 10);
  assert.equal(layout.poll.widthPct, 30);
});

test('detectVoiceIntent supports vision requests and custom wake words', () => {
  const vision = detectVoiceIntent('Hey Bruiser, look at my screen right now', 'Bruiser');
  assert.equal(vision.kind, 'vision');
  if (vision.kind === 'vision') {
    assert.ok(vision.prompt.toLowerCase().includes('look at my screen'));
  }

  const customWakeAsk = detectVoiceIntent('Computer, what do you see on screen?', 'Bruiser', 'Computer');
  assert.equal(customWakeAsk.kind, 'vision');

  const customWakeClip = detectVoiceIntent('Computer clip that', 'Bruiser', 'Computer');
  assert.equal(customWakeClip.kind, 'clip');
});

test('normalizeSettingsPatch validates safety profiles, OBS settings, voice settings, and 5-slot avatars', () => {
  const patched = normalizeSettingsPatch(BASE_SETTINGS, {
    safetyProfile: 'family_pg',
    obsBridgeType: 'streamlabs',
    obsHost: 'ws://192.168.1.50/api/websocket',
    obsPort: 99999,
    voiceWakeWord: '  Hey Chief  ',
    voiceCmdCooldownSec: 90,
    customAvatarHypedUrl: 'data:image/png;base64,iVBORw0KGgo=',
    customAvatarSarcasticUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
  });

  assert.equal(patched.safetyProfile, 'family_pg');
  assert.equal(patched.obsBridgeType, 'streamlabs');
  assert.equal(patched.obsHost, '192.168.1.50');
  assert.equal(patched.obsPort, 65535);
  assert.equal(patched.voiceWakeWord, 'Hey Chief');
  assert.equal(patched.voiceCmdCooldownSec, 30);
  assert.equal(patched.customAvatarHypedUrl, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(patched.customAvatarSarcasticUrl, undefined);

  assert.ok(SAFETY_PROFILE_GUIDANCE.family_pg.includes('PG'));
  assert.ok(SAFETY_PROFILE_GUIDANCE.no_spoilers.includes('NO-SPOILERS'));
});

test('scrambleWord and isValidAudioDataUrl enforce expected invariants', () => {
  const scrambled = scrambleWord('CHECKPOINT');
  assert.equal(scrambled.length, 'CHECKPOINT'.length);
  assert.notEqual(scrambled, 'CHECKPOINT');
  assert.equal(scrambled.split('').sort().join(''), 'CHECKPOINT'.split('').sort().join(''));

  assert.equal(isValidAudioDataUrl('data:audio/mpeg;base64,SUQzAw=='), true);
  assert.equal(isValidAudioDataUrl('data:audio/wav;base64,UklGRg=='), true);
  assert.equal(isValidAudioDataUrl('data:text/html;base64,PGh0bWw+'), false);
  assert.equal(isValidAudioDataUrl(''), false);
});

test('evaluateAutoMod enforces link, caps, and spam rules while honoring !permit and mod exemptions', () => {
  const strictSettings = {
    automodBlockLinks: true,
    automodBlockCaps: true,
    automodBlockSpam: true,
    shieldModeActive: false,
  };

  assert.equal(
    evaluateAutoMod({
      text: 'Check out https://spam.example.com now',
      settings: strictSettings,
      isPermitted: false,
      isPrivileged: false,
    }).reason,
    'links',
  );

  assert.equal(
    evaluateAutoMod({
      text: 'Check out https://trusted.example.com now',
      settings: strictSettings,
      isPermitted: true,
      isPrivileged: false,
    }).flagged,
    false,
  );

  assert.equal(
    evaluateAutoMod({
      text: 'THIS IS WAY TOO MUCH SHOUTING IN CHAT RIGHT NOW',
      settings: strictSettings,
      isPermitted: false,
      isPrivileged: false,
    }).reason,
    'caps',
  );

  assert.equal(
    evaluateAutoMod({
      text: 'gooooooooooooooal',
      settings: strictSettings,
      isPermitted: false,
      isPrivileged: false,
    }).reason,
    'spam',
  );

  // Moderators & broadcasters are always exempt
  assert.equal(
    evaluateAutoMod({
      text: 'https://twitch.tv/clip/12345 WATCH THIS RIGHT NOWWWWWW',
      settings: { ...strictSettings, shieldModeActive: true },
      isPermitted: false,
      isPrivileged: true,
    }).flagged,
    false,
  );
});

test('computeViewerRank scales from Rookie through Mythic with multipliers', () => {
  assert.equal(computeViewerRank(5, 10).rank, 'Rookie');
  assert.equal(computeViewerRank(50, 0).rank, 'Regular');
  assert.equal(computeViewerRank(200, 0).rank, 'Veteran');
  assert.equal(computeViewerRank(500, 0).rank, 'Legend');
  const mythic = computeViewerRank(1500, 5000);
  assert.equal(mythic.rank, 'Mythic');
  assert.equal(mythic.pointMultiplier, 2.0);
  assert.equal(mythic.nextRank, null);
});

test('resolveSlotsSpin and resolveRouletteSpin return deterministic payouts with custom RNG', () => {
  // All 3 reels hit index 2 ('👑') -> 6x jackpot
  const jackpot = resolveSlotsSpin(100, () => 2 / 6);
  assert.equal(jackpot.outcome, 'jackpot');
  assert.equal(jackpot.multiplier, 6);
  assert.equal(jackpot.payout, 600);

  // Distinct reels -> loss
  const vals = [0, 1 / 6, 2 / 6];
  let idx = 0;
  const loss = resolveSlotsSpin(100, () => vals[idx++]);
  assert.equal(loss.outcome, 'loss');
  assert.equal(loss.payout, 0);

  // Roulette chamber 1 = bust, chamber 2..6 = survive with 1.4x payout
  const bust = resolveRouletteSpin(100, () => 0);
  assert.equal(bust.survived, false);
  assert.equal(bust.payout, 0);

  const survived = resolveRouletteSpin(100, () => 0.5);
  assert.equal(survived.survived, true);
  assert.equal(survived.payout, 140);
});

test('detectVoiceIntent recognizes death and win counter voice commands', () => {
  const death = detectVoiceIntent('Hey Nova, add a death', 'Nova');
  assert.equal(death.kind, 'counter');
  if (death.kind === 'counter') {
    assert.equal(death.counterName, 'deaths');
    assert.equal(death.delta, 1);
  }

  const win = detectVoiceIntent('count a win', 'Bruiser');
  assert.equal(win.kind, 'counter');
  if (win.kind === 'counter') {
    assert.equal(win.counterName, 'wins');
    assert.equal(win.delta, 1);
  }
});

test('evaluateTtsDecision enforces streamer_only, selective, everything, cooldown, and speaking frequency', () => {
  const now = 1_700_000_010_000;

  // Streamer Only allows alerts & streamerDirect privately on studio only
  const soSettings = {
    ...BASE_SETTINGS,
    ttsReadMode: 'streamer_only' as const,
    audioOutputTarget: 'both' as const,
    ttsCooldownSec: 15,
  };
  const soAlert = evaluateTtsDecision({
    settings: soSettings,
    category: 'alerts',
    requestedSpeak: true,
    nowMs: now,
    lastTtsSpokenAtMs: now - 1000,
  });
  assert.equal(soAlert.speak, true);
  assert.equal(soAlert.audience, 'studio');
  assert.equal(soAlert.privateStreamerOnly, true);

  const soDirect = evaluateTtsDecision({
    settings: soSettings,
    category: 'streamerDirect',
    requestedSpeak: true,
    nowMs: now,
    lastTtsSpokenAtMs: now - 1000,
  });
  assert.equal(soDirect.speak, true);
  assert.equal(soDirect.audience, 'studio');
  assert.equal(soDirect.privateStreamerOnly, true);

  for (const cat of ['mentions', 'spontaneous', 'games', 'community'] as const) {
    const blocked = evaluateTtsDecision({
      settings: soSettings,
      category: cat,
      requestedSpeak: true,
      nowMs: now,
      lastTtsSpokenAtMs: 0,
    });
    assert.equal(blocked.speak, false);
    assert.equal(blocked.reason, 'streamer_only_filtered');
    assert.equal(blocked.privateStreamerOnly, true);
  }

  // Selective honors category toggles and busy-chat cooldown for non-priority categories
  const selSettings = {
    ...BASE_SETTINGS,
    ttsReadMode: 'selective' as const,
    ttsReadCategories: {
      streamerDirect: true,
      alerts: true,
      mentions: true,
      spontaneous: false,
      games: false,
      community: false,
    },
    ttsCooldownSec: 10,
    audioOutputTarget: 'obs' as const,
  };
  assert.equal(
    evaluateTtsDecision({
      settings: selSettings,
      category: 'games',
      requestedSpeak: true,
      nowMs: now,
      lastTtsSpokenAtMs: 0,
    }).reason,
    'category_filtered',
  );
  assert.equal(
    evaluateTtsDecision({
      settings: selSettings,
      category: 'mentions',
      requestedSpeak: true,
      nowMs: now,
      lastTtsSpokenAtMs: now - 3000,
      rng: () => 0,
    }).reason,
    'tts_cooldown',
  );
  const selAllowed = evaluateTtsDecision({
    settings: selSettings,
    category: 'mentions',
    requestedSpeak: true,
    nowMs: now,
    lastTtsSpokenAtMs: now - 12_000,
    rng: () => 0,
  });
  assert.equal(selAllowed.speak, true);
  assert.equal(selAllowed.audience, 'obs');
  assert.equal(selAllowed.privateStreamerOnly, false);

  // Everything mode speaks all categories to audioOutputTarget and honors cooldown
  const allSettings = {
    ...BASE_SETTINGS,
    ttsReadMode: 'everything' as const,
    audioOutputTarget: 'both' as const,
    ttsCooldownSec: 6,
  };
  const allGames = evaluateTtsDecision({
    settings: allSettings,
    category: 'games',
    requestedSpeak: true,
    nowMs: now,
    lastTtsSpokenAtMs: now - 7000,
  });
  assert.equal(allGames.speak, true);
  assert.equal(allGames.audience, 'both');
  assert.equal(allGames.privateStreamerOnly, false);

  assert.equal(
    evaluateTtsDecision({
      settings: allSettings,
      category: 'community',
      requestedSpeak: true,
      nowMs: now,
      lastTtsSpokenAtMs: now - 2000,
    }).reason,
    'tts_cooldown',
  );
  // Alerts bypass cooldown in everything mode
  assert.equal(
    evaluateTtsDecision({
      settings: allSettings,
      category: 'alerts',
      requestedSpeak: true,
      nowMs: now,
      lastTtsSpokenAtMs: now - 500,
    }).speak,
    true,
  );

  // Speaking frequency skip applies to mentions/spontaneous
  assert.equal(
    evaluateTtsDecision({
      settings: { ...allSettings, ttsSpeakingFreq: 0.25 },
      category: 'spontaneous',
      requestedSpeak: true,
      nowMs: now,
      lastTtsSpokenAtMs: 0,
      rng: () => 0.9,
    }).reason,
    'frequency_skip',
  );
});

test('shouldPlayAudioOnTarget blocks OBS playback for privateStreamerOnly even with ?audio=1', () => {
  assert.equal(
    shouldPlayAudioOnTarget({
      target: 'both',
      surface: 'studio',
      privateStreamerOnly: true,
    }),
    true,
  );
  assert.equal(
    shouldPlayAudioOnTarget({
      target: 'both',
      surface: 'obs',
      overlayMode: 'all',
      urlAudioParam: '1',
      privateStreamerOnly: true,
    }),
    false,
  );
  assert.equal(
    shouldPlayAudioOnTarget({
      target: 'obs',
      surface: 'obs',
      overlayMode: 'all',
      urlAudioParam: '1',
      privateStreamerOnly: true,
    }),
    false,
  );
});

test('normalizeSettingsPatch validates ttsReadMode, sanitizes ttsReadCategories, and clamps ttsCooldownSec', () => {
  const valid = normalizeSettingsPatch(BASE_SETTINGS, {
    ttsReadMode: 'streamer_only',
    ttsCooldownSec: 95,
    ttsReadCategories: {
      ...DEFAULT_TTS_READ_CATEGORIES,
      games: true,
      spontaneous: 'invalid' as unknown as boolean,
    },
  });
  assert.equal(valid.ttsReadMode, 'streamer_only');
  assert.equal(valid.ttsCooldownSec, 60);
  assert.equal(valid.ttsReadCategories?.games, true);
  assert.equal(valid.ttsReadCategories?.spontaneous, DEFAULT_TTS_READ_CATEGORIES.spontaneous);

  const negativeCooldown = normalizeSettingsPatch(BASE_SETTINGS, {
    ttsReadMode: 'bogus_mode' as unknown as BruiserSettings['ttsReadMode'],
    ttsCooldownSec: -10,
  });
  assert.equal(negativeCooldown.ttsReadMode, undefined);
  assert.equal(negativeCooldown.ttsCooldownSec, 0);
});

test('computeStageTransform scales the canonical 1920x1080 stage accurately across 1080p, 1440p, editor preview, and non-16:9 viewports', () => {
  const hd = computeStageTransform({ viewportWidth: 1920, viewportHeight: 1080 });
  assert.equal(hd.scale, 1);
  assert.equal(hd.offsetX, 0);
  assert.equal(hd.offsetY, 0);
  assert.equal(hd.renderedWidth, 1920);
  assert.equal(hd.renderedHeight, 1080);

  const qhd = computeStageTransform({ viewportWidth: 2560, viewportHeight: 1440 });
  assert.ok(Math.abs(qhd.scale - 4 / 3) < 1e-6);
  assert.equal(qhd.offsetX, 0);
  assert.equal(qhd.offsetY, 0);
  assert.ok(Math.abs(qhd.renderedWidth - 2560) < 1e-6);
  assert.ok(Math.abs(qhd.renderedHeight - 1440) < 1e-6);

  const preview = computeStageTransform({ viewportWidth: 960, viewportHeight: 540 });
  assert.equal(preview.scale, 0.5);
  assert.equal(preview.offsetX, 0);
  assert.equal(preview.offsetY, 0);

  const taller = computeStageTransform({ viewportWidth: 1920, viewportHeight: 1200 });
  assert.equal(taller.scale, 1);
  assert.equal(taller.offsetX, 0);
  assert.equal(taller.offsetY, 60);
});

test('percentToPixelCoords and sanitizeOverlayDimensions map 1080p and 1440p coordinates cleanly', () => {
  assert.deepEqual(percentToPixelCoords({ x: 50, y: 50, widthPct: 25 }, '1080p'), {
    x: 960,
    y: 540,
    width: 480,
  });
  assert.deepEqual(percentToPixelCoords({ x: 50, y: 50, widthPct: 25 }, '1440p'), {
    x: 1280,
    y: 720,
    width: 640,
  });

  assert.deepEqual(sanitizeOverlayDimensions(2560, 1440), { width: 2560, height: 1440 });
  assert.deepEqual(sanitizeOverlayDimensions('2560', '1440'), { width: 2560, height: 1440 });
  assert.deepEqual(sanitizeOverlayDimensions(1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(sanitizeOverlayDimensions(1280, 720), { width: 1920, height: 1080 });
  assert.deepEqual(sanitizeOverlayDimensions(undefined, undefined), { width: 1920, height: 1080 });
});
