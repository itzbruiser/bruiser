import type {
  AiProviderId,
  AudioOutputTarget,
  AvatarExpression,
  BruiserSettings,
  OverlayAccentColor,
  OverlayAvatarPosition,
  OverlayFontSize,
  PersonalityPreset,
  TtsCategory,
  TtsReadCategories,
  TtsReadMode,
  TtsVoiceName,
} from '../../src/types/bruiser.ts';

export const GEMINI_MODELS = new Set([
  'gemma-4-26b-a4b-it',
  'gemini-4-hydrogen',
  'gemini-helium',
  'gemini-3.5-flash-lite',
]);

export const OPENAI_MODELS = new Set(['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o']);

export interface ModelRateProfile {
  minSpacingSec: number;
  recommendedPerMin: number;
  recommendedPerHour: number;
  note: string;
}

export const MODEL_RATE_PROFILES: Record<string, ModelRateProfile> = {
  'gemma-4-26b-a4b-it': {
    minSpacingSec: 12,
    recommendedPerMin: 3,
    recommendedPerHour: 60,
    note: 'Gemma 4 26B: Great free-tier co-host pace (max ~3/min keeps quota safe all stream).',
  },
  'gemini-4-hydrogen': {
    minSpacingSec: 15,
    recommendedPerMin: 2,
    recommendedPerHour: 45,
    note: 'Gemini 4 Hydrogen: Richer reasoning with tighter RPM — paced at 15s+ to prevent 429 limits.',
  },
  'gemini-helium': {
    minSpacingSec: 8,
    recommendedPerMin: 4,
    recommendedPerHour: 90,
    note: 'Gemini Helium: Ultra-fast low-latency chat replies with generous throughput.',
  },
  'gemini-3.5-flash-lite': {
    minSpacingSec: 6,
    recommendedPerMin: 5,
    recommendedPerHour: 120,
    note: 'Gemini 3.5 Flash Lite: Highest-volume tier for busy chats while staying respectful.',
  },
  ollama: {
    minSpacingSec: 8,
    recommendedPerMin: 5,
    recommendedPerHour: 120,
    note: 'Local Ollama: Unlimited local quota — paced by overlay duration & anti-takeover caps.',
  },
  openai: {
    minSpacingSec: 10,
    recommendedPerMin: 4,
    recommendedPerHour: 80,
    note: 'OpenAI Cloud: Balanced pacing to control API spend and avoid dominating chat.',
  },
};

export const PERSONALITY_DESCRIPTIONS: Record<PersonalityPreset, string> = {
  funny:
    'Playful, sharp comedic timing, witty observational jokes, light banter without trying too hard.',
  sarcastic:
    'Dry, deadpan wit, affectionate eye-rolls at chat chaos, clever comebacks without ever being mean or cruel.',
  friendly:
    'Warm, welcoming, hype-building co-host who remembers regulars and makes every chatter feel part of the squad.',
  chaotic:
    'High-energy, unpredictable comedic tangents, dramatic reactions to normal gameplay, rapid-fire banter.',
  intelligent:
    'Sharp strategic analyst who drops clever lore, trivia insights, and articulate, surprisingly funny commentary.',
  competitive:
    'Sweaty clutch shot-caller energy who tracks scoreboard plays, playfully critiques bad strats, and celebrates dubs.',
  savage:
    'Bold, punchy roasts and unapologetic teasing strictly within Twitch Community Guidelines — sharp, never hateful.',
  custom: '',
};

const DEFAULT_CUSTOM_PERSONALITY =
  'Quick-witted gaming co-host with dry humor, hype energy during clutch moments, and zero robotic phrasing.';

const PERSONALITY_DEFAULT_EXPRESSION: Record<PersonalityPreset, AvatarExpression> = {
  funny: 'speaking',
  sarcastic: 'sarcastic',
  friendly: 'speaking',
  chaotic: 'hyped',
  intelligent: 'speaking',
  competitive: 'hyped',
  savage: 'sarcastic',
  custom: 'speaking',
};

const PERSONALITY_LABELS: Record<PersonalityPreset, string> = {
  funny: 'Funny',
  sarcastic: 'Sarcastic',
  friendly: 'Friendly',
  chaotic: 'Chaotic',
  intelligent: 'Intelligent',
  competitive: 'Competitive',
  savage: 'Savage',
  custom: 'Custom',
};

export function getPersonalityGuidance(
  preset: PersonalityPreset,
  customPrompt?: string,
): { label: string; description: string; guidance: string; defaultExpression: AvatarExpression } {
  if (preset === 'custom') {
    const cleaned = (customPrompt || '').trim();
    const guidance = cleaned || DEFAULT_CUSTOM_PERSONALITY;
    return {
      label: PERSONALITY_LABELS.custom,
      description: guidance,
      guidance,
      defaultExpression: 'speaking',
    };
  }
  const safePreset: PersonalityPreset = PERSONALITY_DESCRIPTIONS[preset] ? preset : 'funny';
  const desc = PERSONALITY_DESCRIPTIONS[safePreset];
  return {
    label: PERSONALITY_LABELS[safePreset],
    description: desc,
    guidance: desc,
    defaultExpression: PERSONALITY_DEFAULT_EXPRESSION[safePreset] || 'speaking',
  };
}

export function getModelRateProfile(
  settings: Pick<BruiserSettings, 'aiProvider' | 'model'>,
): ModelRateProfile {
  const provider: AiProviderId = settings.aiProvider || 'gemini';
  if (provider === 'ollama') return MODEL_RATE_PROFILES.ollama;
  if (provider === 'openai') return MODEL_RATE_PROFILES.openai;
  return MODEL_RATE_PROFILES[settings.model] || MODEL_RATE_PROFILES['gemma-4-26b-a4b-it'];
}

export function computeEffectiveGlobalCooldownSec(
  settings: Pick<
    BruiserSettings,
    'aiProvider' | 'model' | 'globalCooldownSec' | 'overlayDurationSec' | 'syncCooldownToOverlay'
  >,
): {
  effectiveGlobalCooldownSec: number;
  overlayFloorSec: number;
  modelMinSpacingSec: number;
} {
  const profile = getModelRateProfile(settings);
  const base = Math.max(0, Number(settings.globalCooldownSec) || 0);
  const overlayFloorSec =
    settings.syncCooldownToOverlay !== false
      ? Math.max(5, Math.ceil(Number(settings.overlayDurationSec) || 19.5))
      : 0;
  const effectiveGlobalCooldownSec = Math.max(base, overlayFloorSec, profile.minSpacingSec);
  return {
    effectiveGlobalCooldownSec,
    overlayFloorSec,
    modelMinSpacingSec: profile.minSpacingSec,
  };
}

