import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { generateSpeechAudio, getOllamaBaseUrl, listOllamaModels } from './server/ai.ts';
import { db } from './server/db.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteOAuthSession,
  generatePkcePair,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveOAuthSession,
  type OAuthProviderId,
} from './server/oauth.ts';
import { orchestrator } from './server/orchestrator.ts';
import { applyLatestUpdate, checkForUpdates } from './server/updater.ts';
import { TwitchIrcAdapter } from './server/platforms/twitchIrc.ts';
import { YouTubeLiveAdapter } from './server/platforms/youtubeLive.ts';
import type {
  BruiserSettings,
  PlatformAccountsStatus,
  PlatformId,
  ServerWsEvent,
  TikTokStatus,
  TwitchStatus,
  ViewerProfile,
  YouTubeStatus,
} from './src/types/bruiser.ts';

const TWITCH_AUTHORIZE_URL = 'https://id.twitch.tv/oauth2/authorize';
const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const TWITCH_USERS_URL = 'https://api.twitch.tv/helix/users';
const TWITCH_SCOPES = 'chat:read chat:edit user:read:email';

const YOUTUBE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const YOUTUBE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YOUTUBE_CHANNEL_URL = 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true';
const YOUTUBE_SCOPES =
  'https://www.googleapis.com/auth/youtube.force-ssl https://www.googleapis.com/auth/userinfo.profile';

const TIKTOK_AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const TIKTOK_USER_URL =
  'https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name';
const TIKTOK_SCOPES = 'user.info.basic';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

let ircError: string | null = null;
let youtubeChatError: string | null = null;

const twitchIrc = new TwitchIrcAdapter(
  async (msg) => {
    await orchestrator.processIncomingMessage(msg);
  },
  (connected, err) => {
    ircError = err;
    if (connected) {
      console.log('[TwitchIRC] Connected to channel chat');
    }
    emitAccountsStatus();
  },
);

const youtubeLive = new YouTubeLiveAdapter(
  async (msg) => {
    await orchestrator.processIncomingMessage(msg);
  },
  (_connected, _chatId, _title, err) => {
    youtubeChatError = err;
    emitAccountsStatus();
  },
);

function getTwitchStatus(): TwitchStatus {
  const clientId = process.env['TWITCH_CLIENT_ID'];
  const clientSecret = process.env['TWITCH_CLIENT_SECRET'];
  const oauth = db.getOAuthConnection('twitch');
  const settings = db.getSettings();

  return {
    oauthConfigured: Boolean(clientId && clientSecret),
    connected: Boolean(oauth),
    ircConnected: twitchIrc.isConnected(),
    ircMode: twitchIrc.getMode(),
    username: oauth?.username ?? null,
    displayName: oauth?.displayName ?? null,
    avatarUrl: oauth?.avatarUrl ?? null,
    channel: settings.twitchChannel || oauth?.username || '',
    callbackUrl: getRedirectUri('/auth/callback'),
    ircError,
  };
}

function getYouTubeStatus(): YouTubeStatus {
  const clientId = process.env['YOUTUBE_CLIENT_ID'];
  const clientSecret = process.env['YOUTUBE_CLIENT_SECRET'];
  const oauth = db.getOAuthConnection('youtube');
  const settings = db.getSettings();
  const liveInfo = youtubeLive.getLiveInfo();

  return {
    oauthConfigured: Boolean(clientId && clientSecret),
    connected: Boolean(oauth),
    chatConnected: youtubeLive.isConnected(),
    channelId: oauth?.userId ?? null,
    displayName: oauth?.displayName ?? null,
    avatarUrl: oauth?.avatarUrl ?? null,
    liveChatId: liveInfo.liveChatId,
    liveTitle: liveInfo.liveTitle,
    videoId: settings.youtubeVideoId || '',
    callbackUrl: getRedirectUri('/auth/callback/youtube'),
    chatError: youtubeChatError,
  };
}

