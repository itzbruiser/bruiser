import WebSocket from 'ws';
import type { PlatformId, ViewerProfile } from '../../src/types/bruiser.ts';
import { db } from '../db.ts';

export interface NormalizedChatMessage {
  platform: PlatformId;
  channel: string;
  userId: string;
  username: string;
  displayName: string;
  role: ViewerProfile['role'];
  text: string;
  replyFn: (replyText: string) => Promise<void>;
}

export interface PlatformAdapter {
  readonly platform: PlatformId;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
}

const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const TWITCH_CHANNELS_URL = 'https://api.twitch.tv/helix/channels';
const TWITCH_CLIPS_URL = 'https://api.twitch.tv/helix/clips';
const TWITCH_STREAMS_URL = 'https://api.twitch.tv/helix/streams';
const TWITCH_CUSTOM_REWARDS_URL = 'https://api.twitch.tv/helix/channel_points/custom_rewards';

export async function fetchTwitchChannelPointsRewards(): Promise<
  Array<{ id: string; title: string; cost: number; prompt: string; isEnabled: boolean }>
> {
  const record = db.getOAuthConnection('twitch');
  if (!record) {
    throw new Error('Link Twitch OAuth first to sync Channel Points rewards.');
  }
  const resp = await twitchHelixFetch(
    `${TWITCH_CUSTOM_REWARDS_URL}?broadcaster_id=${encodeURIComponent(record.userId)}`,
  );
  const data = (await resp.json().catch(() => ({}))) as {
    data?: Array<{
      id?: string;
      title?: string;
      cost?: number;
      prompt?: string;
      is_enabled?: boolean;
    }>;
    message?: string;
  };
  if (!resp.ok) {
    throw new Error(
      data.message ||
        `Twitch Channel Points lookup failed (${resp.status}). Channel Points require Twitch Affiliate or Partner status.`,
    );
  }
  return (data.data || [])
    .filter((r) => Boolean(r.id && r.title))
    .map((r) => ({
      id: r.id!,
      title: r.title!,
      cost: Number(r.cost || 0),
      prompt: r.prompt || '',
      isEnabled: r.is_enabled !== false,
    }));
}

export async function refreshTwitchAccessToken(): Promise<string> {
  const record = db.getOAuthConnection('twitch');
  if (!record) {
    throw new Error('Twitch account is not connected.');
  }
  if (!record.refreshToken) {
    throw new Error('Missing Twitch refresh token — please reconnect Twitch OAuth.');
  }

  const clientId = process.env['TWITCH_CLIENT_ID'] || '';
  const clientSecret = process.env['TWITCH_CLIENT_SECRET'] || '';
  if (!clientId || !clientSecret) {
    throw new Error('TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET are required to refresh token.');
  }

  const resp = await fetch(TWITCH_TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: record.refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });

  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    message?: string;
  };

  if (!resp.ok || !data.access_token) {
    throw new Error(data.message || 'Failed to refresh Twitch access token.');
  }

  db.saveOAuthConnection({
    ...record,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || record.refreshToken,
  });

  return data.access_token;
}

export async function twitchHelixFetch(url: string, init?: RequestInit): Promise<Response> {
  const record = db.getOAuthConnection('twitch');
  const clientId = process.env['TWITCH_CLIENT_ID'] || '';
  if (!record || !clientId) {
    throw new Error('Twitch OAuth is not connected.');
  }

  const doFetch = (token: string) =>
    fetch(url, {
      ...init,
      headers: {
        ...(init?.headers || {}),
        'Client-Id': clientId,
        Authorization: `Bearer ${token}`,
      },
    });

  let resp = await doFetch(record.accessToken);
  if (resp.status === 401 && record.refreshToken) {
    const refreshed = await refreshTwitchAccessToken();
    resp = await doFetch(refreshed);
  }
  return resp;
}