export interface AiPacingEvaluation {
  allowed: boolean;
  reason?:
    | 'quota_backoff'
    | 'global_cooldown'
    | 'overlay_busy'
    | 'rate_limit_minute'
    | 'rate_limit_hour'
    | 'spontaneous_viewer_gap';
  retryAfterSec?: number;
}

export function evaluateAiPacingBudget(params: {
  settings: Pick<
    BruiserSettings,
    | 'aiProvider'
    | 'model'
    | 'globalCooldownSec'
    | 'overlayDurationSec'
    | 'syncCooldownToOverlay'
    | 'maxRepliesPerMinute'
    | 'maxRepliesPerHour'
    | 'minViewerMessagesBetweenSpontaneous'
  >;
  nowMs: number;
  lastGlobalReplyAtMs: number;
  overlayBusyUntilMs: number;
  quotaBackoffUntilMs: number;
  recentAiReplyTimestampsMs: number[];
  viewerMessagesSinceLastReply: number;
  directTrigger: boolean;
  isBroadcaster: boolean;
}): AiPacingEvaluation {
  const { nowMs, settings } = params;

  // 1. Always respect active 429 / quota backoff window
  if (params.quotaBackoffUntilMs > nowMs) {
    return {
      allowed: false,
      reason: 'quota_backoff',
      retryAfterSec: Math.ceil((params.quotaBackoffUntilMs - nowMs) / 1000),
    };
  }

  // 2. Rolling per-minute & per-hour anti-takeover / Gemini quota budgets
  const oneMinAgo = nowMs - 60_000;
  const oneHourAgo = nowMs - 3_600_000;
  const repliesLastMinute = params.recentAiReplyTimestampsMs.filter((t) => t > oneMinAgo).length;
  const repliesLastHour = params.recentAiReplyTimestampsMs.filter((t) => t > oneHourAgo).length;

  const maxPerMin = Math.max(1, Number(settings.maxRepliesPerMinute) || 3);
  const maxPerHour = Math.max(5, Number(settings.maxRepliesPerHour) || 60);

  if (repliesLastMinute >= maxPerMin) {
    return { allowed: false, reason: 'rate_limit_minute', retryAfterSec: 15 };
  }
  if (repliesLastHour >= maxPerHour) {
    return { allowed: false, reason: 'rate_limit_hour', retryAfterSec: 60 };
  }

  // 3. Minimum spacing taking into account Global Cooldown + Overlay Duration + Gemini Model Profile
  const { effectiveGlobalCooldownSec, modelMinSpacingSec } =
    computeEffectiveGlobalCooldownSec(settings);
  // Broadcaster direct mentions/commands still obey model minimum spacing so they never trip 429s,
  // while general chat & viewers obey the full overlay-synced cooldown.
  const requiredGapSec =
    params.isBroadcaster && params.directTrigger
      ? Math.max(settings.globalCooldownSec, modelMinSpacingSec)
      : effectiveGlobalCooldownSec;

  const elapsedMs = nowMs - params.lastGlobalReplyAtMs;
  if (params.lastGlobalReplyAtMs > 0 && elapsedMs < requiredGapSec * 1000) {
    return {
      allowed: false,
      reason: 'global_cooldown',
      retryAfterSec: Math.ceil((requiredGapSec * 1000 - elapsedMs) / 1000),
    };
  }

  // 4. Respect active on-screen overlay caption duration so messages are never trampled
  if (
    settings.syncCooldownToOverlay !== false &&
    !(params.isBroadcaster && params.directTrigger) &&
    params.overlayBusyUntilMs > nowMs
  ) {
    return {
      allowed: false,
      reason: 'overlay_busy',
      retryAfterSec: Math.ceil((params.overlayBusyUntilMs - nowMs) / 1000),
    };
  }

  // 5. Anti-takeover gap: require N viewer messages before jumping in spontaneously again
  const minGap = Math.max(0, Number(settings.minViewerMessagesBetweenSpontaneous) || 0);
  if (
    !params.directTrigger &&
    params.lastGlobalReplyAtMs > 0 &&
    params.viewerMessagesSinceLastReply < minGap
  ) {
    return { allowed: false, reason: 'spontaneous_viewer_gap' };
  }

  return { allowed: true };
}

export interface BrowserVoiceProfile {
  rate: number;
  pitch: number;
  preferredVoiceHints: string[];
}

export function getBrowserVoiceParams(
  voice: TtsVoiceName | string,
  style = '',
): BrowserVoiceProfile {
  const baseByVoice: Record<TtsVoiceName, BrowserVoiceProfile> = {
    Fenrir: {
      rate: 1.04,
      pitch: 0.82,
      preferredVoiceHints: ['david', 'guy', 'christopher', 'alex', 'male'],
    },
    Puck: {
      rate: 1.14,
      pitch: 1.16,
      preferredVoiceHints: ['aria', 'jenny', 'samantha', 'google us english'],
    },
    Kore: {
      rate: 1.02,
      pitch: 1.04,
      preferredVoiceHints: ['zira', 'samantha', 'victoria', 'female', 'google us english'],
    },
    Charon: {
      rate: 0.94,
      pitch: 0.74,
      preferredVoiceHints: ['mark', 'george', 'daniel', 'roger', 'male'],
    },
    Zephyr: {
      rate: 0.98,
      pitch: 0.96,
      preferredVoiceHints: ['aria', 'karen', 'moira', 'google uk english'],
    },
  };

  const base =
    baseByVoice[voice as TtsVoiceName] ?? baseByVoice.Fenrir;
  let rate = base.rate;
  let pitch = base.pitch;

  const lowerStyle = style.toLowerCase();
  if (/\b(fast|hype|energetic|chaotic|excited)\b/.test(lowerStyle)) {
    rate = Math.min(1.28, rate + 0.05);
  } else if (/\b(slow|calm|chill|relaxed|deadpan|dry)\b/.test(lowerStyle)) {
    rate = Math.max(0.82, rate - 0.05);
  }
  if (/\b(deep|baritone|gravely|low)\b/.test(lowerStyle)) {
    pitch = Math.max(0.65, pitch - 0.08);
  } else if (/\b(bright|upbeat|high|cheerful)\b/.test(lowerStyle)) {
    pitch = Math.min(1.3, pitch + 0.06);
  }

  return {
    rate: Math.round(rate * 100) / 100,
    pitch: Math.round(pitch * 100) / 100,
    preferredVoiceHints: base.preferredVoiceHints,
  };
}