function getTikTokStatus(): TikTokStatus {
  const clientKey = process.env['TIKTOK_CLIENT_KEY'];
  const clientSecret = process.env['TIKTOK_CLIENT_SECRET'];
  const oauth = db.getOAuthConnection('tiktok');
  const settings = db.getSettings();

  return {
    oauthConfigured: Boolean(clientKey && clientSecret),
    connected: Boolean(oauth),
    openId: oauth?.userId ?? null,
    displayName: oauth?.displayName ?? null,
    avatarUrl: oauth?.avatarUrl ?? null,
    handle: settings.tiktokHandle || oauth?.username || '',
    callbackUrl: getRedirectUri('/auth/callback/tiktok'),
    statusNote: oauth
      ? 'TikTok creator account linked via Login Kit v2. Public TikTok Live chat posting requires TikTok Live partner approval.'
      : null,
  };
}

function getAccountsStatus(): PlatformAccountsStatus {
  return {
    twitch: getTwitchStatus(),
    youtube: getYouTubeStatus(),
    tiktok: getTikTokStatus(),
  };
}

function emitAccountsStatus(): void {
  orchestrator.emit({ type: 'twitch:status', twitch: getTwitchStatus() });
  orchestrator.emit({ type: 'accounts:status', accounts: getAccountsStatus() });
}

// Auto-reconnect to the last connected Twitch / YouTube chat on startup
void (async () => {
  const settings = db.getSettings();

  // 1. Twitch IRC (authenticated OAuth mode or anonymous read-only justinfan mode)
  const savedTwitch = db.getOAuthConnection('twitch');
  const twitchChannel = (settings.twitchChannel || savedTwitch?.username || '')
    .trim()
    .replace(/^#/, '')
    .toLowerCase();
  const shouldConnectTwitch =
    Boolean(twitchChannel) &&
    (settings.twitchAutoConnect === true ||
      (Boolean(savedTwitch) && settings.twitchAutoConnect !== false));

  if (shouldConnectTwitch) {
    if (savedTwitch) {
      twitchIrc.configure({
        username: savedTwitch.username,
        accessToken: savedTwitch.accessToken,
        channel: twitchChannel,
        readOnly: false,
      });
    } else {
      twitchIrc.configure({
        channel: twitchChannel,
        readOnly: true,
      });
    }
    try {
      await twitchIrc.connect();
      console.log(
        `[AutoConnect] Reconnected to Twitch #${twitchChannel} (${savedTwitch ? 'authenticated' : 'read-only'})`,
      );
    } catch (err) {
      ircError = err instanceof Error ? err.message : 'Unable to auto-connect Twitch chat';
      emitAccountsStatus();
    }
  }

  // 2. YouTube Live Chat (when previously connected with YouTube OAuth)
  const savedYouTube = db.getOAuthConnection('youtube');
  if (savedYouTube && settings.youtubeAutoConnect === true) {
    try {
      await youtubeLive.connect((settings.youtubeVideoId || '').trim());
      console.log('[AutoConnect] Reconnected to YouTube Live Chat');
    } catch (err) {
      youtubeChatError = err instanceof Error ? err.message : 'Unable to auto-connect YouTube chat';
      emitAccountsStatus();
    }
  }
})();

// ---------------------------------------------------------------------------
// 1. Twitch OAuth 2.0 Flow
// ---------------------------------------------------------------------------

app.get('/api/auth/twitch/url', (_req, res) => {
  const clientId = process.env['TWITCH_CLIENT_ID'];
  if (!clientId) {
    res.status(400).json({
      error:
        'TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET are not configured in Settings > Secrets yet.',
    });
    return;
  }

  const { state, nonce } = createOAuthState('twitch');
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: TWITCH_SCOPES,
    state,
    force_verify: 'true',
  });

  res.json({ url: `${TWITCH_AUTHORIZE_URL}?${params.toString()}` });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const stateCheck = consumeOAuthState(state, stateNonce, 'twitch');
  if (error || !code || !stateCheck.valid) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state', 'twitch'));
    return;
  }

  try {
    const clientId = process.env['TWITCH_CLIENT_ID'] || '';
    const clientSecret = process.env['TWITCH_CLIENT_SECRET'] || '';

    const tokenResp = await fetch(TWITCH_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      message?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.message || 'Twitch token exchange failed');
    }

    const userResp = await fetch(TWITCH_USERS_URL, {
      headers: {
        'Client-Id': clientId,
        Authorization: `Bearer ${tokenData.access_token}`,
      },
    });
    const userJson = (await userResp.json()) as {
      data?: Array<{
        id: string;
        login: string;
        display_name: string;
        profile_image_url?: string;
      }>;
    };

    const user = userJson.data?.[0];
    if (!user) {
      throw new Error('Could not load Twitch user profile.');
    }

    db.saveOAuthConnection({
      platform: 'twitch',
      userId: user.id,
      username: user.login.toLowerCase(),
      displayName: user.display_name,
      avatarUrl: user.profile_image_url || '',
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
    });

    const currentSettings = db.getSettings();
    const targetChannel = currentSettings.twitchChannel || user.login.toLowerCase();
    const updatedSettings = db.updateSettings({
      twitchChannel: targetChannel,
      twitchAutoConnect: true,
    });
    orchestrator.emit({ type: 'settings:updated', settings: updatedSettings });

    twitchIrc.configure({
      username: user.login.toLowerCase(),
      accessToken: tokenData.access_token,
      channel: targetChannel,
    });
    void twitchIrc.connect().catch((err) => {
      ircError = err instanceof Error ? err.message : 'IRC connect error';
      emitAccountsStatus();
    });

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveOAuthSession(sessionId, user.id, user.login.toLowerCase());
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    emitAccountsStatus();
    res.type('html').send(renderOAuthCallbackHtml(true, undefined, 'twitch'));
  } catch (err) {
    console.error('[TwitchOAuth] Callback error:', err);
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          err instanceof Error ? err.message : 'Token exchange failed',
          'twitch',
        ),
      );
  }
});

