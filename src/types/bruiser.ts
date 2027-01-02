export type PersonalityPreset =
  | 'funny'
  | 'sarcastic'
  | 'friendly'
  | 'chaotic'
  | 'intelligent'
  | 'competitive'
  | 'savage'
  | 'custom';

export type AiProviderId = 'gemini' | 'ollama' | 'openai';

export type GeminiModelId =
  | 'gemma-4-26b-a4b-it'
  | 'gemini-4-hydrogen'
  | 'gemini-helium'
  | 'gemini-3.5-flash-lite';

export type TtsVoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type AvatarExpression =
  | 'idle'
  | 'thinking'
  | 'speaking'
  | 'hyped'
  | 'sarcastic'
  | 'alert';

export type ResponseLength = 'short' | 'balanced' | 'detailed';

export type PlatformId = 'twitch' | 'youtube' | 'tiktok';

export type AudioOutputTarget = 'studio' | 'obs' | 'both';

export type TtsReadMode = 'streamer_only' | 'selective' | 'everything';

export type TtsCategory =
  | 'streamerDirect'
  | 'alerts'
  | 'mentions'
  | 'spontaneous'
  | 'games'
  | 'community';

export type TtsReadCategories = Record<TtsCategory, boolean>;

export type OverlayFontSize = 'sm' | 'md' | 'lg';

export type OverlayAccentColor = 'violet' | 'blue' | 'emerald' | 'rose' | 'amber';

export type OverlayAvatarPosition =
  | 'bottom-left'
  | 'bottom-right'
  | 'top-left'
  | 'top-right';

export type SafetyProfileId = 'chill' | 'family_pg' | 'no_spoilers';

export type ObsBridgeType = 'obs' | 'streamlabs';

export type BuiltInSfxId =
  | 'rimshot'
  | 'airhorn'
  | 'victory'
  | 'buzzer'
  | 'shutter'
  | 'chime'
  | 'drumroll';

export interface AvatarOption {
  id: string;
  name: string;
  role: string;
  imageUrl: string;
  talkingImageUrl?: string;
  animated?: boolean;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  {
    id: 'cyber-live',
    name: 'Bruiser Live',
    role: 'Animated 2D Co-Host',
    imageUrl: '',
    animated: true,
  },
  {
    id: 'vanguard',
    name: 'Vanguard',
    role: 'Animated Tactical Co-Host',
    imageUrl: '/src/assets/images/bruiser_avatar_vanguard_1797957724148.jpg',
    talkingImageUrl: '/src/assets/images/bruiser_avatar_vanguard_talking_1798857257663.jpg',
    animated: true,
  },
  {
    id: 'strategist',
    name: 'Strategist',
    role: 'Animated Cyber Fox Analyst',
    imageUrl: '/src/assets/images/bruiser_avatar_strategist_1797957724919.jpg',
    talkingImageUrl: '/src/assets/images/bruiser_avatar_strategist_talking_1798857258423.jpg',
    animated: true,
  },
  {
    id: 'phantom',
    name: 'Phantom',
    role: 'Animated Precision Automaton',
    imageUrl: '/src/assets/images/bruiser_avatar_phantom_1797957724577.jpg',
    talkingImageUrl: '/src/assets/images/bruiser_avatar_phantom_talking_1798857257712.jpg',
    animated: true,
  },
];

export interface EventSubRuleConfig {
  enabled: boolean;
  promptTemplate: string;
  minThreshold?: number;
  sfxId?: string;
}

export interface EventSubConfig {
  follow: EventSubRuleConfig;
  subscribe: EventSubRuleConfig;
  gift_sub: EventSubRuleConfig;
  cheer: EventSubRuleConfig;
  raid: EventSubRuleConfig;
  redemption: EventSubRuleConfig;
}

export interface OverlayWidgetPosition {
  x: number; // 0..95 (% from left)
  y: number; // 0..95 (% from top)
  scale: number; // 0.6..1.6
  widthPct: number; // 18..80 (% of 1920px canvas)
  visible: boolean;
}

export interface OverlayLayout {
  id: string;
  name: string;
  avatar: OverlayWidgetPosition;
  subtitles: OverlayWidgetPosition;
  events: OverlayWidgetPosition;
  poll: OverlayWidgetPosition;
  counters: OverlayWidgetPosition;
  goals: OverlayWidgetPosition;
  nowPlaying: OverlayWidgetPosition;
  accentColor: OverlayAccentColor;
  fontSize: OverlayFontSize;
  durationSec: number;
  updatedAt: string;
}