export type VoiceTranscriptIntent =
  | { kind: 'clip'; raw: string }
  | { kind: 'counter'; counterName: string; delta: number; raw: string }
  | { kind: 'vision'; prompt: string; raw: string }
  | { kind: 'ask'; prompt: string; raw: string }
  | { kind: 'dictate'; text: string };

export function detectVoiceIntent(
  transcript: string,
  botName = 'Bruiser',
  customWakeWord = '',
): VoiceTranscriptIntent {
  const cleaned = transcript.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { kind: 'dictate', text: '' };
  }

  const escapedBot = (botName || 'Bruiser').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedCustomWake = customWakeWord.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wakePrefix = escapedCustomWake
    ? `(?:${escapedCustomWake}|(?:hey\\s+|yo\\s+|ok\\s+)?${escapedBot})`
    : `(?:(?:hey\\s+|yo\\s+|ok\\s+)?${escapedBot})`;

  const clipRegex = new RegExp(
    `(?:^${wakePrefix}[,\\s]+)?\\b(?:clip\\s+(?:that|it|this)|make\\s+a\\s+clip|create\\s+a\\s+clip|take\\s+a\\s+clip|grab\\s+a\\s+clip)\\b`,
    'i',
  );
  if (clipRegex.test(cleaned)) {
    return { kind: 'clip', raw: cleaned };
  }

  const deathRegex = new RegExp(
    `(?:^${wakePrefix}[,\\s]+)?\\b(?:add\\s+(?:a\\s+|one\\s+)?death|plus\\s+one\\s+death|count\\s+(?:a\\s+|that\\s+)?death|increment\\s+deaths?)\\b`,
    'i',
  );
  if (deathRegex.test(cleaned)) {
    return { kind: 'counter', counterName: 'deaths', delta: 1, raw: cleaned };
  }

  const winRegex = new RegExp(
    `(?:^${wakePrefix}[,\\s]+)?\\b(?:add\\s+(?:a\\s+|one\\s+)?win|plus\\s+one\\s+win|count\\s+(?:a\\s+|that\\s+)?win|increment\\s+wins?)\\b`,
    'i',
  );
  if (winRegex.test(cleaned)) {
    return { kind: 'counter', counterName: 'wins', delta: 1, raw: cleaned };
  }

  const visionRegex = new RegExp(
    `^${wakePrefix}[,:\\s]+(.*\\b(?:look\\s+at|check\\s+(?:my|the)\\s+screen|rate\\s+(?:this|my)|what\\s+(?:just\\s+happened|am\\s+i\\s+looking\\s+at|do\\s+you\\s+see))\\b.*)$`,
    'i',
  );
  const visionMatch = visionRegex.exec(cleaned);
  if (visionMatch && visionMatch[1].trim()) {
    return { kind: 'vision', prompt: visionMatch[1].trim(), raw: cleaned };
  }

  const wakeRegex = new RegExp(`^${wakePrefix}[,:\\s]+(.+)$`, 'i');
  const wakeMatch = wakeRegex.exec(cleaned);
  if (wakeMatch && wakeMatch[1].trim()) {
    return { kind: 'ask', prompt: wakeMatch[1].trim(), raw: cleaned };
  }

  return { kind: 'dictate', text: cleaned };
}

export interface LoyaltyRankInfo {
  rank: string;
  tier: number;
  pointMultiplier: number;
  nextRank: string | null;
  minutesToNext: number;
}

const RANK_TIERS: Array<{ rank: string; minMinutes: number; minPoints: number; mult: number }> = [
  { rank: 'Mythic', minMinutes: 1200, minPoints: 4000, mult: 2.0 },
  { rank: 'Legend', minMinutes: 480, minPoints: 1800, mult: 1.6 },
  { rank: 'Veteran', minMinutes: 180, minPoints: 700, mult: 1.35 },
  { rank: 'Regular', minMinutes: 45, minPoints: 200, mult: 1.15 },
  { rank: 'Rookie', minMinutes: 0, minPoints: 0, mult: 1.0 },
];

export function computeViewerRank(watchMinutes: number, points: number): LoyaltyRankInfo {
  const safeMin = Math.max(0, Number(watchMinutes) || 0);
  const safePts = Math.max(0, Number(points) || 0);
  for (let i = 0; i < RANK_TIERS.length; i += 1) {
    const tier = RANK_TIERS[i];
    if (safeMin >= tier.minMinutes || safePts >= tier.minPoints) {
      const next = i > 0 ? RANK_TIERS[i - 1] : null;
      return {
        rank: tier.rank,
        tier: RANK_TIERS.length - i,
        pointMultiplier: tier.mult,
        nextRank: next ? next.rank : null,
        minutesToNext: next ? Math.max(0, next.minMinutes - safeMin) : 0,
      };
    }
  }
  return { rank: 'Rookie', tier: 1, pointMultiplier: 1.0, nextRank: 'Regular', minutesToNext: 45 };
}

export interface AutoModResult {
  flagged: boolean;
  reason?: 'links' | 'caps' | 'spam';
  notice?: string;
}

export function evaluateAutoMod(params: {
  text: string;
  settings: Pick<
    BruiserSettings,
    'automodBlockLinks' | 'automodBlockCaps' | 'automodBlockSpam' | 'shieldModeActive'
  >;
  isPermitted: boolean;
  isPrivileged: boolean;
}): AutoModResult {
  if (params.isPrivileged) return { flagged: false };
  const text = params.text.trim();
  if (!text) return { flagged: false };

  const blockLinks = params.settings.automodBlockLinks || params.settings.shieldModeActive;
  if (blockLinks && !params.isPermitted) {
    if (/(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|tv|gg|io|xyz|co|me|ly)\b)/i.test(text)) {
      return {
        flagged: true,
        reason: 'links',
        notice: 'Links are currently restricted in chat — ask a mod for !permit.',
      };
    }
  }

  const blockCaps = params.settings.automodBlockCaps || params.settings.shieldModeActive;
  if (blockCaps) {
    const letters = text.replace(/[^a-zA-Z]/g, '');
    if (letters.length >= 14) {
      const upper = letters.replace(/[^A-Z]/g, '').length;
      if (upper / letters.length >= 0.78) {
        return {
          flagged: true,
          reason: 'caps',
          notice: 'Easy on the all-caps lock!',
        };
      }
    }
  }

  const blockSpam = params.settings.automodBlockSpam || params.settings.shieldModeActive;
  if (blockSpam) {
    // 10+ repeated characters OR 5+ identical consecutive words
    if (/(.)\1{9,}/.test(text) || /\b(\w+)(?:\s+\1){4,}\b/i.test(text)) {
      return {
        flagged: true,
        reason: 'spam',
        notice: 'Please avoid repeating spam in chat.',
      };
    }
  }

  return { flagged: false };
}

