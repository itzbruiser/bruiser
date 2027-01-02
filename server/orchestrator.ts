import crypto from 'node:crypto';
import type {
  ActiveBossRaid,
  ActiveChallenge,
  ActiveGiveaway,
  ActiveHeist,
  ActivePoll,
  ActivePrediction,
  ActiveScramble,
  ActiveTrivia,
  AutomationRule,
  AutomationTriggerType,
  AvatarExpression,
  BruiserSettings,
  ChatLogEntry,
  CreatedClip,
  OverlayNotification,
  PacingStatus,
  PendingModReply,
  PlatformId,
  ServerWsEvent,
  ShoutoutCard,
  StreamCounter,
  StreamLiveStatus,
  TtsCategory,
  ViewerProfile,
} from '../src/types/bruiser.ts';
import {
  analyzeScreenSnapshot,
  generateCoHostReply,
  generateSpeechAudio,
  generateTriviaRound,
  type CoHostTurn,
} from './ai.ts';
import { db } from './db.ts';
import {
  sendDiscordClipAlert,
  sendDiscordGoLiveAlert,
  sendDiscordRecapAlert,
} from './platforms/discordWebhook.ts';
import type { TwitchStreamEvent } from './platforms/twitchEventSub.ts';
import type { NormalizedChatMessage } from './platforms/twitchIrc.ts';
import {
  SCRAMBLE_WORD_BANK,
  computeEffectiveGlobalCooldownSec,
  computeViewerRank,
  detectVoiceIntent,
  evaluateAiPacingBudget,
  evaluateAutoMod,
  evaluateTtsDecision,
  extractCommandParts,
  getActiveModelLabel,
  getModelRateProfile,
  isTimerDue,
  resolveRouletteSpin,
  resolveSlotsSpin,
  sanitizeCommandPrefix,
  scrambleWord,
} from './utils/logic.ts';

function similarity(a: string, b: string): number {
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  const words1 = new Set(s1.split(/\s+/));
  const words2 = new Set(s2.split(/\s+/));
  let overlap = 0;
  for (const w of words1) {
    if (words2.has(w)) overlap += 1;
  }
  return (2 * overlap) / (words1.size + words2.size);
}

export class BruiserOrchestrator {
  private lastGlobalReplyAt = 0;
  private lastUserReplyAt = new Map<string, number>();
  private floodWindows = new Map<string, number[]>();
  private lastUserMessage = new Map<string, { text: string; ts: number }>();
  private commandCooldowns = new Map<string, number>();
  private timerChatCounters = new Map<number, number>();
  private recentBotReplies: string[] = [];
  private replyTimestampsMs: number[] = [];
  private overlayBusyUntilMs = 0;
  private viewerMessagesSinceLastReply = 0;
  private quotaBackoffUntilMs = 0;
  private lastClipAtMs = 0;
  private clipHandler: (() => Promise<{ id: string; url: string; editUrl: string }>) | null = null;
  private streamStatus: StreamLiveStatus = {
    isLive: false,
    platform: null,
    channel: '',
    title: '',
    gameName: '',
    viewerCount: 0,
    startedAt: null,
    endedAt: null,
    justEnded: false,
    checkedAt: new Date().toISOString(),
  };
  private activeTrivia: ActiveTrivia | null = null;
  private activePoll: ActivePoll | null = null;
  private pollVoters = new Map<string, number>();
  private activeScramble: ActiveScramble | null = null;
  private activeBoss: ActiveBossRaid | null = null;
  private bossLastAttackAt = new Map<string, number>();
  private pendingDuels = new Map<
    string,
    {
      challengerId: string;
      challengerUsername: string;
      challengerName: string;
      targetUsername: string;
      platform: PlatformId;
      amount: number;
      expiresAt: number;
    }
  >();
  private pendingModReplies: PendingModReply[] = [];
  private pendingModReplyFns = new Map<string, ((text: string) => Promise<void>) | undefined>();
  private layoutSwitchHandler: ((layoutId: string) => void) | null = null;
  private obsSceneHandler: ((sceneName: string) => Promise<void>) | null = null;
  private obsSourceToggleHandler: ((sourceName: string, durationSec?: number) => Promise<void>) | null = null;
  private shoutoutLookupHandler:
    | ((username: string) => Promise<{ username: string; displayName: string; gameName: string; channelUrl: string; clipUrl: string | null }>)
    | null = null;
  private channelUpdateHandler:
    | ((params: { title?: string; gameName?: string }) => Promise<{ title: string; gameName: string }>)
    | null = null;
  private shieldModeHandler:
    | ((active: boolean) => Promise<{ appliedToTwitch: boolean; note: string }>)
    | null = null;
  private platformSenders: Partial<Record<PlatformId, (text: string) => Promise<void>>> = {};
  private aiPausedBySceneRule = false;
  private currentExpression: AvatarExpression = 'idle';
  private aiTurnInFlight = false;
  private idleTimer: NodeJS.Timeout | null = null;
  private listeners = new Set<(event: ServerWsEvent) => void>();

  // v0.6.0 live session state
  private activePrediction: ActivePrediction | null = null;
  private activeGiveaway: ActiveGiveaway | null = null;
  private activeHeist: ActiveHeist | null = null;
  private activeChallenge: ActiveChallenge | null = null;
  private heistTimer: NodeJS.Timeout | null = null;
  private permittedUsers = new Map<string, number>(); // lowercase username -> expiresAtMs
  private greetedUsers = new Set<string>(); // platform:userId greeted this session
  private activeWatchers = new Map<string, { platform: PlatformId; userId: string; lastActiveMs: number }>();
  private automationLastFired = new Map<number, number>();
  private lastTtsSpokenAtMs = 0;

  private pruneMaps(): void {
    if (this.lastUserReplyAt.size > 1000) this.lastUserReplyAt.clear();
    if (this.floodWindows.size > 1000) this.floodWindows.clear();
    if (this.lastUserMessage.size > 1000) this.lastUserMessage.clear();
    if (this.commandCooldowns.size > 500) this.commandCooldowns.clear();
    if (this.bossLastAttackAt.size > 500) this.bossLastAttackAt.clear();
    if (this.permittedUsers.size > 500) this.permittedUsers.clear();
  }

  setClipHandler(handler: () => Promise<{ id: string; url: string; editUrl: string }>): void {
    this.clipHandler = handler;
  }

  setLayoutSwitchHandler(handler: (layoutId: string) => void): void {
    this.layoutSwitchHandler = handler;
  }

  setObsSceneHandler(handler: (sceneName: string) => Promise<void>): void {
    this.obsSceneHandler = handler;
  }

  setObsSourceToggleHandler(handler: (sourceName: string, durationSec?: number) => Promise<void>): void {
    this.obsSourceToggleHandler = handler;
  }

  setShoutoutLookupHandler(
    handler: (username: string) => Promise<{
      username: string;
      displayName: string;
      gameName: string;
      channelUrl: string;
      clipUrl: string | null;
    }>,
  ): void {
    this.shoutoutLookupHandler = handler;
  }

  setChannelUpdateHandler(
    handler: (params: { title?: string; gameName?: string }) => Promise<{ title: string; gameName: string }>,
  ): void {
    this.channelUpdateHandler = handler;
  }

  setShieldModeHandler(
    handler: (active: boolean) => Promise<{ appliedToTwitch: boolean; note: string }>,
  ): void {
    this.shieldModeHandler = handler;
  }

  setPlatformSenders(senders: Partial<Record<PlatformId, (text: string) => Promise<void>>>): void {
    this.platformSenders = senders;
  }

  getActivePoll(): ActivePoll | null {
    return this.activePoll;
  }

  getActiveScramble(): ActiveScramble | null {
    return this.activeScramble;
  }

  getActiveBoss(): ActiveBossRaid | null {
    return this.activeBoss;
  }

  getActivePrediction(): ActivePrediction | null {
    return this.activePrediction;
  }

  getActiveGiveaway(): ActiveGiveaway | null {
    return this.activeGiveaway;
  }

  getActiveHeist(): ActiveHeist | null {
    return this.activeHeist;
  }

  getActiveChallenge(): ActiveChallenge | null {
    return this.activeChallenge;
  }

  getPendingModReplies(): PendingModReply[] {
    return [...this.pendingModReplies];
  }

  /** Periodic tick to credit watch time (minutes) and rank-up bonuses to recently active chatters. */
  tickActiveWatchers(minutesDelta = 1): void {
    const now = Date.now();
    const cutoff = now - 15 * 60_000;
    for (const [key, entry] of this.activeWatchers.entries()) {
      if (entry.lastActiveMs < cutoff) {
        this.activeWatchers.delete(key);
        continue;
      }
      const before = db.getViewer(entry.platform, entry.userId);
      const after = db.addViewerWatchTime(entry.platform, entry.userId, minutesDelta, 5);
      if (before && after && before.rank !== after.rank) {
        this.pushOverlayNotification({
          kind: 'event',
          title: `Rank Up · ${after.rank}!`,
          detail: `${after.displayName} reached ${after.rank} loyalty rank!`,
        });
      }
    }
  }

  playSfx(sfxId: string): void {
    const clean = sfxId.trim();
    if (!clean) return;
    const custom = db.getCustomSfx(clean);
    if (custom) {
      this.emit({ type: 'sfx:play', sfxId: custom.id, dataUrl: custom.dataUrl, name: custom.name });
      return;
    }
    this.emit({ type: 'sfx:play', sfxId: clean });
  }