export interface ObsSceneRule {
  id: number;
  sceneName: string;
  layoutId: string;
  muteAi: boolean;
  sfxId: string;
  announcement: string;
  enabled: boolean;
}

export interface ObsBridgeStatus {
  type: ObsBridgeType;
  connected: boolean;
  streaming: boolean;
  recording: boolean;
  replayBufferActive: boolean;
  currentScene: string;
  scenes: string[];
  inputs: string[];
  host: string;
  port: number;
  hasPassword: boolean;
  error: string | null;
}

export interface TwitchRewardMapping {
  id: number;
  rewardTitle: string;
  actionType:
    | 'ai_shoutout'
    | 'tts_read'
    | 'start_trivia'
    | 'play_sfx'
    | 'switch_layout'
    | 'create_clip'
    | 'obs_scene';
  actionTarget: string;
  enabled: boolean;
}

export interface CustomSoundEffect {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: string;
}

export interface ActivePoll {
  id: string;
  question: string;
  options: Array<{ id: number; label: string; votes: number }>;
  totalVotes: number;
  startedAt: string;
  closed: boolean;
  winnerLabel: string | null;
}

export interface ActiveScramble {
  id: string;
  scrambled: string;
  answer: string;
  hint: string;
  rewardPoints: number;
  startedAt: string;
  solvedBy: string | null;
}

export interface ActiveBossRaid {
  id: string;
  bossName: string;
  maxHp: number;
  currentHp: number;
  rewardPool: number;
  attackers: Array<{ displayName: string; damage: number }>;
  startedAt: string;
  defeated: boolean;
}

export interface ActiveChallenge {
  id: string;
  kind: 'chat' | 'reward';
  title: string;
  prompt: string;
  /** Exact chat phrase/command viewers type to participate or win (e.g. "GOAT", "!done", "42"). */
  expectedResponse: string;
  /** Number of matching responses needed (1 = first-to-type wins, >1 = community goal). */
  goalCount: number;
  progressCount: number;
  participants: string[];
  rewardPoints: number;
  /** Set when redeemed by a specific viewer via !redeem so streamer can complete or refund points. */
  viewerPlatform?: PlatformId;
  viewerUserId?: string;
  viewerDisplayName?: string;
  refundCost?: number;
  startedAt: string;
  completedBy: string | null;
  status: 'active' | 'completed' | 'refunded';
}

export interface PendingModReply {
  id: string;
  platform: PlatformId;
  channel: string;
  text: string;
  expression: AvatarExpression;
  inReplyToAuthor: string;
  inReplyToText: string;
  speakWithTts: boolean;
  createdAt: string;
}

export interface StreamRecap {
  generatedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMinutes: number;
  totalMessages: number;
  botReplies: number;
  uniqueChatters: number;
  topChatters: Array<{ displayName: string; messageCount: number; points: number }>;
  clipsCreated: number;
  recentClips: CreatedClip[];
  aiTotalTokens: number;
  aiRequests: number;
  standoutMoments: string[];
}

export interface StreamQuote {
  id: number;
  text: string;
  author: string;
  game: string;
  addedBy: string;
  createdAt: string;
}

export interface StreamCounter {
  name: string;
  label: string;
  value: number;
  updatedAt: string;
}

export interface ActivePrediction {
  id: string;
  question: string;
  options: Array<{ id: number; label: string; totalPoints: number; bettors: number }>;
  bets: Array<{ userId: string; displayName: string; platform: PlatformId; optionId: number; amount: number }>;
  status: 'open' | 'locked' | 'resolved' | 'cancelled';
  winnerOptionId: number | null;
  startedAt: string;
}

export interface ActiveGiveaway {
  id: string;
  title: string;
  keyword: string;
  subLuckMultiplier: number;
  entries: Array<{ userId: string; displayName: string; platform: PlatformId; weight: number }>;
  winner: { userId: string; displayName: string; platform: PlatformId } | null;
  active: boolean;
  startedAt: string;
}

export interface ActiveHeist {
  id: string;
  targetName: string;
  participants: Array<{ userId: string; displayName: string; platform: PlatformId; wager: number }>;
  endsAt: string;
  status: 'recruiting' | 'resolved';
  summary: string | null;
}