export function resolveSlotsSpin(wager: number, rng = Math.random): {
  reels: [string, string, string];
  multiplier: number;
  payout: number;
  outcome: 'jackpot' | 'double' | 'loss';
} {
  const symbols = ['⚡', '🔥', '👑', '💎', '🎮', '⭐'];
  const pick = () => symbols[Math.floor(rng() * symbols.length) % symbols.length];
  const reels: [string, string, string] = [pick(), pick(), pick()];
  if (reels[0] === reels[1] && reels[1] === reels[2]) {
    const mult = reels[0] === '👑' || reels[0] === '💎' ? 6 : 4;
    return { reels, multiplier: mult, payout: Math.round(wager * mult), outcome: 'jackpot' };
  }
  if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) {
    return { reels, multiplier: 1.5, payout: Math.round(wager * 1.5), outcome: 'double' };
  }
  return { reels, multiplier: 0, payout: 0, outcome: 'loss' };
}

export function resolveRouletteSpin(wager: number, rng = Math.random): {
  survived: boolean;
  payout: number;
  chamber: number;
} {
  const chamber = (Math.floor(rng() * 6) % 6) + 1;
  const survived = chamber !== 1;
  return {
    survived,
    chamber,
    payout: survived ? Math.round(wager * 1.4) : 0,
  };
}

export const DEFAULT_EVENTSUB_CONFIG: import('../../src/types/bruiser.ts').EventSubConfig = {
  follow: {
    enabled: true,
    promptTemplate: '{user} just followed the stream! Give them a quick, hyped welcome in character.',
    sfxId: 'chime',
  },
  subscribe: {
    enabled: true,
    promptTemplate: '{user} just subscribed to the channel! Hype them up in character.',
    sfxId: 'victory',
  },
  gift_sub: {
    enabled: true,
    promptTemplate: '{user} just gifted {amount} subscriptions to the community! React with maximum hype.',
    minThreshold: 1,
    sfxId: 'airhorn',
  },
  cheer: {
    enabled: true,
    promptTemplate: '{user} cheered {amount} bits{message}. Thank them in character!',
    minThreshold: 1,
    sfxId: 'chime',
  },
  raid: {
    enabled: true,
    promptTemplate: '{user} just raided the stream with {amount} viewers! Welcome the raiders with hype energy.',
    minThreshold: 1,
    sfxId: 'airhorn',
  },
  redemption: {
    enabled: true,
    promptTemplate: '{user} redeemed "{title}"{message}. React live!',
    sfxId: 'chime',
  },
};

export const SAFETY_PROFILE_GUIDANCE: Record<
  import('../../src/types/bruiser.ts').SafetyProfileId,
  string
> = {
  chill: 'Keep banter relaxed, upbeat, and welcoming within standard stream etiquette.',
  family_pg:
    'STRICT FAMILY-FRIENDLY (PG) MODE: Zero profanity, zero adult innuendo, zero dark jokes, and keep all humor completely wholesome and kid-safe.',
  no_spoilers:
    'STRICT NO-SPOILERS / NO-BACKSEATING MODE: Never reveal story twists, endings, puzzle answers, boss secrets, or unsolicited gameplay advice unless the broadcaster explicitly asks.',
};

export const DEFAULT_OVERLAY_LAYOUTS: import('../../src/types/bruiser.ts').OverlayLayout[] = [
  {
    id: 'default-stage',
    name: 'Default Stage',
    avatar: { x: 2, y: 72, scale: 1, widthPct: 16, visible: true },
    subtitles: { x: 20, y: 79, scale: 1, widthPct: 50, visible: true },
    events: { x: 70, y: 4, scale: 1, widthPct: 28, visible: true },
    poll: { x: 2, y: 4, scale: 1, widthPct: 26, visible: true },
    counters: { x: 2, y: 36, scale: 0.95, widthPct: 18, visible: true },
    goals: { x: 35, y: 4, scale: 0.95, widthPct: 30, visible: true },
    nowPlaying: { x: 72, y: 84, scale: 0.95, widthPct: 26, visible: true },
    accentColor: 'violet',
    fontSize: 'md',
    durationSec: 19.5,
    updatedAt: '2027-01-01T00:00:00.000Z',
  },
  {
    id: 'fps-minimap-safe',
    name: 'FPS / Minimap Safe',
    avatar: { x: 82, y: 70, scale: 0.95, widthPct: 16, visible: true },
    subtitles: { x: 22, y: 4, scale: 0.95, widthPct: 54, visible: true },
    events: { x: 70, y: 20, scale: 0.95, widthPct: 28, visible: true },
    poll: { x: 2, y: 40, scale: 0.95, widthPct: 24, visible: true },
    counters: { x: 2, y: 24, scale: 0.9, widthPct: 18, visible: true },
    goals: { x: 32, y: 88, scale: 0.9, widthPct: 32, visible: true },
    nowPlaying: { x: 2, y: 86, scale: 0.9, widthPct: 24, visible: false },
    accentColor: 'blue',
    fontSize: 'md',
    durationSec: 16,
    updatedAt: '2027-01-01T00:00:00.000Z',
  },
  {
    id: 'just-chatting',
    name: 'Just Chatting Focus',
    avatar: { x: 3, y: 66, scale: 1.15, widthPct: 18, visible: true },
    subtitles: { x: 24, y: 74, scale: 1.05, widthPct: 58, visible: true },
    events: { x: 68, y: 5, scale: 1, widthPct: 29, visible: true },
    poll: { x: 3, y: 5, scale: 1, widthPct: 28, visible: true },
    counters: { x: 3, y: 38, scale: 1, widthPct: 18, visible: false },
    goals: { x: 35, y: 5, scale: 1, widthPct: 30, visible: true },
    nowPlaying: { x: 70, y: 86, scale: 0.95, widthPct: 27, visible: true },
    accentColor: 'emerald',
    fontSize: 'lg',
    durationSec: 22,
    updatedAt: '2027-01-01T00:00:00.000Z',
  },
];

