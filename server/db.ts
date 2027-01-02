import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type {
  AutomationRule,
  AvatarExpression,
  BruiserSettings,
  ChatLogEntry,
  CreatedClip,
  CustomCommand,
  CustomSoundEffect,
  ObsSceneRule,
  OverlayLayout,
  PlatformId,
  ScheduledTimer,
  SongRequestItem,
  StreamCounter,
  StreamGoal,
  StreamGoalType,
  StreamQuote,
  StreamRecap,
  TwitchRewardMapping,
  UsageLogEntry,
  UsageSummary,
  ViewerProfile,
  ViewerReward,
} from '../src/types/bruiser.ts';
import {
  computeViewerRank,
  DEFAULT_EVENTSUB_CONFIG,
  DEFAULT_OVERLAY_LAYOUTS,
  DEFAULT_TTS_READ_CATEGORIES,
  normalizeSettingsPatch,
  sanitizeOverlayLayout,
  sanitizeTtsReadCategories,
  type SanitizedConfigBundle,
} from './utils/logic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const APP_ROOT_DIR = path.resolve(__dirname, '..');
export const DEFAULT_DB_PATH = path.join(APP_ROOT_DIR, 'data', 'bruiser.db');

const MAX_CHAT_LOG_ROWS = 2000;
const MAX_USAGE_LOG_ROWS = 1000;

export const DEFAULT_SETTINGS: BruiserSettings = {
  botName: 'Bruiser',
  commandPrefix: '!',
  aiEnabled: true,
  emergencyMuted: false,
  aiProvider: 'gemini',
  model: 'gemma-4-26b-a4b-it',
  ollamaModel: 'llama3.2',
  personalityPreset: 'funny',
  customPersonalityPrompt:
    'Quick-witted gaming co-host with dry humor, hype energy during clutch moments, and zero robotic phrasing.',
  spontaneousChance: 0.12,
  responseLength: 'short',
  streamGame: '',
  streamTopic: '',
  ttsEnabled: true,
  ttsVoice: 'Fenrir',
  ttsStyle: 'Energetic, charismatic livestream co-host with crisp comedic timing',
  ttsSpeakingFreq: 1.0,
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
  globalCooldownSec: 12,
  userCooldownSec: 25,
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
  restrictedTopics: 'doxxing, self-harm, hate speech, illegal acts',
  safetyProfile: 'chill',
  modApprovalMode: false,
  autoLearnViewerMemory: true,
  voiceWakeWord: 'Hey Bruiser',
  voiceCmdCooldownSec: 3,
  onboardingCompleted: false,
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
  automodBlockSpam: true,
  shieldModeActive: false,
  greetFirstTimeChatters: true,
  greetReturningVips: true,
  autoShoutoutOnRaid: true,
  songRequestsEnabled: true,
  songMaxQueueSize: 15,
  multistreamRelayEnabled: false,
  multistreamBroadcastReplies: true,
  discordNotifyGoLive: true,
  discordNotifyClips: true,
  discordNotifyRecap: true,
};

export interface OAuthRecord {
  platform: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  accessToken: string;
  refreshToken: string;
  updatedAt: string;
}

class BruiserDatabase {
  private db: DatabaseSync;
  private dbPath: string;
  private chatInsertCount = 0;
  private usageInsertCount = 0;

  constructor(dbPath = DEFAULT_DB_PATH) {
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedDefaults();
  }

