import WebSocket from 'ws';
import type { PlatformId, ViewerProfile } from '../../src/types/bruiser.ts';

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

export class TwitchIrcAdapter implements PlatformAdapter {
  readonly platform: PlatformId = 'twitch';
  private ws: WebSocket | null = null;
  private connected = false;
  private manualDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;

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