export function sanitizeWidgetPosition(
  raw: Partial<import('../../src/types/bruiser.ts').OverlayWidgetPosition> | undefined,
  fallback: import('../../src/types/bruiser.ts').OverlayWidgetPosition,
): import('../../src/types/bruiser.ts').OverlayWidgetPosition {
  const clamp = (n: unknown, min: number, max: number, def: number, decimals = 1) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return def;
    const factor = 10 ** decimals;
    return Math.round(Math.max(min, Math.min(max, v)) * factor) / factor;
  };
  return {
    x: clamp(raw?.x, 0, 92, fallback.x, 1),
    y: clamp(raw?.y, 0, 92, fallback.y, 1),
    scale: clamp(raw?.scale, 0.55, 1.65, fallback.scale, 2),
    widthPct: clamp(raw?.widthPct, 14, 85, fallback.widthPct, 1),
    visible: typeof raw?.visible === 'boolean' ? raw.visible : fallback.visible,
  };
}

export function sanitizeOverlayLayout(
  input: Partial<import('../../src/types/bruiser.ts').OverlayLayout>,
  fallback = DEFAULT_OVERLAY_LAYOUTS[0],
): import('../../src/types/bruiser.ts').OverlayLayout {
  const id =
    (typeof input.id === 'string' ? input.id.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-') : '') ||
    `layout-${Date.now()}`;
  const name =
    (typeof input.name === 'string' ? input.name.trim().slice(0, 48) : '') || fallback.name;
  const accentColor =
    input.accentColor && VALID_OVERLAY_ACCENTS.has(input.accentColor)
      ? input.accentColor
      : fallback.accentColor;
  const fontSize =
    input.fontSize && VALID_OVERLAY_FONTS.has(input.fontSize) ? input.fontSize : fallback.fontSize;
  const rawDuration = Number(input.durationSec);
  const durationSec = Number.isFinite(rawDuration)
    ? Math.max(5, Math.min(45, Math.round(rawDuration * 2) / 2))
    : fallback.durationSec;

  return {
    id: id.slice(0, 48),
    name,
    avatar: sanitizeWidgetPosition(input.avatar, fallback.avatar),
    subtitles: sanitizeWidgetPosition(input.subtitles, fallback.subtitles),
    events: sanitizeWidgetPosition(input.events, fallback.events),
    poll: sanitizeWidgetPosition(input.poll, fallback.poll),
    counters: sanitizeWidgetPosition(input.counters, fallback.counters || DEFAULT_OVERLAY_LAYOUTS[0].counters),
    goals: sanitizeWidgetPosition(input.goals, fallback.goals || DEFAULT_OVERLAY_LAYOUTS[0].goals),
    nowPlaying: sanitizeWidgetPosition(
      input.nowPlaying,
      fallback.nowPlaying || DEFAULT_OVERLAY_LAYOUTS[0].nowPlaying,
    ),
    accentColor,
    fontSize,
    durationSec,
    updatedAt: new Date().toISOString(),
  };
}

export const SCRAMBLE_WORD_BANK: Array<{ word: string; hint: string }> = [
  { word: 'RESPAWN', hint: 'Coming back into the match after getting eliminated' },
  { word: 'SPEEDRUN', hint: 'Finishing a game as fast as humanly possible' },
  { word: 'HEADSHOT', hint: 'Maximum precision critical hit' },
  { word: 'LOADOUT', hint: 'Your chosen weapons and gear before dropping in' },
  { word: 'CHECKPOINT', hint: 'Where you restart if the boss wipes you' },
  { word: 'OVERCLOCK', hint: 'Pushing PC hardware past factory speeds' },
  { word: 'COOLDOWN', hint: 'Waiting for your ultimate ability to recharge' },
  { word: 'CLUTCH', hint: 'Winning an impossible 1v3 round under pressure' },
  { word: 'PIXELATE', hint: 'Retro blocky art style' },
  { word: 'STREAMDECK', hint: 'Macro keypad beloved by broadcasters' },
  { word: 'SIDEQUEST', hint: 'Optional mission that distracts you for 6 hours' },
  { word: 'NERFED', hint: 'When a patch makes your favorite weapon weaker' },
];

export function scrambleWord(word: string): string {
  const chars = word.toUpperCase().split('');
  if (chars.length <= 2) return chars.reverse().join('');
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const copy = [...chars];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    const candidate = copy.join('');
    if (candidate !== word.toUpperCase()) return candidate;
  }
  return chars.reverse().join('');
}

const VALID_AUDIO_TARGETS = new Set<AudioOutputTarget>(['studio', 'obs', 'both']);
const VALID_TTS_READ_MODES = new Set<TtsReadMode>(['streamer_only', 'selective', 'everything']);

export const DEFAULT_TTS_READ_CATEGORIES: TtsReadCategories = {
  streamerDirect: true,
  alerts: true,
  mentions: true,
  spontaneous: false,
  games: false,
  community: false,
};

export function sanitizeTtsReadCategories(
  raw: Partial<TtsReadCategories> | undefined,
  fallback: TtsReadCategories = DEFAULT_TTS_READ_CATEGORIES,
): TtsReadCategories {
  return {
    streamerDirect:
      typeof raw?.streamerDirect === 'boolean' ? raw.streamerDirect : fallback.streamerDirect,
    alerts: typeof raw?.alerts === 'boolean' ? raw.alerts : fallback.alerts,
    mentions: typeof raw?.mentions === 'boolean' ? raw.mentions : fallback.mentions,
    spontaneous: typeof raw?.spontaneous === 'boolean' ? raw.spontaneous : fallback.spontaneous,
    games: typeof raw?.games === 'boolean' ? raw.games : fallback.games,
    community: typeof raw?.community === 'boolean' ? raw.community : fallback.community,
  };
}

export interface TtsDecisionResult {
  speak: boolean;
  audience: AudioOutputTarget;
  privateStreamerOnly: boolean;
  reason:
    | 'ok'
    | 'disabled'
    | 'streamer_only_filtered'
    | 'category_filtered'
    | 'tts_cooldown'
    | 'frequency_skip';
}