  /** Flush WAL frames cleanly into the main SQLite file (used before updates & graceful shutdown). */
  checkpoint(): void {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore checkpoint errors if already closed
    }
  }

  /** Create a safe point-in-time backup of bruiser.db before applying an in-app update. */
  backupBeforeUpdate(tag: string): string | null {
    try {
      this.checkpoint();
      const backupDir = path.join(path.dirname(this.dbPath), 'backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const safeTag = tag.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 40) || 'backup';
      const dest = path.join(backupDir, `bruiser-pre-${safeTag}-${Date.now()}.db`);
      fs.copyFileSync(this.dbPath, dest);
      // Keep only the 5 most recent pre-update backups
      const files = fs
        .readdirSync(backupDir)
        .filter((f) => f.endsWith('.db'))
        .map((f) => ({ name: f, mtime: fs.statSync(path.join(backupDir, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const old of files.slice(5)) {
        fs.unlinkSync(path.join(backupDir, old.name));
      }
      return dest;
    } catch {
      return null;
    }
  }

  getDatabaseDiagnostics(): { sizeKb: number; backupCount: number; latestBackupAt: string | null } {
    let sizeKb = 0;
    try {
      sizeKb = Math.round(fs.statSync(this.dbPath).size / 1024);
    } catch {
      sizeKb = 0;
    }
    const backupDir = path.join(path.dirname(this.dbPath), 'backups');
    let backupCount = 0;
    let latestBackupAt: string | null = null;
    try {
      if (fs.existsSync(backupDir)) {
        const files = fs
          .readdirSync(backupDir)
          .filter((f) => f.endsWith('.db'))
          .map((f) => fs.statSync(path.join(backupDir, f)).mtimeMs)
          .sort((a, b) => b - a);
        backupCount = files.length;
        if (files.length > 0) {
          latestBackupAt = new Date(files[0]).toISOString();
        }
      }
    } catch {
      // ignore
    }
    return { sizeKb, backupCount, latestBackupAt };
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS oauth_connections (
        platform TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL,
        avatar_url TEXT NOT NULL DEFAULT '',
        access_token TEXT NOT NULL,
        refresh_token TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS viewers (
        platform TEXT NOT NULL,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'viewer',
        points INTEGER NOT NULL DEFAULT 0,
        message_count INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        first_seen TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        PRIMARY KEY (platform, user_id)
      );

      CREATE TABLE IF NOT EXISTS custom_commands (
        name TEXT PRIMARY KEY,
        response TEXT NOT NULL,
        cooldown_sec REAL NOT NULL DEFAULT 5,
        enabled INTEGER NOT NULL DEFAULT 1,
        usage_count INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL DEFAULT 'system',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rewards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        cost INTEGER NOT NULL,
        description TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'custom',
        enabled INTEGER NOT NULL DEFAULT 1,
        redemptions INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS scheduled_timers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        message TEXT NOT NULL,
        interval_min INTEGER NOT NULL DEFAULT 15,
        min_chat_lines INTEGER NOT NULL DEFAULT 5,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_triggered_at TEXT
      );

      CREATE TABLE IF NOT EXISTS chat_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        platform TEXT NOT NULL,
        channel TEXT NOT NULL,
        author TEXT NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        is_bot INTEGER NOT NULL DEFAULT 0,
        expression TEXT NOT NULL DEFAULT 'idle',
        tokens INTEGER NOT NULL DEFAULT 0,
        latency_ms REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        model TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        latency_ms REAL NOT NULL DEFAULT 0,
        success INTEGER NOT NULL DEFAULT 1,
        error_message TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS clips (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        edit_url TEXT NOT NULL,
        created_by TEXT NOT NULL,
        channel TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS overlay_layouts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        layout_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS obs_scene_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scene_name TEXT NOT NULL,
        layout_id TEXT NOT NULL DEFAULT '',
        mute_ai INTEGER NOT NULL DEFAULT 0,
        sfx_id TEXT NOT NULL DEFAULT '',
        announcement TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS twitch_reward_mappings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reward_title TEXT NOT NULL,
        action_type TEXT NOT NULL DEFAULT 'ai_shoutout',
        action_target TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS custom_sfx (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        data_url TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS local_secrets (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS quotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT '',
        game TEXT NOT NULL DEFAULT '',
        added_by TEXT NOT NULL DEFAULT 'streamer',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS counters (
        name TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        value INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stream_goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        goal_type TEXT NOT NULL DEFAULT 'custom',
        current_value INTEGER NOT NULL DEFAULT 0,
        target_value INTEGER NOT NULL DEFAULT 100,
        enabled INTEGER NOT NULL DEFAULT 1,
        celebrated INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automation_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        trigger_type TEXT NOT NULL,
        trigger_value TEXT NOT NULL DEFAULT '',
        action_type TEXT NOT NULL,
        action_target TEXT NOT NULL DEFAULT '',
        cooldown_sec INTEGER NOT NULL DEFAULT 10,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_fired_at TEXT
      );

      CREATE TABLE IF NOT EXISTS song_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        query TEXT NOT NULL,
        requested_by TEXT NOT NULL,
        platform TEXT NOT NULL DEFAULT 'twitch',
        status TEXT NOT NULL DEFAULT 'queued',
        created_at TEXT NOT NULL
      );
    `);

    // Safe migration for watch_minutes column on existing v0.5.x databases
    try {
      this.db.exec('ALTER TABLE viewers ADD COLUMN watch_minutes INTEGER NOT NULL DEFAULT 0;');
    } catch {
      // Column already exists
    }
  }

  private seedDefaults(): void {
    const existingSettings = this.db
      .prepare('SELECT value_json FROM settings WHERE key = ?')
      .get('app_settings') as { value_json: string } | undefined;

    if (!existingSettings) {
      this.db
        .prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)')
        .run('app_settings', JSON.stringify(DEFAULT_SETTINGS));
    }

    const layoutCount = this.db
      .prepare('SELECT COUNT(*) as cnt FROM overlay_layouts')
      .get() as { cnt: number };

    if (layoutCount.cnt === 0) {
      const insertLayout = this.db.prepare(
        `INSERT INTO overlay_layouts (id, name, layout_json, updated_at) VALUES (?, ?, ?, ?)`,
      );
      for (const layout of DEFAULT_OVERLAY_LAYOUTS) {
        insertLayout.run(layout.id, layout.name, JSON.stringify(layout), layout.updatedAt);
      }
    }

    // Ensure local hotkey webhook token exists
    const existingToken = this.db
      .prepare('SELECT value FROM local_secrets WHERE key = ?')
      .get('webhook_token') as { value: string } | undefined;
    if (!existingToken) {
      this.db
        .prepare('INSERT INTO local_secrets (key, value) VALUES (?, ?)')
        .run('webhook_token', crypto.randomBytes(18).toString('hex'));
    }

    const cmdCount = this.db
      .prepare('SELECT COUNT(*) as cnt FROM custom_commands')
      .get() as { cnt: number };

    if (cmdCount.cnt === 0) {
      const now = new Date().toISOString();
      const insertCmd = this.db.prepare(`
        INSERT INTO custom_commands (name, response, cooldown_sec, enabled, usage_count, created_by, updated_at)
        VALUES (?, ?, ?, 1, 0, 'system', ?)
      `);
      insertCmd.run('ping', 'Bruiser AI is locked in and listening, {user}!', 4, now);
      insertCmd.run(
        'about',
        "I'm Bruiser AI — your live virtual co-host. Tag me, use {prefix}bot <prompt>, or jump into {prefix}trivia!",
        10,
        now,
      );
      insertCmd.run('lurk', 'Appreciate the lurk, {user}! Grab a drink and enjoy the stream.', 8, now);
    }

    const rewardCount = this.db
      .prepare('SELECT COUNT(*) as cnt FROM rewards')
      .get() as { cnt: number };

    if (rewardCount.cnt === 0) {
      const insertReward = this.db.prepare(`
        INSERT INTO rewards (title, cost, description, type, enabled, redemptions)
        VALUES (?, ?, ?, ?, 1, 0)
      `);
      insertReward.run(
        'Co-Host Shoutout',
        100,
        'Bruiser delivers a personalized live voice shoutout on stream.',
        'shoutout',
      );
      insertReward.run(
        'Roast Me Gently',
        200,
        'Bruiser roasts your chat persona in character.',
        'tts',
      );
      insertReward.run(
        'Hydration Check',
        150,
        'Triggers an on-screen hydration alert for the streamer.',
        'challenge',
      );
      insertReward.run(
        'Streamer Mini-Challenge',
        400,
        'AI invents an immediate 60-second gameplay challenge.',
        'challenge',
      );
    }

    const counterCount = this.db
      .prepare('SELECT COUNT(*) as cnt FROM counters')
      .get() as { cnt: number };
    if (counterCount.cnt === 0) {
      const now = new Date().toISOString();
      const insertCounter = this.db.prepare(
        'INSERT INTO counters (name, label, value, updated_at) VALUES (?, ?, 0, ?)',
      );
      insertCounter.run('deaths', 'Deaths', now);
      insertCounter.run('wins', 'Wins', now);
    }

    const goalCount = this.db
      .prepare('SELECT COUNT(*) as cnt FROM stream_goals')
      .get() as { cnt: number };
    if (goalCount.cnt === 0) {
      const now = new Date().toISOString();
      const insertGoal = this.db.prepare(
        `INSERT INTO stream_goals (title, goal_type, current_value, target_value, enabled, celebrated, updated_at)
         VALUES (?, ?, ?, ?, 1, 0, ?)`,
      );
      insertGoal.run('Follower Goal', 'followers', 0, 50, now);
      insertGoal.run('Sub Goal', 'subscribers', 0, 10, now);
    }
  }

  getSettings(): BruiserSettings {
    const row = this.db
      .prepare('SELECT value_json FROM settings WHERE key = ?')
      .get('app_settings') as { value_json: string } | undefined;

    if (!row) {
      return {
        ...DEFAULT_SETTINGS,
        eventSubConfig: { ...DEFAULT_EVENTSUB_CONFIG },
        ttsReadCategories: { ...DEFAULT_TTS_READ_CATEGORIES },
      };
    }
    try {
      const parsed = JSON.parse(row.value_json) as Partial<BruiserSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        eventSubConfig: {
          ...DEFAULT_EVENTSUB_CONFIG,
          ...(parsed.eventSubConfig || {}),
        },
        ttsReadCategories: sanitizeTtsReadCategories(
          parsed.ttsReadCategories,
          DEFAULT_TTS_READ_CATEGORIES,
        ),
      };
    } catch {
      return {
        ...DEFAULT_SETTINGS,
        eventSubConfig: { ...DEFAULT_EVENTSUB_CONFIG },
        ttsReadCategories: { ...DEFAULT_TTS_READ_CATEGORIES },
      };
    }
  }

  updateSettings(patch: Partial<BruiserSettings>): BruiserSettings {
    const current = this.getSettings();
    const safePatch = normalizeSettingsPatch(current, patch);
    const merged = { ...current, ...safePatch };
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
      )
      .run('app_settings', JSON.stringify(merged));
    return merged;
  }

  saveOAuthConnection(record: Omit<OAuthRecord, 'updatedAt'>): void {
    this.db
      .prepare(
        `INSERT INTO oauth_connections
          (platform, user_id, username, display_name, avatar_url, access_token, refresh_token, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(platform) DO UPDATE SET
           user_id = excluded.user_id,
           username = excluded.username,
           display_name = excluded.display_name,
           avatar_url = excluded.avatar_url,
           access_token = excluded.access_token,
           refresh_token = excluded.refresh_token,
           updated_at = excluded.updated_at`,
      )
      .run(
        record.platform,
        record.userId,
        record.username,
        record.displayName,
        record.avatarUrl,
        record.accessToken,
        record.refreshToken,
        new Date().toISOString(),
      );
  }

  getOAuthConnection(platform: string): OAuthRecord | null {
    const row = this.db
      .prepare('SELECT * FROM oauth_connections WHERE platform = ?')
      .get(platform) as
      | {
          platform: string;
          user_id: string;
          username: string;
          display_name: string;
          avatar_url: string;
          access_token: string;
          refresh_token: string;
          updated_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      platform: row.platform,
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      accessToken: row.access_token,
      refreshToken: row.refresh_token,
      updatedAt: row.updated_at,
    };
  }

  deleteOAuthConnection(platform: string): void {
    this.db.prepare('DELETE FROM oauth_connections WHERE platform = ?').run(platform);
  }

  upsertViewerActivity(params: {
    platform: PlatformId;
    userId: string;
    username: string;
    displayName: string;
    role: ViewerProfile['role'];
    pointsDelta: number;
  }): ViewerProfile {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO viewers
          (platform, user_id, username, display_name, role, points, message_count, notes, first_seen, last_seen)
         VALUES (?, ?, ?, ?, ?, ?, 1, '', ?, ?)
         ON CONFLICT(platform, user_id) DO UPDATE SET
           username = excluded.username,
           display_name = excluded.display_name,
           role = excluded.role,
           points = MAX(0, viewers.points + ?),
           message_count = viewers.message_count + 1,
           last_seen = excluded.last_seen`,
      )
      .run(
        params.platform,
        params.userId,
        params.username.toLowerCase(),
        params.displayName,
        params.role,
        Math.max(0, params.pointsDelta),
        now,
        now,
        params.pointsDelta,
      );

    return this.getViewer(params.platform, params.userId)!;
  }

  getViewer(platform: PlatformId, userId: string): ViewerProfile | null {
    const row = this.db
      .prepare('SELECT * FROM viewers WHERE platform = ? AND user_id = ?')
      .get(platform, userId) as
      | {
          platform: PlatformId;
          user_id: string;
          username: string;
          display_name: string;
          role: ViewerProfile['role'];
          points: number;
          message_count: number;
          watch_minutes?: number;
          notes: string;
          first_seen: string;
          last_seen: string;
        }
      | undefined;

    if (!row) return null;
    const watchMinutes = Number(row.watch_minutes || 0);
    return {
      platform: row.platform,
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      points: row.points,
      messageCount: row.message_count,
      watchMinutes,
      rank: computeViewerRank(watchMinutes, row.points).rank,
      notes: row.notes,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
    };
  }

  listViewers(limit = 50): ViewerProfile[] {
    const rows = this.db
      .prepare('SELECT * FROM viewers ORDER BY points DESC, message_count DESC LIMIT ?')
      .all(limit) as Array<{
      platform: PlatformId;
      user_id: string;
      username: string;
      display_name: string;
      role: ViewerProfile['role'];
      points: number;
      message_count: number;
      watch_minutes?: number;
      notes: string;
      first_seen: string;
      last_seen: string;
    }>;

    return rows.map((row) => {
      const watchMinutes = Number(row.watch_minutes || 0);
      return {
        platform: row.platform,
        userId: row.user_id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        points: row.points,
        messageCount: row.message_count,
        watchMinutes,
        rank: computeViewerRank(watchMinutes, row.points).rank,
        notes: row.notes,
        firstSeen: row.first_seen,
        lastSeen: row.last_seen,
      };
    });
  }

  updateViewerMemory(
    platform: PlatformId,
    userId: string,
    notes: string,
    points?: number,
  ): ViewerProfile | null {
    if (typeof points === 'number') {
      this.db
        .prepare('UPDATE viewers SET notes = ?, points = ? WHERE platform = ? AND user_id = ?')
        .run(notes, Math.max(0, Math.round(points)), platform, userId);
    } else {
      this.db
        .prepare('UPDATE viewers SET notes = ? WHERE platform = ? AND user_id = ?')
        .run(notes, platform, userId);
    }
    return this.getViewer(platform, userId);
  }

  adjustViewerPoints(platform: PlatformId, userId: string, delta: number): ViewerProfile | null {
    this.db
      .prepare('UPDATE viewers SET points = MAX(0, points + ?) WHERE platform = ? AND user_id = ?')
      .run(Math.round(delta), platform, userId);
    return this.getViewer(platform, userId);
  }

  addViewerWatchTime(
    platform: PlatformId,
    userId: string,
    minutesDelta: number,
    pointsDelta = 0,
  ): ViewerProfile | null {
    this.db
      .prepare(
        'UPDATE viewers SET watch_minutes = MAX(0, watch_minutes + ?), points = MAX(0, points + ?) WHERE platform = ? AND user_id = ?',
      )
      .run(Math.max(0, Math.round(minutesDelta)), Math.round(pointsDelta), platform, userId);
    return this.getViewer(platform, userId);
  }

  listCommands(): CustomCommand[] {
    const rows = this.db
      .prepare('SELECT * FROM custom_commands ORDER BY name ASC')
      .all() as Array<{
      name: string;
      response: string;
      cooldown_sec: number;
      enabled: number;
      usage_count: number;
      created_by: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      name: r.name,
      response: r.response,
      cooldownSec: r.cooldown_sec,
      enabled: Boolean(r.enabled),
      usageCount: r.usage_count,
      createdBy: r.created_by,
      updatedAt: r.updated_at,
    }));
  }

  private normalizeCommandName(name: string): string {
    const prefix = this.getSettings().commandPrefix || '!';
    let clean = name.trim();
    if (prefix && clean.startsWith(prefix)) {
      clean = clean.slice(prefix.length);
    }
    return clean.replace(/^[!?$./]+/, '').toLowerCase();
  }

  getCommand(name: string): CustomCommand | null {
    const clean = this.normalizeCommandName(name);
    const r = this.db
      .prepare('SELECT * FROM custom_commands WHERE name = ?')
      .get(clean) as
      | {
          name: string;
          response: string;
          cooldown_sec: number;
          enabled: number;
          usage_count: number;
          created_by: string;
          updated_at: string;
        }
      | undefined;

    if (!r) return null;
    return {
      name: r.name,
      response: r.response,
      cooldownSec: r.cooldown_sec,
      enabled: Boolean(r.enabled),
      usageCount: r.usage_count,
      createdBy: r.created_by,
      updatedAt: r.updated_at,
    };
  }

  upsertCommand(params: {
    name: string;
    response: string;
    cooldownSec?: number;
    enabled?: boolean;
    createdBy?: string;
  }): CustomCommand {
    const clean = this.normalizeCommandName(params.name);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO custom_commands (name, response, cooldown_sec, enabled, usage_count, created_by, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           response = excluded.response,
           cooldown_sec = excluded.cooldown_sec,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at`,
      )
      .run(
        clean,
        params.response.trim(),
        params.cooldownSec ?? 5,
        params.enabled === false ? 0 : 1,
        params.createdBy ?? 'streamer',
        now,
      );
    return this.getCommand(clean)!;
  }

  incrementCommandUsage(name: string): void {
    this.db
      .prepare('UPDATE custom_commands SET usage_count = usage_count + 1 WHERE name = ?')
      .run(name.toLowerCase());
  }

  deleteCommand(name: string): boolean {
    const clean = this.normalizeCommandName(name);
    const res = this.db.prepare('DELETE FROM custom_commands WHERE name = ?').run(clean);
    return res.changes > 0;
  }

  listRewards(): ViewerReward[] {
    const rows = this.db
      .prepare('SELECT * FROM rewards ORDER BY cost ASC')
      .all() as Array<{
      id: number;
      title: string;
      cost: number;
      description: string;
      type: ViewerReward['type'];
      enabled: number;
      redemptions: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      cost: r.cost,
      description: r.description,
      type: r.type,
      enabled: Boolean(r.enabled),
      redemptions: r.redemptions,
    }));
  }

  createReward(params: Omit<ViewerReward, 'id' | 'redemptions'>): ViewerReward {
    const res = this.db
      .prepare(
        `INSERT INTO rewards (title, cost, description, type, enabled, redemptions)
         VALUES (?, ?, ?, ?, ?, 0)`,
      )
      .run(
        params.title.trim(),
        Math.max(1, Math.round(params.cost)),
        params.description.trim(),
        params.type,
        params.enabled ? 1 : 0,
      );
    const id = Number(res.lastInsertRowid);
    return this.listRewards().find((r) => r.id === id)!;
  }

  updateReward(
    id: number,
    patch: Partial<Omit<ViewerReward, 'id' | 'redemptions'>>,
  ): ViewerReward | null {
    const existing = this.listRewards().find((r) => r.id === id);
    if (!existing) return null;
    const next = {
      title: typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim() : existing.title,
      cost: typeof patch.cost === 'number' && Number.isFinite(patch.cost) ? Math.max(1, Math.round(patch.cost)) : existing.cost,
      description:
        typeof patch.description === 'string' && patch.description.trim()
          ? patch.description.trim()
          : existing.description,
      type: patch.type ?? existing.type,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : existing.enabled,
    };
    this.db
      .prepare(
        `UPDATE rewards
         SET title = ?, cost = ?, description = ?, type = ?, enabled = ?
         WHERE id = ?`,
      )
      .run(next.title, next.cost, next.description, next.type, next.enabled ? 1 : 0, id);
    return this.listRewards().find((r) => r.id === id) ?? null;
  }

  deleteReward(id: number): boolean {
    const res = this.db.prepare('DELETE FROM rewards WHERE id = ?').run(id);
    return res.changes > 0;
  }

  incrementRewardRedemption(id: number): void {
    this.db
      .prepare('UPDATE rewards SET redemptions = redemptions + 1 WHERE id = ?')
      .run(id);
  }

  // -------------------------------------------------------------------------
  // Scheduled Chat Timers
  // -------------------------------------------------------------------------

  listTimers(): ScheduledTimer[] {
    const rows = this.db
      .prepare('SELECT * FROM scheduled_timers ORDER BY id ASC')
      .all() as Array<{
      id: number;
      name: string;
      message: string;
      interval_min: number;
      min_chat_lines: number;
      enabled: number;
      last_triggered_at: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      message: r.message,
      intervalMin: r.interval_min,
      minChatLines: r.min_chat_lines,
      enabled: Boolean(r.enabled),
      lastTriggeredAt: r.last_triggered_at,
    }));
  }

  createTimer(params: Omit<ScheduledTimer, 'id' | 'lastTriggeredAt'>): ScheduledTimer {
    const res = this.db
      .prepare(
        `INSERT INTO scheduled_timers (name, message, interval_min, min_chat_lines, enabled, last_triggered_at)
         VALUES (?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        params.name.trim(),
        params.message.trim(),
        Math.max(1, Math.min(240, Math.round(params.intervalMin))),
        Math.max(0, Math.min(500, Math.round(params.minChatLines))),
        params.enabled ? 1 : 0,
      );
    const id = Number(res.lastInsertRowid);
    return this.listTimers().find((t) => t.id === id)!;
  }

  updateTimer(
    id: number,
    patch: Partial<Omit<ScheduledTimer, 'id' | 'lastTriggeredAt'>>,
  ): ScheduledTimer | null {
    const existing = this.listTimers().find((t) => t.id === id);
    if (!existing) return null;
    const next = {
      name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : existing.name,
      message:
        typeof patch.message === 'string' && patch.message.trim()
          ? patch.message.trim()
          : existing.message,
      intervalMin:
        typeof patch.intervalMin === 'number' && Number.isFinite(patch.intervalMin)
          ? Math.max(1, Math.min(240, Math.round(patch.intervalMin)))
          : existing.intervalMin,
      minChatLines:
        typeof patch.minChatLines === 'number' && Number.isFinite(patch.minChatLines)
          ? Math.max(0, Math.min(500, Math.round(patch.minChatLines)))
          : existing.minChatLines,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : existing.enabled,
    };
    this.db
      .prepare(
        `UPDATE scheduled_timers
         SET name = ?, message = ?, interval_min = ?, min_chat_lines = ?, enabled = ?
         WHERE id = ?`,
      )
      .run(next.name, next.message, next.intervalMin, next.minChatLines, next.enabled ? 1 : 0, id);
    return this.listTimers().find((t) => t.id === id) ?? null;
  }

  markTimerTriggered(id: number): void {
    this.db
      .prepare('UPDATE scheduled_timers SET last_triggered_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
  }

  deleteTimer(id: number): boolean {
    const res = this.db.prepare('DELETE FROM scheduled_timers WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // -------------------------------------------------------------------------
  // Config Import
  // -------------------------------------------------------------------------

  importConfigBundle(bundle: SanitizedConfigBundle): {
    settings: BruiserSettings;
    commandsImported: number;
    rewardsImported: number;
    timersImported: number;
  } {
    const settings = this.updateSettings(bundle.settings);

    for (const cmd of bundle.commands) {
      this.upsertCommand({
        name: cmd.name,
        response: cmd.response,
        cooldownSec: cmd.cooldownSec,
        enabled: cmd.enabled,
        createdBy: 'import',
      });
    }

    if (bundle.rewards.length > 0) {
      this.db.prepare('DELETE FROM rewards').run();
      for (const r of bundle.rewards) {
        this.createReward(r);
      }
    }

    if (bundle.timers.length > 0) {
      this.db.prepare('DELETE FROM scheduled_timers').run();
      for (const t of bundle.timers) {
        this.createTimer(t);
      }
    }

    return {
      settings,
      commandsImported: bundle.commands.length,
      rewardsImported: bundle.rewards.length,
      timersImported: bundle.timers.length,
    };
  }

  // -------------------------------------------------------------------------
  // Chat & Usage Logs (with automatic retention pruning)
  // -------------------------------------------------------------------------

  addChatLog(entry: Omit<ChatLogEntry, 'id' | 'createdAt'>): ChatLogEntry {
    const createdAt = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO chat_logs (platform, channel, author, role, text, is_bot, expression, tokens, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.platform,
        entry.channel,
        entry.author,
        entry.role,
        entry.text,
        entry.isBot ? 1 : 0,
        entry.expression,
        entry.tokens,
        entry.latencyMs,
        createdAt,
      );

    this.chatInsertCount += 1;
    if (this.chatInsertCount % 50 === 0) {
      this.db
        .prepare(
          `DELETE FROM chat_logs WHERE id NOT IN (SELECT id FROM chat_logs ORDER BY id DESC LIMIT ?)`,
        )
        .run(MAX_CHAT_LOG_ROWS);
    }

    return {
      id: Number(res.lastInsertRowid),
      createdAt,
      ...entry,
    };
  }

  getRecentChatLogs(limit = 80): ChatLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_logs ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<{
      id: number;
      platform: PlatformId;
      channel: string;
      author: string;
      role: string;
      text: string;
      is_bot: number;
      expression: AvatarExpression;
      tokens: number;
      latency_ms: number;
      created_at: string;
    }>;

    return rows.reverse().map((r) => ({
      id: r.id,
      platform: r.platform,
      channel: r.channel,
      author: r.author,
      role: r.role,
      text: r.text,
      isBot: Boolean(r.is_bot),
      expression: r.expression,
      tokens: r.tokens,
      latencyMs: r.latency_ms,
      createdAt: r.created_at,
    }));
  }

  clearChatLogs(): void {
    this.db.prepare('DELETE FROM chat_logs').run();
  }

  logAiUsage(params: {
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    latencyMs: number;
    success: boolean;
    errorMessage?: string | null;
  }): void {
    this.db
      .prepare(
        `INSERT INTO ai_usage (model, prompt_tokens, completion_tokens, total_tokens, latency_ms, success, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        params.model,
        params.promptTokens,
        params.completionTokens,
        params.totalTokens,
        Math.round(params.latencyMs),
        params.success ? 1 : 0,
        params.errorMessage ?? null,
        new Date().toISOString(),
      );

    this.usageInsertCount += 1;
    if (this.usageInsertCount % 50 === 0) {
      this.db
        .prepare(
          `DELETE FROM ai_usage WHERE id NOT IN (SELECT id FROM ai_usage ORDER BY id DESC LIMIT ?)`,
        )
        .run(MAX_USAGE_LOG_ROWS);
    }
  }

  getUsageSummary(): UsageSummary {
    const row = this.db
      .prepare(
        `SELECT
           COUNT(*) as total_requests,
           SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) as successful_requests,
           COALESCE(SUM(prompt_tokens), 0) as prompt_tokens,
           COALESCE(SUM(completion_tokens), 0) as completion_tokens,
           COALESCE(SUM(total_tokens), 0) as total_tokens,
           COALESCE(AVG(latency_ms), 0) as avg_latency_ms
         FROM ai_usage`,
      )
      .get() as {
      total_requests: number;
      successful_requests: number | null;
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens: number;
      avg_latency_ms: number;
    };

    return {
      totalRequests: Number(row.total_requests || 0),
      successfulRequests: Number(row.successful_requests || 0),
      promptTokens: Number(row.prompt_tokens || 0),
      completionTokens: Number(row.completion_tokens || 0),
      totalTokens: Number(row.total_tokens || 0),
      avgLatencyMs: Math.round(Number(row.avg_latency_ms || 0)),
    };
  }

  getRecentUsageLogs(limit = 30): UsageLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM ai_usage ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<{
      id: number;
      model: string;
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens: number;
      latency_ms: number;
      success: number;
      error_message: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      model: r.model,
      promptTokens: r.prompt_tokens,
      completionTokens: r.completion_tokens,
      totalTokens: r.total_tokens,
      latencyMs: r.latency_ms,
      success: Boolean(r.success),
      errorMessage: r.error_message,
      createdAt: r.created_at,
    }));
  }

  saveClip(clip: CreatedClip): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO clips (id, url, edit_url, created_by, channel, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(clip.id, clip.url, clip.editUrl, clip.createdBy, clip.channel, clip.createdAt);
  }

  listClips(limit = 20): CreatedClip[] {
    const rows = this.db
      .prepare('SELECT * FROM clips ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<{
      id: string;
      url: string;
      edit_url: string;
      created_by: string;
      channel: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      url: r.url,
      editUrl: r.edit_url,
      createdBy: r.created_by,
      channel: r.channel,
      createdAt: r.created_at,
    }));
  }

  // ---- Overlay Layouts ----
  listOverlayLayouts(): OverlayLayout[] {
    const rows = this.db
      .prepare('SELECT layout_json FROM overlay_layouts ORDER BY updated_at ASC')
      .all() as Array<{ layout_json: string }>;
    if (rows.length === 0) return [...DEFAULT_OVERLAY_LAYOUTS];
    const parsed: OverlayLayout[] = [];
    for (const row of rows) {
      try {
        parsed.push(sanitizeOverlayLayout(JSON.parse(row.layout_json) as Partial<OverlayLayout>));
      } catch {
        // Skip malformed row
      }
    }
    return parsed.length > 0 ? parsed : [...DEFAULT_OVERLAY_LAYOUTS];
  }

  getOverlayLayout(id: string): OverlayLayout {
    const row = this.db
      .prepare('SELECT layout_json FROM overlay_layouts WHERE id = ?')
      .get(id) as { layout_json: string } | undefined;
    if (row) {
      try {
        return sanitizeOverlayLayout(JSON.parse(row.layout_json) as Partial<OverlayLayout>);
      } catch {
        // Fallback below
      }
    }
    return this.listOverlayLayouts()[0] || DEFAULT_OVERLAY_LAYOUTS[0];
  }

  saveOverlayLayout(input: Partial<OverlayLayout>): OverlayLayout {
    const existing = input.id
      ? (this.db.prepare('SELECT layout_json FROM overlay_layouts WHERE id = ?').get(input.id) as
          | { layout_json: string }
          | undefined)
      : undefined;
    const base = existing
      ? sanitizeOverlayLayout(JSON.parse(existing.layout_json) as Partial<OverlayLayout>)
      : DEFAULT_OVERLAY_LAYOUTS[0];
    const clean = sanitizeOverlayLayout(input, base);
    this.db
      .prepare(
        `INSERT OR REPLACE INTO overlay_layouts (id, name, layout_json, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(clean.id, clean.name, JSON.stringify(clean), clean.updatedAt);
    return clean;
  }

  deleteOverlayLayout(id: string): boolean {
    if (id === 'default-stage') return false;
    const res = this.db.prepare('DELETE FROM overlay_layouts WHERE id = ?').run(id);
    if (res.changes > 0) {
      const current = this.getSettings();
      if (current.activeOverlayLayoutId === id) {
        this.updateSettings({ activeOverlayLayoutId: 'default-stage' });
      }
    }
    return res.changes > 0;
  }

  // ---- OBS / Streamlabs Scene Rules ----
  listObsSceneRules(): ObsSceneRule[] {
    const rows = this.db
      .prepare('SELECT * FROM obs_scene_rules ORDER BY id ASC')
      .all() as Array<{
      id: number;
      scene_name: string;
      layout_id: string;
      mute_ai: number;
      sfx_id: string;
      announcement: string;
      enabled: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      sceneName: r.scene_name,
      layoutId: r.layout_id,
      muteAi: Boolean(r.mute_ai),
      sfxId: r.sfx_id,
      announcement: r.announcement,
      enabled: Boolean(r.enabled),
    }));
  }

  upsertObsSceneRule(params: {
    id?: number;
    sceneName: string;
    layoutId?: string;
    muteAi?: boolean;
    sfxId?: string;
    announcement?: string;
    enabled?: boolean;
  }): ObsSceneRule {
    const sceneName = params.sceneName.trim().slice(0, 120);
    const layoutId = (params.layoutId || '').trim().slice(0, 60);
    const muteAi = params.muteAi ? 1 : 0;
    const sfxId = (params.sfxId || '').trim().slice(0, 60);
    const announcement = (params.announcement || '').trim().slice(0, 280);
    const enabled = params.enabled === false ? 0 : 1;

    if (params.id) {
      this.db
        .prepare(
          `UPDATE obs_scene_rules
           SET scene_name = ?, layout_id = ?, mute_ai = ?, sfx_id = ?, announcement = ?, enabled = ?
           WHERE id = ?`,
        )
        .run(sceneName, layoutId, muteAi, sfxId, announcement, enabled, params.id);
      return this.listObsSceneRules().find((r) => r.id === params.id)!;
    }

    const res = this.db
      .prepare(
        `INSERT INTO obs_scene_rules (scene_name, layout_id, mute_ai, sfx_id, announcement, enabled)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(sceneName, layoutId, muteAi, sfxId, announcement, enabled);
    return this.listObsSceneRules().find((r) => r.id === Number(res.lastInsertRowid))!;
  }

  deleteObsSceneRule(id: number): boolean {
    const res = this.db.prepare('DELETE FROM obs_scene_rules WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ---- Twitch Channel Points Mappings ----
  listTwitchRewardMappings(): TwitchRewardMapping[] {
    const rows = this.db
      .prepare('SELECT * FROM twitch_reward_mappings ORDER BY id ASC')
      .all() as Array<{
      id: number;
      reward_title: string;
      action_type: TwitchRewardMapping['actionType'];
      action_target: string;
      enabled: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      rewardTitle: r.reward_title,
      actionType: r.action_type,
      actionTarget: r.action_target,
      enabled: Boolean(r.enabled),
    }));
  }

  upsertTwitchRewardMapping(params: {
    id?: number;
    rewardTitle: string;
    actionType: TwitchRewardMapping['actionType'];
    actionTarget?: string;
    enabled?: boolean;
  }): TwitchRewardMapping {
    const title = params.rewardTitle.trim().slice(0, 120);
    const target = (params.actionTarget || '').trim().slice(0, 120);
    const enabled = params.enabled === false ? 0 : 1;
    if (params.id) {
      this.db
        .prepare(
          `UPDATE twitch_reward_mappings SET reward_title = ?, action_type = ?, action_target = ?, enabled = ? WHERE id = ?`,
        )
        .run(title, params.actionType, target, enabled, params.id);
      return this.listTwitchRewardMappings().find((m) => m.id === params.id)!;
    }
    const res = this.db
      .prepare(
        `INSERT INTO twitch_reward_mappings (reward_title, action_type, action_target, enabled) VALUES (?, ?, ?, ?)`,
      )
      .run(title, params.actionType, target, enabled);
    return this.listTwitchRewardMappings().find((m) => m.id === Number(res.lastInsertRowid))!;
  }

  deleteTwitchRewardMapping(id: number): boolean {
    const res = this.db.prepare('DELETE FROM twitch_reward_mappings WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ---- Custom Soundboard SFX ----
  listCustomSfx(): CustomSoundEffect[] {
    const rows = this.db
      .prepare('SELECT id, name, data_url, created_at FROM custom_sfx ORDER BY created_at DESC')
      .all() as Array<{ id: string; name: string; data_url: string; created_at: string }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      dataUrl: r.data_url,
      createdAt: r.created_at,
    }));
  }

  getCustomSfx(id: string): CustomSoundEffect | null {
    const r = this.db
      .prepare('SELECT id, name, data_url, created_at FROM custom_sfx WHERE id = ?')
      .get(id) as { id: string; name: string; data_url: string; created_at: string } | undefined;
    if (!r) return null;
    return { id: r.id, name: r.name, dataUrl: r.data_url, createdAt: r.created_at };
  }

  saveCustomSfx(params: { name: string; dataUrl: string }): CustomSoundEffect {
    const id = `sfx-${crypto.randomBytes(6).toString('hex')}`;
    const name = params.name.trim().slice(0, 48) || 'Custom SFX';
    const createdAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO custom_sfx (id, name, data_url, created_at) VALUES (?, ?, ?, ?)')
      .run(id, name, params.dataUrl, createdAt);
    return { id, name, dataUrl: params.dataUrl, createdAt };
  }

  deleteCustomSfx(id: string): boolean {
    const res = this.db.prepare('DELETE FROM custom_sfx WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ---- Local Server-Only Secrets (OBS password & Stream Deck webhook token) ----
  getLocalSecret(key: string): string {
    const row = this.db
      .prepare('SELECT value FROM local_secrets WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row?.value ?? '';
  }

  setLocalSecret(key: string, value: string): void {
    if (!value) {
      this.db.prepare('DELETE FROM local_secrets WHERE key = ?').run(key);
      return;
    }
    this.db
      .prepare('INSERT OR REPLACE INTO local_secrets (key, value) VALUES (?, ?)')
      .run(key, value);
  }

  getWebhookToken(): string {
    let token = this.getLocalSecret('webhook_token');
    if (!token) {
      token = crypto.randomBytes(18).toString('hex');
      this.setLocalSecret('webhook_token', token);
    }
    return token;
  }

  rotateWebhookToken(): string {
    const token = crypto.randomBytes(18).toString('hex');
    this.setLocalSecret('webhook_token', token);
    return token;
  }

  // ---- Stream Summary & Highlight Recap ----
  getStreamRecap(startedAt: string | null, endedAt: string | null): StreamRecap {
    const sinceIso = startedAt || new Date(Date.now() - 6 * 3_600_000).toISOString();
    const logs = this.db
      .prepare(
        `SELECT author, text, is_bot, expression, created_at FROM chat_logs WHERE created_at >= ? ORDER BY id ASC`,
      )
      .all(sinceIso) as Array<{
      author: string;
      text: string;
      is_bot: number;
      expression: string;
      created_at: string;
    }>;

    const totalMessages = logs.length;
    const botReplies = logs.filter((l) => Boolean(l.is_bot)).length;
    const chatters = new Set(logs.filter((l) => !l.is_bot).map((l) => l.author));
    const topChatters = this.listViewers(5).map((v) => ({
      displayName: v.displayName,
      messageCount: v.messageCount,
      points: v.points,
    }));

    const clips = this.listClips(10).filter((c) => c.createdAt >= sinceIso);
    const usage = this.getUsageSummary();
    const standoutMoments = logs
      .filter((l) => Boolean(l.is_bot) && (l.expression === 'hyped' || l.expression === 'sarcastic'))
      .slice(-5)
      .map((l) => l.text);

    const startMs = startedAt ? Date.parse(startedAt) : Date.now() - 60_000;
    const endMs = endedAt ? Date.parse(endedAt) : Date.now();
    const durationMinutes = Math.max(1, Math.round((endMs - startMs) / 60_000));

    return {
      generatedAt: new Date().toISOString(),
      startedAt,
      endedAt,
      durationMinutes,
      totalMessages,
      botReplies,
      uniqueChatters: chatters.size,
      topChatters,
      clipsCreated: clips.length,
      recentClips: clips,
      aiTotalTokens: usage.totalTokens,
      aiRequests: usage.successfulRequests,
      standoutMoments,
    };
  }

  // ---- Quotes Database ----
  listQuotes(limit = 100): StreamQuote[] {
    const rows = this.db
      .prepare('SELECT * FROM quotes ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<{
      id: number;
      text: string;
      author: string;
      game: string;
      added_by: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      text: r.text,
      author: r.author,
      game: r.game,
      addedBy: r.added_by,
      createdAt: r.created_at,
    }));
  }

  getQuote(id: number): StreamQuote | null {
    const r = this.db.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as
      | { id: number; text: string; author: string; game: string; added_by: string; created_at: string }
      | undefined;
    if (!r) return null;
    return {
      id: r.id,
      text: r.text,
      author: r.author,
      game: r.game,
      addedBy: r.added_by,
      createdAt: r.created_at,
    };
  }

  getRandomQuote(): StreamQuote | null {
    const r = this.db.prepare('SELECT * FROM quotes ORDER BY RANDOM() LIMIT 1').get() as
      | { id: number; text: string; author: string; game: string; added_by: string; created_at: string }
      | undefined;
    if (!r) return null;
    return {
      id: r.id,
      text: r.text,
      author: r.author,
      game: r.game,
      addedBy: r.added_by,
      createdAt: r.created_at,
    };
  }

  addQuote(params: { text: string; author?: string; game?: string; addedBy?: string }): StreamQuote {
    const text = params.text.trim().slice(0, 320);
    const author = (params.author || '').trim().slice(0, 60);
    const game = (params.game || '').trim().slice(0, 80);
    const addedBy = (params.addedBy || 'streamer').trim().slice(0, 60);
    const createdAt = new Date().toISOString();
    const res = this.db
      .prepare('INSERT INTO quotes (text, author, game, added_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(text, author, game, addedBy, createdAt);
    return {
      id: Number(res.lastInsertRowid),
      text,
      author,
      game,
      addedBy,
      createdAt,
    };
  }

  deleteQuote(id: number): boolean {
    const res = this.db.prepare('DELETE FROM quotes WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ---- Stream Counters ----
  listCounters(): StreamCounter[] {
    const rows = this.db
      .prepare('SELECT name, label, value, updated_at FROM counters ORDER BY name ASC')
      .all() as Array<{ name: string; label: string; value: number; updated_at: string }>;
    return rows.map((r) => ({
      name: r.name,
      label: r.label,
      value: r.value,
      updatedAt: r.updated_at,
    }));
  }

  getCounter(name: string): StreamCounter | null {
    const clean = name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!clean) return null;
    const r = this.db
      .prepare('SELECT name, label, value, updated_at FROM counters WHERE name = ?')
      .get(clean) as { name: string; label: string; value: number; updated_at: string } | undefined;
    if (!r) return null;
    return { name: r.name, label: r.label, value: r.value, updatedAt: r.updated_at };
  }

  upsertCounter(name: string, label?: string, value?: number): StreamCounter {
    const clean = name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'counter';
    const existing = this.getCounter(clean);
    const finalLabel = (label || existing?.label || clean.charAt(0).toUpperCase() + clean.slice(1)).trim().slice(0, 40);
    const finalVal = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : (existing?.value ?? 0);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO counters (name, label, value, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET label = excluded.label, value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(clean, finalLabel, finalVal, now);
    return { name: clean, label: finalLabel, value: finalVal, updatedAt: now };
  }

  incrementCounter(name: string, delta = 1): StreamCounter {
    const clean = name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'counter';
    const existing = this.getCounter(clean);
    const nextVal = Math.max(0, (existing?.value ?? 0) + Math.round(delta));
    return this.upsertCounter(clean, existing?.label, nextVal);
  }

  deleteCounter(name: string): boolean {
    const clean = name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const res = this.db.prepare('DELETE FROM counters WHERE name = ?').run(clean);
    return res.changes > 0;
  }

  // ---- Stream Goals ----
  listStreamGoals(): StreamGoal[] {
    const rows = this.db
      .prepare('SELECT * FROM stream_goals ORDER BY id ASC')
      .all() as Array<{
      id: number;
      title: string;
      goal_type: StreamGoalType;
      current_value: number;
      target_value: number;
      enabled: number;
      celebrated: number;
      updated_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      goalType: r.goal_type,
      currentValue: r.current_value,
      targetValue: r.target_value,
      enabled: Boolean(r.enabled),
      celebrated: Boolean(r.celebrated),
      updatedAt: r.updated_at,
    }));
  }

  upsertStreamGoal(params: {
    id?: number;
    title: string;
    goalType: StreamGoalType;
    currentValue?: number;
    targetValue: number;
    enabled?: boolean;
  }): StreamGoal {
    const title = params.title.trim().slice(0, 60) || 'Stream Goal';
    const target = Math.max(1, Math.round(params.targetValue || 10));
    const current = Math.max(0, Math.round(params.currentValue ?? 0));
    const enabled = params.enabled === false ? 0 : 1;
    const now = new Date().toISOString();
    if (params.id) {
      this.db
        .prepare(
          `UPDATE stream_goals SET title = ?, goal_type = ?, current_value = ?, target_value = ?, enabled = ?, celebrated = CASE WHEN ? < ? THEN 0 ELSE celebrated END, updated_at = ? WHERE id = ?`,
        )
        .run(title, params.goalType, current, target, enabled, current, target, now, params.id);
      return this.listStreamGoals().find((g) => g.id === params.id)!;
    }
    const res = this.db
      .prepare(
        `INSERT INTO stream_goals (title, goal_type, current_value, target_value, enabled, celebrated, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
      )
      .run(title, params.goalType, current, target, enabled, now);
    return this.listStreamGoals().find((g) => g.id === Number(res.lastInsertRowid))!;
  }

  incrementStreamGoalsByType(goalType: StreamGoalType, delta = 1): { goals: StreamGoal[]; newlyCompleted: StreamGoal[] } {
    const now = new Date().toISOString();
    const matching = this.listStreamGoals().filter((g) => g.enabled && g.goalType === goalType);
    const newlyCompleted: StreamGoal[] = [];
    for (const g of matching) {
      const nextVal = Math.max(0, g.currentValue + Math.round(delta));
      const justReached = !g.celebrated && nextVal >= g.targetValue;
      this.db
        .prepare('UPDATE stream_goals SET current_value = ?, celebrated = ?, updated_at = ? WHERE id = ?')
        .run(nextVal, justReached || g.celebrated ? 1 : 0, now, g.id);
      if (justReached) {
        newlyCompleted.push({ ...g, currentValue: nextVal, celebrated: true, updatedAt: now });
      }
    }
    return { goals: this.listStreamGoals(), newlyCompleted };
  }

  deleteStreamGoal(id: number): boolean {
    const res = this.db.prepare('DELETE FROM stream_goals WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ---- Automation Rules (When X -> Do Y) ----
  listAutomationRules(): AutomationRule[] {
    const rows = this.db
      .prepare('SELECT * FROM automation_rules ORDER BY id ASC')
      .all() as Array<{
      id: number;
      name: string;
      trigger_type: AutomationRule['triggerType'];
      trigger_value: string;
      action_type: AutomationRule['actionType'];
      action_target: string;
      cooldown_sec: number;
      enabled: number;
      last_fired_at: string | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      triggerType: r.trigger_type,
      triggerValue: r.trigger_value,
      actionType: r.action_type,
      actionTarget: r.action_target,
      cooldownSec: r.cooldown_sec,
      enabled: Boolean(r.enabled),
      lastFiredAt: r.last_fired_at,
    }));
  }

  upsertAutomationRule(params: {
    id?: number;
    name: string;
    triggerType: AutomationRule['triggerType'];
    triggerValue?: string;
    actionType: AutomationRule['actionType'];
    actionTarget: string;
    cooldownSec?: number;
    enabled?: boolean;
  }): AutomationRule {
    const name = params.name.trim().slice(0, 60) || 'Automation Rule';
    const triggerValue = (params.triggerValue || '').trim().slice(0, 120);
    const actionTarget = (params.actionTarget || '').trim().slice(0, 240);
    const cooldownSec = Math.max(0, Math.min(3600, Math.round(params.cooldownSec ?? 10)));
    const enabled = params.enabled === false ? 0 : 1;

    if (params.id) {
      this.db
        .prepare(
          `UPDATE automation_rules
           SET name = ?, trigger_type = ?, trigger_value = ?, action_type = ?, action_target = ?, cooldown_sec = ?, enabled = ?
           WHERE id = ?`,
        )
        .run(name, params.triggerType, triggerValue, params.actionType, actionTarget, cooldownSec, enabled, params.id);
      return this.listAutomationRules().find((r) => r.id === params.id)!;
    }
    const res = this.db
      .prepare(
        `INSERT INTO automation_rules (name, trigger_type, trigger_value, action_type, action_target, cooldown_sec, enabled, last_fired_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(name, params.triggerType, triggerValue, params.actionType, actionTarget, cooldownSec, enabled);
    return this.listAutomationRules().find((r) => r.id === Number(res.lastInsertRowid))!;
  }

  markAutomationFired(id: number): void {
    this.db
      .prepare('UPDATE automation_rules SET last_fired_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
  }

  deleteAutomationRule(id: number): boolean {
    const res = this.db.prepare('DELETE FROM automation_rules WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ---- Song Request Queue ----
  listSongQueue(limit = 30): SongRequestItem[] {
    const rows = this.db
      .prepare("SELECT * FROM song_queue WHERE status != 'played' ORDER BY CASE WHEN status = 'playing' THEN 0 ELSE 1 END, id ASC LIMIT ?")
      .all(limit) as Array<{
      id: number;
      title: string;
      query: string;
      requested_by: string;
      platform: PlatformId;
      status: SongRequestItem['status'];
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      query: r.query,
      requestedBy: r.requested_by,
      platform: r.platform,
      status: r.status,
      createdAt: r.created_at,
    }));
  }

  enqueueSong(params: { title: string; query: string; requestedBy: string; platform: PlatformId }): SongRequestItem {
    const active = this.listSongQueue(50);
    const hasPlaying = active.some((s) => s.status === 'playing');
    const status: SongRequestItem['status'] = hasPlaying ? 'queued' : 'playing';
    const createdAt = new Date().toISOString();
    const title = params.title.trim().slice(0, 120);
    const query = params.query.trim().slice(0, 200);
    const res = this.db
      .prepare(
        'INSERT INTO song_queue (title, query, requested_by, platform, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(title, query, params.requestedBy.slice(0, 60), params.platform, status, createdAt);
    return {
      id: Number(res.lastInsertRowid),
      title,
      query,
      requestedBy: params.requestedBy.slice(0, 60),
      platform: params.platform,
      status,
      createdAt,
    };
  }

  skipCurrentSong(): SongRequestItem | null {
    const queue = this.listSongQueue(50);
    const current = queue.find((s) => s.status === 'playing');
    if (current) {
      this.db.prepare("UPDATE song_queue SET status = 'played' WHERE id = ?").run(current.id);
    }
    const next = queue.find((s) => s.status === 'queued');
    if (next) {
      this.db.prepare("UPDATE song_queue SET status = 'playing' WHERE id = ?").run(next.id);
      return { ...next, status: 'playing' };
    }
    return null;
  }

  removeSong(id: number): boolean {
    const res = this.db.prepare('DELETE FROM song_queue WHERE id = ?').run(id);
    const queue = this.listSongQueue(50);
    if (queue.length > 0 && !queue.some((s) => s.status === 'playing')) {
      this.db.prepare("UPDATE song_queue SET status = 'playing' WHERE id = ?").run(queue[0].id);
    }
    return res.changes > 0;
  }

  clearSongQueue(): void {
    this.db.prepare("UPDATE song_queue SET status = 'played' WHERE status != 'played'").run();
  }
}

export const db = new BruiserDatabase();
