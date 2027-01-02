import type { ViewerProfile } from '../../src/types/bruiser.ts';
import { db } from '../db.ts';
import type { NormalizedChatMessage, PlatformAdapter } from './twitchIrc.ts';

interface YouTubeMessageItem {
  id: string;
  snippet: {
    type?: string;
    publishedAt?: string;
    displayMessage?: string;
  };
  authorDetails?: {
    channelId?: string;
    displayName?: string;
    isChatOwner?: boolean;
    isChatModerator?: boolean;
    isChatSponsor?: boolean;
  };
}

export function extractYouTubeVideoId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    if (url.hostname.includes('youtu.be')) {
      return url.pathname.replace(/^\//, '').split('/')[0] || '';
    }
    const v = url.searchParams.get('v');
    if (v) return v;
    const liveMatch = /\/live\/([A-Za-z0-9_-]+)/.exec(url.pathname);
    if (liveMatch) return liveMatch[1];
  } catch {
    // Plain video ID string
  }
  return trimmed;
}

export async function refreshYouTubeAccessToken(): Promise<string> {
  const record = db.getOAuthConnection('youtube');
  if (!record) throw new Error('YouTube account is not connected.');
  if (!record.refreshToken) throw new Error('Missing YouTube refresh token; please reconnect.');

  const clientId = process.env['YOUTUBE_CLIENT_ID'] || '';
  const clientSecret = process.env['YOUTUBE_CLIENT_SECRET'] || '';
  if (!clientId || !clientSecret) {
    throw new Error('YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are required to refresh token.');
  }

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: record.refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const data = (await resp.json()) as { access_token?: string; error_description?: string };
  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || 'Failed to refresh YouTube access token.');
  }

  db.saveOAuthConnection({
    ...record,
    accessToken: data.access_token,
  });
  return data.access_token;
}

export class YouTubeLiveAdapter implements PlatformAdapter {
  readonly platform = 'youtube' as const;
  private connected = false;
  private running = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private nextPageToken: string | undefined;
  private liveChatId: string | null = null;
  private liveTitle: string | null = null;
  private botChannelId: string | null = null;
  private seenMessageIds = new Set<string>();

  private readonly onMessage: (msg: NormalizedChatMessage) => Promise<void>;
  private readonly onStatusChange: (
    connected: boolean,
    liveChatId: string | null,
    liveTitle: string | null,
    error: string | null,
  ) => void;
  private readonly onStreamEnded?: (title: string | null) => void;