export interface SongRequestItem {
  id: number;
  title: string;
  query: string;
  requestedBy: string;
  platform: PlatformId;
  status: 'playing' | 'queued' | 'played';
  createdAt: string;
}

export type StreamGoalType = 'followers' | 'subscribers' | 'bits' | 'points' | 'custom';

export interface StreamGoal {
  id: number;
  title: string;
  goalType: StreamGoalType;
  currentValue: number;
  targetValue: number;
  enabled: boolean;
  celebrated: boolean;
  updatedAt: string;
}

export type AutomationTriggerType =
  | 'chat_keyword'
  | 'twitch_follow'
  | 'twitch_sub'
  | 'twitch_raid'
  | 'twitch_cheer'
  | 'obs_scene'
  | 'voice_phrase';

export type AutomationActionType =
  | 'obs_scene'
  | 'obs_source_toggle'
  | 'play_sfx'
  | 'switch_layout'
  | 'chat_message'
  | 'counter_increment'
  | 'create_clip';

export interface AutomationRule {
  id: number;
  name: string;
  triggerType: AutomationTriggerType;
  triggerValue: string;
  actionType: AutomationActionType;
  actionTarget: string;
  cooldownSec: number;
  enabled: boolean;
  lastFiredAt: string | null;
}

export interface ShoutoutCard {
  id: string;
  username: string;
  displayName: string;
  gameName: string;
  channelUrl: string;
  clipUrl: string | null;
  viewerCount?: number;
  createdAt: string;
}

export interface DiscordWebhookStatus {
  configured: boolean;
  notifyGoLive: boolean;
  notifyClips: boolean;
  notifyRecap: boolean;
}

export interface DiagnosticCheck {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
  actionHint?: string;
}

export interface SystemDiagnostics {
  checkedAt: string;
  appVersion: string;
  nodeVersion: string;
  platform: string;
  dbSizeKb: number;
  backupCount: number;
  latestBackupAt: string | null;
  checks: DiagnosticCheck[];
}

export interface BruiserSettings {
  botName: string;
  commandPrefix: string;
  aiEnabled: boolean;
  emergencyMuted: boolean;
  aiProvider: AiProviderId;
  model: string;
  ollamaModel: string;
  personalityPreset: PersonalityPreset;
  customPersonalityPrompt: string;
  spontaneousChance: number;
  responseLength: ResponseLength;
  streamGame: string;
  streamTopic: string;
  ttsEnabled: boolean;
  ttsVoice: TtsVoiceName;
  ttsStyle: string;
  ttsSpeakingFreq: number;
  audioOutputTarget: AudioOutputTarget;
  ttsReadMode: TtsReadMode;
  ttsReadCategories: TtsReadCategories;
  ttsCooldownSec: number;
  avatarId: string;
  customAvatarIdleUrl: string;
  customAvatarTalkingUrl: string;
  customAvatarHypedUrl: string;
  customAvatarSarcasticUrl: string;
  customAvatarAlertUrl: string;
  overlayDurationSec: number;
  overlayFontSize: OverlayFontSize;
  overlayAccentColor: OverlayAccentColor;
  overlayAvatarPosition: OverlayAvatarPosition;
  activeOverlayLayoutId: string;
  currencyName: string;
  pointsPerMessage: number;
  globalCooldownSec: number;
  userCooldownSec: number;
  syncCooldownToOverlay: boolean;
  maxRepliesPerMinute: number;
  maxRepliesPerHour: number;
  minViewerMessagesBetweenSpontaneous: number;
  clipCommandEnabled: boolean;
  clipCooldownSec: number;
  clipBroadcasterOnly: boolean;
  floodMaxMessages: number;
  floodWindowSec: number;
  blockedWords: string;
  restrictedTopics: string;
  safetyProfile: SafetyProfileId;
  modApprovalMode: boolean;
  autoLearnViewerMemory: boolean;
  voiceWakeWord: string;
  voiceCmdCooldownSec: number;
  onboardingCompleted: boolean;
  obsBridgeType: ObsBridgeType;
  obsHost: string;
  obsPort: number;
  obsAutoConnect: boolean;
  eventSubConfig: EventSubConfig;
  twitchChannel: string;
  twitchAutoConnect?: boolean;
  twitchEventSubEnabled?: boolean;
  youtubeVideoId: string;
  youtubeAutoConnect?: boolean;
  tiktokHandle: string;
  automodBlockLinks: boolean;
  automodBlockCaps: boolean;
  automodBlockSpam: boolean;
  shieldModeActive: boolean;
  greetFirstTimeChatters: boolean;
  greetReturningVips: boolean;
  autoShoutoutOnRaid: boolean;
  songRequestsEnabled: boolean;
  songMaxQueueSize: number;
  multistreamRelayEnabled: boolean;
  multistreamBroadcastReplies: boolean;
  discordNotifyGoLive: boolean;
  discordNotifyClips: boolean;
  discordNotifyRecap: boolean;
}