// ---------------------------------------------------------------------------
// 2. YouTube (Google OAuth 2.0) Flow
// ---------------------------------------------------------------------------

app.get('/api/auth/youtube/url', (_req, res) => {
  const clientId = process.env['YOUTUBE_CLIENT_ID'];
  if (!clientId) {
    res.status(400).json({
      error:
        'YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are not configured in Settings > Secrets yet.',
    });
    return;
  }

  const { state, nonce } = createOAuthState('youtube');
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback/youtube'),
    response_type: 'code',
    scope: YOUTUBE_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    state,
  });

  res.json({ url: `${YOUTUBE_AUTHORIZE_URL}?${params.toString()}` });
});

app.get(['/auth/callback/youtube', '/auth/callback/youtube/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const stateCheck = consumeOAuthState(state, stateNonce, 'youtube');
  if (error || !code || !stateCheck.valid) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state', 'youtube'));
    return;
  }

  try {
    const clientId = process.env['YOUTUBE_CLIENT_ID'] || '';
    const clientSecret = process.env['YOUTUBE_CLIENT_SECRET'] || '';

    const tokenResp = await fetch(YOUTUBE_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: getRedirectUri('/auth/callback/youtube'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      error_description?: string;
      error?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'YouTube token exchange failed');
    }

    const channelResp = await fetch(YOUTUBE_CHANNEL_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const channelJson = (await channelResp.json()) as {
      items?: Array<{
        id: string;
        snippet?: {
          title?: string;
          customUrl?: string;
          thumbnails?: { default?: { url?: string } };
        };
      }>;
    };

    const channel = channelJson.items?.[0];
    const channelId = channel?.id || 'youtube-user';
    const displayName = channel?.snippet?.title || 'YouTube Creator';
    const username = (channel?.snippet?.customUrl || displayName).replace(/^@/, '').toLowerCase();
    const avatarUrl = channel?.snippet?.thumbnails?.default?.url || '';

    db.saveOAuthConnection({
      platform: 'youtube',
      userId: channelId,
      username,
      displayName,
      avatarUrl,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
    });

    emitAccountsStatus();
    res.type('html').send(renderOAuthCallbackHtml(true, undefined, 'youtube'));
  } catch (err) {
    console.error('[YouTubeOAuth] Callback error:', err);
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          err instanceof Error ? err.message : 'Token exchange failed',
          'youtube',
        ),
      );
  }
});

// ---------------------------------------------------------------------------
// 3. TikTok Login Kit v2 OAuth Flow (PKCE)
// ---------------------------------------------------------------------------

app.get('/api/auth/tiktok/url', (_req, res) => {
  const clientKey = process.env['TIKTOK_CLIENT_KEY'];
  if (!clientKey) {
    res.status(400).json({
      error:
        'TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET are not configured in Settings > Secrets yet.',
    });
    return;
  }

  const { codeVerifier, codeChallenge } = generatePkcePair();
  const { state, nonce } = createOAuthState('tiktok', codeVerifier);
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_key: clientKey,
    redirect_uri: getRedirectUri('/auth/callback/tiktok'),
    response_type: 'code',
    scope: TIKTOK_SCOPES,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  res.json({ url: `${TIKTOK_AUTHORIZE_URL}?${params.toString()}` });
});