export function evaluateTtsDecision(params: {
  settings: Pick<
    BruiserSettings,
    | 'ttsEnabled'
    | 'emergencyMuted'
    | 'audioOutputTarget'
    | 'ttsReadMode'
    | 'ttsReadCategories'
    | 'ttsCooldownSec'
    | 'ttsSpeakingFreq'
  >;
  category: TtsCategory;
  requestedSpeak: boolean;
  nowMs: number;
  lastTtsSpokenAtMs: number;
  forceSpeak?: boolean;
  rng?: () => number;
}): TtsDecisionResult {
  const { settings, category } = params;
  const baseAudience: AudioOutputTarget = settings.audioOutputTarget || 'studio';

  if (settings.emergencyMuted) {
    return { speak: false, audience: baseAudience, privateStreamerOnly: false, reason: 'disabled' };
  }

  if (params.forceSpeak) {
    const privateOnly = settings.ttsReadMode === 'streamer_only';
    return {
      speak: true,
      audience: privateOnly ? 'studio' : baseAudience,
      privateStreamerOnly: privateOnly,
      reason: 'ok',
    };
  }

  if (!params.requestedSpeak || !settings.ttsEnabled) {
    return { speak: false, audience: baseAudience, privateStreamerOnly: false, reason: 'disabled' };
  }

  const mode: TtsReadMode = settings.ttsReadMode || 'selective';
  const categories = sanitizeTtsReadCategories(settings.ttsReadCategories, DEFAULT_TTS_READ_CATEGORIES);
  const isPriority = category === 'streamerDirect' || category === 'alerts';

  if (mode === 'streamer_only') {
    if (!isPriority) {
      return {
        speak: false,
        audience: 'studio',
        privateStreamerOnly: true,
        reason: 'streamer_only_filtered',
      };
    }
    return {
      speak: true,
      audience: 'studio',
      privateStreamerOnly: true,
      reason: 'ok',
    };
  }

  if (mode === 'selective' && !categories[category]) {
    return {
      speak: false,
      audience: baseAudience,
      privateStreamerOnly: false,
      reason: 'category_filtered',
    };
  }

  // Anti-overwhelm voice cooldown: prevents busy chats/games from talking nonstop over the stream.
  // Priority alerts & streamer's own voice commands bypass cooldown so important cues are never missed.
  const cooldownSec = Math.max(0, Math.min(60, Number(settings.ttsCooldownSec) || 0));
  if (
    !isPriority &&
    cooldownSec > 0 &&
    params.lastTtsSpokenAtMs > 0 &&
    params.nowMs - params.lastTtsSpokenAtMs < cooldownSec * 1000
  ) {
    return {
      speak: false,
      audience: baseAudience,
      privateStreamerOnly: false,
      reason: 'tts_cooldown',
    };
  }

  // Optional speaking frequency gate for general AI chat banter (mentions & spontaneous)
  if (category === 'mentions' || category === 'spontaneous') {
    const freq = Math.max(0, Math.min(1, Number(settings.ttsSpeakingFreq ?? 1)));
    const roll = (params.rng ?? Math.random)();
    if (roll > freq) {
      return {
        speak: false,
        audience: baseAudience,
        privateStreamerOnly: false,
        reason: 'frequency_skip',
      };
    }
  }

  return {
    speak: true,
    audience: baseAudience,
    privateStreamerOnly: false,
    reason: 'ok',
  };
}
const VALID_OVERLAY_FONTS = new Set<OverlayFontSize>(['sm', 'md', 'lg']);
const VALID_OVERLAY_ACCENTS = new Set<OverlayAccentColor>([
  'violet',
  'blue',
  'emerald',
  'rose',
  'amber',
]);
const VALID_OVERLAY_POSITIONS = new Set<OverlayAvatarPosition>([
  'bottom-left',
  'bottom-right',
  'top-left',
  'top-right',
]);
const VALID_PERSONALITIES = new Set<PersonalityPreset>([
  'funny',
  'sarcastic',
  'friendly',
  'chaotic',
  'intelligent',
  'competitive',
  'savage',
  'custom',
]);
const VALID_VOICES = new Set<TtsVoiceName>(['Fenrir', 'Puck', 'Kore', 'Charon', 'Zephyr']);
const VALID_SAFETY_PROFILES = new Set(['chill', 'family_pg', 'no_spoilers']);
const VALID_OBS_TYPES = new Set(['obs', 'streamlabs']);

const MAX_AVATAR_DATA_URL_LEN = 2 * 1024 * 1024; // ~1.5 MB image encoded as base64
const MAX_SFX_DATA_URL_LEN = 1_600_000; // ~1.2 MB audio clip

export function sanitizeCommandPrefix(raw: string | undefined): string {
  const cleaned = (raw ?? '').replace(/\s+/g, '').slice(0, 2);
  return cleaned || '!';
}

export function isValidAvatarDataUrl(url: string): boolean {
  if (!url) return true;
  if (url.length > MAX_AVATAR_DATA_URL_LEN) return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(url);
}

export function isValidAudioDataUrl(url: string): boolean {
  if (!url || url.length > MAX_SFX_DATA_URL_LEN) return false;
  return /^data:audio\/(mpeg|mp3|wav|x-wav|ogg|webm);base64,[A-Za-z0-9+/=]+$/.test(url);
}

export function getActiveModelLabel(
  settings: Pick<BruiserSettings, 'aiProvider' | 'model' | 'ollamaModel'>,
): string {
  const provider: AiProviderId = settings.aiProvider || 'gemini';
  if (provider === 'ollama') {
    return `ollama:${(settings.ollamaModel || 'llama3.2').trim()}`;
  }
  if (provider === 'openai') {
    return settings.model && OPENAI_MODELS.has(settings.model) ? settings.model : 'gpt-4o-mini';
  }
  return settings.model && GEMINI_MODELS.has(settings.model)
    ? settings.model
    : 'gemma-4-26b-a4b-it';
}

