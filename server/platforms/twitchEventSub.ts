import WebSocket from 'ws';
import { db } from '../db.ts';
import { twitchHelixFetch } from './twitchIrc.ts';

export type TwitchStreamEvent =
  | { kind: 'follow'; userName: string }
  | { kind: 'subscribe'; userName: string; tier: string; isGift: boolean }
  | { kind: 'gift_sub'; userName: string; total: number; tier: string }
  | { kind: 'cheer'; userName: string; bits: number; message: string }
  | { kind: 'raid'; fromUserName: string; viewers: number }
  | { kind: 'redemption'; userName: string; rewardTitle: string; userInput: string }
  | { kind: 'stream_online'; startedAt: string }
  | { kind: 'stream_offline' };

const EVENTSUB_WS_URL = 'wss://eventsub.wss.twitch.tv/ws';
const EVENTSUB_SUBS_URL = 'https://api.twitch.tv/helix/eventsub/subscriptions';

export class TwitchEventSubAdapter {
  private ws: WebSocket | null = null;
  private connected = false;
  private manualDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private seenMessageIds = new Set<string>();

  private readonly onEvent: (event: TwitchStreamEvent) => Promise<void>;
  private readonly onStatusChange: (connected: boolean, error: string | null) => void;

  constructor(
    onEvent: (event: TwitchStreamEvent) => Promise<void>,
    onStatusChange: (connected: boolean, error: string | null) => void,
  ) {
    this.onEvent = onEvent;
    this.onStatusChange = onStatusChange;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async connect(wsUrl = EVENTSUB_WS_URL): Promise<void> {
    const oauth = db.getOAuthConnection('twitch');
    if (!oauth || !process.env['TWITCH_CLIENT_ID']) {
      return;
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

    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as {
          metadata?: {
            message_id?: string;
            message_type?: string;
            subscription_type?: string;
          };
          payload?: {
            session?: { id?: string; reconnect_url?: string };
            event?: Record<string, unknown>;
          };
        };

        const msgId = msg.metadata?.message_id;
        if (msgId) {
          if (this.seenMessageIds.has(msgId)) return;
          this.seenMessageIds.add(msgId);
          if (this.seenMessageIds.size > 300) {
            const oldest = this.seenMessageIds.values().next().value;
            if (oldest) this.seenMessageIds.delete(oldest);
          }
        }

        const msgType = msg.metadata?.message_type;
        if (msgType === 'session_welcome') {
          const sessionId = msg.payload?.session?.id;
          if (sessionId) {
            void this.subscribeTopics(sessionId, oauth.userId);
          }
        } else if (msgType === 'session_reconnect') {
          const nextUrl = msg.payload?.session?.reconnect_url;
          if (nextUrl && nextUrl.startsWith('wss://')) {
            void this.connect(nextUrl);
          }
        } else if (msgType === 'notification' && msg.payload?.event) {
          const parsed = this.parseNotification(
            msg.metadata?.subscription_type || '',
            msg.payload.event,
          );
          if (parsed) {
            void this.onEvent(parsed).catch((err) => {
              console.error('[TwitchEventSub] Event handler error:', err);
            });
          }
        }
      } catch {
        // Ignore malformed EventSub frame
      }
    });

    ws.on('close', () => {
      this.connected = false;
      this.onStatusChange(false, this.manualDisconnect ? null : 'EventSub disconnected.');
      if (!this.manualDisconnect && db.getOAuthConnection('twitch')) {
        this.scheduleReconnect();
      }
    });