app.get(['/auth/callback/tiktok', '/auth/callback/tiktok/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const stateCheck = consumeOAuthState(state, stateNonce, 'tiktok');
  if (error || !code || !stateCheck.valid || !stateCheck.codeVerifier) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state', 'tiktok'));
    return;
  }

  try {
    const clientKey = process.env['TIKTOK_CLIENT_KEY'] || '';
    const clientSecret = process.env['TIKTOK_CLIENT_SECRET'] || '';

    const tokenResp = await fetch(TIKTOK_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_key: clientKey,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: getRedirectUri('/auth/callback/tiktok'),
        code_verifier: stateCheck.codeVerifier,
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      open_id?: string;
      error_description?: string;
      error?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'TikTok token exchange failed');
    }

    const userResp = await fetch(TIKTOK_USER_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const userJson = (await userResp.json()) as {
      data?: {
        user?: {
          open_id?: string;
          display_name?: string;
          avatar_url?: string;
        };
      };
    };

    const user = userJson.data?.user;
    const openId = user?.open_id || tokenData.open_id || 'tiktok-user';
    const displayName = user?.display_name || 'TikTok Creator';
    const username = displayName.toLowerCase().replace(/[^a-z0-9_.]/g, '') || openId;

    db.saveOAuthConnection({
      platform: 'tiktok',
      userId: openId,
      username,
      displayName,
      avatarUrl: user?.avatar_url || '',
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
    });

    emitAccountsStatus();
    res.type('html').send(renderOAuthCallbackHtml(true, undefined, 'tiktok'));
  } catch (err) {
    console.error('[TikTokOAuth] Callback error:', err);
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          err instanceof Error ? err.message : 'Token exchange failed',
          'tiktok',
        ),
      );
  }
});

// ---------------------------------------------------------------------------
// Unified Account Status, Disconnect & Live Chat Controls
// ---------------------------------------------------------------------------

app.get('/api/auth/status', (_req, res) => {
  res.json(getAccountsStatus());
});

app.post('/api/auth/logout', async (req, res) => {
  const origin = req.headers.origin;
  if (origin && !isAllowedRequestOrigin(origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const platform = (req.body as { platform?: OAuthProviderId })?.platform || 'twitch';
  if (platform === 'twitch') {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteOAuthSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    await twitchIrc.disconnect();
    db.deleteOAuthConnection('twitch');
    const updated = db.updateSettings({ twitchAutoConnect: false });
    orchestrator.emit({ type: 'settings:updated', settings: updated });
  } else if (platform === 'youtube') {
    await youtubeLive.disconnect();
    db.deleteOAuthConnection('youtube');
    const updated = db.updateSettings({ youtubeAutoConnect: false });
    orchestrator.emit({ type: 'settings:updated', settings: updated });
  } else if (platform === 'tiktok') {
    db.deleteOAuthConnection('tiktok');
  }

  emitAccountsStatus();
  res.json(getAccountsStatus());
});

app.post('/api/twitch/irc', async (req, res) => {
  const { action, channel } = req.body as { action?: 'connect' | 'disconnect'; channel?: string };
  if (action === 'disconnect') {
    await twitchIrc.disconnect();
    const updated = db.updateSettings({ twitchAutoConnect: false });
    orchestrator.emit({ type: 'settings:updated', settings: updated });
    res.json(getAccountsStatus());
    return;
  }

  const oauth = db.getOAuthConnection('twitch');
  const targetChannel = (channel || db.getSettings().twitchChannel || oauth?.username || '')
    .trim()
    .replace(/^#/, '')
    .toLowerCase();

  if (!targetChannel) {
    res.status(400).json({ error: 'Enter a Twitch channel name to connect.' });
    return;
  }

  const updated = db.updateSettings({
    twitchChannel: targetChannel,
    twitchAutoConnect: true,
  });
  orchestrator.emit({ type: 'settings:updated', settings: updated });

  if (oauth) {
    twitchIrc.configure({
      username: oauth.username,
      accessToken: oauth.accessToken,
      channel: targetChannel,
      readOnly: false,
    });
  } else {
    twitchIrc.configure({
      channel: targetChannel,
      readOnly: true,
    });
  }

  try {
    await twitchIrc.connect();
    res.json(getAccountsStatus());
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to connect Twitch chat',
    });
  }
});

app.post('/api/youtube/chat', async (req, res) => {
  const { action, videoId } = req.body as { action?: 'connect' | 'disconnect'; videoId?: string };
  if (action === 'disconnect') {
    await youtubeLive.disconnect();
    const updated = db.updateSettings({ youtubeAutoConnect: false });
    orchestrator.emit({ type: 'settings:updated', settings: updated });
    res.json(getAccountsStatus());
    return;
  }

  const cleanVideoId = (videoId ?? db.getSettings().youtubeVideoId ?? '').trim();
  const updated = db.updateSettings({
    youtubeVideoId: cleanVideoId,
    youtubeAutoConnect: true,
  });
  orchestrator.emit({ type: 'settings:updated', settings: updated });

  try {
    await youtubeLive.connect(cleanVideoId);
    res.json(getAccountsStatus());
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to connect YouTube Live chat',
    });
  }
});