export function normalizeSettingsPatch(
  current: BruiserSettings,
  patch: Partial<BruiserSettings>,
): Partial<BruiserSettings> {
  const next: Partial<BruiserSettings> = { ...patch };

  if (typeof next.commandPrefix === 'string') {
    next.commandPrefix = sanitizeCommandPrefix(next.commandPrefix);
  }

  if (typeof next.botName === 'string') {
    next.botName = next.botName.trim().slice(0, 40) || 'Bruiser';
  }

  if (typeof next.personalityPreset === 'string' && !VALID_PERSONALITIES.has(next.personalityPreset)) {
    delete next.personalityPreset;
  }

  if (typeof next.ttsVoice === 'string' && !VALID_VOICES.has(next.ttsVoice)) {
    delete next.ttsVoice;
  }

  if (typeof next.safetyProfile === 'string' && !VALID_SAFETY_PROFILES.has(next.safetyProfile)) {
    delete next.safetyProfile;
  }

  if (typeof next.obsBridgeType === 'string' && !VALID_OBS_TYPES.has(next.obsBridgeType)) {
    delete next.obsBridgeType;
  }

  if (typeof next.obsHost === 'string') {
    const cleanedHost = next.obsHost.trim().replace(/^wss?:\/\//i, '').replace(/\/.*$/, '').slice(0, 120);
    next.obsHost = cleanedHost || '127.0.0.1';
  }

  if (typeof next.obsPort === 'number') {
    next.obsPort = Math.max(1, Math.min(65535, Math.round(next.obsPort)));
  }

  if (typeof next.voiceWakeWord === 'string') {
    next.voiceWakeWord = next.voiceWakeWord.trim().slice(0, 40);
  }

  if (typeof next.voiceCmdCooldownSec === 'number') {
    next.voiceCmdCooldownSec = Math.max(1, Math.min(30, Math.round(next.voiceCmdCooldownSec)));
  }

  if (typeof next.streamGame === 'string') {
    next.streamGame = next.streamGame.trim().slice(0, 120);
  }

  if (typeof next.streamTopic === 'string') {
    next.streamTopic = next.streamTopic.trim().slice(0, 240);
  }

  if (typeof next.audioOutputTarget === 'string' && !VALID_AUDIO_TARGETS.has(next.audioOutputTarget)) {
    delete next.audioOutputTarget;
  }

  if (typeof next.ttsReadMode === 'string' && !VALID_TTS_READ_MODES.has(next.ttsReadMode)) {
    delete next.ttsReadMode;
  }

  if (next.ttsReadCategories && typeof next.ttsReadCategories === 'object') {
    next.ttsReadCategories = sanitizeTtsReadCategories(
      next.ttsReadCategories,
      current.ttsReadCategories || DEFAULT_TTS_READ_CATEGORIES,
    );
  }

  if (typeof next.ttsCooldownSec === 'number') {
    next.ttsCooldownSec = Math.max(0, Math.min(60, Math.round(next.ttsCooldownSec)));
  }

  if (typeof next.overlayDurationSec === 'number') {
    next.overlayDurationSec = Math.max(5, Math.min(45, Math.round(next.overlayDurationSec * 2) / 2));
  }

  if (typeof next.globalCooldownSec === 'number') {
    next.globalCooldownSec = Math.max(0, Math.min(300, Math.round(next.globalCooldownSec)));
  }

  if (typeof next.userCooldownSec === 'number') {
    next.userCooldownSec = Math.max(0, Math.min(600, Math.round(next.userCooldownSec)));
  }

  if (typeof next.maxRepliesPerMinute === 'number') {
    next.maxRepliesPerMinute = Math.max(1, Math.min(20, Math.round(next.maxRepliesPerMinute)));
  }

  if (typeof next.maxRepliesPerHour === 'number') {
    next.maxRepliesPerHour = Math.max(5, Math.min(600, Math.round(next.maxRepliesPerHour)));
  }

  if (typeof next.minViewerMessagesBetweenSpontaneous === 'number') {
    next.minViewerMessagesBetweenSpontaneous = Math.max(
      0,
      Math.min(50, Math.round(next.minViewerMessagesBetweenSpontaneous)),
    );
  }

  if (typeof next.clipCooldownSec === 'number') {
    next.clipCooldownSec = Math.max(10, Math.min(300, Math.round(next.clipCooldownSec)));
  }

  if (typeof next.overlayFontSize === 'string' && !VALID_OVERLAY_FONTS.has(next.overlayFontSize)) {
    delete next.overlayFontSize;
  }

  if (
    typeof next.overlayAccentColor === 'string' &&
    !VALID_OVERLAY_ACCENTS.has(next.overlayAccentColor)
  ) {
    delete next.overlayAccentColor;
  }

  if (
    typeof next.overlayAvatarPosition === 'string' &&
    !VALID_OVERLAY_POSITIONS.has(next.overlayAvatarPosition)
  ) {
    delete next.overlayAvatarPosition;
  }

  const avatarFields = [
    'customAvatarIdleUrl',
    'customAvatarTalkingUrl',
    'customAvatarHypedUrl',
    'customAvatarSarcasticUrl',
    'customAvatarAlertUrl',
  ] as const;
  for (const field of avatarFields) {
    if (typeof next[field] === 'string' && !isValidAvatarDataUrl(next[field]!)) {
      delete next[field];
    }
  }

  if (typeof next.songMaxQueueSize === 'number') {
    next.songMaxQueueSize = Math.max(3, Math.min(50, Math.round(next.songMaxQueueSize)));
  }

  const targetProvider: AiProviderId = next.aiProvider ?? current.aiProvider ?? 'gemini';
  const candidateModel = next.model ?? current.model;

  if (targetProvider === 'gemini' && !GEMINI_MODELS.has(candidateModel)) {
    next.model = 'gemma-4-26b-a4b-it';
  } else if (targetProvider === 'openai' && !OPENAI_MODELS.has(candidateModel)) {
    next.model = 'gpt-4o-mini';
  }

  return next;
}

export function shouldPlayAudioOnTarget(params: {
  target: AudioOutputTarget | undefined;
  surface: 'studio' | 'obs';
  overlayMode?: 'all' | 'avatar' | 'subtitles' | 'events';
  urlAudioParam?: string | null;
  privateStreamerOnly?: boolean;
}): boolean {
  const target: AudioOutputTarget = params.target || 'studio';

  if (params.privateStreamerOnly) {
    // Private streamer-only cues must NEVER play on the public OBS overlay, even if ?audio=1 is set.
    return params.surface === 'studio';
  }

  if (params.surface === 'studio') {
    return target === 'studio' || target === 'both';
  }

  // Explicit URL query override (?audio=1 or ?audio=0) wins on OBS browser sources
  if (params.urlAudioParam === '1' || params.urlAudioParam === 'true') {
    return true;
  }
  if (params.urlAudioParam === '0' || params.urlAudioParam === 'false') {
    return false;
  }

  // Only allow default OBS audio on full stage or subtitles so stacked avatar/events sources never echo
  if (params.overlayMode && params.overlayMode !== 'all' && params.overlayMode !== 'subtitles') {
    return false;
  }

  return target === 'obs' || target === 'both';
}

export function extractCommandParts(
  text: string,
  prefix: string,
): { cmd: string; args: string } | null {
  const trimmed = text.trim();
  const safePrefix = sanitizeCommandPrefix(prefix);
  if (!trimmed.startsWith(safePrefix)) return null;
  const body = trimmed.slice(safePrefix.length).trim();
  if (!body) return null;
  const [rawCmd, ...rest] = body.split(/\s+/);
  return {
    cmd: rawCmd.toLowerCase(),
    args: rest.join(' ').trim(),
  };
}

export function isTimerDue(params: {
  enabled: boolean;
  intervalMin: number;
  minChatLines: number;
  lastTriggeredAt: string | null;
  chatLinesSinceLast: number;
  nowMs: number;
}): boolean {
  if (!params.enabled) return false;
  const intervalMs = Math.max(1, params.intervalMin) * 60 * 1000;
  const lastMs = params.lastTriggeredAt ? Date.parse(params.lastTriggeredAt) : 0;
  if (Number.isFinite(lastMs) && lastMs > 0 && params.nowMs - lastMs < intervalMs) {
    return false;
  }
  return params.chatLinesSinceLast >= Math.max(0, params.minChatLines);
}

export interface SanitizedConfigBundle {
  settings: Partial<BruiserSettings>;
  commands: Array<{ name: string; response: string; cooldownSec: number; enabled: boolean }>;
  rewards: Array<{
    title: string;
    cost: number;
    description: string;
    type: 'shoutout' | 'tts' | 'challenge' | 'custom';
    enabled: boolean;
  }>;
  timers: Array<{
    name: string;
    message: string;
    intervalMin: number;
    minChatLines: number;
    enabled: boolean;
  }>;
}

const ALLOWED_REWARD_TYPES = new Set(['shoutout', 'tts', 'challenge', 'custom']);

export function sanitizeImportedBundle(
  raw: unknown,
  currentSettings: BruiserSettings,
): SanitizedConfigBundle {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Config bundle must be a valid JSON object.');
  }
  const obj = raw as Record<string, unknown>;

  const rawSettings =
    obj['settings'] && typeof obj['settings'] === 'object'
      ? (obj['settings'] as Partial<BruiserSettings>)
      : {};

  // Strip sensitive/platform connection flags on import so users don't auto-connect foreign channels accidentally
  const {
    twitchAutoConnect: _ta,
    youtubeAutoConnect: _ya,
    ...safeSettingsPatch
  } = rawSettings;

  const settings = normalizeSettingsPatch(currentSettings, safeSettingsPatch);

  const commands: SanitizedConfigBundle['commands'] = [];
  if (Array.isArray(obj['commands'])) {
    for (const item of obj['commands'].slice(0, 200)) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Record<string, unknown>;
      const name = typeof c['name'] === 'string' ? c['name'].trim().replace(/^[!?$./]+/, '').toLowerCase() : '';
      const response = typeof c['response'] === 'string' ? c['response'].trim() : '';
      if (!name || !response) continue;
      commands.push({
        name: name.slice(0, 40),
        response: response.slice(0, 400),
        cooldownSec: Math.max(0, Math.min(600, Number(c['cooldownSec'] ?? 5) || 5)),
        enabled: c['enabled'] !== false,
      });
    }
  }

  const rewards: SanitizedConfigBundle['rewards'] = [];
  if (Array.isArray(obj['rewards'])) {
    for (const item of obj['rewards'].slice(0, 100)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const title = typeof r['title'] === 'string' ? r['title'].trim() : '';
      const cost = Math.max(1, Math.round(Number(r['cost'] ?? 0)));
      if (!title || !Number.isFinite(cost)) continue;
      const rawType = typeof r['type'] === 'string' ? r['type'] : 'custom';
      const type = (ALLOWED_REWARD_TYPES.has(rawType) ? rawType : 'custom') as
        | 'shoutout'
        | 'tts'
        | 'challenge'
        | 'custom';
      rewards.push({
        title: title.slice(0, 80),
        cost,
        description:
          typeof r['description'] === 'string' && r['description'].trim()
            ? r['description'].trim().slice(0, 240)
            : 'Custom viewer reward',
        type,
        enabled: r['enabled'] !== false,
      });
    }
  }

  const timers: SanitizedConfigBundle['timers'] = [];
  if (Array.isArray(obj['timers'])) {
    for (const item of obj['timers'].slice(0, 50)) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Record<string, unknown>;
      const name = typeof t['name'] === 'string' ? t['name'].trim() : '';
      const message = typeof t['message'] === 'string' ? t['message'].trim() : '';
      if (!name || !message) continue;
      timers.push({
        name: name.slice(0, 60),
        message: message.slice(0, 400),
        intervalMin: Math.max(1, Math.min(240, Math.round(Number(t['intervalMin'] ?? 15) || 15))),
        minChatLines: Math.max(0, Math.min(500, Math.round(Number(t['minChatLines'] ?? 5) || 0))),
        enabled: t['enabled'] !== false,
      });
    }
  }

  return { settings, commands, rewards, timers };
}

