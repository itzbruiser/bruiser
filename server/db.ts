import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AvatarExpression,
  BruiserSettings,
  ChatLogEntry,
  CustomCommand,
  PlatformId,
  UsageLogEntry,
  UsageSummary,
  ViewerProfile,
  ViewerReward,
} from '../src/types/bruiser.ts';

const DEFAULT_SETTINGS: BruiserSettings = {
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
  spontaneousChance: 0.2,
  responseLength: 'short',
  ttsEnabled: true,
  ttsVoice: 'Fenrir',
  ttsStyle: 'Energetic, charismatic livestream co-host with crisp comedic timing',
  ttsSpeakingFreq: 1.0,
  avatarId: 'vanguard',
  currencyName: 'Bruiser Bucks',
  pointsPerMessage: 10,
  globalCooldownSec: 3,
  userCooldownSec: 8,
  floodMaxMessages: 5,
  floodWindowSec: 10,
  blockedWords: '',
  restrictedTopics: 'doxxing, self-harm, hate speech, illegal acts',
  twitchChannel: '',
  twitchAutoConnect: false,
  youtubeVideoId: '',
  youtubeAutoConnect: false,
  tiktokHandle: '',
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

  constructor(dbPath = path.resolve('data', 'bruiser.db')) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedDefaults();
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
    `);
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
        "I'm Bruiser AI — your live virtual co-host. Tag me, use !bot <prompt>, or jump into !trivia!",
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
  }

  getSettings(): BruiserSettings {
    const row = this.db
      .prepare('SELECT value_json FROM settings WHERE key = ?')
      .get('app_settings') as { value_json: string } | undefined;

    if (!row) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value_json) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  updateSettings(patch: Partial<BruiserSettings>): BruiserSettings {
    const merged = { ...this.getSettings(), ...patch };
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
          notes: string;
          first_seen: string;
          last_seen: string;
        }
      | undefined;

    if (!row) return null;
    return {
      platform: row.platform,
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      points: row.points,
      messageCount: row.message_count,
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
      notes: string;
      first_seen: string;
      last_seen: string;
    }>;

    return rows.map((row) => ({
      platform: row.platform,
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      points: row.points,
      messageCount: row.message_count,
      notes: row.notes,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
    }));
  }

  updateViewerMemory(platform: PlatformId, userId: string, notes: string, points?: number): ViewerProfile | null {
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

  getCommand(name: string): CustomCommand | null {
    const clean = name.trim().replace(/^!+/, '').toLowerCase();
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
    const clean = params.name.trim().replace(/^!+/, '').toLowerCase();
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
    const clean = name.trim().replace(/^!+/, '').toLowerCase();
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

  deleteReward(id: number): boolean {
    const res = this.db.prepare('DELETE FROM rewards WHERE id = ?').run(id);
    return res.changes > 0;
  }

  incrementRewardRedemption(id: number): void {
    this.db
      .prepare('UPDATE rewards SET redemptions = redemptions + 1 WHERE id = ?')
      .run(id);
  }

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
}

export const db = new BruiserDatabase();