    ws.on('error', (err) => {
      this.connected = false;
      this.onStatusChange(false, err.message);
    });
  }

  private async subscribeTopics(sessionId: string, broadcasterId: string): Promise<void> {
    const subscriptions = [
      {
        type: 'channel.follow',
        version: '2',
        condition: { broadcaster_user_id: broadcasterId, moderator_user_id: broadcasterId },
      },
      {
        type: 'channel.subscribe',
        version: '1',
        condition: { broadcaster_user_id: broadcasterId },
      },
      {
        type: 'channel.subscription.gift',
        version: '1',
        condition: { broadcaster_user_id: broadcasterId },
      },
      {
        type: 'channel.cheer',
        version: '1',
        condition: { broadcaster_user_id: broadcasterId },
      },
      {
        type: 'channel.raid',
        version: '1',
        condition: { to_broadcaster_user_id: broadcasterId },
      },
      {
        type: 'channel.channel_points_custom_reward_redemption.add',
        version: '1',
        condition: { broadcaster_user_id: broadcasterId },
      },
      {
        type: 'stream.online',
        version: '1',
        condition: { broadcaster_user_id: broadcasterId },
      },
      {
        type: 'stream.offline',
        version: '1',
        condition: { broadcaster_user_id: broadcasterId },
      },
    ];

    let activeCount = 0;
    for (const sub of subscriptions) {
      try {
        const resp = await twitchHelixFetch(EVENTSUB_SUBS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: sub.type,
            version: sub.version,
            condition: sub.condition,
            transport: { method: 'websocket', session_id: sessionId },
          }),
        });
        if (resp.ok || resp.status === 202 || resp.status === 409) {
          activeCount += 1;
        }
      } catch {
        // Non-fatal: some scopes (e.g. partner/affiliate-only channel points) may not apply to every account
      }
    }

    this.connected = activeCount > 0;
    this.reconnectAttempts = 0;
    this.onStatusChange(
      this.connected,
      this.connected
        ? null
        : 'EventSub connected without active subscriptions (re-link Twitch OAuth to grant alert scopes).',
    );
  }

  private parseNotification(
    subType: string,
    ev: Record<string, unknown>,
  ): TwitchStreamEvent | null {
    const str = (key: string, fallback = '') =>
      typeof ev[key] === 'string' ? (ev[key] as string) : fallback;
    const num = (key: string, fallback = 0) =>
      typeof ev[key] === 'number' ? (ev[key] as number) : fallback;

    switch (subType) {
      case 'channel.follow':
        return { kind: 'follow', userName: str('user_name', 'Someone') };
      case 'channel.subscribe':
        return {
          kind: 'subscribe',
          userName: str('user_name', 'Someone'),
          tier: str('tier', '1000'),
          isGift: Boolean(ev['is_gift']),
        };
      case 'channel.subscription.gift':
        return {
          kind: 'gift_sub',
          userName: ev['is_anonymous'] ? 'Anonymous' : str('user_name', 'A generous viewer'),
          total: num('total', 1),
          tier: str('tier', '1000'),
        };
      case 'channel.cheer':
        return {
          kind: 'cheer',
          userName: ev['is_anonymous'] ? 'Anonymous' : str('user_name', 'Someone'),
          bits: num('bits', 0),
          message: str('message', ''),
        };
      case 'channel.raid':
        return {
          kind: 'raid',
          fromUserName: str('from_broadcaster_user_name', 'A streamer'),
          viewers: num('viewers', 1),
        };
      case 'channel.channel_points_custom_reward_redemption.add': {
        const reward = (ev['reward'] as { title?: string } | undefined)?.title || 'Channel Reward';
        return {
          kind: 'redemption',
          userName: str('user_name', 'Someone'),
          rewardTitle: reward,
          userInput: str('user_input', ''),
        };
      }
      case 'stream.online':
        return {
          kind: 'stream_online',
          startedAt: str('started_at', new Date().toISOString()),
        };
      case 'stream.offline':
        return {
          kind: 'stream_offline',
        };
      default:
        return null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.manualDisconnect) return;
    const delayMs = Math.min(30000, 2000 * 2 ** Math.min(this.reconnectAttempts, 4));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect().catch(() => {
        // Retry handled by close listener
      });
    }, delayMs);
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
}