app.post('/api/youtube/link', async (req, res) => {
  const { channelOrUrl } = req.body as { channelOrUrl?: string };
  const raw = (channelOrUrl || '').trim();
  if (!raw) {
    const updated = db.updateSettings({ youtubeVideoId: '' });
    orchestrator.emit({ type: 'settings:updated', settings: updated });
    emitAccountsStatus();
    res.json({ accounts: getAccountsStatus(), title: null, author: null });
    return;
  }

  let resolvedTitle: string | null = null;
  let resolvedAuthor: string | null = null;

  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    try {
      const parsedUrl = new URL(raw);
      const allowedHosts = new Set([
        'youtube.com',
        'www.youtube.com',
        'm.youtube.com',
        'youtu.be',
      ]);
      if (
        (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') &&
        allowedHosts.has(parsedUrl.hostname.toLowerCase())
      ) {
        const oembedResp = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(parsedUrl.toString())}&format=json`,
          { signal: AbortSignal.timeout(5000) },
        );
        if (oembedResp.ok) {
          const meta = (await oembedResp.json()) as { title?: string; author_name?: string };
          resolvedTitle = meta.title ?? null;
          resolvedAuthor = meta.author_name ?? null;
        }
      }
    } catch {
      // Non-fatal; still persist the URL/ID
    }
  }

  const updated = db.updateSettings({ youtubeVideoId: raw });
  orchestrator.emit({ type: 'settings:updated', settings: updated });
  emitAccountsStatus();
  res.json({ accounts: getAccountsStatus(), title: resolvedTitle, author: resolvedAuthor });
});

app.post('/api/tiktok/link', (req, res) => {
  const { handle } = req.body as { handle?: string };
  const clean = (handle || '').trim().replace(/^@+/, '');
  const formatted = clean ? `@${clean}` : '';
  const updated = db.updateSettings({ tiktokHandle: formatted });
  orchestrator.emit({ type: 'settings:updated', settings: updated });
  emitAccountsStatus();
  res.json(getAccountsStatus());
});

// ---------------------------------------------------------------------------
// Core Studio & Bot API Routes
// ---------------------------------------------------------------------------

app.get('/api/bootstrap', (_req, res) => {
  res.json({
    settings: db.getSettings(),
    twitch: getTwitchStatus(),
    accounts: getAccountsStatus(),
    chatLogs: db.getRecentChatLogs(80),
    commands: db.listCommands(),
    viewers: db.listViewers(50),
    rewards: db.listRewards(),
    usage: db.getUsageSummary(),
    usageLogs: db.getRecentUsageLogs(25),
    activeTrivia: orchestrator.getActiveTrivia(),
    avatarExpression: orchestrator.getCurrentExpression(),
  });
});

app.get('/api/providers/status', async (_req, res) => {
  const ollama = await listOllamaModels();
  res.json({
    geminiConfigured: Boolean(process.env['GEMINI_API_KEY']),
    openaiConfigured: Boolean(process.env['OPENAI_API_KEY']),
    ollamaAvailable: ollama.available,
    ollamaModels: ollama.models,
    ollamaBaseUrl: getOllamaBaseUrl(),
  });
});

app.put('/api/settings', (req, res) => {
  const patch = req.body as Partial<BruiserSettings>;
  const updated = db.updateSettings(patch);
  orchestrator.emit({ type: 'settings:updated', settings: updated });
  res.json(updated);
});

async function broadcastToConnectedPlatforms(replyText: string): Promise<void> {
  if (twitchIrc.isConnected()) {
    await twitchIrc.sendChatMessage(replyText);
  }
  if (youtubeLive.isConnected()) {
    await youtubeLive.sendChatMessage(replyText);
  }
}

app.post('/api/chat/send', async (req, res) => {
  const {
    author = 'Streamer',
    role = 'broadcaster',
    text,
    platform = 'twitch',
  } = req.body as {
    author?: string;
    role?: ViewerProfile['role'];
    text?: string;
    platform?: PlatformId;
  };

  if (!text || !text.trim()) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  const settings = db.getSettings();
  const cleanAuthor = author.trim() || 'Viewer';
  const username = cleanAuthor.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'viewer';
  const channel = settings.twitchChannel || 'studio-live';

  await orchestrator.processIncomingMessage({
    platform,
    channel,
    userId: `studio:${username}`,
    username,
    displayName: cleanAuthor,
    role,
    text: text.trim(),
    replyFn: broadcastToConnectedPlatforms,
  });

  res.json({ ok: true });
});

app.delete('/api/chat', (_req, res) => {
  db.clearChatLogs();
  res.json({ ok: true });
});

app.post('/api/tts/test', async (req, res) => {
  const settings = db.getSettings();
  const text =
    (req.body as { text?: string })?.text?.trim() ||
    `Mic check! ${settings.botName} is locked in and ready to co-host the stream.`;

  if (!process.env['GEMINI_API_KEY']) {
    orchestrator.emit({
      type: 'tts:speak',
      text,
      expression: 'speaking',
    });
    res.json({ fallback: 'browser', text });
    return;
  }

  try {
    const audio = await generateSpeechAudio({
      text,
      voice: settings.ttsVoice,
      style: settings.ttsStyle,
    });
    if (!audio) {
      orchestrator.emit({
        type: 'tts:speak',
        text,
        expression: 'speaking',
      });
      res.json({ fallback: 'browser', text });
      return;
    }
    orchestrator.emit({
      type: 'tts:audio',
      audioBase64: audio.audioBase64,
      mimeType: audio.mimeType,
      text,
      expression: 'speaking',
    });
    res.json(audio);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'TTS generation failed',
    });
  }
});

// ---------------------------------------------------------------------------
// Games, Trivia & Overlay Events
// ---------------------------------------------------------------------------

app.post('/api/games/trivia', async (_req, res) => {
  const settings = db.getSettings();
  try {
    const trivia = await orchestrator.startTriviaRound(
      settings.twitchChannel || 'studio-live',
      twitchIrc.isConnected() || youtubeLive.isConnected()
        ? broadcastToConnectedPlatforms
        : undefined,
    );
    res.json(trivia);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to start trivia round',
    });
  }
});

app.post('/api/games/event', async (_req, res) => {
  const settings = db.getSettings();
  try {
    await orchestrator.triggerRandomEvent(
      settings.twitchChannel || 'studio-live',
      twitchIrc.isConnected() || youtubeLive.isConnected()
        ? broadcastToConnectedPlatforms
        : undefined,
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to trigger event',
    });
  }
});

app.post('/api/overlay/test', (req, res) => {
  const { title, detail, kind } = req.body as {
    title?: string;
    detail?: string;
    kind?: 'reward' | 'trivia' | 'event' | 'challenge';
  };
  const notification = orchestrator.pushOverlayNotification({
    kind: kind || 'event',
    title: title || 'Co-Host Alert',
    detail: detail || 'OBS Browser-Source connection verified!',
  });
  orchestrator.emit({
    type: 'avatar:state',
    expression: 'hyped',
    speakingText: detail || 'OBS overlay signal active and ready for stream!',
  });
  setTimeout(() => {
    orchestrator.emit({ type: 'avatar:state', expression: 'idle' });
  }, 4000);
  res.json(notification);
});

// ---------------------------------------------------------------------------
// Commands, Viewers, Rewards & Usage
// ---------------------------------------------------------------------------

app.get('/api/commands', (_req, res) => {
  res.json(db.listCommands());
});

app.post('/api/commands', (req, res) => {
  const { name, response, cooldownSec, enabled } = req.body as {
    name?: string;
    response?: string;
    cooldownSec?: number;
    enabled?: boolean;
  };
  if (!name || !response) {
    res.status(400).json({ error: 'Command name and response are required.' });
    return;
  }
  const saved = db.upsertCommand({ name, response, cooldownSec, enabled });
  res.json(saved);
});

app.delete('/api/commands/:name', (req, res) => {
  const deleted = db.deleteCommand(req.params.name);
  res.json({ deleted });
});

app.get('/api/viewers', (_req, res) => {
  res.json(db.listViewers(100));
});

app.patch('/api/viewers/:platform/:userId', (req, res) => {
  const { notes, points } = req.body as { notes?: string; points?: number };
  const updated = db.updateViewerMemory(
    req.params.platform as PlatformId,
    req.params.userId,
    notes ?? '',
    points,
  );
  if (!updated) {
    res.status(404).json({ error: 'Viewer not found' });
    return;
  }
  res.json(updated);
});

app.get('/api/rewards', (_req, res) => {
  res.json(db.listRewards());
});

app.post('/api/rewards', (req, res) => {
  const { title, cost, description, type } = req.body as {
    title?: string;
    cost?: number;
    description?: string;
    type?: 'shoutout' | 'tts' | 'challenge' | 'custom';
  };
  if (!title || !cost) {
    res.status(400).json({ error: 'Reward title and cost are required.' });
    return;
  }
  const created = db.createReward({
    title,
    cost: Number(cost),
    description: description || 'Custom channel reward',
    type: type || 'custom',
    enabled: true,
  });
  res.json(created);
});

app.delete('/api/rewards/:id', (req, res) => {
  const deleted = db.deleteReward(Number(req.params.id));
  res.json({ deleted });
});

app.get('/api/usage', (_req, res) => {
  res.json({
    summary: db.getUsageSummary(),
    logs: db.getRecentUsageLogs(40),
  });
});

app.get('/api/export/bundle', (_req, res) => {
  const bundle = {
    product: 'Bruiser AI',
    exportedAt: new Date().toISOString(),
    settings: db.getSettings(),
    commands: db.listCommands(),
    rewards: db.listRewards(),
    oauthCallbacks: {
      twitch: getRedirectUri('/auth/callback'),
      youtube: getRedirectUri('/auth/callback/youtube'),
      tiktok: getRedirectUri('/auth/callback/tiktok'),
    },
    obsOverlays: {
      all: `${getRedirectUri('')}/?overlay=all`,
      avatar: `${getRedirectUri('')}/?overlay=avatar`,
      subtitles: `${getRedirectUri('')}/?overlay=subtitles`,
      events: `${getRedirectUri('')}/?overlay=events`,
    },
  };

  res.setHeader('Content-Disposition', 'attachment; filename="bruiser-ai-config.json"');
  res.json(bundle);
});

app.get('/api/update/check', async (_req, res) => {
  try {
    const status = await checkForUpdates();
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to check for updates.',
    });
  }
});

app.post('/api/update/apply', async (req, res) => {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    if (!isAllowedRequestOrigin(origin) && originHost !== host) {
      res.status(403).json({ error: 'Cross-origin update requests are blocked.' });
      return;
    }
  } else if (req.headers['x-requested-with'] !== 'bruiser-updater') {
    res.status(403).json({ error: 'Missing required update verification header.' });
    return;
  }

  try {
    const result = await applyLatestUpdate();
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to apply update.',
    });
  }
});

// ---------------------------------------------------------------------------
// HTTP + WebSocket Server + Vite Middleware
// ---------------------------------------------------------------------------

async function startServer(): Promise<void> {
  const port = Number(process.env['PORT'] || 3000);
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (socket) => {
    const syncPayload: ServerWsEvent = {
      type: 'state:sync',
      settings: db.getSettings(),
      twitch: getTwitchStatus(),
      accounts: getAccountsStatus(),
      usage: db.getUsageSummary(),
      avatarExpression: orchestrator.getCurrentExpression(),
      activeTrivia: orchestrator.getActiveTrivia(),
    };
    socket.send(JSON.stringify(syncPayload));

    const unsubscribe = orchestrator.subscribe((event) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(event));
      }
    });

    socket.on('close', () => {
      unsubscribe();
    });
  });

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Bruiser AI server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