export interface CustomCommand {
  name: string;
  response: string;
  cooldownSec: number;
  enabled: boolean;
  usageCount: number;
  createdBy: string;
  updatedAt: string;
}

export interface ScheduledTimer {
  id: number;
  name: string;
  message: string;
  intervalMin: number;
  minChatLines: number;
  enabled: boolean;
  lastTriggeredAt: string | null;
}

export interface ViewerProfile {
  platform: PlatformId;
  userId: string;
  username: string;
  displayName: string;
  role: 'broadcaster' | 'moderator' | 'vip' | 'subscriber' | 'viewer';
  points: number;
  messageCount: number;
  watchMinutes: number;
  rank: string;
  notes: string;
  firstSeen: string;
  lastSeen: string;
}

export interface ViewerReward {
  id: number;
  title: string;
  cost: number;
  description: string;
  type: 'shoutout' | 'tts' | 'challenge' | 'custom';
  enabled: boolean;
  redemptions: number;
}

export interface ChatLogEntry {
  id: number;
  platform: PlatformId;
  channel: string;
  author: string;
  role: string;
  text: string;
  isBot: boolean;
  expression: AvatarExpression;
  tokens: number;
  latencyMs: number;
  createdAt: string;
}

export interface UsageSummary {
  totalRequests: number;
  successfulRequests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  avgLatencyMs: number;
}

export interface UsageLogEntry {
  id: number;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  success: boolean;
  errorMessage: string | null;
  createdAt: string;
}

export interface TwitchStatus {
  oauthConfigured: boolean;
  connected: boolean;
  ircConnected: boolean;
  ircMode: 'authenticated' | 'readonly' | null;
  eventSubConnected: boolean;
  eventSubError: string | null;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  channel: string;
  callbackUrl: string;
  ircError: string | null;
}

export interface YouTubeStatus {
  oauthConfigured: boolean;
  connected: boolean;
  chatConnected: boolean;
  channelId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  liveChatId: string | null;
  liveTitle: string | null;
  videoId: string;
  callbackUrl: string;
  chatError: string | null;
}

export interface TikTokStatus {
  oauthConfigured: boolean;
  connected: boolean;
  openId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  handle: string;
  callbackUrl: string;
  statusNote: string | null;
}

export interface PlatformAccountsStatus {
  twitch: TwitchStatus;
  youtube: YouTubeStatus;
  tiktok: TikTokStatus;
}

export interface ActiveTrivia {
  id: string;
  question: string;
  answer: string;
  hint: string;
  category: string;
  rewardPoints: number;
  askedAt: string;
  answeredBy: string | null;
}

export interface OverlayNotification {
  id: string;
  kind: 'reward' | 'trivia' | 'event' | 'challenge';
  title: string;
  detail: string;
  createdAt: string;
}

export interface StreamLiveStatus {
  isLive: boolean;
  platform: PlatformId | null;
  channel: string;
  title: string;
  gameName: string;
  viewerCount: number;
  startedAt: string | null;
  endedAt: string | null;
  justEnded: boolean;
  checkedAt: string;
}

export interface CreatedClip {
  id: string;
  url: string;
  editUrl: string;
  createdBy: string;
  channel: string;
  createdAt: string;
  source?: 'voice' | 'chat' | 'studio' | 'tray' | 'obs' | 'hotkey';
}

export interface PacingStatus {
  effectiveGlobalCooldownSec: number;
  overlayDurationSec: number;
  modelMinSpacingSec: number;
  modelRecommendedPerMin: number;
  modelRecommendedPerHour: number;
  modelNote: string;
  repliesLastMinute: number;
  maxRepliesPerMinute: number;
  repliesLastHour: number;
  maxRepliesPerHour: number;
  quotaBackoffUntilMs: number;
  quotaBackoffRemainingSec: number;
  overlayBusyRemainingSec: number;
  viewerMessagesSinceLastReply: number;
  minViewerMessagesBetweenSpontaneous: number;
}

