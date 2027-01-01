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

export type PlatformId = 'twitch' | 'youtube' | 'tiktok' | 'kick';

export interface AvatarOption {
  id: string;
  name: string;
  role: string;
  imageUrl: string;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  {
    id: 'vanguard',
    name: 'Vanguard',
    role: 'Tactical Co-Host',
    imageUrl: '/src/assets/images/bruiser_avatar_vanguard_1797957724148.jpg',
  },
  {
    id: 'strategist',
    name: 'Strategist',
    role: 'Cyber Fox Analyst',
    imageUrl: '/src/assets/images/bruiser_avatar_strategist_1797957724919.jpg',
  },
  {
    id: 'phantom',
    name: 'Phantom',
    role: 'Precision Automaton',
    imageUrl: '/src/assets/images/bruiser_avatar_phantom_1797957724577.jpg',
  },
];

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
  ttsEnabled: boolean;
  ttsVoice: TtsVoiceName;
  ttsStyle: string;
  ttsSpeakingFreq: number;
  avatarId: string;
  currencyName: string;
  pointsPerMessage: number;
  globalCooldownSec: number;
  userCooldownSec: number;
  floodMaxMessages: number;
  floodWindowSec: number;
  blockedWords: string;
  restrictedTopics: string;
  twitchChannel: string;
  twitchAutoConnect?: boolean;
  youtubeVideoId: string;
  youtubeAutoConnect?: boolean;
  tiktokHandle: string;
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

export interface ViewerProfile {
  platform: PlatformId;
  userId: string;
  username: string;
  displayName: string;
  role: 'broadcaster' | 'moderator' | 'vip' | 'subscriber' | 'viewer';
  points: number;
  messageCount: number;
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

export type ServerWsEvent =
  | {
      type: 'state:sync';
      settings: BruiserSettings;
      twitch: TwitchStatus;
      accounts: PlatformAccountsStatus;
      usage: UsageSummary;
      avatarExpression: AvatarExpression;
      activeTrivia: ActiveTrivia | null;
    }
  | { type: 'chat:message'; entry: ChatLogEntry }
  | { type: 'avatar:state'; expression: AvatarExpression; speakingText?: string }
  | {
      type: 'tts:audio';
      audioBase64: string;
      mimeType: string;
      text: string;
      expression: AvatarExpression;
    }
  | {
      type: 'tts:speak';
      text: string;
      expression: AvatarExpression;
    }
  | { type: 'overlay:event'; notification: OverlayNotification }
  | { type: 'settings:updated'; settings: BruiserSettings }
  | { type: 'twitch:status'; twitch: TwitchStatus }
  | { type: 'accounts:status'; accounts: PlatformAccountsStatus }
  | { type: 'usage:updated'; usage: UsageSummary }
  | { type: 'trivia:updated'; trivia: ActiveTrivia | null }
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