  constructor(
    onMessage: (msg: NormalizedChatMessage) => Promise<void>,
    onStatusChange: (
      connected: boolean,
      liveChatId: string | null,
      liveTitle: string | null,
      error: string | null,
    ) => void,
    onStreamEnded?: (title: string | null) => void,
  ) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
    this.onStreamEnded = onStreamEnded;
  }

  isConnected(): boolean {
    return this.connected;
  }

  getLiveInfo(): { liveChatId: string | null; liveTitle: string | null } {
    return { liveChatId: this.liveChatId, liveTitle: this.liveTitle };
  }

  private async refreshAccessTokenIfNeeded(force = false): Promise<string> {
    const record = db.getOAuthConnection('youtube');
    if (!record) throw new Error('YouTube account is not connected.');
    this.botChannelId = record.userId;

    if (!force && record.accessToken) return record.accessToken;
    return refreshYouTubeAccessToken();
  }

  private async youtubeFetch(url: string, init?: RequestInit): Promise<Response> {
    let token = await this.refreshAccessTokenIfNeeded(false);
    let resp = await fetch(url, {
      ...init,
      headers: {
        ...(init?.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });
    if (resp.status === 401) {
      token = await this.refreshAccessTokenIfNeeded(true);
      resp = await fetch(url, {
        ...init,
        headers: {
          ...(init?.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
    }
    return resp;
  }

  async connect(videoIdOrUrl?: string): Promise<void> {
    await this.disconnect();

    const settings = db.getSettings();
    const videoId = extractYouTubeVideoId(videoIdOrUrl || settings.youtubeVideoId || '');

    let chatId: string | null = null;
    let title: string | null = null;

    if (videoId) {
      const resp = await this.youtubeFetch(
        `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails,snippet&id=${encodeURIComponent(videoId)}`,
      );
      const data = (await resp.json()) as {
        items?: Array<{
          snippet?: { title?: string };
          liveStreamingDetails?: { activeLiveChatId?: string };
        }>;
        error?: { message?: string };
      };
      if (!resp.ok) {
        throw new Error(data.error?.message || 'Unable to inspect YouTube video live details.');
      }
      const item = data.items?.[0];
      chatId = item?.liveStreamingDetails?.activeLiveChatId || null;
      title = item?.snippet?.title || null;
    } else {
      const resp = await this.youtubeFetch(
        'https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status&broadcastStatus=active&mine=true',
      );
      const data = (await resp.json()) as {
        items?: Array<{
          snippet?: { title?: string; liveChatId?: string };
        }>;
        error?: { message?: string };
      };
      if (!resp.ok) {
        throw new Error(data.error?.message || 'Failed to discover active YouTube broadcast.');
      }
      const broadcast = data.items?.[0];
      chatId = broadcast?.snippet?.liveChatId || null;
      title = broadcast?.snippet?.title || null;
    }

    if (!chatId) {
      const msg = videoId
        ? 'No active live chat found on that YouTube stream.'
        : 'No active YouTube livestream found. Start a live broadcast or paste a Live Video URL.';
      this.onStatusChange(false, null, null, msg);
      throw new Error(msg);
    }

    this.liveChatId = chatId;
    this.liveTitle = title;
    this.running = true;
    this.connected = true;
    this.nextPageToken = undefined;
    this.seenMessageIds.clear();
    this.onStatusChange(true, chatId, title, null);

    void this.pollLoop();
  }

  private async pollLoop(): Promise<void> {
    if (!this.running || !this.liveChatId) return;

    let nextDelayMs = 4000;
    try {
      const params = new URLSearchParams({
        liveChatId: this.liveChatId,
        part: 'snippet,authorDetails',
      });
      if (this.nextPageToken) {
        params.set('pageToken', this.nextPageToken);
      }

      const resp = await this.youtubeFetch(
        `https://www.googleapis.com/youtube/v3/liveChat/messages?${params.toString()}`,
      );
      const data = (await resp.json()) as {
        pollingIntervalMillis?: number;
        nextPageToken?: string;
        items?: YouTubeMessageItem[];
        error?: { message?: string };
      };

      if (!resp.ok) {
        const msg = data.error?.message || 'YouTube live chat polling failed.';
        const ended =
          resp.status === 403 ||
          resp.status === 404 ||
          /live chat has ended|no longer live|liveChatEnded/i.test(msg);
        if (ended && this.connected) {
          const prevTitle = this.liveTitle;
          this.connected = false;
          this.running = false;
          this.liveChatId = null;
          this.liveTitle = null;
          this.onStatusChange(false, null, null, null);
          this.onStreamEnded?.(prevTitle);
          return;
        }
        throw new Error(msg);
      }

      const isInitialPage = !this.nextPageToken;
      this.nextPageToken = data.nextPageToken;
      nextDelayMs = Math.max(2500, Number(data.pollingIntervalMillis || 4000));

      for (const item of data.items || []) {
        if (this.seenMessageIds.has(item.id)) continue;
        this.seenMessageIds.add(item.id);
        if (this.seenMessageIds.size > 500) {
          const oldest = this.seenMessageIds.values().next().value;
          if (oldest) this.seenMessageIds.delete(oldest);
        }

        // Skip historical backlog on the very first poll batch
        if (isInitialPage) continue;

        const text = item.snippet?.displayMessage?.trim();
        const author = item.authorDetails;
        if (!text || !author?.channelId) continue;
        if (this.botChannelId && author.channelId === this.botChannelId) continue;

        let role: ViewerProfile['role'] = 'viewer';
        if (author.isChatOwner) role = 'broadcaster';
        else if (author.isChatModerator) role = 'moderator';
        else if (author.isChatSponsor) role = 'subscriber';

        const displayName = author.displayName || 'YouTube Viewer';
        await this.onMessage({
          platform: 'youtube',
          channel: this.liveTitle || 'youtube-live',
          userId: author.channelId,
          username: displayName.toLowerCase().replace(/[^a-z0-9_]/g, '') || author.channelId,
          displayName,
          role,
          text,
          replyFn: async (replyText) => {
            await this.sendChatMessage(replyText);
          },
        });
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'YouTube chat polling error';
      this.connected = false;
      this.running = false;
      this.onStatusChange(false, null, null, errMsg);
      return;
    }

    if (this.running) {
      this.pollTimer = setTimeout(() => {
        void this.pollLoop();
      }, nextDelayMs);
    }
  }

  async sendChatMessage(text: string): Promise<void> {
    if (!this.connected || !this.liveChatId) return;
    const cleaned = text.replace(/[\r\n]+/g, ' ').slice(0, 195);
    await this.youtubeFetch(
      'https://www.googleapis.com/youtube/v3/liveChat/messages?part=snippet',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          snippet: {
            liveChatId: this.liveChatId,
            type: 'textMessageEvent',
            textMessageDetails: { messageText: cleaned },
          },
        }),
      },
    );
  }

  async disconnect(): Promise<void> {
    this.running = false;
    this.connected = false;
    this.liveChatId = null;
    this.liveTitle = null;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.onStatusChange(false, null, null, null);
  }
}