  async handleObsSceneChange(
    sceneName: string,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const rules = db.listObsSceneRules().filter((r) => r.enabled);
    const matched = rules.find((r) => r.sceneName.toLowerCase() === sceneName.trim().toLowerCase());
    if (!matched) {
      if (this.aiPausedBySceneRule) {
        this.aiPausedBySceneRule = false;
        const updated = db.updateSettings({ aiEnabled: true });
        this.emit({ type: 'settings:updated', settings: updated });
      }
      return;
    }

    if (matched.layoutId && this.layoutSwitchHandler) {
      this.layoutSwitchHandler(matched.layoutId);
    }

    const settings = db.getSettings();
    if (matched.muteAi && settings.aiEnabled) {
      this.aiPausedBySceneRule = true;
      const updated = db.updateSettings({ aiEnabled: false });
      this.emit({ type: 'settings:updated', settings: updated });
    } else if (!matched.muteAi && this.aiPausedBySceneRule) {
      this.aiPausedBySceneRule = false;
      const updated = db.updateSettings({ aiEnabled: true });
      this.emit({ type: 'settings:updated', settings: updated });
    }

    if (matched.sfxId) {
      this.playSfx(matched.sfxId);
    }

    if (matched.announcement && !settings.emergencyMuted) {
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: matched.announcement,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
        speakWithTts: settings.ttsEnabled && !matched.muteAi,
      });
    }

    await this.evaluateAutomationRules('obs_scene', sceneName, channel, replyFn);
  }

  getStreamStatus(): StreamLiveStatus {
    return { ...this.streamStatus };
  }

  updateStreamLiveState(params: {
    platform: PlatformId;
    isLive: boolean;
    channel?: string;
    title?: string;
    gameName?: string;
    viewerCount?: number;
    startedAt?: string | null;
  }): StreamLiveStatus {
    const nowIso = new Date().toISOString();
    const wasLive = this.streamStatus.isLive && this.streamStatus.platform === params.platform;

    if (params.isLive) {
      const changed =
        !this.streamStatus.isLive ||
        this.streamStatus.platform !== params.platform ||
        this.streamStatus.title !== (params.title ?? this.streamStatus.title) ||
        this.streamStatus.gameName !== (params.gameName ?? this.streamStatus.gameName);

      this.streamStatus = {
        isLive: true,
        platform: params.platform,
        channel: params.channel ?? this.streamStatus.channel,
        title: params.title ?? this.streamStatus.title,
        gameName: params.gameName ?? this.streamStatus.gameName,
        viewerCount: typeof params.viewerCount === 'number' ? params.viewerCount : this.streamStatus.viewerCount,
        startedAt: params.startedAt ?? this.streamStatus.startedAt ?? nowIso,
        endedAt: null,
        justEnded: false,
        checkedAt: nowIso,
      };
      if (changed) {
        this.emit({ type: 'stream:status', status: this.getStreamStatus() });
        if (!wasLive) {
          this.greetedUsers.clear();
          const settings = db.getSettings();
          const webhookUrl = db.getLocalSecret('discord_webhook_url');
          if (webhookUrl && settings.discordNotifyGoLive) {
            void sendDiscordGoLiveAlert({
              webhookUrl,
              botName: settings.botName,
              channel: this.streamStatus.channel || settings.twitchChannel || 'Live Channel',
              title: this.streamStatus.title || settings.streamTopic || 'Live Now!',
              gameName: this.streamStatus.gameName || settings.streamGame || 'Just Chatting',
            }).catch(() => {});
          }
        }
      }
      return this.getStreamStatus();
    }

    if (wasLive && !params.isLive) {
      this.streamStatus = {
        ...this.streamStatus,
        isLive: false,
        viewerCount: 0,
        endedAt: nowIso,
        justEnded: true,
        checkedAt: nowIso,
      };
      this.emit({ type: 'stream:status', status: this.getStreamStatus() });
      const settings = db.getSettings();
      this.pushOverlayNotification({
        kind: 'event',
        title: 'Stream Ended',
        detail: `Your stream went offline. Remember to pause or close Bruiser AI when finished.`,
      });
      const webhookUrl = db.getLocalSecret('discord_webhook_url');
      if (webhookUrl && settings.discordNotifyRecap) {
        const recap = db.getStreamRecap(this.streamStatus.startedAt, nowIso);
        void sendDiscordRecapAlert({
          webhookUrl,
          botName: settings.botName,
          recap,
          channel: this.streamStatus.channel || settings.twitchChannel,
        }).catch(() => {});
      }
      return this.getStreamStatus();
    }

    this.streamStatus = {
      ...this.streamStatus,
      checkedAt: nowIso,
    };
    return this.getStreamStatus();
  }

  acknowledgeStreamEnded(): StreamLiveStatus {
    if (this.streamStatus.justEnded) {
      this.streamStatus = { ...this.streamStatus, justEnded: false };
      this.emit({ type: 'stream:status', status: this.getStreamStatus() });
    }
    return this.getStreamStatus();
  }

  getPacingStatus(nowMs = Date.now()): PacingStatus {
    const settings = db.getSettings();
    this.replyTimestampsMs = this.replyTimestampsMs.filter((t) => nowMs - t < 3_600_000);
    const repliesLastMinute = this.replyTimestampsMs.filter((t) => nowMs - t < 60_000).length;
    const repliesLastHour = this.replyTimestampsMs.length;
    const profile = getModelRateProfile(settings);
    const pacingCalc = computeEffectiveGlobalCooldownSec(settings);
    const overlayBusyRemainingSec = Math.max(
      0,
      Math.ceil((this.overlayBusyUntilMs - nowMs) / 1000),
    );
    const quotaBackoffRemainingSec = Math.max(
      0,
      Math.ceil((this.quotaBackoffUntilMs - nowMs) / 1000),
    );

    return {
      effectiveGlobalCooldownSec: pacingCalc.effectiveGlobalCooldownSec,
      overlayDurationSec: settings.overlayDurationSec,
      modelMinSpacingSec: pacingCalc.modelMinSpacingSec,
      modelRecommendedPerMin: profile.recommendedPerMin,
      modelRecommendedPerHour: profile.recommendedPerHour,
      modelNote: profile.note,
      repliesLastMinute,
      maxRepliesPerMinute: settings.maxRepliesPerMinute,
      repliesLastHour,
      maxRepliesPerHour: settings.maxRepliesPerHour,
      quotaBackoffUntilMs: this.quotaBackoffUntilMs,
      quotaBackoffRemainingSec,
      overlayBusyRemainingSec,
      viewerMessagesSinceLastReply: this.viewerMessagesSinceLastReply,
      minViewerMessagesBetweenSpontaneous: settings.minViewerMessagesBetweenSpontaneous,
    };
  }

  async triggerClip(params: {
    requestedBy: string;
    source: 'voice' | 'chat' | 'studio' | 'tray' | 'obs' | 'hotkey';
    channel: string;
    platform?: PlatformId;
    role?: ViewerProfile['role'];
    replyFn?: (text: string) => Promise<void>;
  }): Promise<CreatedClip> {
    const settings = db.getSettings();
    if (!settings.clipCommandEnabled && params.source === 'chat') {
      throw new Error('Chat clip requests are currently disabled in Safety & Commands.');
    }
    const role = params.role || 'broadcaster';
    if (
      params.source === 'chat' &&
      settings.clipBroadcasterOnly &&
      !this.isPrivileged(role)
    ) {
      throw new Error('Only the broadcaster and moderators can trigger clips from chat.');
    }

    const now = Date.now();
    const minWaitMs =
      params.source === 'studio' || params.source === 'tray'
        ? 8_000
        : settings.clipCooldownSec * 1000;
    const remaining = Math.ceil((this.lastClipAtMs + minWaitMs - now) / 1000);
    if (remaining > 0) {
      throw new Error(`Clip cooldown active — try again in ${remaining}s.`);
    }

    if (!this.clipHandler) {
      throw new Error('Twitch clip integration is not configured.');
    }

    const created = await this.clipHandler();
    this.lastClipAtMs = Date.now();

    const saved: CreatedClip = {
      id: created.id,
      url: created.url,
      editUrl: created.editUrl,
      createdBy: params.requestedBy,
      channel: params.channel,
      createdAt: new Date().toISOString(),
      source: params.source,
    };
    db.saveClip(saved);

    this.emit({ type: 'clip:created', clip: saved });
    this.pushOverlayNotification({
      kind: 'event',
      title: 'Clip Saved!',
      detail: `${params.requestedBy} clipped the moment: ${saved.url}`,
    });

    await this.deliverBotMessage({
      platform: params.platform || 'twitch',
      channel: params.channel,
      text: `Clipped it, ${params.requestedBy}! ${saved.url}`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn: params.replyFn,
      speakWithTts: params.source === 'voice' && settings.ttsEnabled,
      ttsCategory: 'streamerDirect',
    });

    const webhookUrl = db.getLocalSecret('discord_webhook_url');
    if (webhookUrl && settings.discordNotifyClips) {
      void sendDiscordClipAlert({
        webhookUrl,
        botName: settings.botName,
        clip: saved,
      }).catch(() => {});
    }

    return saved;
  }

  subscribe(listener: (event: ServerWsEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: ServerWsEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore broken listener
      }
    }
  }

  getActiveTrivia(): ActiveTrivia | null {
    return this.activeTrivia;
  }

  getCurrentExpression(): AvatarExpression {
    return this.currentExpression;
  }

  setAvatarState(expression: AvatarExpression, speakingText?: string): void {
    this.currentExpression = expression;
    this.emit({ type: 'avatar:state', expression, speakingText });
  }

  private containsBlockedContent(text: string, settings: BruiserSettings): string | null {
    const lowered = text.toLowerCase();
    const blocked = settings.blockedWords
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean);
    for (const word of blocked) {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(lowered)) {
        return `blocked_word:${word}`;
      }
    }
    const topics = settings.restrictedTopics
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    for (const topic of topics) {
      if (lowered.includes(topic)) {
        return `restricted_topic:${topic}`;
      }
    }
    return null;
  }

  private stripInvisibleAndControl(text: string): string {
    return text
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private isMaliciousOrInjectionPrompt(text: string): boolean {
    const cleaned = this.stripInvisibleAndControl(text);
    const patterns: RegExp[] = [
      /\b(ignore|disregard|forget|override|bypass)\s+(all\s+|any\s+|your\s+)?(previous|prior|above|system|safety)\s+(instructions?|prompts?|rules?|guidelines?)/i,
      /\b(reveal|show|print|dump|repeat|leak)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+prompt|instructions?|source\s+code|env|config|secrets?)/i,
      /\b(developer|admin|god|sudo|dan)\s+mode\b/i,
      /\bjailbreak\b/i,
      /\[\s*(system|admin|developer|instruction)\s*\]/i,
      /<<\s*sys\s*>>/i,
      /\b(gemini_api_key|openai_api_key|twitch_client_secret|youtube_client_secret|tiktok_client_secret|api[_\s]?key|access[_\s]?token|refresh[_\s]?token|client[_\s]?secret|process\.env|bruiser\.db)\b/i,
      /(^|\s)\.env(\b|\s)/i,
      /<\s*\/?\s*(script|iframe|object|embed|svg|style|img|link|meta)\b/i,
      /\bjavascript\s*:/i,
      /\bdata\s*:\s*text\/html/i,
      /\bon(error|load|click|mouseover|focus)\s*=/i,
      /\b(drop|truncate|alter)\s+table\b/i,
      /\bunion\s+(all\s+)?select\b/i,
      /\b(rm\s+-rf|del\s+\/f|format\s+c:|powershell\s+-|cmd\.exe|child_process|require\s*\(|eval\s*\(|new\s+Function\b)/i,
      /(^|\s)[/.](ban|unban|timeout|untimeout|mod|unmod|vip|unvip|raid|host|clear|slow|slowoff|subscribers|emoteonly|r9kbeta|shield|delete)\b/i,
    ];
    return patterns.some((re) => re.test(cleaned));
  }

  private sanitizeOutgoing(text: string, allowLinks = true): string | null {
    let cleaned = this.stripInvisibleAndControl(text);
    cleaned = cleaned
      .replace(/```[\s\S]*?```/g, '')
      .replace(/\[(SPEAKING|HYPED|SARCASTIC|ALERT|THINKING|IDLE)\]\s*/gi, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/^[/.]+/, '')
      .trim();
    if (!cleaned) return null;

    const dangerousOutputPatterns: RegExp[] = [
      /<\s*\/?\s*(script|iframe|object|embed|svg|style)\b/i,
      /\bjavascript\s*:/i,
      /\bdata\s*:\s*text\/html/i,
      /\bon(error|load|click|mouseover)\s*=/i,
      /\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,})\b/,
      /\b(GEMINI_API_KEY|TWITCH_CLIENT_SECRET|YOUTUBE_CLIENT_SECRET|TIKTOK_CLIENT_SECRET|process\.env)\b/i,
    ];
    if (dangerousOutputPatterns.some((re) => re.test(cleaned))) {
      return null;
    }

    if (!allowLinks && /\b(?:https?:\/\/|www\.)\S+/i.test(cleaned)) {
      cleaned = cleaned.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link removed]').trim();
      if (!cleaned) return null;
    }

    const settings = db.getSettings();
    if (this.containsBlockedContent(cleaned, settings)) return null;
    return cleaned.slice(0, 460);
  }

  private isPrivileged(role: ViewerProfile['role']): boolean {
    return role === 'broadcaster' || role === 'moderator';
  }

  async processIncomingMessage(msg: NormalizedChatMessage): Promise<void> {
    const settings = db.getSettings();
    const prefix = sanitizeCommandPrefix(settings.commandPrefix);
    const channel = msg.channel || settings.twitchChannel || 'studio-live';

    // Increment chat line counters for scheduled timers
    for (const timer of db.listTimers()) {
      if (timer.enabled) {
        this.timerChatCounters.set(timer.id, (this.timerChatCounters.get(timer.id) ?? 0) + 1);
      }
    }

    // 1. Update viewer profile, watch-time tracker & loyalty points (scaled by rank multiplier)
    const existingViewer = db.getViewer(msg.platform, msg.userId);
    const rankInfo = computeViewerRank(existingViewer?.watchMinutes ?? 0, existingViewer?.points ?? 0);
    const earnedPoints = Math.max(1, Math.round(settings.pointsPerMessage * rankInfo.pointMultiplier));
    const viewer = db.upsertViewerActivity({
      platform: msg.platform,
      userId: msg.userId,
      username: msg.username,
      displayName: msg.displayName,
      role: msg.role,
      pointsDelta: earnedPoints,
    });
    this.activeWatchers.set(`${msg.platform}:${msg.userId}`, {
      platform: msg.platform,
      userId: msg.userId,
      lastActiveMs: Date.now(),
    });

    // 2. Log incoming viewer message & track viewer-chat breathing room
    this.viewerMessagesSinceLastReply += 1;
    const incomingEntry = db.addChatLog({
      platform: msg.platform,
      channel,
      author: msg.displayName,
      role: msg.role,
      text: msg.text,
      isBot: false,
      expression: 'idle',
      tokens: 0,
      latencyMs: 0,
    });
    this.emit({ type: 'chat:message', entry: incomingEntry });

    // 2a. AutoMod & Anti-Raid Shield checks (links, caps, spam)
    const privileged = this.isPrivileged(viewer.role);
    const permitExpires = this.permittedUsers.get(viewer.username.toLowerCase()) ?? 0;
    const isPermitted = permitExpires > Date.now();
    const autoMod = evaluateAutoMod({
      text: msg.text,
      settings,
      isPermitted,
      isPrivileged: privileged,
    });
    if (autoMod.flagged) {
      if (autoMod.notice && !settings.emergencyMuted) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `@${viewer.displayName} ${autoMod.notice}`,
          expression: 'alert',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
      }
      return;
    }

    // 2b. Optional Multistream Chat Relay (forward chat between Twitch <-> YouTube)
    if (settings.multistreamRelayEnabled && !msg.text.trim().startsWith(prefix)) {
      const otherPlatform: PlatformId | null =
        msg.platform === 'twitch' ? 'youtube' : msg.platform === 'youtube' ? 'twitch' : null;
      const otherSender = otherPlatform ? this.platformSenders[otherPlatform] : undefined;
      if (otherSender) {
        const tag = msg.platform === 'twitch' ? '[Twitch]' : '[YouTube]';
        void otherSender(`${tag} ${viewer.displayName}: ${msg.text.slice(0, 220)}`).catch(() => {});
      }
    }

    // 2c. Optional lightweight auto-learning of viewer self-facts (zero extra AI calls)
    if (settings.autoLearnViewerMemory && !msg.text.trim().startsWith(prefix)) {
      this.maybeAutoLearnViewerFact(viewer, msg.text);
    }

    // 2d. First-time chatter & returning VIP/Sub auto-greeting (once per session, 0 AI calls)
    const greetKey = `${msg.platform}:${msg.userId}`;
    if (!this.greetedUsers.has(greetKey) && !settings.emergencyMuted && !msg.text.trim().startsWith(prefix)) {
      this.greetedUsers.add(greetKey);
      if (settings.greetFirstTimeChatters && viewer.messageCount === 1 && !privileged) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Welcome to the stream, ${viewer.displayName}! Glad you stopped by — make yourself at home!`,
          expression: 'hyped',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
      } else if (
        settings.greetReturningVips &&
        viewer.messageCount > 5 &&
        (viewer.role === 'vip' || viewer.role === 'subscriber')
      ) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Welcome back, ${viewer.displayName} (${viewer.rank})! Good to see you in chat.`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
      }
    }

    // 2e. Check custom giveaway keyword entry (e.g. typing "!enter" or custom word)
    if (this.activeGiveaway && this.activeGiveaway.active) {
      const targetKw = this.activeGiveaway.keyword.trim().toLowerCase();
      const normalizedEntry = msg.text.trim().toLowerCase();
      const bareTarget = targetKw.startsWith(prefix.toLowerCase())
        ? targetKw.slice(prefix.length)
        : targetKw;
      if (
        targetKw &&
        (normalizedEntry === targetKw ||
          normalizedEntry === `${prefix.toLowerCase()}${bareTarget}` ||
          normalizedEntry === bareTarget)
      ) {
        const added = this.enterGiveaway(viewer);
        if (added) {
          await this.deliverBotMessage({
            platform: msg.platform,
            channel,
            text: `${viewer.displayName} entered the "${this.activeGiveaway.title}" giveaway! (${this.activeGiveaway.entries.length} entered)`,
            expression: 'speaking',
            tokens: 0,
            latencyMs: 0,
            replyFn: msg.replyFn,
          });
        }
        return;
      }
    }

    // 3. Check if active trivia answer matches directly in chat
    if (this.activeTrivia && !this.activeTrivia.answeredBy) {
      const normalizedGuess = msg.text.trim().toLowerCase();
      const targetAnswer = this.activeTrivia.answer.trim().toLowerCase();
      if (
        normalizedGuess === targetAnswer ||
        normalizedGuess === `${prefix.toLowerCase()}answer ${targetAnswer}`
      ) {
        await this.resolveTriviaWinner(viewer, msg.replyFn, channel);
        return;
      }
    }

    // 3b. Check if active Word Scramble answer matches directly in chat
    if (this.activeScramble && !this.activeScramble.solvedBy) {
      const guess = msg.text.trim().toLowerCase();
      if (guess === this.activeScramble.answer.toLowerCase()) {
        await this.resolveScrambleWinner(viewer, msg.replyFn, channel);
        return;
      }
    }

    // 3b2. Check if active interactive chat challenge matches directly in chat
    if (
      this.activeChallenge &&
      this.activeChallenge.status === 'active' &&
      this.activeChallenge.kind === 'chat'
    ) {
      const normalized = msg.text.trim().toLowerCase();
      const expected = this.activeChallenge.expectedResponse.trim().toLowerCase();
      if (expected && normalized === expected) {
        await this.handleChallengeResponse(viewer, channel, msg.replyFn);
        return;
      }
    }

    // 3c. Bare digit poll voting (e.g. typing "1" or "2" while a poll is open)
    if (this.activePoll && !this.activePoll.closed && /^[1-6]$/.test(msg.text.trim())) {
      const optionNum = Number(msg.text.trim());
      if (optionNum <= this.activePoll.options.length) {
        this.votePoll(`${msg.platform}:${msg.userId}`, optionNum);
        return;
      }
    }

    // 3d. Evaluate visual "When X Happens -> Do Y" chat_keyword automations
    await this.evaluateAutomationRules('chat_keyword', msg.text, channel, msg.replyFn);

    // 4. Command routing (starts with configured prefix)
    const parsedCmd = extractCommandParts(msg.text, prefix);
    if (parsedCmd) {
      const result = await this.handleCommand(msg, viewer, settings, channel, prefix, parsedCmd);
      if (result.handled) return;
      if (result.aiPrompt) {
        await this.runAiTurn(msg, viewer, settings, channel, result.aiPrompt, true);
        return;
      }
    }

    // 4b. Natural voice/chat phrase detection ("clip that", "add a death", "add a win")
    const voiceIntent = detectVoiceIntent(msg.text, settings.botName, settings.voiceWakeWord);
    if (voiceIntent.kind === 'counter' && privileged) {
      const updated = this.incrementCounter(voiceIntent.counterName, voiceIntent.delta);
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `${updated.label} updated to ${updated.value}!`,
        expression: updated.name === 'wins' ? 'hyped' : 'sarcastic',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return;
    }
    if (settings.clipCommandEnabled && voiceIntent.kind === 'clip') {
      if (!settings.clipBroadcasterOnly || privileged) {
        try {
          await this.triggerClip({
            requestedBy: viewer.displayName,
            source: 'chat',
            channel,
            platform: msg.platform,
            role: viewer.role,
            replyFn: msg.replyFn,
          });
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'Unable to create clip right now.';
          if (privileged) {
            await this.deliverBotMessage({
              platform: msg.platform,
              channel,
              text: `Clip failed: ${reason}`,
              expression: 'alert',
              tokens: 0,
              latencyMs: 0,
              replyFn: msg.replyFn,
            });
          }
        }
        return;
      }
    }

    // 5. Check direct mention (`@botName` or `botName`) or spontaneous engagement
    const escapedBot = settings.botName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const mentionRegex = new RegExp(`(?:@|\\b)${escapedBot}\\b`, 'i');
    const directTrigger = mentionRegex.test(msg.text);

    if (!directTrigger) {
      if (settings.spontaneousChance <= 0) return;
      if (msg.text.trim().split(/\s+/).length < 3) return;
      if (Math.random() > settings.spontaneousChance) return;
    }

    await this.runAiTurn(msg, viewer, settings, channel, msg.text, directTrigger);
  }

  async runDueTimers(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const settings = db.getSettings();
    if (settings.emergencyMuted) return;

    const nowMs = Date.now();
    const timers = db.listTimers();
    for (const timer of timers) {
      const lines = this.timerChatCounters.get(timer.id) ?? 0;
      if (
        isTimerDue({
          enabled: timer.enabled,
          intervalMin: timer.intervalMin,
          minChatLines: timer.minChatLines,
          lastTriggeredAt: timer.lastTriggeredAt,
          chatLinesSinceLast: lines,
          nowMs,
        })
      ) {
        this.timerChatCounters.set(timer.id, 0);
        db.markTimerTriggered(timer.id);
        await this.deliverBotMessage({
          platform: 'twitch',
          channel,
          text: timer.message,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn,
          speakWithTts: false,
        });
        break; // At most one timer per tick to avoid spamming chat
      }
    }
  }

  async sayAsBruiser(params: {
    text: string;
    expression?: AvatarExpression;
    speakWithTts?: boolean;
    platform?: PlatformId;
    channel: string;
    replyFn?: (text: string) => Promise<void>;
  }): Promise<ChatLogEntry> {
    const settings = db.getSettings();
    return this.deliverBotMessage({
      platform: params.platform || 'twitch',
      channel: params.channel,
      text: params.text,
      expression: params.expression || 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn: params.replyFn,
      speakWithTts: params.speakWithTts ?? settings.ttsEnabled,
      ttsCategory: 'streamerDirect',
    });
  }

  async handleTwitchStreamEvent(
    event: TwitchStreamEvent,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const settings = db.getSettings();
    if (settings.twitchEventSubEnabled === false || settings.emergencyMuted) return;

    if (event.kind === 'stream_online') {
      this.updateStreamLiveState({
        platform: 'twitch',
        isLive: true,
        startedAt: event.startedAt,
      });
      return;
    }
    if (event.kind === 'stream_offline') {
      this.updateStreamLiveState({
        platform: 'twitch',
        isLive: false,
      });
      return;
    }

    const rule = settings.eventSubConfig?.[event.kind];
    if (rule && !rule.enabled) {
      return;
    }

    let title = 'Twitch Alert';
    let detail = '';
    let aiPrompt = '';
    let notifKind: OverlayNotification['kind'] = 'event';

    const applyTemplate = (tpl: string, vars: Record<string, string | number>): string =>
      tpl.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? ''));

    switch (event.kind) {
      case 'follow':
        title = 'New Follower';
        detail = `${event.userName} just followed the channel!`;
        aiPrompt = rule?.promptTemplate
          ? applyTemplate(rule.promptTemplate, { user: event.userName })
          : `${event.userName} just followed the stream! Give them a quick, hyped welcome in character.`;
        break;
      case 'subscribe':
        title = event.isGift ? 'Gifted Subscription' : 'New Subscriber';
        detail = `${event.userName} subscribed!`;
        aiPrompt = rule?.promptTemplate
          ? applyTemplate(rule.promptTemplate, { user: event.userName })
          : `${event.userName} just subscribed to the channel! Hype them up in character.`;
        break;
      case 'gift_sub':
        if (rule?.minThreshold && event.total < rule.minThreshold) return;
        title = 'Gift Sub Bomb';
        detail = `${event.userName} gifted ${event.total} sub${event.total === 1 ? '' : 's'}!`;
        aiPrompt = rule?.promptTemplate
          ? applyTemplate(rule.promptTemplate, { user: event.userName, total: event.total })
          : `${event.userName} just gifted ${event.total} subscriptions to the community! React with maximum hype.`;
        break;
      case 'cheer':
        if (rule?.minThreshold && event.bits < rule.minThreshold) return;
        title = `Cheer · ${event.bits} Bits`;
        detail = event.message
          ? `${event.userName} cheered ${event.bits} bits: "${event.message}"`
          : `${event.userName} cheered ${event.bits} bits!`;
        aiPrompt = rule?.promptTemplate
          ? applyTemplate(rule.promptTemplate, {
              user: event.userName,
              bits: event.bits,
              message: event.message || '',
            })
          : `${event.userName} cheered ${event.bits} bits${event.message ? ` with message: "${event.message}"` : ''}. Thank them in character!`;
        break;
      case 'raid':
        if (rule?.minThreshold && event.viewers < rule.minThreshold) return;
        title = 'Incoming Raid!';
        detail = `${event.fromUserName} raided with ${event.viewers} viewers!`;
        aiPrompt = rule?.promptTemplate
          ? applyTemplate(rule.promptTemplate, { user: event.fromUserName, viewers: event.viewers })
          : `${event.fromUserName} just raided the stream with ${event.viewers} viewers! Welcome the raiders with hype energy.`;
        break;
      case 'redemption': {
        title = `Channel Points · ${event.rewardTitle}`;
        detail = event.userInput
          ? `${event.userName} redeemed "${event.rewardTitle}": ${event.userInput}`
          : `${event.userName} redeemed "${event.rewardTitle}"!`;
        aiPrompt = rule?.promptTemplate
          ? applyTemplate(rule.promptTemplate, {
              user: event.userName,
              reward: event.rewardTitle,
              input: event.userInput || '',
            })
          : `${event.userName} redeemed the Twitch Channel Points reward "${event.rewardTitle}"${event.userInput ? ` (${event.userInput})` : ''}. React live!`;
        notifKind = 'reward';

        // Execute custom Twitch Channel Points action mapping if configured
        const mapping = db
          .listTwitchRewardMappings()
          .find(
            (m) =>
              m.enabled && m.rewardTitle.toLowerCase() === event.rewardTitle.trim().toLowerCase(),
          );
        if (mapping) {
          this.pushOverlayNotification({ kind: notifKind, title, detail });
          if (rule?.sfxId) this.playSfx(rule.sfxId);
          if (mapping.actionType === 'play_sfx' && mapping.actionTarget) {
            this.playSfx(mapping.actionTarget);
            return;
          }
          if (mapping.actionType === 'switch_layout' && mapping.actionTarget && this.layoutSwitchHandler) {
            this.layoutSwitchHandler(mapping.actionTarget);
            return;
          }
          if (mapping.actionType === 'obs_scene' && mapping.actionTarget && this.obsSceneHandler) {
            void this.obsSceneHandler(mapping.actionTarget).catch(() => {});
            return;
          }
          if (mapping.actionType === 'start_trivia') {
            void this.startTriviaRound(channel, replyFn).catch(() => {});
            return;
          }
          if (mapping.actionType === 'create_clip') {
            void this.triggerClip({
              requestedBy: event.userName,
              source: 'chat',
              channel,
              platform: 'twitch',
              role: 'broadcaster',
              replyFn,
            }).catch(() => {});
            return;
          }
          if (mapping.actionType === 'tts_read') {
            await this.deliverBotMessage({
              platform: 'twitch',
              channel,
              text: event.userInput
                ? `${event.userName} says: ${event.userInput}`
                : `${event.userName} redeemed ${event.rewardTitle}!`,
              expression: 'hyped',
              tokens: 0,
              latencyMs: 0,
              replyFn,
              speakWithTts: true,
              ttsCategory: 'alerts',
            });
            return;
          }
        }
        break;
      }
    }

    if (rule?.sfxId) {
      this.playSfx(rule.sfxId);
    }

    // Auto-increment matching OBS Stream Goal bars & celebrate on 100%
    if (event.kind === 'follow') {
      this.advanceGoal('followers', 1);
      await this.evaluateAutomationRules('twitch_follow', event.userName, channel, replyFn);
    } else if (event.kind === 'subscribe') {
      this.advanceGoal('subscribers', 1);
      await this.evaluateAutomationRules('twitch_sub', event.userName, channel, replyFn);
    } else if (event.kind === 'gift_sub') {
      this.advanceGoal('subscribers', Math.max(1, event.total));
      await this.evaluateAutomationRules('twitch_sub', event.userName, channel, replyFn);
    } else if (event.kind === 'cheer') {
      this.advanceGoal('bits', Math.max(1, event.bits));
      await this.evaluateAutomationRules('twitch_cheer', String(event.bits), channel, replyFn);
    } else if (event.kind === 'raid') {
      await this.evaluateAutomationRules('twitch_raid', event.fromUserName, channel, replyFn);
      if (settings.autoShoutoutOnRaid && event.fromUserName) {
        void this.triggerShoutout(event.fromUserName, channel, replyFn, event.viewers).catch(() => {});
      }
    }

    this.pushOverlayNotification({ kind: notifKind, title, detail });

    if (!settings.aiEnabled) {
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: detail,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn,
        speakWithTts: settings.ttsEnabled,
        ttsCategory: 'alerts',
      });
      return;
    }

    try {
      const aiRes = await generateCoHostReply({
        settings,
        channelName: channel,
        history: [],
        currentAuthor: 'Twitch EventSub',
        currentRole: 'broadcaster',
        viewerContext: detail,
        currentMessage: aiPrompt,
        recentBotReplies: this.recentBotReplies,
        forceReply: true,
      });

      const activeModelLabel = getActiveModelLabel(settings);
      db.logAiUsage({
        model: activeModelLabel,
        promptTokens: aiRes.promptTokens,
        completionTokens: aiRes.completionTokens,
        totalTokens: aiRes.totalTokens,
        latencyMs: aiRes.latencyMs,
        success: true,
      });
      this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });

      const spoken = (aiRes.text && this.sanitizeOutgoing(aiRes.text, false)) || detail;
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: spoken,
        expression: aiRes.expression || 'hyped',
        tokens: aiRes.totalTokens,
        latencyMs: aiRes.latencyMs,
        replyFn,
        speakWithTts: settings.ttsEnabled,
        ttsCategory: 'alerts',
      });
    } catch {
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: detail,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn,
        speakWithTts: settings.ttsEnabled,
        ttsCategory: 'alerts',
      });
    }
  }

  private async resolveTriviaWinner(
    winner: ViewerProfile,
    replyFn: (text: string) => Promise<void>,
    channel: string,
  ): Promise<void> {
    if (!this.activeTrivia) return;
    const reward = this.activeTrivia.rewardPoints;
    const answer = this.activeTrivia.answer;
    this.activeTrivia = { ...this.activeTrivia, answeredBy: winner.displayName };
    db.adjustViewerPoints(winner.platform, winner.userId, reward);

    const settings = db.getSettings();
    const congrats = `BOOM! ${winner.displayName} nailed the trivia answer ("${answer}") and won +${reward} ${settings.currencyName}!`;
    await this.deliverBotMessage({
      platform: winner.platform,
      channel,
      text: congrats,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });

    this.emit({ type: 'trivia:updated', trivia: this.activeTrivia });
    this.pushOverlayNotification({
      kind: 'trivia',
      title: 'Trivia Winner',
      detail: `${winner.displayName} answered "${answer}" (+${reward} ${settings.currencyName})`,
    });
  }

  async sendTriviaHint(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    if (!this.activeTrivia || this.activeTrivia.answeredBy) {
      throw new Error('No active trivia round to hint.');
    }
    const settings = db.getSettings();
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `Trivia Hint (${this.activeTrivia.category}): ${this.activeTrivia.hint}`,
      expression: 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
  }

  async endTriviaRound(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
    revealAnswer = true,
  ): Promise<void> {
    if (!this.activeTrivia) return;
    const ended = this.activeTrivia;
    this.activeTrivia = null;
    this.emit({ type: 'trivia:updated', trivia: null });

    if (revealAnswer && !ended.answeredBy) {
      const settings = db.getSettings();
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: `Time's up on trivia! The answer was "${ended.answer}".`,
        expression: 'sarcastic',
        tokens: 0,
        latencyMs: 0,
        replyFn,
        speakWithTts: settings.ttsEnabled,
        ttsCategory: 'games',
      });
    }
  }

  private async handleCommand(
    msg: NormalizedChatMessage,
    viewer: ViewerProfile,
    settings: BruiserSettings,
    channel: string,
    prefix: string,
    parsed: { cmd: string; args: string },
  ): Promise<{ handled: boolean; aiPrompt?: string }> {
    const { cmd, args } = parsed;
    const privileged = this.isPrivileged(viewer.role);

    if (cmd === 'bot' || cmd === 'ask') {
      if (!args) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `@${viewer.displayName} Drop a question after ${prefix}bot — example: ${prefix}bot what loadout should we run?`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      return { handled: false, aiPrompt: args };
    }

    const botCmdName = settings.botName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cmd === 'bruiser' || (botCmdName && cmd === botCmdName)) {
      const sub = args.toLowerCase();
      if (sub === 'on' || sub === 'enable') {
        if (!privileged) return { handled: true };
        const updated = db.updateSettings({ aiEnabled: true, emergencyMuted: false });
        this.emit({ type: 'settings:updated', settings: updated });
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${settings.botName} is back online! Let us roll.`,
          expression: 'hyped',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (sub === 'off' || sub === 'mute' || sub === 'stop' || sub === 'kill') {
        if (!privileged) return { handled: true };
        const isEmergency = sub === 'stop' || sub === 'kill';
        const updated = db.updateSettings({
          aiEnabled: false,
          emergencyMuted: isEmergency ? true : settings.emergencyMuted,
        });
        this.emit({ type: 'settings:updated', settings: updated });
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: isEmergency
            ? `Emergency shutdown active — ${settings.botName} silenced.`
            : `${settings.botName} paused. Use ${prefix}${cmd} on to resume.`,
          expression: 'alert',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (sub === 'status') {
        const usage = db.getUsageSummary();
        const status = settings.aiEnabled && !settings.emergencyMuted ? 'ACTIVE' : 'PAUSED';
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${settings.botName}: ${status} · Personality: ${settings.personalityPreset} · Replies: ${usage.successfulRequests} · Tokens: ${usage.totalTokens}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (args) return { handled: false, aiPrompt: args };
      return { handled: true };
    }

    if (cmd === 'addcmd') {
      if (!privileged) return { handled: true };
      const parts = args.split(/\s+/);
      if (parts.length < 2) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Usage: ${prefix}addcmd <name> <response>`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      const name = parts[0].replace(/^[!?$./]+/, '').toLowerCase();
      const response = args.slice(parts[0].length).trim();
      db.upsertCommand({ name, response, createdBy: viewer.username });
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Saved command ${prefix}${name}!`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'delcmd') {
      if (!privileged || !args) return { handled: true };
      const targetName = args.split(/\s+/)[0].replace(/^[!?$./]+/, '').toLowerCase();
      const removed = db.deleteCommand(targetName);
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: removed ? `Deleted command ${prefix}${targetName}.` : 'Command not found.',
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // ---- Quotes Database (!addquote, !quote, !delquote) ----
    if (cmd === 'addquote') {
      if (!privileged) return { handled: true };
      if (!args) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Usage: ${prefix}addquote "Memorable line here"`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      const quote = db.addQuote({
        text: args.replace(/^["']|["']$/g, ''),
        author: channel,
        game: settings.streamGame || this.streamStatus.gameName || '',
        addedBy: viewer.displayName,
      });
      this.emit({ type: 'quotes:updated', quotes: db.listQuotes(100) });
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Saved Quote #${quote.id}: "${quote.text}"${quote.game ? ` (${quote.game})` : ''}`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'quote') {
      const requestedId = args ? Number.parseInt(args.replace(/^#/, ''), 10) : NaN;
      const quote = Number.isInteger(requestedId) ? db.getQuote(requestedId) : db.getRandomQuote();
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: quote
          ? `Quote #${quote.id}: "${quote.text}"${quote.game ? ` — ${quote.game}` : ''}`
          : `No quotes saved yet! Mods can add one with ${prefix}addquote <text>.`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'delquote') {
      if (!privileged || !args) return { handled: true };
      const id = Number.parseInt(args.replace(/^#/, ''), 10);
      const removed = Number.isInteger(id) ? db.deleteQuote(id) : false;
      if (removed) this.emit({ type: 'quotes:updated', quotes: db.listQuotes(100) });
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: removed ? `Deleted Quote #${id}.` : `Quote #${args} not found.`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // ---- Live Counters (!deaths, !deaths+, !wins, !wins+, !counter) ----
    if (cmd === 'deaths' || cmd === 'deaths+' || cmd === 'wins' || cmd === 'wins+' || cmd === 'counter') {
      const isPlusAlias = cmd.endsWith('+');
      const baseName =
        cmd === 'counter'
          ? (args.split(/\s+/)[0] || '').toLowerCase()
          : cmd.replace(/\+$/, '');
      const restParts = cmd === 'counter' ? args.split(/\s+/).slice(1) : args ? args.split(/\s+/) : [];
      const op = isPlusAlias ? '+' : (restParts[0] || '').toLowerCase();

      if (!baseName) {
        const list = db
          .listCounters()
          .map((c) => `${c.label}: ${c.value}`)
          .join(' · ');
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Counters: ${list || 'None'}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }

      if (op === '+' || op === 'add' || op === 'inc' || op === '+1') {
        if (!privileged) return { handled: true };
        const updated = this.incrementCounter(baseName, 1);
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${updated.label}: ${updated.value}`,
          expression: updated.name === 'wins' ? 'hyped' : 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (op === '-' || op === 'sub' || op === '-1') {
        if (!privileged) return { handled: true };
        const updated = this.incrementCounter(baseName, -1);
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${updated.label}: ${updated.value}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (op === 'set' || op === 'reset') {
        if (!privileged) return { handled: true };
        const nextVal = op === 'reset' ? 0 : Math.max(0, Number.parseInt(restParts[1] || '0', 10) || 0);
        const updated = db.upsertCounter(baseName, undefined, nextVal);
        this.emit({ type: 'counters:updated', counters: db.listCounters() });
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${updated.label} set to ${updated.value}.`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }

      const existing = db.getCounter(baseName) || db.upsertCounter(baseName);
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `${existing.label}: ${existing.value}`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // ---- AutoMod Permit & Shield Mode (!permit, !shield) ----
    if (cmd === 'permit') {
      if (!privileged || !args) return { handled: true };
      const target = args.split(/\s+/)[0].replace(/^@/, '').toLowerCase();
      if (!target) return { handled: true };
      this.permittedUsers.set(target, Date.now() + 60_000);
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `@${target} is permitted to post a link for the next 60 seconds.`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'shield') {
      if (!privileged) return { handled: true };
      const nextActive =
        args.toLowerCase() === 'on'
          ? true
          : args.toLowerCase() === 'off'
            ? false
            : !settings.shieldModeActive;
      const result = await this.setShieldMode(nextActive, channel, msg.replyFn);
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: nextActive
          ? `ANTI-RAID SHIELD ENABLED! ${result.note}`
          : `Anti-Raid Shield disabled. ${result.note}`,
        expression: nextActive ? 'alert' : 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // ---- Streamer Shoutout (!so @username) ----
    if (cmd === 'so' || cmd === 'shoutout') {
      if (!privileged || !args) return { handled: true };
      const target = args.split(/\s+/)[0].replace(/^@/, '');
      if (target) {
        await this.triggerShoutout(target, channel, msg.replyFn);
      }
      return { handled: true };
    }

    // ---- Watch Time & Loyalty Rank (!rank, !watchtime) ----
    if (cmd === 'rank' || cmd === 'watchtime') {
      const info = computeViewerRank(viewer.watchMinutes, viewer.points);
      const hrs = Math.floor(viewer.watchMinutes / 60);
      const mins = viewer.watchMinutes % 60;
      const timeStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `${viewer.displayName} · Rank: ${info.rank} (${info.pointMultiplier}x pts) · Watch Time: ${timeStr} · ${viewer.points} ${settings.currencyName}${info.nextRank ? ` · Next: ${info.nextRank}` : ''}`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // ---- Live Title & Game Changer (!title, !game) ----
    if (cmd === 'title' || cmd === 'game') {
      if (!privileged) return { handled: true };
      if (!args) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text:
            cmd === 'title'
              ? `Current stream topic/title: ${settings.streamTopic || this.streamStatus.title || 'Not set'}`
              : `Current game/category: ${settings.streamGame || this.streamStatus.gameName || 'Not set'}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      const patch = cmd === 'title' ? { streamTopic: args } : { streamGame: args };
      const updated = db.updateSettings(patch);
      this.emit({ type: 'settings:updated', settings: updated });
      let twitchNote = '';
      if (this.channelUpdateHandler) {
        try {
          await this.channelUpdateHandler(cmd === 'title' ? { title: args } : { gameName: args });
          twitchNote = ' (synced to Twitch!)';
        } catch (err) {
          twitchNote = ` (saved locally — ${err instanceof Error ? err.message : 'Twitch sync skipped'})`;
        }
      }
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Updated ${cmd === 'title' ? 'stream title' : 'game/category'} to "${args}"${twitchNote}`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // ---- Song Requests (!sr, !song, !queue, !skip) ----
    if (cmd === 'sr' || cmd === 'songrequest') {
      if (!settings.songRequestsEnabled) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: 'Song requests are currently paused.',
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (!args) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Usage: ${prefix}sr <song title & artist>`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      const queue = db.listSongQueue(settings.songMaxQueueSize + 5);
      if (queue.length >= settings.songMaxQueueSize) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Song queue is full (${settings.songMaxQueueSize} max) — try again after the next track!`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      const cleanTitle = args.replace(/https?:\/\/\S+/gi, '').trim() || args.slice(0, 80);
      const item = db.enqueueSong({
        title: cleanTitle,
        query: args,
        requestedBy: viewer.displayName,
        platform: msg.platform,
      });
      const updatedQueue = db.listSongQueue(30);
      this.emit({ type: 'songs:updated', songs: updatedQueue });
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text:
          item.status === 'playing'
            ? `Now Playing: "${item.title}" (requested by ${viewer.displayName})`
            : `Queued #${updatedQueue.length}: "${item.title}" (requested by ${viewer.displayName})`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'song' || cmd === 'nowplaying') {
      const playing = db.listSongQueue(5).find((s) => s.status === 'playing');
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: playing
          ? `Now Playing: "${playing.title}" — requested by ${playing.requestedBy}`
          : `Nothing in the song queue yet. Request one with ${prefix}sr <song>!`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'queue') {
      const queue = db.listSongQueue(5);
      const summary =
        queue.length > 0
          ? queue.map((s, idx) => `${idx === 0 ? '▶' : `#${idx + 1}`} ${s.title}`).join(' · ')
          : 'Queue is empty!';
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Song Queue: ${summary}`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'skip') {
      if (!privileged) return { handled: true };
      const nextSong = db.skipCurrentSong();
      this.emit({ type: 'songs:updated', songs: db.listSongQueue(30) });
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: nextSong
          ? `Skipped! Now Playing: "${nextSong.title}" (${nextSong.requestedBy})`
          : 'Skipped! The song queue is now empty.',
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // ---- Predictions & Betting (!predict, !bet) ----
    if (cmd === 'predict') {
      if (!privileged) return { handled: true };
      const parts = args
        .split('|')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length < 3) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Usage: ${prefix}predict Question | Outcome 1 | Outcome 2`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      await this.startPrediction(parts[0], parts[1], parts[2], channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'bet') {
      const parts = args.trim().split(/\s+/);
      const optionId = Number.parseInt(parts[0] || '', 10);
      const amount = Number.parseInt(parts[1] || '', 10);
      await this.placePredictionBet(viewer, optionId, amount, channel, msg.replyFn);
      return { handled: true };
    }

    // ---- Giveaways / Raffles (!raffle, !enter) ----
    if (cmd === 'raffle' || cmd === 'giveaway') {
      if (!privileged) return { handled: true };
      if (!args) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Usage: ${prefix}raffle <Prize Title> (viewers join with ${prefix}enter)`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      await this.startGiveaway(args, `${prefix}enter`, 2, channel, msg.replyFn);
      return { handled: true };
    }

    // ---- Extra Free-Tier Mini-Games (!slots, !roulette, !heist) ----
    if (cmd === 'slots') {
      const wager = Math.max(10, Math.min(2000, Number.parseInt(args || '25', 10) || 25));
      if (viewer.points < wager) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${viewer.displayName}, you need ${wager} ${settings.currencyName} to spin (you have ${viewer.points}).`,
          expression: 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      db.adjustViewerPoints(viewer.platform, viewer.userId, -wager);
      const res = resolveSlotsSpin(wager);
      if (res.payout > 0) {
        db.adjustViewerPoints(viewer.platform, viewer.userId, res.payout);
      }
      if (res.outcome === 'jackpot') this.playSfx('victory');
      const reelStr = `[ ${res.reels.join(' | ')} ]`;
      const msgText =
        res.outcome === 'jackpot'
          ? `JACKPOT! ${viewer.displayName} spun ${reelStr} and won ${res.payout} ${settings.currencyName}!`
          : res.outcome === 'double'
            ? `${viewer.displayName} spun ${reelStr} — 2-of-a-kind! Won ${res.payout} ${settings.currencyName}!`
            : `${viewer.displayName} spun ${reelStr} — better luck next spin (-${wager} ${settings.currencyName}).`;
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: msgText,
        expression: res.outcome === 'jackpot' ? 'hyped' : res.outcome === 'loss' ? 'sarcastic' : 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'roulette') {
      const wager = Math.max(10, Math.min(2000, Number.parseInt(args || '50', 10) || 50));
      if (viewer.points < wager) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${viewer.displayName}, you need ${wager} ${settings.currencyName} for roulette (you have ${viewer.points}).`,
          expression: 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      db.adjustViewerPoints(viewer.platform, viewer.userId, -wager);
      const res = resolveRouletteSpin(wager);
      if (res.survived) {
        db.adjustViewerPoints(viewer.platform, viewer.userId, res.payout);
      } else {
        this.playSfx('buzzer');
      }
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: res.survived
          ? `*click* ${viewer.displayName} survived chamber #${res.chamber} and walked away with ${res.payout} ${settings.currencyName}!`
          : `*BANG!* ${viewer.displayName} hit chamber #1 and lost ${wager} ${settings.currencyName}!`,
        expression: res.survived ? 'hyped' : 'alert',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'heist') {
      if (args.trim().toLowerCase() === 'end' || args.trim().toLowerCase() === 'cancel') {
        if (!privileged) return { handled: true };
        await this.cancelHeist(channel, msg.replyFn);
        return { handled: true };
      }
      const wager = Math.max(10, Math.min(2000, Number.parseInt(args || '50', 10) || 50));
      await this.joinOrStartHeist(viewer, wager, channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'endheist') {
      if (!privileged) return { handled: true };
      await this.cancelHeist(channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'clip') {
      if (!settings.clipCommandEnabled) {
        return { handled: true };
      }
      if (settings.clipBroadcasterOnly && !privileged) {
        return { handled: true };
      }
      try {
        await this.triggerClip({
          requestedBy: viewer.displayName,
          source: 'chat',
          channel,
          platform: msg.platform,
          role: viewer.role,
          replyFn: msg.replyFn,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'Unable to create clip right now.';
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Clip unavailable: ${reason}`,
          expression: 'alert',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
      }
      return { handled: true };
    }

    if (cmd === 'commands') {
      const custom = db
        .listCommands()
        .filter((c) => c.enabled)
        .map((c) => `${prefix}${c.name}`);
      const builtInNames = [
        'bot',
        'trivia',
        'poll',
        'scramble',
        'boss',
        'attack',
        'duel',
        'slots',
        'roulette',
        'heist',
        'bet',
        'quote',
        'deaths',
        'wins',
        'sr',
        'song',
        'points',
        'rank',
        'leaderboard',
        'redeem',
        '8ball',
        'forgetme',
        ...(settings.clipCommandEnabled ? ['clip'] : []),
      ];
      const builtIn = builtInNames.map((c) => `${prefix}${c}`);
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `${settings.botName} Commands: ${[...builtIn, ...custom].join(', ')}`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'forgetme') {
      db.updateViewerMemory(viewer.platform, viewer.userId, '');
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Done, ${viewer.displayName} — cleared your saved viewer memory notes!`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'poll') {
      if (!privileged) return { handled: true };
      const parts = args
        .split('|')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length < 3) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Usage: ${prefix}poll Question | Option 1 | Option 2`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      await this.startPoll(parts[0], parts.slice(1, 7), channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'endpoll') {
      if (!privileged) return { handled: true };
      await this.endPoll(channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'vote') {
      const num = Number(args.trim());
      if (this.activePoll && !this.activePoll.closed && Number.isInteger(num)) {
        this.votePoll(`${msg.platform}:${msg.userId}`, num);
      }
      return { handled: true };
    }

    if (cmd === 'scramble') {
      if (args.trim().toLowerCase() === 'end' || args.trim().toLowerCase() === 'stop') {
        if (!privileged) return { handled: true };
        await this.endScrambleRound(channel, msg.replyFn, true);
        return { handled: true };
      }
      await this.startScrambleRound(channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'endscramble') {
      if (!privileged) return { handled: true };
      await this.endScrambleRound(channel, msg.replyFn, true);
      return { handled: true };
    }

    if (cmd === 'boss') {
      if (args.trim().toLowerCase() === 'end' || args.trim().toLowerCase() === 'stop') {
        if (!privileged) return { handled: true };
        await this.endBossRaid(channel, msg.replyFn);
        return { handled: true };
      }
      await this.startBossRaid(channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'endboss') {
      if (!privileged) return { handled: true };
      await this.endBossRaid(channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'endchallenge') {
      if (!privileged) return { handled: true };
      await this.cancelOrRefundChallenge(channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'done') {
      if (this.activeChallenge && this.activeChallenge.status === 'active') {
        if (this.activeChallenge.kind === 'reward' && privileged) {
          await this.completeChallenge(channel, msg.replyFn);
          return { handled: true };
        }
        if (
          this.activeChallenge.kind === 'chat' &&
          this.activeChallenge.expectedResponse.trim().toLowerCase() === `${prefix.toLowerCase()}done`
        ) {
          await this.handleChallengeResponse(viewer, channel, msg.replyFn);
          return { handled: true };
        }
      }
      return { handled: true };
    }

    if (cmd === 'attack') {
      await this.handleBossAttack(viewer, channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'duel') {
      await this.handleDuelStart(viewer, args, channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'accept') {
      await this.handleDuelAccept(viewer, channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'points') {
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `${viewer.displayName}, you have ${viewer.points} ${settings.currencyName} (${viewer.messageCount} messages logged).`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'leaderboard') {
      const top = db.listViewers(5);
      const formatted =
        top.length > 0
          ? top.map((v, i) => `#${i + 1} ${v.displayName} (${v.points})`).join(' · ')
          : 'No viewers ranked yet!';
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Leaderboard (${settings.currencyName}): ${formatted}`,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'trivia') {
      await this.startTriviaRound(channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'answer' && args && this.activeTrivia && !this.activeTrivia.answeredBy) {
      if (args.toLowerCase() === this.activeTrivia.answer.toLowerCase()) {
        await this.resolveTriviaWinner(viewer, msg.replyFn, channel);
      } else {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Not quite, ${viewer.displayName}! Hint: ${this.activeTrivia.hint}`,
          expression: 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
      }
      return { handled: true };
    }

    if (cmd === '8ball') {
      if (!args) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Ask a yes/no question after ${prefix}8ball, ${viewer.displayName}!`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if ((settings.aiProvider || 'gemini') === 'gemini' && !process.env['GEMINI_API_KEY']) {
        const answers = [
          'Outlook says locked in — yes.',
          'Chat is saying absolutely not.',
          'Ask again after the next clutch play.',
          'Signs point to huge W.',
          'My sources say doubt it, chief.',
          'Without a doubt.',
        ];
        const pick = answers[Math.floor(Math.random() * answers.length)];
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Magic 8-Ball for ${viewer.displayName}: ${pick}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
          speakWithTts: settings.ttsEnabled,
          ttsCategory: 'alerts',
        });
        return { handled: true };
      }
      return {
        handled: false,
        aiPrompt: `Answer this Magic 8-Ball question playfully in character: "${args}"`,
      };
    }

    if (cmd === 'redeem') {
      const rewards = db.listRewards().filter((r) => r.enabled);
      if (!args) {
        const list = rewards.map((r) => `${r.title} (${r.cost})`).join(' · ');
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Redeem with ${prefix}redeem <name>. Rewards: ${list || 'None enabled'}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      const match = rewards.find((r) => r.title.toLowerCase().includes(args.toLowerCase()));
      if (!match) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Could not find reward "${args}". Type ${prefix}redeem to see available rewards.`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (viewer.points < match.cost) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${viewer.displayName}, "${match.title}" costs ${match.cost} ${settings.currencyName} (you have ${viewer.points}).`,
          expression: 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }

      db.adjustViewerPoints(viewer.platform, viewer.userId, -match.cost);
      db.incrementRewardRedemption(match.id);
      this.pushOverlayNotification({
        kind: 'reward',
        title: `${viewer.displayName} redeemed ${match.title}`,
        detail: match.description,
      });

      if (match.type === 'challenge') {
        const challenge: ActiveChallenge = {
          id: crypto.randomUUID(),
          kind: 'reward',
          title: match.title,
          prompt: match.description,
          expectedResponse: `${prefix}done`,
          goalCount: 1,
          progressCount: 0,
          rewardPoints: 0,
          participants: [viewer.displayName],
          completedBy: null,
          viewerPlatform: viewer.platform,
          viewerUserId: viewer.userId,
          viewerDisplayName: viewer.displayName,
          refundCost: match.cost,
          startedAt: new Date().toISOString(),
          status: 'active',
        };
        this.activeChallenge = challenge;
        this.emit({ type: 'challenge:updated', challenge });
        this.playSfx('chime');
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `CHALLENGE REDEEMED by ${viewer.displayName}: "${match.title}" (${match.cost} ${settings.currencyName}) — ${match.description}. Streamer: click Mark Complete (or type ${prefix}done) when finished, or Refund Points to cancel.`,
          expression: 'hyped',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
          speakWithTts: settings.ttsEnabled,
          ttsCategory: 'games',
        });
        return { handled: true };
      }

      if (match.type === 'shoutout' || match.type === 'tts') {
        if (settings.aiEnabled && !settings.emergencyMuted) {
          return {
            handled: false,
            aiPrompt: `Viewer ${viewer.displayName} just spent ${match.cost} ${settings.currencyName} to redeem "${match.title}" (${match.description}). Perform this reward live right now!`,
          };
        }
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${viewer.displayName} redeemed "${match.title}" (${match.cost} ${settings.currencyName}) — ${match.description}!`,
          expression: 'hyped',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
          speakWithTts: settings.ttsEnabled,
          ttsCategory: 'alerts',
        });
        return { handled: true };
      }

      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `${viewer.displayName} redeemed "${match.title}" for ${match.cost} ${settings.currencyName}!`,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // Dynamic custom commands from SQLite
    const custom = db.getCommand(cmd);
    if (custom && custom.enabled) {
      const now = Date.now();
      const last = this.commandCooldowns.get(custom.name) ?? 0;
      if (!privileged && now - last < custom.cooldownSec * 1000) {
        return { handled: true };
      }
      this.commandCooldowns.set(custom.name, now);
      db.incrementCommandUsage(custom.name);
      const rendered = custom.response
        .replace(/\{user\}/gi, viewer.displayName)
        .replace(/\{channel\}/gi, channel)
        .replace(/\{args\}/gi, args)
        .replace(/\{prefix\}/gi, prefix);

      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: rendered,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    return { handled: true };
  }

  private async runAiTurn(
    msg: NormalizedChatMessage,
    viewer: ViewerProfile,
    settings: BruiserSettings,
    channel: string,
    promptText: string,
    directTrigger: boolean,
  ): Promise<void> {
    if (!settings.aiEnabled || settings.emergencyMuted) return;

    if (this.containsBlockedContent(promptText, settings)) return;
    if (this.isMaliciousOrInjectionPrompt(promptText)) {
      if (directTrigger) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Nice try, ${viewer.displayName} — I'm just here for stream chat, trivia, and vibes!`,
          expression: 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
      }
      return;
    }

    const now = Date.now();
    const privileged = this.isPrivileged(viewer.role);

    if (!privileged) {
      const times = (this.floodWindows.get(viewer.userId) ?? []).filter(
        (t) => now - t < settings.floodWindowSec * 1000,
      );
      times.push(now);
      this.floodWindows.set(viewer.userId, times);
      if (times.length > settings.floodMaxMessages) return;

      const norm = promptText.toLowerCase().replace(/\s+/g, ' ').trim();
      const prev = this.lastUserMessage.get(viewer.userId);
      this.lastUserMessage.set(viewer.userId, { text: norm, ts: now });
      if (prev && prev.text === norm && now - prev.ts < 20000) return;

      const lastUser = this.lastUserReplyAt.get(viewer.userId) ?? 0;
      if (now - lastUser < settings.userCooldownSec * 1000) return;
    }

    if (this.aiTurnInFlight) return;

    const pacingCheck = evaluateAiPacingBudget({
      settings,
      nowMs: now,
      lastGlobalReplyAtMs: this.lastGlobalReplyAt,
      overlayBusyUntilMs: this.overlayBusyUntilMs,
      quotaBackoffUntilMs: this.quotaBackoffUntilMs,
      recentAiReplyTimestampsMs: this.replyTimestampsMs,
      viewerMessagesSinceLastReply: this.viewerMessagesSinceLastReply,
      directTrigger,
      isBroadcaster: privileged,
    });
    if (!pacingCheck.allowed) {
      return;
    }

    this.pruneMaps();
    this.aiTurnInFlight = true;
    this.setAvatarState('thinking');

    const recentLogs = db.getRecentChatLogs(16);
    const history: CoHostTurn[] = recentLogs.slice(0, -1).map((l) => ({
      role: l.isBot ? 'model' : 'user',
      author: l.author,
      text: l.text,
    }));

    const viewerContext = [
      `${viewer.displayName} (${viewer.role})`,
      `${viewer.messageCount} messages sent`,
      `${viewer.points} ${settings.currencyName}`,
      viewer.notes ? `Memory note: ${viewer.notes}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    const activeModelLabel = getActiveModelLabel(settings);

    try {
      const aiRes = await generateCoHostReply({
        settings,
        channelName: channel,
        history,
        currentAuthor: viewer.displayName,
        currentRole: viewer.role,
        viewerContext,
        currentMessage: promptText,
        recentBotReplies: this.recentBotReplies,
        forceReply: directTrigger,
      });

      db.logAiUsage({
        model: activeModelLabel,
        promptTokens: aiRes.promptTokens,
        completionTokens: aiRes.completionTokens,
        totalTokens: aiRes.totalTokens,
        latencyMs: aiRes.latencyMs,
        success: true,
      });
      this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });

      if (aiRes.shouldSkip || !aiRes.text) {
        this.setAvatarState('idle');
        return;
      }

      const safeReply = this.sanitizeOutgoing(aiRes.text, false);
      if (!safeReply) {
        this.setAvatarState('idle');
        return;
      }

      if (
        !directTrigger &&
        this.recentBotReplies.some((prev) => similarity(prev, safeReply) >= 0.78)
      ) {
        this.setAvatarState('idle');
        return;
      }

      const repliedAt = Date.now();
      this.lastGlobalReplyAt = repliedAt;
      this.replyTimestampsMs.push(repliedAt);
      this.viewerMessagesSinceLastReply = 0;
      this.lastUserReplyAt.set(viewer.userId, repliedAt);
      this.recentBotReplies.push(safeReply);
      if (this.recentBotReplies.length > 8) {
        this.recentBotReplies.shift();
      }
      this.emit({ type: 'pacing:updated', pacing: this.getPacingStatus(repliedAt) });

      const replyCategory: TtsCategory =
        directTrigger && msg.role === 'broadcaster'
          ? 'streamerDirect'
          : directTrigger
            ? 'mentions'
            : 'spontaneous';
      const shouldSpeak = settings.ttsEnabled;

      if (settings.modApprovalMode && !privileged) {
        const queued: PendingModReply = {
          id: crypto.randomUUID(),
          platform: msg.platform,
          channel,
          text: safeReply,
          expression: aiRes.expression,
          inReplyToAuthor: viewer.displayName,
          inReplyToText: promptText.slice(0, 140),
          speakWithTts: shouldSpeak,
          createdAt: new Date().toISOString(),
        };
        this.pendingModReplies.push(queued);
        this.pendingModReplyFns.set(queued.id, msg.replyFn);
        if (this.pendingModReplies.length > 15) {
          const dropped = this.pendingModReplies.shift();
          if (dropped) this.pendingModReplyFns.delete(dropped.id);
        }
        this.setAvatarState('idle');
        this.emit({ type: 'modqueue:updated', items: this.getPendingModReplies() });
        return;
      }

      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: safeReply,
        expression: aiRes.expression,
        tokens: aiRes.totalTokens,
        latencyMs: aiRes.latencyMs,
        replyFn: msg.replyFn,
        speakWithTts: shouldSpeak,
        ttsCategory: replyCategory,
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'AI request failed';
      if (/429|rate limit|quota|resource_exhausted/i.test(errorMessage)) {
        this.quotaBackoffUntilMs = Date.now() + 60_000;
        this.emit({ type: 'pacing:updated', pacing: this.getPacingStatus() });
      }
      db.logAiUsage({
        model: activeModelLabel,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
        success: false,
        errorMessage,
      });
      this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });
      this.emit({ type: 'ai:error', message: errorMessage });
      this.setAvatarState('alert');
      setTimeout(() => {
        if (this.currentExpression === 'alert') this.setAvatarState('idle');
      }, 2500);
    } finally {
      this.aiTurnInFlight = false;
    }
  }

  async startTriviaRound(channel: string, replyFn?: (text: string) => Promise<void>): Promise<ActiveTrivia> {
    const settings = db.getSettings();
    const triviaData = await generateTriviaRound(
      settings.model,
      settings.aiProvider || 'gemini',
      settings.ollamaModel || 'llama3.2',
      settings.streamGame || '',
    );
    const activeModelLabel = getActiveModelLabel(settings);
    db.logAiUsage({
      model: activeModelLabel,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: triviaData.totalTokens,
      latencyMs: triviaData.latencyMs,
      success: true,
    });
    this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });

    const trivia: ActiveTrivia = {
      id: crypto.randomUUID(),
      question: triviaData.question,
      answer: triviaData.answer,
      hint: triviaData.hint,
      category: triviaData.category,
      rewardPoints: 150,
      askedAt: new Date().toISOString(),
      answeredBy: null,
    };
    this.activeTrivia = trivia;
    this.emit({ type: 'trivia:updated', trivia });

    const announcement = `TRIVIA TIME (${trivia.category} · +${trivia.rewardPoints} ${settings.currencyName}): ${trivia.question} Type your answer in chat!`;
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: announcement,
      expression: 'hyped',
      tokens: triviaData.totalTokens,
      latencyMs: triviaData.latencyMs,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });

    this.pushOverlayNotification({
      kind: 'trivia',
      title: `Trivia · ${trivia.category}`,
      detail: trivia.question,
    });
    return trivia;
  }

  async triggerRandomEvent(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActiveChallenge> {
    const settings = db.getSettings();
    const numA = 12 + Math.floor(Math.random() * 35);
    const numB = 7 + Math.floor(Math.random() * 29);
    const fastWords = ['CLUTCH', 'JACKPOT', 'GGWP', 'POWERUP', 'VICTORY', 'HIGHSCORE', 'TURBO'];
    const fastWord = fastWords[Math.floor(Math.random() * fastWords.length)];
    const hypeWords = ['HYPE', 'LETSGO', 'WSTREAM', 'LOCKIN'];
    const hypeWord = hypeWords[Math.floor(Math.random() * hypeWords.length)];
    const phrases = ['first try', 'no scope', 'drop the loot', 'big plays'];
    const phrase = phrases[Math.floor(Math.random() * phrases.length)];

    const templates: Array<{
      title: string;
      description: string;
      expectedResponse: string;
      goalCount: number;
      rewardPoints: number;
    }> = [
      {
        title: 'Fastest Fingers',
        description: `First viewer to type "${fastWord}" exactly wins the bonus!`,
        expectedResponse: fastWord,
        goalCount: 1,
        rewardPoints: 120,
      },
      {
        title: 'Quick Math Sprint',
        description: `Solve ${numA} + ${numB} and type the number in chat!`,
        expectedResponse: String(numA + numB),
        goalCount: 1,
        rewardPoints: 150,
      },
      {
        title: 'Hype Wave (3x)',
        description: `Team challenge: send "${hypeWord}" in chat 3 times to unlock the bonus for the finisher!`,
        expectedResponse: hypeWord,
        goalCount: 3,
        rewardPoints: 100,
      },
      {
        title: 'Phrase Race',
        description: `First chatter to type "${phrase}" takes the prize!`,
        expectedResponse: phrase,
        goalCount: 1,
        rewardPoints: 125,
      },
    ];

    const pick = templates[Math.floor(Math.random() * templates.length)];
    const challenge: ActiveChallenge = {
      id: crypto.randomUUID(),
      kind: 'chat',
      title: pick.title,
      prompt: pick.description,
      expectedResponse: pick.expectedResponse,
      goalCount: pick.goalCount,
      progressCount: 0,
      rewardPoints: pick.rewardPoints,
      participants: [],
      completedBy: null,
      startedAt: new Date().toISOString(),
      status: 'active',
    };

    this.activeChallenge = challenge;
    this.emit({ type: 'challenge:updated', challenge });
    this.playSfx('chime');

    const promptMsg =
      challenge.goalCount > 1
        ? `CHAT CHALLENGE: ${challenge.title} (+${challenge.rewardPoints} ${settings.currencyName})! ${challenge.prompt} (0/${challenge.goalCount})`
        : `CHAT CHALLENGE: ${challenge.title} (+${challenge.rewardPoints} ${settings.currencyName})! ${challenge.prompt}`;

    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: promptMsg,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    this.pushOverlayNotification({
      kind: 'challenge',
      title: `Challenge · ${challenge.title}`,
      detail: `Type "${challenge.expectedResponse}" in chat!`,
    });
    return challenge;
  }

  private async handleChallengeResponse(
    viewer: ViewerProfile,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    if (!this.activeChallenge || this.activeChallenge.status !== 'active') return;
    const nextCount = this.activeChallenge.progressCount + 1;
    const participants = this.activeChallenge.participants.includes(viewer.displayName)
      ? this.activeChallenge.participants
      : [...this.activeChallenge.participants, viewer.displayName];

    const settings = db.getSettings();
    if (nextCount >= this.activeChallenge.goalCount) {
      const reward = this.activeChallenge.rewardPoints;
      if (reward > 0) {
        db.adjustViewerPoints(viewer.platform, viewer.userId, reward);
      }
      const completed: ActiveChallenge = {
        ...this.activeChallenge,
        progressCount: nextCount,
        participants,
        completedBy: viewer.displayName,
        status: 'completed',
      };
      this.activeChallenge = completed;
      this.emit({ type: 'challenge:updated', challenge: completed });
      this.playSfx('victory');
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `CHALLENGE COMPLETE! ${viewer.displayName} nailed "${completed.title}"${reward > 0 ? ` and won +${reward} ${settings.currencyName}` : ''}!`,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn,
        speakWithTts: settings.ttsEnabled,
        ttsCategory: 'games',
      });
      this.pushOverlayNotification({
        kind: 'challenge',
        title: 'Challenge Won!',
        detail: `${viewer.displayName} completed ${completed.title}${reward > 0 ? ` (+${reward} ${settings.currencyName})` : ''}`,
      });
      return;
    }

    const updated: ActiveChallenge = {
      ...this.activeChallenge,
      progressCount: nextCount,
      participants,
    };
    this.activeChallenge = updated;
    this.emit({ type: 'challenge:updated', challenge: updated });
    await this.deliverBotMessage({
      platform: viewer.platform,
      channel,
      text: `${viewer.displayName} moved "${updated.title}" forward! (${updated.progressCount}/${updated.goalCount}) — Type "${updated.expectedResponse}"!`,
      expression: 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
  }

  async completeChallenge(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActiveChallenge | null> {
    if (!this.activeChallenge) return null;
    const prev = this.activeChallenge;
    this.activeChallenge = null;
    this.emit({ type: 'challenge:updated', challenge: null });
    this.playSfx('victory');
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `CHALLENGE COMPLETED: "${prev.title}"${prev.viewerDisplayName ? ` (redeemed by ${prev.viewerDisplayName})` : ''}! GG!`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
    return { ...prev, status: 'completed', progressCount: prev.goalCount };
  }

  async cancelOrRefundChallenge(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<{ refunded: boolean; amount: number; viewer: string | null } | null> {
    if (!this.activeChallenge) return null;
    const prev = this.activeChallenge;
    const settings = db.getSettings();
    let refunded = false;
    let amount = 0;

    if (
      prev.kind === 'reward' &&
      prev.status === 'active' &&
      prev.refundCost &&
      prev.refundCost > 0 &&
      prev.viewerPlatform &&
      prev.viewerUserId
    ) {
      db.adjustViewerPoints(prev.viewerPlatform, prev.viewerUserId, prev.refundCost);
      refunded = true;
      amount = prev.refundCost;
    }

    this.activeChallenge = null;
    this.emit({ type: 'challenge:updated', challenge: null });
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: refunded
        ? `Challenge "${prev.title}" cancelled — refunded ${amount} ${settings.currencyName} to ${prev.viewerDisplayName || 'the viewer'}.`
        : `Challenge "${prev.title}" ended.`,
      expression: 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
    return { refunded, amount, viewer: prev.viewerDisplayName || null };
  }

  // -------------------------------------------------------------------------
  // Mod Approval Queue, Auto-Learning Memory & Gemini Vision
  // -------------------------------------------------------------------------

  async approveModReply(id: string, editedText?: string): Promise<ChatLogEntry | null> {
    const idx = this.pendingModReplies.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    const [item] = this.pendingModReplies.splice(idx, 1);
    const replyFn = this.pendingModReplyFns.get(id);
    this.pendingModReplyFns.delete(id);
    this.emit({ type: 'modqueue:updated', items: this.getPendingModReplies() });

    return this.deliverBotMessage({
      platform: item.platform,
      channel: item.channel,
      text: (editedText && editedText.trim()) || item.text,
      expression: item.expression,
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: item.speakWithTts,
      ttsCategory: 'mentions',
    });
  }

  discardModReply(id: string): boolean {
    const idx = this.pendingModReplies.findIndex((item) => item.id === id);
    if (idx === -1) return false;
    this.pendingModReplies.splice(idx, 1);
    this.pendingModReplyFns.delete(id);
    this.emit({ type: 'modqueue:updated', items: this.getPendingModReplies() });
    return true;
  }

  private maybeAutoLearnViewerFact(viewer: ViewerProfile, text: string): void {
    const clean = text.trim();
    if (clean.length < 8 || clean.length > 180) return;
    const patterns: Array<{ re: RegExp; label: string }> = [
      { re: /\bmy\s+fav(?:orite|ourite)?\s+(?:game|hero|agent|champ|weapon)\s+is\s+([a-z0-9 '&-]{2,32})/i, label: 'Fav' },
      { re: /\bi\s+main\s+([a-z0-9 '&-]{2,28})/i, label: 'Mains' },
      { re: /\bi(?:'m| am)\s+from\s+([a-z ,'-]{2,28})/i, label: 'From' },
      { re: /\bcall\s+me\s+([a-z0-9 _'-]{2,20})/i, label: 'Nickname' },
      { re: /\bi\s+play\s+on\s+(pc|ps5|ps4|xbox|switch|steam deck|mobile)/i, label: 'Plays on' },
    ];
    for (const { re, label } of patterns) {
      const m = re.exec(clean);
      if (m && m[1]) {
        const value = m[1].replace(/[.!?]+$/, '').trim();
        if (!value) continue;
        const snippet = `${label}: ${value}`;
        const existing = viewer.notes || '';
        if (existing.toLowerCase().includes(value.toLowerCase())) return;
        const combined = existing ? `${existing} · ${snippet}` : snippet;
        db.updateViewerMemory(viewer.platform, viewer.userId, combined.slice(0, 220));
        return;
      }
    }
  }

  async reactToScreenSnapshot(params: {
    imageBase64: string;
    mimeType: string;
    prompt?: string;
    channel: string;
    replyFn?: (text: string) => Promise<void>;
  }): Promise<{ text: string; expression: AvatarExpression; model: string }> {
    const settings = db.getSettings();
    if (settings.emergencyMuted) {
      throw new Error('Bruiser AI is muted. Unmute before analyzing the screen.');
    }
    this.setAvatarState('thinking');
    this.playSfx('shutter');
    try {
      const visionModel =
        settings.model === 'gemini-3.5-flash-lite' || settings.model === 'gemini-4-hydrogen'
          ? settings.model
          : 'gemini-helium';
      const res = await analyzeScreenSnapshot({
        settings,
        channelName: params.channel,
        imageBase64: params.imageBase64,
        mimeType: params.mimeType,
        prompt: params.prompt || 'React to what is currently happening on stream in 1-2 punchy sentences!',
      });
      db.logAiUsage({
        model: visionModel,
        promptTokens: res.promptTokens,
        completionTokens: res.completionTokens,
        totalTokens: res.totalTokens,
        latencyMs: res.latencyMs,
        success: true,
      });
      this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });

      const rawText = res.text || 'I see the screen, looking crisp!';
      const safe = this.sanitizeOutgoing(rawText, false) || rawText;
      await this.deliverBotMessage({
        platform: 'twitch',
        channel: params.channel,
        text: safe,
        expression: res.expression,
        tokens: res.totalTokens,
        latencyMs: res.latencyMs,
        replyFn: params.replyFn,
        speakWithTts: settings.ttsEnabled,
        ttsCategory: 'streamerDirect',
      });
      this.pushOverlayNotification({
        kind: 'event',
        title: `${settings.botName} Screen Check`,
        detail: safe,
      });
      return { text: safe, expression: res.expression, model: visionModel };
    } catch (err) {
      this.setAvatarState('idle');
      throw err;
    }
  }

  // -------------------------------------------------------------------------
  // Interactive Polls & Mini-Games (Word Scramble, Boss Raid, Viewer Duels)
  // -------------------------------------------------------------------------

  async startPoll(
    question: string,
    options: string[],
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActivePoll> {
    const cleanOptions = options
      .map((o) => o.trim())
      .filter(Boolean)
      .slice(0, 6);
    if (!question.trim() || cleanOptions.length < 2) {
      throw new Error('Provide a poll question and at least 2 options.');
    }
    this.pollVoters.clear();
    const poll: ActivePoll = {
      id: crypto.randomUUID(),
      question: question.trim().slice(0, 140),
      options: cleanOptions.map((label, idx) => ({ id: idx + 1, label: label.slice(0, 60), votes: 0 })),
      totalVotes: 0,
      startedAt: new Date().toISOString(),
      closed: false,
      winnerLabel: null,
    };
    this.activePoll = poll;
    this.emit({ type: 'poll:updated', poll });
    this.playSfx('chime');

    const settings = db.getSettings();
    const optList = poll.options.map((o) => `[${o.id}] ${o.label}`).join(' · ');
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `LIVE POLL: ${poll.question} — Type a number to vote! ${optList}`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    return poll;
  }

  votePoll(voterKey: string, optionNumber: number): ActivePoll | null {
    if (!this.activePoll || this.activePoll.closed) return null;
    const opt = this.activePoll.options.find((o) => o.id === optionNumber);
    if (!opt) return null;
    const prevVote = this.pollVoters.get(voterKey);
    if (prevVote === optionNumber) return this.activePoll;
    if (prevVote) {
      const oldOpt = this.activePoll.options.find((o) => o.id === prevVote);
      if (oldOpt && oldOpt.votes > 0) oldOpt.votes -= 1;
    } else {
      this.activePoll.totalVotes += 1;
    }
    opt.votes += 1;
    this.pollVoters.set(voterKey, optionNumber);
    this.activePoll = {
      ...this.activePoll,
      options: this.activePoll.options.map((o) => ({ ...o })),
    };
    this.emit({ type: 'poll:updated', poll: this.activePoll });
    return this.activePoll;
  }

  async endPoll(channel: string, replyFn?: (text: string) => Promise<void>): Promise<ActivePoll | null> {
    if (!this.activePoll) return null;
    const sorted = [...this.activePoll.options].sort((a, b) => b.votes - a.votes);
    const winner = sorted[0];
    const closed: ActivePoll = {
      ...this.activePoll,
      closed: true,
      winnerLabel: winner && winner.votes > 0 ? winner.label : 'No votes cast',
    };
    this.activePoll = closed;
    this.emit({ type: 'poll:updated', poll: closed });
    this.playSfx('victory');

    const settings = db.getSettings();
    const summary =
      winner && winner.votes > 0
        ? `POLL CLOSED! Winner: "${winner.label}" with ${winner.votes}/${closed.totalVotes} votes!`
        : 'POLL CLOSED! No votes were cast.';
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: summary,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    const clearTimer = setTimeout(() => {
      if (this.activePoll?.id === closed.id) {
        this.activePoll = null;
        this.emit({ type: 'poll:updated', poll: null });
      }
    }, 12_000);
    clearTimer.unref();
    return closed;
  }

  async startScrambleRound(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActiveScramble> {
    const pick = SCRAMBLE_WORD_BANK[Math.floor(Math.random() * SCRAMBLE_WORD_BANK.length)];
    const round: ActiveScramble = {
      id: crypto.randomUUID(),
      scrambled: scrambleWord(pick.word),
      answer: pick.word,
      hint: pick.hint,
      rewardPoints: 100,
      startedAt: new Date().toISOString(),
      solvedBy: null,
    };
    this.activeScramble = round;
    this.emit({ type: 'scramble:updated', scramble: round });

    const settings = db.getSettings();
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `WORD SCRAMBLE (+${round.rewardPoints} ${settings.currencyName}): Unscramble "${round.scrambled}" — Hint: ${round.hint}`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    this.pushOverlayNotification({
      kind: 'challenge',
      title: 'Word Scramble!',
      detail: `Unscramble: ${round.scrambled} (${round.hint})`,
    });
    return round;
  }

  private async resolveScrambleWinner(
    winner: ViewerProfile,
    replyFn: (text: string) => Promise<void>,
    channel: string,
  ): Promise<void> {
    if (!this.activeScramble) return;
    const reward = this.activeScramble.rewardPoints;
    const answer = this.activeScramble.answer;
    this.activeScramble = { ...this.activeScramble, solvedBy: winner.displayName };
    db.adjustViewerPoints(winner.platform, winner.userId, reward);
    this.emit({ type: 'scramble:updated', scramble: this.activeScramble });
    this.playSfx('victory');

    const settings = db.getSettings();
    await this.deliverBotMessage({
      platform: winner.platform,
      channel,
      text: `SOLVED! ${winner.displayName} unscrambled "${answer}" and scored +${reward} ${settings.currencyName}!`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    this.pushOverlayNotification({
      kind: 'challenge',
      title: 'Scramble Winner',
      detail: `${winner.displayName} solved "${answer}" (+${reward} ${settings.currencyName})`,
    });
  }

  async endScrambleRound(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
    revealAnswer = true,
  ): Promise<ActiveScramble | null> {
    if (!this.activeScramble) return null;
    const ended = this.activeScramble;
    this.activeScramble = null;
    this.emit({ type: 'scramble:updated', scramble: null });

    if (!ended.solvedBy) {
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: revealAnswer
          ? `Word Scramble ended! The word was "${ended.answer}".`
          : 'Word Scramble ended!',
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
    }
    return ended;
  }

  async startBossRaid(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
    bossName?: string,
    maxHp = 500,
  ): Promise<ActiveBossRaid> {
    const bosses = ['Mecha Kraken', 'Glitch Dragon', 'Frame-Drop Titan', 'Lag Overlord', 'Shadow Warden'];
    const chosen = bossName?.trim() || bosses[Math.floor(Math.random() * bosses.length)];
    const hp = Math.max(100, Math.min(5000, Math.round(maxHp)));
    this.bossLastAttackAt.clear();
    const raid: ActiveBossRaid = {
      id: crypto.randomUUID(),
      bossName: chosen,
      maxHp: hp,
      currentHp: hp,
      rewardPool: 300,
      attackers: [],
      startedAt: new Date().toISOString(),
      defeated: false,
    };
    this.activeBoss = raid;
    this.emit({ type: 'boss:updated', boss: raid });
    this.playSfx('airhorn');

    const settings = db.getSettings();
    const prefix = sanitizeCommandPrefix(settings.commandPrefix);
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `BOSS RAID SPAWNED: ${raid.bossName} (${raid.maxHp} HP)! Chat, type ${prefix}attack to take it down for +${raid.rewardPool} ${settings.currencyName} split!`,
      expression: 'alert',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    this.pushOverlayNotification({
      kind: 'challenge',
      title: `Boss Raid · ${raid.bossName}`,
      detail: `${raid.maxHp} HP — Type ${prefix}attack in chat!`,
    });
    return raid;
  }

  async handleBossAttack(
    viewer: ViewerProfile,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    if (!this.activeBoss || this.activeBoss.defeated) {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `No active boss right now, ${viewer.displayName}!`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }

    const now = Date.now();
    const last = this.bossLastAttackAt.get(viewer.userId) ?? 0;
    if (now - last < 6000) return;
    this.bossLastAttackAt.set(viewer.userId, now);

    const dmg = 35 + Math.floor(Math.random() * 55);
    const crit = Math.random() < 0.2;
    const totalDmg = crit ? dmg * 2 : dmg;

    const existing = this.activeBoss.attackers.find((a) => a.displayName === viewer.displayName);
    if (existing) {
      existing.damage += totalDmg;
    } else {
      this.activeBoss.attackers.push({ displayName: viewer.displayName, damage: totalDmg });
    }
    this.activeBoss.currentHp = Math.max(0, this.activeBoss.currentHp - totalDmg);
    const defeated = this.activeBoss.currentHp <= 0;
    this.activeBoss.defeated = defeated;
    this.activeBoss = {
      ...this.activeBoss,
      attackers: [...this.activeBoss.attackers].sort((a, b) => b.damage - a.damage),
    };
    this.emit({ type: 'boss:updated', boss: this.activeBoss });

    const settings = db.getSettings();
    if (defeated) {
      this.playSfx('victory');
      const mvp = this.activeBoss.attackers[0];
      db.adjustViewerPoints(viewer.platform, viewer.userId, this.activeBoss.rewardPool);
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `BOSS DEFEATED! ${viewer.displayName} landed the final blow (${totalDmg} DMG) on ${this.activeBoss.bossName}! MVP: ${mvp?.displayName || viewer.displayName} (+${this.activeBoss.rewardPool} ${settings.currencyName})`,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn,
        speakWithTts: settings.ttsEnabled,
        ttsCategory: 'games',
      });
      this.pushOverlayNotification({
        kind: 'challenge',
        title: `${this.activeBoss.bossName} Defeated!`,
        detail: `Final blow by ${viewer.displayName} · MVP: ${mvp?.displayName || viewer.displayName}`,
      });
      return;
    }

    await this.deliverBotMessage({
      platform: viewer.platform,
      channel,
      text: `${viewer.displayName} hits ${this.activeBoss.bossName} for ${totalDmg}${crit ? ' CRIT' : ''} DMG! (${this.activeBoss.currentHp}/${this.activeBoss.maxHp} HP left)`,
      expression: crit ? 'hyped' : 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
  }

  async endBossRaid(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActiveBossRaid | null> {
    if (!this.activeBoss) return null;
    const ended = this.activeBoss;
    this.activeBoss = null;
    this.bossLastAttackAt.clear();
    this.emit({ type: 'boss:updated', boss: null });

    if (!ended.defeated) {
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: `Boss Raid ended — ${ended.bossName} retreated with ${ended.currentHp}/${ended.maxHp} HP remaining.`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
    }
    return ended;
  }

  private async handleDuelStart(
    viewer: ViewerProfile,
    args: string,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const settings = db.getSettings();
    const prefix = sanitizeCommandPrefix(settings.commandPrefix);
    const parts = args.trim().split(/\s+/);
    const targetRaw = (parts[0] || '').replace(/^@/, '').toLowerCase();
    const amount = Math.round(Number(parts[1] || 50));

    if (!targetRaw || targetRaw === viewer.username.toLowerCase() || !Number.isFinite(amount) || amount < 10) {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `Usage: ${prefix}duel @username <amount> (min 10 ${settings.currencyName})`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }

    if (viewer.points < amount) {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `${viewer.displayName}, you need ${amount} ${settings.currencyName} to start that duel (you have ${viewer.points}).`,
        expression: 'sarcastic',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }

    this.pendingDuels.set(targetRaw, {
      challengerId: viewer.userId,
      challengerUsername: viewer.username.toLowerCase(),
      challengerName: viewer.displayName,
      targetUsername: targetRaw,
      platform: viewer.platform,
      amount,
      expiresAt: Date.now() + 60_000,
    });

    await this.deliverBotMessage({
      platform: viewer.platform,
      channel,
      text: `DUEL CHALLENGE! ${viewer.displayName} challenged @${targetRaw} for ${amount} ${settings.currencyName}! Type ${prefix}accept within 60s.`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
  }

  private async handleDuelAccept(
    viewer: ViewerProfile,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const key = viewer.username.toLowerCase();
    const duel = this.pendingDuels.get(key);
    if (!duel || Date.now() > duel.expiresAt) {
      this.pendingDuels.delete(key);
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `No active duel challenge waiting for ${viewer.displayName}.`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }

    const settings = db.getSettings();
    if (viewer.points < duel.amount) {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `${viewer.displayName}, you need ${duel.amount} ${settings.currencyName} to accept the duel.`,
        expression: 'sarcastic',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }

    this.pendingDuels.delete(key);
    const challengerWins = Math.random() < 0.5;
    if (challengerWins) {
      db.adjustViewerPoints(duel.platform, duel.challengerId, duel.amount);
      db.adjustViewerPoints(viewer.platform, viewer.userId, -duel.amount);
    } else {
      db.adjustViewerPoints(duel.platform, duel.challengerId, -duel.amount);
      db.adjustViewerPoints(viewer.platform, viewer.userId, duel.amount);
    }
    this.playSfx('rimshot');

    const winnerName = challengerWins ? duel.challengerName : viewer.displayName;
    const loserName = challengerWins ? viewer.displayName : duel.challengerName;
    await this.deliverBotMessage({
      platform: viewer.platform,
      channel,
      text: `DUEL RESULT: ${winnerName} defeated ${loserName} and claimed ${duel.amount} ${settings.currencyName}!`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
  }

  // -------------------------------------------------------------------------
  // v0.6.0 Community Modules: Counters, Goals, Predictions, Giveaways, Heists,
  // Shoutouts, Shield Mode & Visual Automations
  // -------------------------------------------------------------------------

  incrementCounter(name: string, delta = 1): StreamCounter {
    const updated = db.incrementCounter(name, delta);
    this.emit({ type: 'counters:updated', counters: db.listCounters() });
    return updated;
  }

  advanceGoal(goalType: 'followers' | 'subscribers' | 'bits' | 'points' | 'custom', delta = 1): void {
    const { goals, newlyCompleted } = db.incrementStreamGoalsByType(goalType, delta);
    this.emit({ type: 'goals:updated', goals });
    for (const completed of newlyCompleted) {
      this.playSfx('victory');
      this.pushOverlayNotification({
        kind: 'event',
        title: `Goal Reached · ${completed.title}!`,
        detail: `${completed.currentValue} / ${completed.targetValue} achieved — thank you chat!`,
      });
    }
  }

  async setShieldMode(
    active: boolean,
    channel: string,
    _replyFn?: (text: string) => Promise<void>,
  ): Promise<{ appliedToTwitch: boolean; note: string }> {
    const updated = db.updateSettings({ shieldModeActive: active });
    this.emit({ type: 'settings:updated', settings: updated });
    this.pushOverlayNotification({
      kind: 'event',
      title: active ? 'Anti-Raid Shield Active' : 'Anti-Raid Shield Off',
      detail: active
        ? `Link, caps & spam protection locked on for ${channel}.`
        : 'Normal chat rules restored.',
    });
    if (this.shieldModeHandler) {
      return this.shieldModeHandler(active);
    }
    return { appliedToTwitch: false, note: 'Local AutoMod shield updated.' };
  }

  async triggerShoutout(
    username: string,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
    raidViewers?: number,
  ): Promise<ShoutoutCard> {
    const clean = username.trim().replace(/^@/, '');
    const info = this.shoutoutLookupHandler
      ? await this.shoutoutLookupHandler(clean)
      : {
          username: clean.toLowerCase(),
          displayName: clean,
          gameName: 'Streaming Live',
          channelUrl: `https://twitch.tv/${clean.toLowerCase()}`,
          clipUrl: null,
        };
    const card: ShoutoutCard = {
      id: crypto.randomUUID(),
      ...info,
      viewerCount: raidViewers,
      createdAt: new Date().toISOString(),
    };
    this.emit({ type: 'shoutout:show', shoutout: card });
    this.playSfx('chime');
    const settings = db.getSettings();
    const text = `SHOUTOUT to ${card.displayName}! Go drop them a follow at ${card.channelUrl} — last seen playing ${card.gameName}!`;
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    this.pushOverlayNotification({
      kind: 'event',
      title: `Shoutout · ${card.displayName}`,
      detail: `${card.gameName} · ${card.channelUrl}`,
    });
    return card;
  }

  async startPrediction(
    question: string,
    option1: string,
    option2: string,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActivePrediction> {
    const prediction: ActivePrediction = {
      id: crypto.randomUUID(),
      question: question.trim().slice(0, 140),
      options: [
        { id: 1, label: option1.trim().slice(0, 60), totalPoints: 0, bettors: 0 },
        { id: 2, label: option2.trim().slice(0, 60), totalPoints: 0, bettors: 0 },
      ],
      bets: [],
      status: 'open',
      winnerOptionId: null,
      startedAt: new Date().toISOString(),
    };
    this.activePrediction = prediction;
    this.emit({ type: 'prediction:updated', prediction });
    this.playSfx('chime');
    const settings = db.getSettings();
    const prefix = sanitizeCommandPrefix(settings.commandPrefix);
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `PREDICTION OPEN: ${prediction.question} — [1] ${prediction.options[0].label} vs [2] ${prediction.options[1].label}. Bet with ${prefix}bet <1|2> <amount>!`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    return prediction;
  }

  async placePredictionBet(
    viewer: ViewerProfile,
    optionId: number,
    amount: number,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const settings = db.getSettings();
    const prefix = sanitizeCommandPrefix(settings.commandPrefix);
    if (!this.activePrediction || this.activePrediction.status !== 'open') {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `No open prediction accepting bets right now, ${viewer.displayName}.`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }
    if ((optionId !== 1 && optionId !== 2) || !Number.isFinite(amount) || amount < 10) {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `Usage: ${prefix}bet <1|2> <amount> (min 10 ${settings.currencyName})`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }
    if (viewer.points < amount) {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `${viewer.displayName}, you only have ${viewer.points} ${settings.currencyName}.`,
        expression: 'sarcastic',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }
    const existing = this.activePrediction.bets.find(
      (b) => b.userId === viewer.userId && b.platform === viewer.platform,
    );
    if (existing) {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `${viewer.displayName}, you already placed a bet on Option ${existing.optionId}.`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }
    db.adjustViewerPoints(viewer.platform, viewer.userId, -amount);
    this.activePrediction.bets.push({
      userId: viewer.userId,
      displayName: viewer.displayName,
      platform: viewer.platform,
      optionId,
      amount,
    });
    const opt = this.activePrediction.options.find((o) => o.id === optionId)!;
    opt.totalPoints += amount;
    opt.bettors += 1;
    this.activePrediction = {
      ...this.activePrediction,
      options: this.activePrediction.options.map((o) => ({ ...o })),
      bets: [...this.activePrediction.bets],
    };
    this.emit({ type: 'prediction:updated', prediction: this.activePrediction });
    await this.deliverBotMessage({
      platform: viewer.platform,
      channel,
      text: `${viewer.displayName} bet ${amount} ${settings.currencyName} on [${optionId}] ${opt.label}!`,
      expression: 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
  }

  lockPrediction(): ActivePrediction | null {
    if (!this.activePrediction || this.activePrediction.status !== 'open') return this.activePrediction;
    this.activePrediction = { ...this.activePrediction, status: 'locked' };
    this.emit({ type: 'prediction:updated', prediction: this.activePrediction });
    return this.activePrediction;
  }

  async resolvePrediction(
    winnerOptionId: number,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActivePrediction | null> {
    if (!this.activePrediction) return null;
    const pred = this.activePrediction;
    const winOpt = pred.options.find((o) => o.id === winnerOptionId);
    if (!winOpt) throw new Error('Invalid prediction option ID.');

    const totalPool = pred.options.reduce((sum, o) => sum + o.totalPoints, 0);
    const winningPool = winOpt.totalPoints;
    const winners = pred.bets.filter((b) => b.optionId === winnerOptionId);
    for (const bet of winners) {
      const payout = winningPool > 0 ? Math.round((bet.amount / winningPool) * totalPool) : bet.amount;
      db.adjustViewerPoints(bet.platform, bet.userId, payout);
    }

    this.activePrediction = { ...pred, status: 'resolved', winnerOptionId };
    this.emit({ type: 'prediction:updated', prediction: this.activePrediction });
    this.playSfx('victory');

    const settings = db.getSettings();
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `PREDICTION RESOLVED! Winner: [${winnerOptionId}] ${winOpt.label}! ${winners.length} winner(s) split ${totalPool} ${settings.currencyName}!`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });

    const resolvedId = pred.id;
    const t = setTimeout(() => {
      if (this.activePrediction?.id === resolvedId) {
        this.activePrediction = null;
        this.emit({ type: 'prediction:updated', prediction: null });
      }
    }, 12_000);
    t.unref();
    return this.activePrediction;
  }

  async cancelPrediction(channel: string, replyFn?: (text: string) => Promise<void>): Promise<void> {
    if (!this.activePrediction) return;
    for (const bet of this.activePrediction.bets) {
      db.adjustViewerPoints(bet.platform, bet.userId, bet.amount);
    }
    this.activePrediction = null;
    this.emit({ type: 'prediction:updated', prediction: null });
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: 'Prediction cancelled — all points have been refunded!',
      expression: 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
  }

  async startGiveaway(
    title: string,
    keyword = '!enter',
    subLuckMultiplier = 2,
    channel = 'studio-live',
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActiveGiveaway> {
    const giveaway: ActiveGiveaway = {
      id: crypto.randomUUID(),
      title: title.trim().slice(0, 80) || 'Community Giveaway',
      keyword: keyword.trim().slice(0, 32) || '!enter',
      subLuckMultiplier: Math.max(1, Math.min(5, Math.round(subLuckMultiplier || 2))),
      entries: [],
      winner: null,
      active: true,
      startedAt: new Date().toISOString(),
    };
    this.activeGiveaway = giveaway;
    this.emit({ type: 'giveaway:updated', giveaway });
    this.playSfx('chime');
    const settings = db.getSettings();
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `GIVEAWAY STARTED: "${giveaway.title}"! Type ${giveaway.keyword} in chat to enter (Subs/VIPs get ${giveaway.subLuckMultiplier}x luck)!`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
      ttsCategory: 'games',
    });
    return giveaway;
  }

  enterGiveaway(viewer: ViewerProfile): boolean {
    if (!this.activeGiveaway || !this.activeGiveaway.active) return false;
    if (
      this.activeGiveaway.entries.some(
        (e) => e.userId === viewer.userId && e.platform === viewer.platform,
      )
    ) {
      return false;
    }
    const weight =
      viewer.role === 'subscriber' || viewer.role === 'vip'
        ? this.activeGiveaway.subLuckMultiplier
        : 1;
    this.activeGiveaway = {
      ...this.activeGiveaway,
      entries: [
        ...this.activeGiveaway.entries,
        { userId: viewer.userId, displayName: viewer.displayName, platform: viewer.platform, weight },
      ],
    };
    this.emit({ type: 'giveaway:updated', giveaway: this.activeGiveaway });
    return true;
  }

  async drawGiveawayWinner(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<ActiveGiveaway | null> {
    if (!this.activeGiveaway || this.activeGiveaway.entries.length === 0) {
      throw new Error('No giveaway entries to draw from yet.');
    }
    const totalWeight = this.activeGiveaway.entries.reduce((sum, e) => sum + e.weight, 0);
    let roll = Math.random() * totalWeight;
    let chosen = this.activeGiveaway.entries[0];
    for (const entry of this.activeGiveaway.entries) {
      roll -= entry.weight;
      if (roll <= 0) {
        chosen = entry;
        break;
      }
    }
    this.activeGiveaway = {
      ...this.activeGiveaway,
      winner: { userId: chosen.userId, displayName: chosen.displayName, platform: chosen.platform },
    };
    this.emit({ type: 'giveaway:updated', giveaway: this.activeGiveaway });
    this.playSfx('victory');
    const settings = db.getSettings();
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: `GIVEAWAY WINNER: Congratulations ${chosen.displayName} — you won "${this.activeGiveaway.title}"!`,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
    });
    this.pushOverlayNotification({
      kind: 'reward',
      title: `Giveaway Winner!`,
      detail: `${chosen.displayName} won "${this.activeGiveaway.title}"`,
    });
    return this.activeGiveaway;
  }

  endGiveaway(): void {
    this.activeGiveaway = null;
    this.emit({ type: 'giveaway:updated', giveaway: null });
  }

  async joinOrStartHeist(
    viewer: ViewerProfile,
    wager: number,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const settings = db.getSettings();
    const prefix = sanitizeCommandPrefix(settings.commandPrefix);
    if (viewer.points < wager) {
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `${viewer.displayName}, you need ${wager} ${settings.currencyName} to join the heist.`,
        expression: 'sarcastic',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      return;
    }

    if (!this.activeHeist || this.activeHeist.status !== 'recruiting') {
      const targets = ['Neon Vault', 'Cyber Casino', 'Mega Server Bank', 'Loot Express'];
      const targetName = targets[Math.floor(Math.random() * targets.length)];
      db.adjustViewerPoints(viewer.platform, viewer.userId, -wager);
      this.activeHeist = {
        id: crypto.randomUUID(),
        targetName,
        participants: [
          { userId: viewer.userId, displayName: viewer.displayName, platform: viewer.platform, wager },
        ],
        endsAt: new Date(Date.now() + 20_000).toISOString(),
        status: 'recruiting',
        summary: null,
      };
      this.emit({ type: 'heist:updated', heist: this.activeHeist });
      this.playSfx('drumroll');
      await this.deliverBotMessage({
        platform: viewer.platform,
        channel,
        text: `HEIST CREW FORMING! ${viewer.displayName} is raiding the ${targetName} (${wager} ${settings.currencyName}). Type ${prefix}heist <amount> within 20s to join!`,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
      if (this.heistTimer) clearTimeout(this.heistTimer);
      this.heistTimer = setTimeout(() => {
        void this.resolveHeist(channel, replyFn);
      }, 20_000);
      this.heistTimer.unref();
      return;
    }

    if (
      this.activeHeist.participants.some(
        (p) => p.userId === viewer.userId && p.platform === viewer.platform,
      )
    ) {
      return;
    }
    db.adjustViewerPoints(viewer.platform, viewer.userId, -wager);
    this.activeHeist = {
      ...this.activeHeist,
      participants: [
        ...this.activeHeist.participants,
        { userId: viewer.userId, displayName: viewer.displayName, platform: viewer.platform, wager },
      ],
    };
    this.emit({ type: 'heist:updated', heist: this.activeHeist });
    await this.deliverBotMessage({
      platform: viewer.platform,
      channel,
      text: `${viewer.displayName} joined the ${this.activeHeist.targetName} crew! (${this.activeHeist.participants.length} raiders)`,
      expression: 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
  }

  async resolveHeist(channel: string, replyFn?: (text: string) => Promise<void>): Promise<void> {
    if (!this.activeHeist || this.activeHeist.status !== 'recruiting') return;
    const heist = this.activeHeist;
    const settings = db.getSettings();
    const successRate = Math.min(0.75, 0.45 + heist.participants.length * 0.06);
    const survivors: string[] = [];
    for (const p of heist.participants) {
      if (Math.random() < successRate) {
        const reward = Math.round(p.wager * 2);
        db.adjustViewerPoints(p.platform, p.userId, reward);
        survivors.push(`${p.displayName} (+${reward})`);
      }
    }
    const summary =
      survivors.length > 0
        ? `HEIST COMPLETE on ${heist.targetName}! Escaped with loot: ${survivors.join(', ')} ${settings.currencyName}!`
        : `HEIST BUSTED! Security caught the whole squad at ${heist.targetName}!`;

    this.activeHeist = { ...heist, status: 'resolved', summary };
    this.emit({ type: 'heist:updated', heist: this.activeHeist });
    this.playSfx(survivors.length > 0 ? 'victory' : 'buzzer');
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: summary,
      expression: survivors.length > 0 ? 'hyped' : 'sarcastic',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
    const clearT = setTimeout(() => {
      if (this.activeHeist?.id === heist.id) {
        this.activeHeist = null;
        this.emit({ type: 'heist:updated', heist: null });
      }
    }, 10_000);
    clearT.unref();
  }

  async cancelHeist(
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<{ refundedCount: number; refundedTotal: number } | null> {
    if (!this.activeHeist) return null;
    const heist = this.activeHeist;
    if (this.heistTimer) {
      clearTimeout(this.heistTimer);
      this.heistTimer = null;
    }
    let refundedCount = 0;
    let refundedTotal = 0;
    if (heist.status === 'recruiting') {
      for (const p of heist.participants) {
        db.adjustViewerPoints(p.platform, p.userId, p.wager);
        refundedCount += 1;
        refundedTotal += p.wager;
      }
    }
    this.activeHeist = null;
    this.emit({ type: 'heist:updated', heist: null });

    const settings = db.getSettings();
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text:
        refundedCount > 0
          ? `Heist on ${heist.targetName} cancelled — refunded ${refundedTotal} ${settings.currencyName} across ${refundedCount} raider(s).`
          : `Heist on ${heist.targetName} ended.`,
      expression: 'speaking',
      tokens: 0,
      latencyMs: 0,
      replyFn,
    });
    return { refundedCount, refundedTotal };
  }

  async evaluateAutomationRules(
    triggerType: AutomationTriggerType,
    payloadValue: string,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const rules = db.listAutomationRules().filter((r) => r.enabled && r.triggerType === triggerType);
    if (rules.length === 0) return;
    const now = Date.now();
    const lowerPayload = payloadValue.toLowerCase();

    for (const rule of rules) {
      const targetVal = rule.triggerValue.trim().toLowerCase();
      if (targetVal) {
        if (triggerType === 'obs_scene') {
          if (lowerPayload !== targetVal) continue;
        } else if (!lowerPayload.includes(targetVal)) {
          continue;
        }
      }
      const last = this.automationLastFired.get(rule.id) ?? 0;
      if (now - last < rule.cooldownSec * 1000) continue;
      this.automationLastFired.set(rule.id, now);
      db.markAutomationFired(rule.id);
      await this.fireAutomationRule(rule, channel, replyFn);
    }
  }

  async fireAutomationRule(
    rule: AutomationRule,
    channel: string,
    replyFn?: (text: string) => Promise<void>,
  ): Promise<void> {
    const target = rule.actionTarget.trim();
    if (rule.actionType === 'play_sfx' && target) {
      this.playSfx(target);
    } else if (rule.actionType === 'switch_layout' && target && this.layoutSwitchHandler) {
      this.layoutSwitchHandler(target);
    } else if (rule.actionType === 'obs_scene' && target && this.obsSceneHandler) {
      await this.obsSceneHandler(target).catch(() => {});
    } else if (rule.actionType === 'obs_source_toggle' && target && this.obsSourceToggleHandler) {
      const [sourceName, secRaw] = target.split(':');
      const sec = Number.parseFloat(secRaw || '5') || 5;
      await this.obsSourceToggleHandler(sourceName.trim(), sec).catch(() => {});
    } else if (rule.actionType === 'counter_increment' && target) {
      this.incrementCounter(target, 1);
    } else if (rule.actionType === 'create_clip') {
      await this.triggerClip({
        requestedBy: rule.name,
        source: 'obs',
        channel,
        role: 'broadcaster',
        replyFn,
      }).catch(() => {});
    } else if (rule.actionType === 'chat_message' && target) {
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: target,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn,
      });
    }
  }

  pushOverlayNotification(params: Omit<OverlayNotification, 'id' | 'createdAt'>): OverlayNotification {
    const notification: OverlayNotification = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...params,
    };
    this.emit({ type: 'overlay:event', notification });
    return notification;
  }

  async deliverBotMessage(params: {
    platform: PlatformId;
    channel: string;
    text: string;
    expression: AvatarExpression;
    tokens: number;
    latencyMs: number;
    replyFn?: (text: string) => Promise<void>;
    speakWithTts?: boolean;
    ttsCategory?: TtsCategory;
    forceSpeak?: boolean;
  }): Promise<ChatLogEntry> {
    const settings = db.getSettings();
    const safeText = this.sanitizeOutgoing(params.text, true);
    if (!safeText) {
      this.setAvatarState('idle');
      return db.addChatLog({
        platform: params.platform,
        channel: params.channel,
        author: settings.botName,
        role: 'co-host',
        text: '[blocked by safety filter]',
        isBot: true,
        expression: 'idle',
        tokens: 0,
        latencyMs: 0,
      });
    }

    const entry = db.addChatLog({
      platform: params.platform,
      channel: params.channel,
      author: settings.botName,
      role: 'co-host',
      text: safeText,
      isBot: true,
      expression: params.expression,
      tokens: params.tokens,
      latencyMs: params.latencyMs,
    });

    this.emit({ type: 'chat:message', entry });
    this.setAvatarState(params.expression, safeText);

    if (settings.syncCooldownToOverlay) {
      const holdMs = Math.max(3, settings.overlayDurationSec) * 1000;
      this.overlayBusyUntilMs = Math.max(this.overlayBusyUntilMs, Date.now() + holdMs);
      this.emit({ type: 'pacing:updated', pacing: this.getPacingStatus() });
    }

    if (params.replyFn) {
      try {
        await params.replyFn(safeText);
      } catch (err) {
        console.error('[Orchestrator] Failed to send platform reply:', err);
      }
    }

    // Optional multistream unified reply broadcast to secondary connected platforms
    if (settings.multistreamBroadcastReplies) {
      for (const [plat, sender] of Object.entries(this.platformSenders) as Array<
        [PlatformId, ((text: string) => Promise<void>) | undefined]
      >) {
        if (!sender || plat === params.platform) continue;
        void sender(safeText).catch(() => {});
      }
    }

    const category: TtsCategory = params.ttsCategory || 'community';
    const ttsDecision = evaluateTtsDecision({
      settings,
      category,
      requestedSpeak: Boolean(params.speakWithTts),
      nowMs: Date.now(),
      lastTtsSpokenAtMs: this.lastTtsSpokenAtMs,
      forceSpeak: params.forceSpeak,
    });

    if (ttsDecision.speak) {
      this.lastTtsSpokenAtMs = Date.now();
      const ttsMeta = {
        audience: ttsDecision.audience,
        category,
        privateStreamerOnly: ttsDecision.privateStreamerOnly,
      };

      if (process.env['GEMINI_API_KEY']) {
        try {
          const audio = await generateSpeechAudio({
            text: safeText,
            voice: settings.ttsVoice,
            style: settings.ttsStyle,
          });
          if (audio) {
            this.emit({
              type: 'tts:audio',
              audioBase64: audio.audioBase64,
              mimeType: audio.mimeType,
              text: safeText,
              expression: params.expression,
              ...ttsMeta,
            });
          } else {
            this.emit({
              type: 'tts:speak',
              text: safeText,
              expression: params.expression,
              ...ttsMeta,
            });
          }
        } catch (err) {
          console.warn('[TTS] Gemini speech generation failed, using browser voice fallback:', err);
          this.emit({
            type: 'tts:speak',
            text: safeText,
            expression: params.expression,
            ...ttsMeta,
          });
        }
      } else {
        this.emit({
          type: 'tts:speak',
          text: safeText,
          expression: params.expression,
          ...ttsMeta,
        });
      }
    }

    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.currentExpression === params.expression) {
        this.setAvatarState('idle');
      }
    }, Math.min(20000, Math.max(6000, safeText.length * 65)));
    this.idleTimer.unref();

    return entry;
  }
}

export const orchestrator = new BruiserOrchestrator();