export async function fetchTwitchChannelInfo(): Promise<{
  gameName: string;
  title: string;
}> {
  const record = db.getOAuthConnection('twitch');
  if (!record) {
    throw new Error('Link Twitch OAuth first to sync live channel info.');
  }
  const resp = await twitchHelixFetch(
    `${TWITCH_CHANNELS_URL}?broadcaster_id=${encodeURIComponent(record.userId)}`,
  );
  const data = (await resp.json()) as {
    data?: Array<{ game_name?: string; title?: string }>;
    message?: string;
  };
  if (!resp.ok) {
    throw new Error(data.message || `Twitch channel lookup failed (${resp.status}).`);
  }
  const ch = data.data?.[0];
  return {
    gameName: ch?.game_name?.trim() || '',
    title: ch?.title?.trim() || '',
  };
}

export async function fetchTwitchLiveStream(): Promise<{
  isLive: boolean;
  title: string;
  gameName: string;
  startedAt: string | null;
  viewerCount: number;
}> {
  const record = db.getOAuthConnection('twitch');
  if (!record) {
    return { isLive: false, title: '', gameName: '', startedAt: null, viewerCount: 0 };
  }
  const resp = await twitchHelixFetch(
    `${TWITCH_STREAMS_URL}?user_id=${encodeURIComponent(record.userId)}`,
  );
  if (!resp.ok) {
    throw new Error(`Twitch live stream lookup failed (${resp.status}).`);
  }
  const data = (await resp.json()) as {
    data?: Array<{
      title?: string;
      game_name?: string;
      started_at?: string;
      viewer_count?: number;
    }>;
  };
  const live = data.data?.[0];
  if (!live) {
    return { isLive: false, title: '', gameName: '', startedAt: null, viewerCount: 0 };
  }
  return {
    isLive: true,
    title: live.title?.trim() || '',
    gameName: live.game_name?.trim() || '',
    startedAt: live.started_at || null,
    viewerCount: typeof live.viewer_count === 'number' ? live.viewer_count : 0,
  };
}

export async function createTwitchClip(): Promise<{
  id: string;
  url: string;
  editUrl: string;
}> {
  const record = db.getOAuthConnection('twitch');
  if (!record) {
    throw new Error('Link your Twitch account first to create clips.');
  }
  const resp = await twitchHelixFetch(
    `${TWITCH_CLIPS_URL}?broadcaster_id=${encodeURIComponent(record.userId)}`,
    { method: 'POST' },
  );
  const data = (await resp.json().catch(() => ({}))) as {
    data?: Array<{ id?: string; edit_url?: string }>;
    message?: string;
  };

  if (resp.status === 401 || resp.status === 403) {
    throw new Error(
      'Twitch clip permission is missing — disconnect and re-link Twitch once to grant the clips:edit scope.',
    );
  }
  if (resp.status === 404) {
    throw new Error('Twitch can only create a clip while your channel is actively live.');
  }
  if (!resp.ok || !data.data?.[0]?.id) {
    throw new Error(data.message || `Twitch clip request failed (${resp.status}).`);
  }

  const clipId = data.data[0].id;
  const editUrl = data.data[0].edit_url || `https://clips.twitch.tv/${clipId}/edit`;
  return {
    id: clipId,
    url: `https://clips.twitch.tv/${clipId}`,
    editUrl,
  };
}

const TWITCH_GAMES_URL = 'https://api.twitch.tv/helix/games';
const TWITCH_USERS_URL = 'https://api.twitch.tv/helix/users';
const TWITCH_CHAT_SETTINGS_URL = 'https://api.twitch.tv/helix/chat/settings';