export type ServerWsEvent =
  | {
      type: 'state:sync';
      settings: BruiserSettings;
      accounts: PlatformAccountsStatus;
      usage: UsageSummary;
      avatarExpression: AvatarExpression;
      activeTrivia: ActiveTrivia | null;
      activePoll: ActivePoll | null;
      activeScramble: ActiveScramble | null;
      activeBoss: ActiveBossRaid | null;
      activePrediction: ActivePrediction | null;
      activeGiveaway: ActiveGiveaway | null;
      activeHeist: ActiveHeist | null;
      activeChallenge?: ActiveChallenge | null;
      counters: StreamCounter[];
      goals: StreamGoal[];
      songs: SongRequestItem[];
      pendingModReplies: PendingModReply[];
      streamStatus: StreamLiveStatus;
      pacing: PacingStatus;
      obsStatus: ObsBridgeStatus;
      activeLayout: OverlayLayout;
      layouts: OverlayLayout[];
    }
  | { type: 'chat:message'; entry: ChatLogEntry }
  | { type: 'avatar:state'; expression: AvatarExpression; speakingText?: string }
  | {
      type: 'tts:audio';
      audioBase64: string;
      mimeType: string;
      text: string;
      expression: AvatarExpression;
      audience?: AudioOutputTarget;
      category?: TtsCategory;
      privateStreamerOnly?: boolean;
    }
  | {
      type: 'tts:speak';
      text: string;
      expression: AvatarExpression;
      audience?: AudioOutputTarget;
      category?: TtsCategory;
      privateStreamerOnly?: boolean;
    }
  | { type: 'sfx:play'; sfxId: string; dataUrl?: string; name?: string }
  | { type: 'overlay:event'; notification: OverlayNotification }
  | { type: 'layout:updated'; activeLayout: OverlayLayout; layouts: OverlayLayout[] }
  | { type: 'obs:status'; status: ObsBridgeStatus }
  | { type: 'settings:updated'; settings: BruiserSettings }
  | { type: 'accounts:status'; accounts: PlatformAccountsStatus }
  | { type: 'usage:updated'; usage: UsageSummary }
  | { type: 'trivia:updated'; trivia: ActiveTrivia | null }
  | { type: 'poll:updated'; poll: ActivePoll | null }
  | { type: 'scramble:updated'; scramble: ActiveScramble | null }
  | { type: 'boss:updated'; boss: ActiveBossRaid | null }
  | { type: 'challenge:updated'; challenge: ActiveChallenge | null }
  | { type: 'prediction:updated'; prediction: ActivePrediction | null }
  | { type: 'giveaway:updated'; giveaway: ActiveGiveaway | null }
  | { type: 'heist:updated'; heist: ActiveHeist | null }
  | { type: 'counters:updated'; counters: StreamCounter[] }
  | { type: 'goals:updated'; goals: StreamGoal[] }
  | { type: 'songs:updated'; songs: SongRequestItem[] }
  | { type: 'shoutout:show'; shoutout: ShoutoutCard }
  | { type: 'quotes:updated'; quotes: StreamQuote[] }
  | { type: 'modqueue:updated'; items: PendingModReply[] }
  | { type: 'stream:status'; status: StreamLiveStatus }
  | { type: 'pacing:updated'; pacing: PacingStatus }
  | { type: 'clip:created'; clip: CreatedClip }
  | { type: 'ai:error'; message: string };

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  releaseTag: string | null;
  releaseName: string | null;
  releaseUrl: string;
  repoUrl: string;
  releasesUrl: string;
  patchNotesUrl: string;
  publishedAt: string | null;
  patchNotes: string;
  patchNotesSource: 'github' | 'local';
  updateAvailable: boolean;
  hasPrebuiltAsset: boolean;
  assetName: string | null;
  assetSizeBytes: number | null;
  canApplyLocally: boolean;
  restartManaged: boolean;
  statusNote: string | null;
  checkedAt: string;
}

export interface UpdateApplyResult {
  ok: boolean;
  version: string;
  previousVersion: string;
  filesUpdated: number;
  dependenciesInstalled: boolean;
  restarting: boolean;
  message: string;
}