export type OverlayResolutionId = '1080p' | '1440p';

export const BASE_OVERLAY_WIDTH = 1920;
export const BASE_OVERLAY_HEIGHT = 1080;

export const OVERLAY_RESOLUTIONS: Record<
  OverlayResolutionId,
  { id: OverlayResolutionId; label: string; width: number; height: number }
> = {
  '1080p': { id: '1080p', label: '1080p', width: 1920, height: 1080 },
  '1440p': { id: '1440p', label: '1440p', width: 2560, height: 1440 },
};

export interface StageTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  renderedWidth: number;
  renderedHeight: number;
}

/** Uniformly scales the canonical 1920x1080 overlay stage to fit any 1080p, 1440p, or editor preview viewport. */
export function computeStageTransform(params: {
  viewportWidth: number;
  viewportHeight: number;
  baseWidth?: number;
  baseHeight?: number;
}): StageTransform {
  const baseWidth = Math.max(1, params.baseWidth ?? BASE_OVERLAY_WIDTH);
  const baseHeight = Math.max(1, params.baseHeight ?? BASE_OVERLAY_HEIGHT);
  const vw = Math.max(1, params.viewportWidth);
  const vh = Math.max(1, params.viewportHeight);
  const scale = Math.min(vw / baseWidth, vh / baseHeight);
  const renderedWidth = baseWidth * scale;
  const renderedHeight = baseHeight * scale;
  return {
    scale,
    offsetX: Math.max(0, (vw - renderedWidth) / 2),
    offsetY: Math.max(0, (vh - renderedHeight) / 2),
    renderedWidth,
    renderedHeight,
  };
}

/** Convert percentage layout coordinates into exact pixels for the selected target stream resolution. */
export function percentToPixelCoords(
  pos: { x: number; y: number; widthPct: number },
  resolution: OverlayResolutionId,
): { x: number; y: number; width: number } {
  const target = OVERLAY_RESOLUTIONS[resolution] ?? OVERLAY_RESOLUTIONS['1080p'];
  return {
    x: Math.round((pos.x / 100) * target.width),
    y: Math.round((pos.y / 100) * target.height),
    width: Math.round((pos.widthPct / 100) * target.width),
  };
}

export function sanitizeOverlayDimensions(
  width?: unknown,
  height?: unknown,
): { width: number; height: number } {
  const w = Number(width);
  const h = Number(height);
  if (w === 2560 && h === 1440) {
    return { width: 2560, height: 1440 };
  }
  return { width: 1920, height: 1080 };
}