export async function updateTwitchChannelInfo(params: {
  title?: string;
  gameName?: string;
}): Promise<{ title: string; gameName: string }> {
  const record = db.getOAuthConnection('twitch');
  if (!record) {
    throw new Error('Link your Twitch account first to update stream title or category.');
  }

  const payload: Record<string, string> = {};
  if (typeof params.title === 'string' && params.title.trim()) {
    payload['title'] = params.title.trim().slice(0, 140);
  }

  let resolvedGameName = params.gameName?.trim() || '';
  if (resolvedGameName) {
    const gameResp = await twitchHelixFetch(
      `${TWITCH_GAMES_URL}?name=${encodeURIComponent(resolvedGameName)}`,
    );
    const gameData = (await gameResp.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; name?: string }>;
    };
    const found = gameData.data?.[0];
    if (found?.id) {
      payload['game_id'] = found.id;
      resolvedGameName = found.name || resolvedGameName;
    }
  }

  if (Object.keys(payload).length === 0) {
    throw new Error('Provide a stream title or a valid Twitch game/category name.');
  }

  const resp = await twitchHelixFetch(
    `${TWITCH_CHANNELS_URL}?broadcaster_id=${encodeURIComponent(record.userId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  if (resp.status === 401 || resp.status === 403) {
    throw new Error(
      'Missing Twitch broadcast permission — disconnect and re-link Twitch once to grant channel:manage:broadcast.',
    );
  }
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { message?: string };
    throw new Error(err.message || `Twitch channel update failed (${resp.status}).`);
  }
  return {
    title: payload['title'] || '',
    gameName: resolvedGameName,
  };
}

export async function setTwitchShieldMode(active: boolean): Promise<{ appliedToTwitch: boolean; note: string }> {
  const record = db.getOAuthConnection('twitch');
  if (!record) {
    return { appliedToTwitch: false, note: 'Local AutoMod shield toggled (Twitch not linked).' };
  }
  const resp = await twitchHelixFetch(
    `${TWITCH_CHAT_SETTINGS_URL}?broadcaster_id=${encodeURIComponent(record.userId)}&moderator_id=${encodeURIComponent(record.userId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        active
          ? {
              follower_mode: true,
              follower_mode_duration: 10,
              slow_mode: true,
              slow_mode_wait_time: 10,
            }
          : {
              follower_mode: false,
              slow_mode: false,
            },
      ),
    },
  );
  if (!resp.ok) {
    return {
      appliedToTwitch: false,
      note:
        resp.status === 401 || resp.status === 403
          ? 'Local shield active — re-link Twitch once to also toggle Twitch Follower/Slow mode automatically.'
          : `Local shield active (Twitch Helix returned ${resp.status}).`,
    };
  }
  return {
    appliedToTwitch: true,
    note: active
      ? 'Twitch Follower-Only (10m) + Slow Mode (10s) + local link/caps/spam filters enabled.'
      : 'Twitch Follower-Only & Slow Mode disabled; normal chat pacing restored.',
  };
}

export async function fetchTwitchShoutoutInfo(login: string): Promise<{
  username: string;
  displayName: string;
  gameName: string;
  channelUrl: string;
  clipUrl: string | null;
}> {
  const cleanLogin = login.trim().replace(/^@/, '').toLowerCase();
  const fallback = {
    username: cleanLogin,
    displayName: cleanLogin,
    gameName: 'Streaming Live',
    channelUrl: `https://twitch.tv/${cleanLogin}`,
    clipUrl: null,
  };
  const record = db.getOAuthConnection('twitch');
  if (!record || !cleanLogin) return fallback;

  try {
    const userResp = await twitchHelixFetch(
      `${TWITCH_USERS_URL}?login=${encodeURIComponent(cleanLogin)}`,
    );
    const userData = (await userResp.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; login?: string; display_name?: string }>;
    };
    const target = userData.data?.[0];
    if (!target?.id) return fallback;

    let gameName = 'Variety Streaming';
    let clipUrl: string | null = null;

    const chResp = await twitchHelixFetch(
      `${TWITCH_CHANNELS_URL}?broadcaster_id=${encodeURIComponent(target.id)}`,
    );
    if (chResp.ok) {
      const chData = (await chResp.json().catch(() => ({}))) as {
        data?: Array<{ game_name?: string }>;
      };
      if (chData.data?.[0]?.game_name) {
        gameName = chData.data[0].game_name;
      }
    }

    const clipResp = await twitchHelixFetch(
      `${TWITCH_CLIPS_URL}?broadcaster_id=${encodeURIComponent(target.id)}&first=1`,
    );
    if (clipResp.ok) {
      const clipData = (await clipResp.json().catch(() => ({}))) as {
        data?: Array<{ url?: string }>;
      };
      clipUrl = clipData.data?.[0]?.url || null;
    }

    return {
      username: target.login || cleanLogin,
      displayName: target.display_name || cleanLogin,
      gameName,
      channelUrl: `https://twitch.tv/${target.login || cleanLogin}`,
      clipUrl,
    };
  } catch {
    return fallback;
  }
}

export class TwitchIrcAdapter implements PlatformAdapter {
  readonly platform: PlatformId = 'twitch';
  private ws: WebSocket | null = null;
  private connected = false;
  private manualDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private attemptedTokenRefresh = false;

  private username = '';
  private accessToken = '';
  private channel = '';
  private readOnly = false;

  private readonly onMessage: (msg: NormalizedChatMessage) => Promise<void>;
  private readonly onStatusChange: (connected: boolean, error: string | null) => void;

  constructor(
    onMessage: (msg: NormalizedChatMessage) => Promise<void>,
    onStatusChange: (connected: boolean, error: string | null) => void,
  ) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
  }

  isConnected(): boolean {
    return this.connected;
  }

  getMode(): 'authenticated' | 'readonly' | null {
    if (!this.connected) return null;
    return this.readOnly ? 'readonly' : 'authenticated';
  }

  configure(params: {
    username?: string;
    accessToken?: string;
    channel: string;
    readOnly?: boolean;
  }): void {
    this.readOnly = Boolean(params.readOnly);
    const randomId = Math.floor(10000 + Math.random() * 89999);
    this.username = this.readOnly
      ? `justinfan${randomId}`
      : (params.username || '').trim().toLowerCase();
    this.accessToken = this.readOnly ? '' : (params.accessToken || '').trim();
    this.channel = params.channel.trim().replace(/^#/, '').toLowerCase() || this.username;
    this.attemptedTokenRefresh = false;
  }

  async connect(): Promise<void> {
    if (!this.channel || (!this.readOnly && (!this.username || !this.accessToken))) {
      throw new Error('Twitch channel and credentials are required.');
    }

    this.manualDisconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close();
      } catch {
        // Ignore cleanup errors
      }
      this.ws = null;
    }

    return new Promise((resolve, reject) => {
      const ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      this.ws = ws;
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.onStatusChange(false, 'Timed out connecting to Twitch chat.');
          reject(new Error('Timed out connecting to Twitch chat.'));
        }
      }, 12000);

      ws.on('open', () => {
        ws.send('CAP REQ :twitch.tv/membership twitch.tv/tags twitch.tv/commands');
        ws.send(this.readOnly ? 'PASS SCHMOOPIIE' : `PASS oauth:${this.accessToken}`);
        ws.send(`NICK ${this.username}`);
        ws.send(`JOIN #${this.channel}`);
      });

      ws.on('message', (rawData) => {
        const lines = rawData.toString('utf8').split('\r\n').filter(Boolean);
        for (const line of lines) {
          if (line.startsWith('PING')) {
            ws.send(line.replace('PING', 'PONG'));
            continue;
          }

          if (line.includes('NOTICE * :Login authentication failed')) {
            clearTimeout(timeout);
            this.connected = false;

            // Automatically try refreshing the expired OAuth token once before giving up
            if (!this.readOnly && !this.attemptedTokenRefresh) {
              this.attemptedTokenRefresh = true;
              void refreshTwitchAccessToken()
                .then((newToken) => {
                  this.accessToken = newToken;
                  return this.connect();
                })
                .then(() => {
                  if (!settled) {
                    settled = true;
                    resolve();
                  }
                })
                .catch((refreshErr) => {
                  const errMsg =
                    refreshErr instanceof Error
                      ? refreshErr.message
                      : 'Twitch login failed — please reconnect Twitch OAuth.';
                  this.onStatusChange(false, errMsg);
                  if (!settled) {
                    settled = true;
                    reject(new Error(errMsg));
                  }
                });
              return;
            }

            this.onStatusChange(false, 'Twitch login failed — please reconnect Twitch OAuth.');
            if (!settled) {
              settled = true;
              reject(new Error('Twitch login authentication failed.'));
            }
            continue;
          }

          if (line.includes(' 001 ') || line.includes(` JOIN #${this.channel}`)) {
            clearTimeout(timeout);
            this.connected = true;
            this.reconnectAttempts = 0;
            this.attemptedTokenRefresh = false;
            this.onStatusChange(true, null);
            if (!settled) {
              settled = true;
              resolve();
            }
          }

          const parsed = this.parsePrivMsg(line);
          if (parsed) {
            if (!this.readOnly && parsed.username === this.username) continue;
            void this.onMessage(parsed).catch((err) => {
              console.error('[TwitchIRC] Error handling message:', err);
            });
          }
        }
      });

      ws.on('close', () => {
        clearTimeout(timeout);
        this.connected = false;
        this.onStatusChange(false, this.manualDisconnect ? null : 'Twitch IRC disconnected.');
        if (!settled) {
          settled = true;
          reject(new Error('Twitch IRC connection closed before ready.'));
        }
        if (!this.manualDisconnect && (this.readOnly || this.accessToken)) {
          this.scheduleReconnect();
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timeout);
        this.connected = false;
        this.onStatusChange(false, err.message);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.manualDisconnect) return;
    const delayMs = Math.min(30000, 1500 * 2 ** Math.min(this.reconnectAttempts, 4));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      // Pick up any freshly refreshed token from SQLite before reconnecting
      if (!this.readOnly) {
        const saved = db.getOAuthConnection('twitch');
        if (saved?.accessToken) {
          this.accessToken = saved.accessToken;
        }
      }
      void this.connect().catch(() => {
        // Retry cycle handled by close/scheduleReconnect
      });
    }, delayMs);
  }

  async sendChatMessage(text: string): Promise<void> {
    if (this.readOnly) return;
    if (!this.ws || !this.connected || this.ws.readyState !== WebSocket.OPEN) return;
    const sanitized = text
      .replace(/[\u0000-\u001F\u007F\r\n]+/g, ' ')
      .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
      .replace(/^\s*[/.]+/, '')
      .trim()
      .slice(0, 495);
    if (!sanitized) return;
    this.ws.send(`PRIVMSG #${this.channel} :${sanitized}`);
  }

  async disconnect(): Promise<void> {
    this.manualDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.connected = false;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
    this.onStatusChange(false, null);
  }

  private parsePrivMsg(line: string): NormalizedChatMessage | null {
    // Format: @tag1=val1;tag2=val2 :user!user@user.tmi.twitch.tv PRIVMSG #channel :message text
    let rest = line;
    const tags: Record<string, string> = {};

    if (rest.startsWith('@')) {
      const spaceIdx = rest.indexOf(' ');
      if (spaceIdx === -1) return null;
      const rawTags = rest.slice(1, spaceIdx);
      rest = rest.slice(spaceIdx + 1);
      for (const pair of rawTags.split(';')) {
        const eqIdx = pair.indexOf('=');
        if (eqIdx > -1) {
          tags[pair.slice(0, eqIdx)] = pair.slice(eqIdx + 1);
        }
      }
    }

    const match = /^:([^!]+)![^ ]+ PRIVMSG #([^ ]+) :(.*)$/.exec(rest);
    if (!match) return null;

    const username = match[1].toLowerCase();
    const channel = match[2].toLowerCase();
    const text = match[3];
    const displayName = (tags['display-name'] || username).replace(/\\s/g, ' ');
    const userId = tags['user-id'] || `twitch:${username}`;
    const badges = tags['badges'] || '';

    let role: ViewerProfile['role'] = 'viewer';
    if (badges.includes('broadcaster/')) role = 'broadcaster';
    else if (tags['mod'] === '1' || badges.includes('moderator/')) role = 'moderator';
    else if (badges.includes('vip/')) role = 'vip';
    else if (tags['subscriber'] === '1' || badges.includes('subscriber/')) role = 'subscriber';

    return {
      platform: 'twitch',
      channel,
      userId,
      username,
      displayName,
      role,
      text,
      replyFn: async (replyText) => {
        await this.sendChatMessage(replyText);
      },
    };
  }
}
