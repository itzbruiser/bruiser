import dotenv from 'dotenv';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { generateSpeechAudio, getOllamaBaseUrl, listOllamaModels } from './server/ai.ts';
import { APP_ROOT_DIR, db } from './server/db.ts';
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
import { applyLatestUpdate, checkForUpdates, getCurrentVersion } from './server/updater.ts';
import {
  ObsStreamlabsBridge,
  buildObsSceneCollectionJson,
} from './server/platforms/obsBridge.ts';
import {
  isValidDiscordWebhookUrl,
  postDiscordWebhook,
} from './server/platforms/discordWebhook.ts';
import { TwitchEventSubAdapter } from './server/platforms/twitchEventSub.ts';
import {
  TwitchIrcAdapter,
  createTwitchClip,
  fetchTwitchChannelInfo,
  fetchTwitchChannelPointsRewards,
  fetchTwitchLiveStream,
  fetchTwitchShoutoutInfo,
  refreshTwitchAccessToken,
  setTwitchShieldMode,
  updateTwitchChannelInfo,
} from './server/platforms/twitchIrc.ts';
import { YouTubeLiveAdapter, refreshYouTubeAccessToken } from './server/platforms/youtubeLive.ts';
import { isValidAudioDataUrl, sanitizeImportedBundle } from './server/utils/logic.ts';
import type {
  AutomationActionType,
  AutomationTriggerType,
  AvatarExpression,
  BruiserSettings,
  DiagnosticCheck,
  ObsBridgeType,
  OverlayLayout,
  PlatformAccountsStatus,
  PlatformId,
  ServerWsEvent,
  StreamGoalType,
  SystemDiagnostics,
  TikTokStatus,
  TwitchRewardMapping,
  TwitchStatus,
  ViewerProfile,
  YouTubeStatus,
} from './src/types/bruiser.ts';

// Always load .env from the Bruiser AI install folder even if launched from a Desktop shortcut
dotenv.config({ path: path.join(APP_ROOT_DIR, '.env') });

const TWITCH_AUTHORIZE_URL = 'https://id.twitch.tv/oauth2/authorize';
const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const TWITCH_USERS_URL = 'https://api.twitch.tv/helix/users';
const TWITCH_SCOPES =
  'chat:read chat:edit user:read:email moderator:read:followers channel:read:subscriptions bits:read channel:read:redemptions clips:edit channel:manage:broadcast moderator:manage:chat_settings';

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
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// Same-origin CSRF guard for mutating /api/* requests when Origin header is present
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const reqHost = req.headers.host || '';
    if (!isAllowedRequestOrigin(origin) && originHost !== reqHost) {
      res.status(403).json({ error: 'Forbidden cross-origin request.' });
      return;
    }
  }
  next();
});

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
let eventSubError: string | null = null;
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

const twitchEventSub = new TwitchEventSubAdapter(
  async (event) => {
    const settings = db.getSettings();
    const channel = settings.twitchChannel || db.getOAuthConnection('twitch')?.username || 'studio-live';
    await orchestrator.handleTwitchStreamEvent(
      event,
      channel,
      twitchIrc.isConnected() || youtubeLive.isConnected()
        ? broadcastToConnectedPlatforms
        : undefined,
    );
  },
  (connected, err) => {
    eventSubError = err;
    if (connected) {
      console.log('[TwitchEventSub] Subscribed to live channel alerts');
    }
    emitAccountsStatus();
  },
);

const youtubeLive = new YouTubeLiveAdapter(
  async (msg) => {
    await orchestrator.processIncomingMessage(msg);
  },
  (connected, _chatId, title, err) => {
    youtubeChatError = err;
    if (connected) {
      orchestrator.updateStreamLiveState({
        platform: 'youtube',
        isLive: true,
        title: title || 'YouTube Live',
      });
    }
    emitAccountsStatus();
  },
  () => {
    orchestrator.updateStreamLiveState({
      platform: 'youtube',
      isLive: false,
    });
  },
);

const obsBridge = new ObsStreamlabsBridge({
  onStatusChange: (status) => {
    orchestrator.emit({ type: 'obs:status', status });
  },
  onSceneChanged: (sceneName) => {
    const settings = db.getSettings();
    const channel = settings.twitchChannel || db.getOAuthConnection('twitch')?.username || 'studio-live';
    void orchestrator.handleObsSceneChange(
      sceneName,
      channel,
      twitchIrc.isConnected() || youtubeLive.isConnected()
        ? broadcastToConnectedPlatforms
        : undefined,
    );
  },
  onStreamStateChanged: (isLive) => {
    orchestrator.updateStreamLiveState({
      platform: 'twitch',
      isLive,
    });
  },
  onReplaySaved: (savedPath) => {
    const settings = db.getSettings();
    const channel = settings.twitchChannel || 'local-obs';
    const replayClip = {
      id: `replay-${Date.now()}`,
      url: savedPath || 'OBS Replay Buffer Saved',
      editUrl: '',
      createdBy: 'OBS Replay Buffer',
      channel,
      createdAt: new Date().toISOString(),
      source: 'obs' as const,
    };
    db.saveClip(replayClip);
    orchestrator.emit({ type: 'clip:created', clip: replayClip });
    orchestrator.pushOverlayNotification({
      kind: 'event',
      title: 'OBS Replay Buffer Saved',
      detail: savedPath ? `Saved locally: ${path.basename(savedPath)}` : 'Local replay clip saved!',
    });
  },
});

function getActiveOverlayLayout(): OverlayLayout {
  const settings = db.getSettings();
  return db.getOverlayLayout(settings.activeOverlayLayoutId || 'default-stage');
}

function activateOverlayLayout(layoutId: string): OverlayLayout {
  const layout = db.getOverlayLayout(layoutId);
  const updated = db.updateSettings({
    activeOverlayLayoutId: layout.id,
    overlayAccentColor: layout.accentColor,
    overlayFontSize: layout.fontSize,
    overlayDurationSec: layout.durationSec,
  });
  orchestrator.emit({ type: 'settings:updated', settings: updated });
  orchestrator.emit({
    type: 'layout:updated',
    activeLayout: layout,
    layouts: db.listOverlayLayouts(),
  });
  return layout;
}

orchestrator.setClipHandler(createTwitchClip);
orchestrator.setLayoutSwitchHandler((layoutId) => {
  activateOverlayLayout(layoutId);
});
orchestrator.setObsSceneHandler(async (sceneName) => {
  await obsBridge.setCurrentScene(sceneName);
});
orchestrator.setObsSourceToggleHandler(async (sourceName, durationSec) => {
  await obsBridge.triggerTimedSourceToggle(sourceName, durationSec || 5);
});
orchestrator.setShoutoutLookupHandler(fetchTwitchShoutoutInfo);
orchestrator.setChannelUpdateHandler(updateTwitchChannelInfo);
orchestrator.setShieldModeHandler(setTwitchShieldMode);
orchestrator.setPlatformSenders({
  twitch: async (text) => {
    if (twitchIrc.isConnected()) await twitchIrc.sendChatMessage(text);
  },
  youtube: async (text) => {
    if (youtubeLive.isConnected()) await youtubeLive.sendChatMessage(text);
  },
});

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
    eventSubConnected: twitchEventSub.isConnected(),
    eventSubError,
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
  orchestrator.emit({ type: 'accounts:status', accounts: getAccountsStatus() });
}

async function refreshTikTokAccessToken(): Promise<void> {
  const record = db.getOAuthConnection('tiktok');
  const clientKey = process.env['TIKTOK_CLIENT_KEY'] || '';
  const clientSecret = process.env['TIKTOK_CLIENT_SECRET'] || '';
  if (!record?.refreshToken || !clientKey || !clientSecret) return;

  const resp = await fetch(TIKTOK_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: record.refreshToken,
    }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
  };
  if (resp.ok && data.access_token) {
    db.saveOAuthConnection({
      ...record,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || record.refreshToken,
    });
  }
}

async function proactiveRefreshSavedTokens(): Promise<void> {
  const twitch = db.getOAuthConnection('twitch');
  if (twitch?.refreshToken && process.env['TWITCH_CLIENT_ID'] && process.env['TWITCH_CLIENT_SECRET']) {
    try {
      await refreshTwitchAccessToken();
    } catch (err) {
      console.warn('[TokenKeepAlive] Twitch refresh skipped:', err instanceof Error ? err.message : err);
    }
  }
  const youtube = db.getOAuthConnection('youtube');
  if (youtube?.refreshToken && process.env['YOUTUBE_CLIENT_ID'] && process.env['YOUTUBE_CLIENT_SECRET']) {
    try {
      await refreshYouTubeAccessToken();
    } catch (err) {
      console.warn('[TokenKeepAlive] YouTube refresh skipped:', err instanceof Error ? err.message : err);
    }
  }
  const tiktok = db.getOAuthConnection('tiktok');
  if (tiktok?.refreshToken && process.env['TIKTOK_CLIENT_KEY'] && process.env['TIKTOK_CLIENT_SECRET']) {
    try {
      await refreshTikTokAccessToken();
    } catch (err) {
      console.warn('[TokenKeepAlive] TikTok refresh skipped:', err instanceof Error ? err.message : err);
    }
  }
}

async function pollLiveStreamStatus(): Promise<void> {
  if (!db.getOAuthConnection('twitch') || !process.env['TWITCH_CLIENT_ID']) return;
  try {
    const live = await fetchTwitchLiveStream();
    orchestrator.updateStreamLiveState({
      platform: 'twitch',
      isLive: live.isLive,
      title: live.title,
      gameName: live.gameName,
      viewerCount: live.viewerCount,
      startedAt: live.startedAt,
    });
  } catch {
    // Non-fatal transient polling error
  }
}

// Auto-reconnect to the last connected Twitch / YouTube chat & EventSub on startup
void (async () => {
  await proactiveRefreshSavedTokens();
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

  // 1b. Twitch EventSub WebSocket alerts & initial live status check
  if (savedTwitch) {
    void pollLiveStreamStatus();
    if (settings.twitchEventSubEnabled !== false) {
      void twitchEventSub.connect().catch((err) => {
        eventSubError = err instanceof Error ? err.message : 'EventSub connect error';
        emitAccountsStatus();
      });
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

  // 3. OBS Studio / Streamlabs Desktop Bridge
  const obsPassword = db.getLocalSecret('obs_password');
  obsBridge.configure({
    type: settings.obsBridgeType || 'obs',
    host: settings.obsHost || '127.0.0.1',
    port: settings.obsPort || (settings.obsBridgeType === 'streamlabs' ? 59650 : 4455),
    password: obsPassword,
  });
  if (settings.obsAutoConnect) {
    void obsBridge.connect().catch((err) => {
      console.warn('[AutoConnect] OBS/Streamlabs bridge pending:', err instanceof Error ? err.message : err);
    });
  }
})();

// Keep linked OAuth tokens fresh every 2 hours so accounts stay linked across restarts & upgrades
setInterval(() => {
  void proactiveRefreshSavedTokens();
}, 2 * 60 * 60 * 1000);

// Watch connected Twitch stream live/offline status every 45s (triggers end-of-stream reminder)
setInterval(() => {
  void pollLiveStreamStatus();
}, 45_000);

// Scheduled chat timers heartbeat (runs every 30s)
setInterval(() => {
  const settings = db.getSettings();
  const channel = settings.twitchChannel || 'studio-live';
  const hasConnectedChat = twitchIrc.isConnected() || youtubeLive.isConnected();
  void orchestrator
    .runDueTimers(channel, hasConnectedChat ? broadcastToConnectedPlatforms : undefined)
    .catch((err) => {
      console.error('[Timers] Tick error:', err);
    });
}, 30_000);

// Watch-time & loyalty rank ticker (runs every 60s)
setInterval(() => {
  orchestrator.tickActiveWatchers(1);
}, 60_000);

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

    if (updatedSettings.twitchEventSubEnabled !== false) {
      void twitchEventSub.connect().catch((err) => {
        eventSubError = err instanceof Error ? err.message : 'EventSub connect error';
        emitAccountsStatus();
      });
    }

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
  const platform = (req.body as { platform?: OAuthProviderId })?.platform || 'twitch';
  if (platform === 'twitch') {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteOAuthSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    await twitchIrc.disconnect();
    await twitchEventSub.disconnect();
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

app.post('/api/twitch/sync-channel', async (_req, res) => {
  try {
    const info = await fetchTwitchChannelInfo();
    const updated = db.updateSettings({
      streamGame: info.gameName,
      streamTopic: info.title,
    });
    orchestrator.emit({ type: 'settings:updated', settings: updated });
    res.json({ settings: updated, synced: info });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to sync Twitch channel info.',
    });
  }
});

app.post('/api/twitch/clip', async (req, res) => {
  const { requestedBy = 'Streamer', source = 'studio' } = (req.body || {}) as {
    requestedBy?: string;
    source?: 'voice' | 'chat' | 'studio' | 'tray';
  };
  const safeSource =
    source === 'voice' || source === 'chat' || source === 'tray' ? source : 'studio';
  const settings = db.getSettings();
  const channel = settings.twitchChannel || db.getOAuthConnection('twitch')?.username || 'studio-live';
  try {
    const clip = await orchestrator.triggerClip({
      requestedBy: requestedBy.trim() || 'Streamer',
      source: safeSource,
      channel,
      platform: 'twitch',
      role: 'broadcaster',
      replyFn:
        twitchIrc.isConnected() || youtubeLive.isConnected()
          ? broadcastToConnectedPlatforms
          : undefined,
    });
    res.json({ ok: true, clip });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to create Twitch clip.',
    });
  }
});

app.get('/api/clips', (_req, res) => {
  res.json(db.listClips(30));
});

app.get('/api/pacing', (_req, res) => {
  res.json(orchestrator.getPacingStatus());
});

app.get('/api/stream/status', (_req, res) => {
  const settings = db.getSettings();
  res.json({
    running: true,
    pid: process.pid,
    version: getCurrentVersion(),
    aiEnabled: settings.aiEnabled,
    emergencyMuted: settings.emergencyMuted,
    stream: orchestrator.getStreamStatus(),
    pacing: orchestrator.getPacingStatus(),
    accounts: getAccountsStatus(),
  });
});

app.post('/api/stream/ack-ended', (_req, res) => {
  res.json(orchestrator.acknowledgeStreamEnded());
});

app.post('/api/system/shutdown', async (req, res) => {
  const remoteIp = req.ip || req.socket.remoteAddress || '';
  const isLoopback =
    remoteIp === '127.0.0.1' ||
    remoteIp === '::1' ||
    remoteIp === '::ffff:127.0.0.1';
  if (!isLoopback) {
    res.status(403).json({ error: 'Shutdown is only allowed from the local machine.' });
    return;
  }
  const hasOriginOrTrayHeader =
    Boolean(req.headers.origin) || req.headers['x-requested-with'] === 'bruiser-tray';
  if (!hasOriginOrTrayHeader) {
    res.status(403).json({ error: 'Missing required local shutdown verification header.' });
    return;
  }

  res.json({ ok: true, message: 'Bruiser AI is shutting down cleanly.' });
  setTimeout(() => {
    void Promise.allSettled([
      twitchIrc.disconnect(),
      twitchEventSub.disconnect(),
      youtubeLive.disconnect(),
      obsBridge.disconnect(true),
    ]).finally(() => {
      db.checkpoint();
      process.exit(0);
    });
  }, 300);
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
  const settings = db.getSettings();
  const layouts = db.listOverlayLayouts();
  const activeLayout = getActiveOverlayLayout();
  res.json({
    settings,
    accounts: getAccountsStatus(),
    chatLogs: db.getRecentChatLogs(80),
    commands: db.listCommands(),
    viewers: db.listViewers(50),
    rewards: db.listRewards(),
    timers: db.listTimers(),
    clips: db.listClips(25),
    usage: db.getUsageSummary(),
    usageLogs: db.getRecentUsageLogs(25),
    activeTrivia: orchestrator.getActiveTrivia(),
    activePoll: orchestrator.getActivePoll(),
    activeScramble: orchestrator.getActiveScramble(),
    activeBoss: orchestrator.getActiveBoss(),
    activePrediction: orchestrator.getActivePrediction(),
    activeGiveaway: orchestrator.getActiveGiveaway(),
    activeHeist: orchestrator.getActiveHeist(),
    activeChallenge: orchestrator.getActiveChallenge(),
    quotes: db.listQuotes(100),
    counters: db.listCounters(),
    goals: db.listStreamGoals(),
    songs: db.listSongQueue(30),
    automations: db.listAutomationRules(),
    discordStatus: {
      configured: Boolean(db.getLocalSecret('discord_webhook_url')),
      notifyGoLive: settings.discordNotifyGoLive,
      notifyClips: settings.discordNotifyClips,
      notifyRecap: settings.discordNotifyRecap,
    },
    pendingModReplies: orchestrator.getPendingModReplies(),
    avatarExpression: orchestrator.getCurrentExpression(),
    streamStatus: orchestrator.getStreamStatus(),
    pacing: orchestrator.getPacingStatus(),
    layouts,
    activeLayout,
    obsStatus: obsBridge.getStatus(),
    obsRules: db.listObsSceneRules(),
    customSfx: db.listCustomSfx(),
    rewardMappings: db.listTwitchRewardMappings(),
    webhookToken: db.getWebhookToken(),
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
  const prev = db.getSettings();
  const patch = req.body as Partial<BruiserSettings>;
  const updated = db.updateSettings(patch);
  orchestrator.emit({ type: 'settings:updated', settings: updated });
  orchestrator.emit({ type: 'pacing:updated', pacing: orchestrator.getPacingStatus() });

  if (prev.twitchEventSubEnabled !== updated.twitchEventSubEnabled) {
    if (updated.twitchEventSubEnabled && db.getOAuthConnection('twitch')) {
      void twitchEventSub.connect().catch((err) => {
        eventSubError = err instanceof Error ? err.message : 'EventSub connect error';
        emitAccountsStatus();
      });
    } else if (!updated.twitchEventSubEnabled) {
      void twitchEventSub.disconnect();
    }
  }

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

app.post('/api/chat/say', async (req, res) => {
  const {
    text,
    expression = 'speaking',
    speakWithTts,
    broadcastToChat = true,
    platform = 'twitch',
  } = req.body as {
    text?: string;
    expression?: AvatarExpression;
    speakWithTts?: boolean;
    broadcastToChat?: boolean;
    platform?: PlatformId;
  };

  if (!text || !text.trim()) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  const settings = db.getSettings();
  const validExpressions: AvatarExpression[] = [
    'idle',
    'thinking',
    'speaking',
    'hyped',
    'sarcastic',
    'alert',
  ];
  const safeExpr = validExpressions.includes(expression) ? expression : 'speaking';
  const entry = await orchestrator.sayAsBruiser({
    text: text.trim(),
    expression: safeExpr,
    speakWithTts: typeof speakWithTts === 'boolean' ? speakWithTts : settings.ttsEnabled,
    platform,
    channel: settings.twitchChannel || 'studio-live',
    replyFn:
      broadcastToChat && (twitchIrc.isConnected() || youtubeLive.isConnected())
        ? broadcastToConnectedPlatforms
        : undefined,
  });

  res.json({ ok: true, entry });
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

app.post('/api/games/trivia/hint', async (_req, res) => {
  const settings = db.getSettings();
  try {
    await orchestrator.sendTriviaHint(
      settings.twitchChannel || 'studio-live',
      twitchIrc.isConnected() || youtubeLive.isConnected()
        ? broadcastToConnectedPlatforms
        : undefined,
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to send trivia hint.',
    });
  }
});

app.post('/api/games/trivia/end', async (req, res) => {
  const settings = db.getSettings();
  const reveal = (req.body as { reveal?: boolean })?.reveal !== false;
  await orchestrator.endTriviaRound(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
    reveal,
  );
  res.json({ ok: true });
});

app.post('/api/games/event', async (_req, res) => {
  const settings = db.getSettings();
  try {
    const challenge = await orchestrator.triggerRandomEvent(
      settings.twitchChannel || 'studio-live',
      twitchIrc.isConnected() || youtubeLive.isConnected()
        ? broadcastToConnectedPlatforms
        : undefined,
    );
    res.json({ ok: true, challenge });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to trigger event',
    });
  }
});

app.post('/api/games/challenge/complete', async (_req, res) => {
  const settings = db.getSettings();
  const completed = await orchestrator.completeChallenge(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
  );
  res.json({ ok: true, challenge: completed });
});

app.post('/api/games/challenge/cancel', async (_req, res) => {
  const settings = db.getSettings();
  const result = await orchestrator.cancelOrRefundChallenge(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
  );
  res.json({ ok: true, result });
});

app.post('/api/overlay/test', (req, res) => {
  const { title, detail, kind, expression } = req.body as {
    title?: string;
    detail?: string;
    kind?: 'reward' | 'trivia' | 'event' | 'challenge';
    expression?: AvatarExpression;
  };
  const validExpressions: AvatarExpression[] = [
    'idle',
    'thinking',
    'speaking',
    'hyped',
    'sarcastic',
    'alert',
  ];
  const targetExpr: AvatarExpression =
    expression && validExpressions.includes(expression) ? expression : 'hyped';

  const notification = orchestrator.pushOverlayNotification({
    kind: kind || 'event',
    title: title || 'Co-Host Alert',
    detail: detail || 'OBS Browser-Source connection verified!',
  });
  orchestrator.setAvatarState(
    targetExpr,
    detail || 'OBS overlay signal active and ready for stream!',
  );
  setTimeout(() => {
    if (orchestrator.getCurrentExpression() === targetExpr) {
      orchestrator.setAvatarState('idle');
    }
  }, 4000);
  res.json(notification);
});

// ---------------------------------------------------------------------------
// Overlay Layouts (Drag-and-Drop Editor & Named Presets)
// ---------------------------------------------------------------------------

app.get('/api/layouts', (_req, res) => {
  res.json({
    activeLayout: getActiveOverlayLayout(),
    layouts: db.listOverlayLayouts(),
  });
});

app.post('/api/layouts', (req, res) => {
  const input = (req.body || {}) as Partial<OverlayLayout>;
  const saved = db.saveOverlayLayout({
    ...input,
    id:
      input.id && input.id.trim()
        ? input.id.trim()
        : `layout-${crypto.randomBytes(4).toString('hex')}`,
  });
  const activeLayout = activateOverlayLayout(saved.id);
  res.json({ layout: saved, activeLayout, layouts: db.listOverlayLayouts() });
});

app.put('/api/layouts/:id', (req, res) => {
  const input = (req.body || {}) as Partial<OverlayLayout>;
  const saved = db.saveOverlayLayout({ ...input, id: req.params.id });
  const settings = db.getSettings();
  const activeLayout =
    settings.activeOverlayLayoutId === saved.id
      ? activateOverlayLayout(saved.id)
      : getActiveOverlayLayout();
  orchestrator.emit({
    type: 'layout:updated',
    activeLayout,
    layouts: db.listOverlayLayouts(),
  });
  res.json({ layout: saved, activeLayout, layouts: db.listOverlayLayouts() });
});

app.post('/api/layouts/:id/activate', (req, res) => {
  const activeLayout = activateOverlayLayout(req.params.id);
  res.json({ activeLayout, layouts: db.listOverlayLayouts() });
});

app.delete('/api/layouts/:id', (req, res) => {
  const deleted = db.deleteOverlayLayout(req.params.id);
  if (!deleted) {
    res.status(400).json({ error: 'Cannot delete the default layout or layout not found.' });
    return;
  }
  const activeLayout = getActiveOverlayLayout();
  orchestrator.emit({
    type: 'layout:updated',
    activeLayout,
    layouts: db.listOverlayLayouts(),
  });
  res.json({ deleted, activeLayout, layouts: db.listOverlayLayouts() });
});

// ---------------------------------------------------------------------------
// Direct OBS Studio WebSocket v5 & Streamlabs Desktop Remote Control Bridge
// ---------------------------------------------------------------------------

app.get('/api/obs/status', (_req, res) => {
  res.json(obsBridge.getStatus());
});

app.post('/api/obs/connect', async (req, res) => {
  const {
    type,
    host,
    port,
    password,
    autoConnect,
  } = (req.body || {}) as {
    type?: ObsBridgeType;
    host?: string;
    port?: number;
    password?: string;
    autoConnect?: boolean;
  };
  const current = db.getSettings();
  const nextType: ObsBridgeType = type === 'streamlabs' ? 'streamlabs' : 'obs';
  const nextHost = (host || current.obsHost || '127.0.0.1').trim();
  const nextPort = Number(port) || (nextType === 'streamlabs' ? 59650 : 4455);
  const nextPassword =
    typeof password === 'string'
      ? password
      : db.getLocalSecret('obs_password');

  if (typeof password === 'string') {
    db.setLocalSecret('obs_password', password);
  }
  const updated = db.updateSettings({
    obsBridgeType: nextType,
    obsHost: nextHost,
    obsPort: nextPort,
    obsAutoConnect: typeof autoConnect === 'boolean' ? autoConnect : true,
  });
  orchestrator.emit({ type: 'settings:updated', settings: updated });

  try {
    const status = await obsBridge.connect({
      type: nextType,
      host: nextHost,
      port: nextPort,
      password: nextPassword,
    });
    res.json({ ok: true, status });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to connect to OBS / Streamlabs.',
      status: obsBridge.getStatus(),
    });
  }
});

app.post('/api/obs/disconnect', async (_req, res) => {
  await obsBridge.disconnect(true);
  const updated = db.updateSettings({ obsAutoConnect: false });
  orchestrator.emit({ type: 'settings:updated', settings: updated });
  res.json({ ok: true, status: obsBridge.getStatus() });
});

app.post('/api/obs/scene', async (req, res) => {
  const { sceneName } = (req.body || {}) as { sceneName?: string };
  if (!sceneName?.trim()) {
    res.status(400).json({ error: 'Scene name is required.' });
    return;
  }
  try {
    await obsBridge.setCurrentScene(sceneName.trim());
    res.json({ ok: true, status: obsBridge.getStatus() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to switch scene.' });
  }
});

app.post('/api/obs/mute-input', async (req, res) => {
  const { inputName } = (req.body || {}) as { inputName?: string };
  if (!inputName?.trim()) {
    res.status(400).json({ error: 'Input name is required.' });
    return;
  }
  try {
    const result = await obsBridge.toggleInputMute(inputName.trim());
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to toggle input mute.' });
  }
});

app.post('/api/obs/record-toggle', async (_req, res) => {
  try {
    const result = await obsBridge.toggleRecording();
    res.json({ ok: true, ...result, status: obsBridge.getStatus() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to toggle recording.' });
  }
});

app.post('/api/obs/replay-buffer', async (_req, res) => {
  try {
    await obsBridge.saveReplayBuffer();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save Replay Buffer.' });
  }
});

app.get('/api/obs/rules', (_req, res) => {
  res.json(db.listObsSceneRules());
});

app.post('/api/obs/rules', (req, res) => {
  const body = (req.body || {}) as {
    id?: number;
    sceneName?: string;
    layoutId?: string;
    muteAi?: boolean;
    sfxId?: string;
    announcement?: string;
    enabled?: boolean;
  };
  if (!body.sceneName?.trim()) {
    res.status(400).json({ error: 'Scene name is required.' });
    return;
  }
  const saved = db.upsertObsSceneRule({
    id: body.id,
    sceneName: body.sceneName,
    layoutId: body.layoutId,
    muteAi: body.muteAi,
    sfxId: body.sfxId,
    announcement: body.announcement,
    enabled: body.enabled,
  });
  res.json({ rule: saved, rules: db.listObsSceneRules() });
});

app.delete('/api/obs/rules/:id', (req, res) => {
  const deleted = db.deleteObsSceneRule(Number(req.params.id));
  res.json({ deleted, rules: db.listObsSceneRules() });
});

app.get('/api/obs/scene-items', async (req, res) => {
  const sceneName = typeof req.query['scene'] === 'string' ? req.query['scene'] : undefined;
  try {
    const items = await obsBridge.getSceneItems(sceneName);
    res.json({ items });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to list OBS scene items.' });
  }
});

app.post('/api/obs/source-visibility', async (req, res) => {
  const { sourceName, enabled, sceneName, durationSec } = (req.body || {}) as {
    sourceName?: string;
    enabled?: boolean;
    sceneName?: string;
    durationSec?: number;
  };
  if (!sourceName?.trim()) {
    res.status(400).json({ error: 'sourceName is required.' });
    return;
  }
  try {
    if (typeof durationSec === 'number' && durationSec > 0) {
      await obsBridge.triggerTimedSourceToggle(sourceName.trim(), durationSec, sceneName);
      res.json({ ok: true, timed: true });
      return;
    }
    const result = await obsBridge.toggleSourceByName(sourceName.trim(), enabled, sceneName);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to toggle OBS source.' });
  }
});

app.post('/api/obs/filter-toggle', async (req, res) => {
  const { sourceName, filterName, enabled } = (req.body || {}) as {
    sourceName?: string;
    filterName?: string;
    enabled?: boolean;
  };
  if (!sourceName?.trim() || !filterName?.trim()) {
    res.status(400).json({ error: 'sourceName and filterName are required.' });
    return;
  }
  try {
    await obsBridge.setSourceFilterEnabled(sourceName.trim(), filterName.trim(), enabled !== false);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to toggle OBS filter.' });
  }
});

app.post('/api/obs/add-overlay-source', async (req, res) => {
  const { overlayUrl, sourceName, sceneName, width, height } = (req.body || {}) as {
    overlayUrl?: string;
    sourceName?: string;
    sceneName?: string;
    width?: number;
    height?: number;
  };
  const settings = db.getSettings();
  const baseUrl = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
  const finalUrl = (overlayUrl || `${baseUrl}/?overlay=all`).trim();
  const finalName = (sourceName || `${settings.botName} Overlay`).trim();
  const safeW = Number(width) === 2560 && Number(height) === 1440 ? 2560 : 1920;
  const safeH = safeW === 2560 ? 1440 : 1080;
  try {
    const result = await obsBridge.addBruiserBrowserSource(finalUrl, finalName, sceneName, safeW, safeH);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to add Browser Source to OBS Studio.',
    });
  }
});

app.get('/api/obs/scene-collection', (req, res) => {
  const settings = db.getSettings();
  const baseUrl = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
  const is1440 = String(req.query['res'] || '').toLowerCase() === '1440p';
  const collection = buildObsSceneCollectionJson(
    baseUrl,
    settings.botName,
    is1440 ? 2560 : 1920,
    is1440 ? 1440 : 1080,
  );
  res.setHeader('Content-Disposition', 'attachment; filename="bruiser-ai-obs-scene-collection.json"');
  res.json(collection);
});

// ---------------------------------------------------------------------------
// v0.6.0 Community Features: Quotes, Counters, Predictions, Giveaways, Songs,
// Goals, Automations, Shoutout, Shield Mode, Channel Push, Discord & Diagnostics
// ---------------------------------------------------------------------------

app.get('/api/quotes', (_req, res) => {
  res.json(db.listQuotes(100));
});

app.post('/api/quotes', (req, res) => {
  const { text, author, game } = (req.body || {}) as {
    text?: string;
    author?: string;
    game?: string;
  };
  if (!text?.trim()) {
    res.status(400).json({ error: 'Quote text is required.' });
    return;
  }
  const settings = db.getSettings();
  const quote = db.addQuote({
    text: text.trim(),
    author: author?.trim() || settings.twitchChannel || 'Streamer',
    game: game?.trim() || settings.streamGame || '',
    addedBy: 'Studio',
  });
  const list = db.listQuotes(100);
  orchestrator.emit({ type: 'quotes:updated', quotes: list });
  res.json({ quote, quotes: list });
});

app.delete('/api/quotes/:id', (req, res) => {
  const deleted = db.deleteQuote(Number(req.params.id));
  const list = db.listQuotes(100);
  orchestrator.emit({ type: 'quotes:updated', quotes: list });
  res.json({ deleted, quotes: list });
});

app.get('/api/counters', (_req, res) => {
  res.json(db.listCounters());
});

app.post('/api/counters', (req, res) => {
  const { name, label, value, delta } = (req.body || {}) as {
    name?: string;
    label?: string;
    value?: number;
    delta?: number;
  };
  if (!name?.trim()) {
    res.status(400).json({ error: 'Counter name is required.' });
    return;
  }
  const counter =
    typeof delta === 'number'
      ? orchestrator.incrementCounter(name.trim(), delta)
      : (() => {
          const c = db.upsertCounter(name, label, value);
          orchestrator.emit({ type: 'counters:updated', counters: db.listCounters() });
          return c;
        })();
  res.json({ counter, counters: db.listCounters() });
});

app.patch('/api/counters/:name', (req, res) => {
  const { delta, value, label } = (req.body || {}) as {
    delta?: number;
    value?: number;
    label?: string;
  };
  const counter =
    typeof delta === 'number'
      ? orchestrator.incrementCounter(req.params.name, delta)
      : (() => {
          const c = db.upsertCounter(req.params.name, label, value);
          orchestrator.emit({ type: 'counters:updated', counters: db.listCounters() });
          return c;
        })();
  res.json({ counter, counters: db.listCounters() });
});

app.delete('/api/counters/:name', (req, res) => {
  const deleted = db.deleteCounter(req.params.name);
  const counters = db.listCounters();
  orchestrator.emit({ type: 'counters:updated', counters });
  res.json({ deleted, counters });
});

app.post('/api/predictions/start', async (req, res) => {
  const { question, option1, option2 } = (req.body || {}) as {
    question?: string;
    option1?: string;
    option2?: string;
  };
  if (!question?.trim() || !option1?.trim() || !option2?.trim()) {
    res.status(400).json({ error: 'Question and both outcomes are required.' });
    return;
  }
  const settings = db.getSettings();
  const prediction = await orchestrator.startPrediction(
    question,
    option1,
    option2,
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected() ? broadcastToConnectedPlatforms : undefined,
  );
  res.json(prediction);
});

app.post('/api/predictions/lock', (_req, res) => {
  res.json({ ok: true, prediction: orchestrator.lockPrediction() });
});

app.post('/api/predictions/resolve', async (req, res) => {
  const { winnerOptionId, winner } = (req.body || {}) as {
    winnerOptionId?: number;
    winner?: number;
  };
  const resolvedId = Number(winnerOptionId ?? winner);
  const settings = db.getSettings();
  try {
    const prediction = await orchestrator.resolvePrediction(
      resolvedId,
      settings.twitchChannel || 'studio-live',
      twitchIrc.isConnected() || youtubeLive.isConnected() ? broadcastToConnectedPlatforms : undefined,
    );
    res.json({ ok: true, prediction });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to resolve prediction.' });
  }
});

app.post('/api/predictions/cancel', async (_req, res) => {
  const settings = db.getSettings();
  await orchestrator.cancelPrediction(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected() ? broadcastToConnectedPlatforms : undefined,
  );
  res.json({ ok: true });
});

app.post('/api/giveaways/start', async (req, res) => {
  const { title, keyword, subLuckMultiplier } = (req.body || {}) as {
    title?: string;
    keyword?: string;
    subLuckMultiplier?: number;
  };
  const settings = db.getSettings();
  const giveaway = await orchestrator.startGiveaway(
    title || 'Community Giveaway',
    keyword || `${settings.commandPrefix}enter`,
    subLuckMultiplier ?? 2,
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected() ? broadcastToConnectedPlatforms : undefined,
  );
  res.json(giveaway);
});

app.post('/api/giveaways/draw', async (_req, res) => {
  const settings = db.getSettings();
  try {
    const giveaway = await orchestrator.drawGiveawayWinner(
      settings.twitchChannel || 'studio-live',
      twitchIrc.isConnected() || youtubeLive.isConnected() ? broadcastToConnectedPlatforms : undefined,
    );
    res.json({ ok: true, giveaway });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to draw giveaway winner.' });
  }
});

app.post('/api/giveaways/end', (_req, res) => {
  orchestrator.endGiveaway();
  res.json({ ok: true });
});

app.get('/api/songs', (_req, res) => {
  res.json(db.listSongQueue(30));
});

app.post('/api/songs', (req, res) => {
  const { title, query, requestedBy } = (req.body || {}) as {
    title?: string;
    query?: string;
    requestedBy?: string;
  };
  const cleanTitle = (title || query || '').trim();
  if (!cleanTitle) {
    res.status(400).json({ error: 'Song title or query is required.' });
    return;
  }
  const item = db.enqueueSong({
    title: cleanTitle,
    query: (query || cleanTitle).trim(),
    requestedBy: (requestedBy || 'Streamer').trim(),
    platform: 'twitch',
  });
  const songs = db.listSongQueue(30);
  orchestrator.emit({ type: 'songs:updated', songs });
  res.json({ item, songs });
});

app.post('/api/songs/skip', (_req, res) => {
  const next = db.skipCurrentSong();
  const songs = db.listSongQueue(30);
  orchestrator.emit({ type: 'songs:updated', songs });
  res.json({ next, songs });
});

app.post('/api/songs/clear', (_req, res) => {
  db.clearSongQueue();
  orchestrator.emit({ type: 'songs:updated', songs: [] });
  res.json({ ok: true, songs: [] });
});

app.delete('/api/songs/:id', (req, res) => {
  db.removeSong(Number(req.params.id));
  const songs = db.listSongQueue(30);
  orchestrator.emit({ type: 'songs:updated', songs });
  res.json({ ok: true, songs });
});

app.get('/api/goals', (_req, res) => {
  res.json(db.listStreamGoals());
});

app.post('/api/goals', (req, res) => {
  const body = (req.body || {}) as {
    id?: number;
    title?: string;
    goalType?: StreamGoalType;
    currentValue?: number;
    targetValue?: number;
    enabled?: boolean;
  };
  if (!body.title?.trim() || !body.targetValue) {
    res.status(400).json({ error: 'Goal title and target value are required.' });
    return;
  }
  const goal = db.upsertStreamGoal({
    id: body.id,
    title: body.title,
    goalType: body.goalType || 'custom',
    currentValue: body.currentValue ?? 0,
    targetValue: Number(body.targetValue),
    enabled: body.enabled,
  });
  const goals = db.listStreamGoals();
  orchestrator.emit({ type: 'goals:updated', goals });
  res.json({ goal, goals });
});

app.delete('/api/goals/:id', (req, res) => {
  const deleted = db.deleteStreamGoal(Number(req.params.id));
  const goals = db.listStreamGoals();
  orchestrator.emit({ type: 'goals:updated', goals });
  res.json({ deleted, goals });
});

app.get('/api/automations', (_req, res) => {
  res.json(db.listAutomationRules());
});

app.post('/api/automations', (req, res) => {
  const body = (req.body || {}) as {
    id?: number;
    name?: string;
    triggerType?: AutomationTriggerType;
    triggerValue?: string;
    actionType?: AutomationActionType;
    actionTarget?: string;
    cooldownSec?: number;
    enabled?: boolean;
  };
  if (!body.name?.trim() || !body.triggerType || !body.actionType) {
    res.status(400).json({ error: 'Name, trigger type, and action type are required.' });
    return;
  }
  const rule = db.upsertAutomationRule({
    id: body.id,
    name: body.name,
    triggerType: body.triggerType,
    triggerValue: body.triggerValue,
    actionType: body.actionType,
    actionTarget: body.actionTarget || '',
    cooldownSec: body.cooldownSec,
    enabled: body.enabled,
  });
  res.json({ rule, automations: db.listAutomationRules() });
});

app.delete('/api/automations/:id', (req, res) => {
  const deleted = db.deleteAutomationRule(Number(req.params.id));
  res.json({ deleted, automations: db.listAutomationRules() });
});

app.post('/api/automations/:id/test', async (req, res) => {
  const rule = db.listAutomationRules().find((r) => r.id === Number(req.params.id));
  if (!rule) {
    res.status(404).json({ error: 'Automation rule not found.' });
    return;
  }
  const settings = db.getSettings();
  await orchestrator.fireAutomationRule(
    rule,
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected() ? broadcastToConnectedPlatforms : undefined,
  );
  res.json({ ok: true });
});

app.post('/api/shoutout', async (req, res) => {
  const { username, targetUser } = (req.body || {}) as { username?: string; targetUser?: string };
  const resolved = (username || targetUser || '').trim().replace(/^@/, '');
  if (!resolved) {
    res.status(400).json({ error: 'Target username is required.' });
    return;
  }
  const settings = db.getSettings();
  const card = await orchestrator.triggerShoutout(
    resolved,
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected() ? broadcastToConnectedPlatforms : undefined,
  );
  res.json({
    ok: true,
    shoutout: card,
    message: `Shoutout sent for @${card.displayName || resolved}${card.gameName ? ` (${card.gameName})` : ''}!`,
  });
});

app.post('/api/moderation/shield', async (req, res) => {
  const { active, enabled } = (req.body || {}) as { active?: boolean; enabled?: boolean };
  const settings = db.getSettings();
  const desired = typeof active === 'boolean' ? active : enabled;
  const nextActive = typeof desired === 'boolean' ? desired : !settings.shieldModeActive;
  const result = await orchestrator.setShieldMode(
    nextActive,
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected() ? broadcastToConnectedPlatforms : undefined,
  );
  res.json({ ok: true, active: nextActive, settings: db.getSettings(), ...result });
});

app.post('/api/twitch/channel-info', async (req, res) => {
  const { title, gameName, game } = (req.body || {}) as {
    title?: string;
    gameName?: string;
    game?: string;
  };
  const resolvedGame = typeof gameName === 'string' ? gameName : game;
  const patch: Partial<BruiserSettings> = {};
  if (typeof title === 'string') patch.streamTopic = title;
  if (typeof resolvedGame === 'string') patch.streamGame = resolvedGame;
  const updated = db.updateSettings(patch);
  orchestrator.emit({ type: 'settings:updated', settings: updated });
  try {
    const synced = await updateTwitchChannelInfo({ title, gameName: resolvedGame });
    res.json({
      ok: true,
      settings: updated,
      syncedToTwitch: true,
      synced,
      message: 'Stream title & game synced to Twitch!',
    });
  } catch (err) {
    const note = err instanceof Error ? err.message : 'Saved locally.';
    res.json({
      ok: true,
      settings: updated,
      syncedToTwitch: false,
      note,
      message: `Saved locally (${note})`,
    });
  }
});

app.get('/api/discord/webhook', (_req, res) => {
  const settings = db.getSettings();
  const status = {
    configured: Boolean(db.getLocalSecret('discord_webhook_url')),
    notifyGoLive: settings.discordNotifyGoLive,
    notifyClips: settings.discordNotifyClips,
    notifyRecap: settings.discordNotifyRecap,
  };
  res.json({ ...status, status });
});

app.post('/api/discord/webhook', (req, res) => {
  const { webhookUrl, notifyGoLive, notifyClips, notifyRecap } = (req.body || {}) as {
    webhookUrl?: string;
    notifyGoLive?: boolean;
    notifyClips?: boolean;
    notifyRecap?: boolean;
  };
  if (typeof webhookUrl === 'string' && webhookUrl.trim()) {
    if (!isValidDiscordWebhookUrl(webhookUrl)) {
      res.status(400).json({
        error: 'Webhook URL must be a valid https://discord.com/api/webhooks/... URL.',
      });
      return;
    }
    db.setLocalSecret('discord_webhook_url', webhookUrl.trim());
  }
  const patch: Partial<BruiserSettings> = {};
  if (typeof notifyGoLive === 'boolean') patch.discordNotifyGoLive = notifyGoLive;
  if (typeof notifyClips === 'boolean') patch.discordNotifyClips = notifyClips;
  if (typeof notifyRecap === 'boolean') patch.discordNotifyRecap = notifyRecap;
  const updated = db.updateSettings(patch);
  orchestrator.emit({ type: 'settings:updated', settings: updated });
  const status = {
    configured: Boolean(db.getLocalSecret('discord_webhook_url')),
    notifyGoLive: updated.discordNotifyGoLive,
    notifyClips: updated.discordNotifyClips,
    notifyRecap: updated.discordNotifyRecap,
  };
  res.json({ ...status, status });
});

app.delete('/api/discord/webhook', (_req, res) => {
  db.setLocalSecret('discord_webhook_url', '');
  const settings = db.getSettings();
  const status = {
    configured: false,
    notifyGoLive: settings.discordNotifyGoLive,
    notifyClips: settings.discordNotifyClips,
    notifyRecap: settings.discordNotifyRecap,
  };
  res.json({ ...status, status });
});

app.post('/api/discord/test', async (_req, res) => {
  const webhookUrl = db.getLocalSecret('discord_webhook_url');
  if (!webhookUrl) {
    res.status(400).json({ error: 'Save a Discord Webhook URL first.' });
    return;
  }
  const settings = db.getSettings();
  try {
    await postDiscordWebhook({
      webhookUrl,
      botName: settings.botName,
      embed: {
        title: `${settings.botName} Connected!`,
        description: `Bruiser AI Discord notifications are active for **${settings.botName}**.`,
        color: 0x7c3aed,
        timestamp: new Date().toISOString(),
      },
    });
    res.json({ ok: true, message: 'Discord test ping sent!' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Discord test failed.' });
  }
});

app.get('/api/diagnostics', (_req, res) => {
  const settings = db.getSettings();
  const dbDiag = db.getDatabaseDiagnostics();
  const accounts = getAccountsStatus();
  const obs = obsBridge.getStatus();
  const checks: DiagnosticCheck[] = [];

  const hasGemini = Boolean(process.env['GEMINI_API_KEY']);
  const hasOpenAi = Boolean(process.env['OPENAI_API_KEY']);
  if (settings.aiProvider === 'gemini') {
    checks.push({
      id: 'ai',
      label: 'AI Engine (Gemini Free Tier)',
      status: hasGemini ? 'ok' : 'warn',
      detail: hasGemini
        ? `Connected · Model: ${settings.model}`
        : 'GEMINI_API_KEY is not set in .env yet — chat games & custom commands still work.',
      actionHint: hasGemini ? undefined : 'Run Bruiser Setup or add GEMINI_API_KEY to .env and restart.',
    });
  } else if (settings.aiProvider === 'openai') {
    checks.push({
      id: 'ai',
      label: 'AI Engine (OpenAI)',
      status: hasOpenAi ? 'ok' : 'warn',
      detail: hasOpenAi ? `Connected · Model: ${settings.model}` : 'OPENAI_API_KEY is not set in .env.',
    });
  } else {
    checks.push({
      id: 'ai',
      label: 'AI Engine (Local Ollama)',
      status: 'ok',
      detail: `Configured for local Ollama model: ${settings.ollamaModel}`,
    });
  }

  checks.push({
    id: 'twitch',
    label: 'Twitch Integration',
    status: accounts.twitch.connected ? 'ok' : accounts.twitch.ircConnected ? 'ok' : 'warn',
    detail: accounts.twitch.connected
      ? `Linked as @${accounts.twitch.username} · IRC ${accounts.twitch.ircConnected ? 'Live' : 'Standby'} · EventSub ${accounts.twitch.eventSubConnected ? 'Live' : 'Standby'}`
      : accounts.twitch.ircConnected
        ? `Read-only chat connected to #${accounts.twitch.channel}`
        : 'Not linked yet — connect in Live Studio or Setup Guide.',
  });

  checks.push({
    id: 'obs',
    label: 'OBS / Streamlabs Bridge',
    status: obs.connected ? 'ok' : 'warn',
    detail: obs.connected
      ? `Connected (${obs.type.toUpperCase()}) · Active Scene: ${obs.currentScene || 'Unknown'}`
      : 'Not connected — optional for scene switching, 1-click overlay install & Vision snapshots.',
  });

  checks.push({
    id: 'discord',
    label: 'Discord Webhook Alerts',
    status: db.getLocalSecret('discord_webhook_url') ? 'ok' : 'warn',
    detail: db.getLocalSecret('discord_webhook_url')
      ? 'Configured for Go-Live, Clip & Stream Recap embeds.'
      : 'Not configured yet (optional — configure in Safety & Commands).',
  });

  checks.push({
    id: 'db',
    label: 'Local SQLite Database & Backups',
    status: 'ok',
    detail: `Healthy (${dbDiag.sizeKb} KB) · ${dbDiag.backupCount} backup snapshot(s) saved in data/backups/.`,
  });

  const payload: SystemDiagnostics = {
    checkedAt: new Date().toISOString(),
    appVersion: getCurrentVersion(),
    nodeVersion: process.version,
    platform: process.platform,
    dbSizeKb: dbDiag.sizeKb,
    backupCount: dbDiag.backupCount,
    latestBackupAt: dbDiag.latestBackupAt,
    checks,
  };
  res.json(payload);
});

app.post('/api/diagnostics/backup', (_req, res) => {
  const savedPath = db.backupBeforeUpdate(`manual-v${getCurrentVersion()}`);
  if (!savedPath) {
    res.status(500).json({ error: 'Unable to create database backup right now.' });
    return;
  }
  const dbDiag = db.getDatabaseDiagnostics();
  res.json({
    ok: true,
    fileName: path.basename(savedPath),
    ...dbDiag,
  });
});

// ---------------------------------------------------------------------------
// On-Demand Free-Tier Gemini Vision (OBS Screenshot or Browser Frame)
// ---------------------------------------------------------------------------

app.post('/api/vision/analyze', async (req, res) => {
  const { imageBase64, mimeType, prompt, useObs } = (req.body || {}) as {
    imageBase64?: string;
    mimeType?: string;
    prompt?: string;
    useObs?: boolean;
  };
  const settings = db.getSettings();
  const channel = settings.twitchChannel || 'studio-live';
  const replyFn =
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined;

  try {
    let finalBase64 = imageBase64 || '';
    let finalMime = mimeType || 'image/jpeg';

    if (useObs || !finalBase64) {
      const shot = await obsBridge.captureSceneScreenshot();
      finalBase64 = shot.base64;
      finalMime = shot.mimeType;
    }

    const result = await orchestrator.reactToScreenSnapshot({
      imageBase64: finalBase64,
      mimeType: finalMime,
      prompt: prompt?.trim(),
      channel,
      replyFn,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to analyze screen snapshot.',
    });
  }
});

// ---------------------------------------------------------------------------
// Polls, Word Scramble, Boss Raid, Mod Approval Queue & Soundboard SFX
// ---------------------------------------------------------------------------

app.post('/api/polls', async (req, res) => {
  const { question, options } = (req.body || {}) as {
    question?: string;
    options?: string[];
  };
  const settings = db.getSettings();
  try {
    const poll = await orchestrator.startPoll(
      question || '',
      Array.isArray(options) ? options : [],
      settings.twitchChannel || 'studio-live',
      twitchIrc.isConnected() || youtubeLive.isConnected()
        ? broadcastToConnectedPlatforms
        : undefined,
    );
    res.json(poll);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start poll.' });
  }
});

app.post('/api/polls/end', async (_req, res) => {
  const settings = db.getSettings();
  const closed = await orchestrator.endPoll(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
  );
  res.json({ ok: true, poll: closed });
});

app.post('/api/games/scramble', async (_req, res) => {
  const settings = db.getSettings();
  const round = await orchestrator.startScrambleRound(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
  );
  res.json(round);
});

app.post('/api/games/scramble/end', async (req, res) => {
  const settings = db.getSettings();
  const reveal = (req.body as { reveal?: boolean })?.reveal !== false;
  const ended = await orchestrator.endScrambleRound(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
    reveal,
  );
  res.json({ ok: true, scramble: ended });
});

app.post('/api/games/boss', async (req, res) => {
  const { bossName, maxHp } = (req.body || {}) as { bossName?: string; maxHp?: number };
  const settings = db.getSettings();
  const raid = await orchestrator.startBossRaid(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
    bossName,
    maxHp,
  );
  res.json(raid);
});

app.post('/api/games/boss/end', async (_req, res) => {
  const settings = db.getSettings();
  const ended = await orchestrator.endBossRaid(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
  );
  res.json({ ok: true, boss: ended });
});

app.post('/api/games/heist/end', async (_req, res) => {
  const settings = db.getSettings();
  const result = await orchestrator.cancelHeist(
    settings.twitchChannel || 'studio-live',
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined,
  );
  res.json({ ok: true, result });
});

app.get('/api/modqueue', (_req, res) => {
  res.json(orchestrator.getPendingModReplies());
});

app.post('/api/modqueue/:id/approve', async (req, res) => {
  const { text } = (req.body || {}) as { text?: string };
  const entry = await orchestrator.approveModReply(req.params.id, text);
  if (!entry) {
    res.status(404).json({ error: 'Queued reply not found.' });
    return;
  }
  res.json({ ok: true, entry });
});

app.post('/api/modqueue/:id/discard', (req, res) => {
  const removed = orchestrator.discardModReply(req.params.id);
  res.json({ ok: removed });
});

app.get('/api/sfx', (_req, res) => {
  res.json(db.listCustomSfx());
});

app.post('/api/sfx', (req, res) => {
  const { name, dataUrl } = (req.body || {}) as { name?: string; dataUrl?: string };
  if (!name?.trim() || !dataUrl || !isValidAudioDataUrl(dataUrl)) {
    res.status(400).json({ error: 'Provide a valid SFX name and MP3/WAV/OGG/WebM audio clip (under 1.2 MB).' });
    return;
  }
  const saved = db.saveCustomSfx({ name, dataUrl });
  res.json({ sfx: saved, list: db.listCustomSfx() });
});

app.delete('/api/sfx/:id', (req, res) => {
  const deleted = db.deleteCustomSfx(req.params.id);
  res.json({ deleted, list: db.listCustomSfx() });
});

app.post('/api/sfx/play', (req, res) => {
  const { sfxId } = (req.body || {}) as { sfxId?: string };
  if (!sfxId?.trim()) {
    res.status(400).json({ error: 'sfxId is required.' });
    return;
  }
  orchestrator.playSfx(sfxId);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Twitch Channel Points Sync & Action Mappings
// ---------------------------------------------------------------------------

app.get('/api/twitch/channel-points', async (_req, res) => {
  try {
    const rewards = await fetchTwitchChannelPointsRewards();
    res.json({ rewards });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to fetch Twitch Channel Points rewards.',
    });
  }
});

app.get('/api/twitch/reward-mappings', (_req, res) => {
  res.json(db.listTwitchRewardMappings());
});

app.post('/api/twitch/reward-mappings', (req, res) => {
  const body = (req.body || {}) as {
    id?: number;
    rewardTitle?: string;
    actionType?: TwitchRewardMapping['actionType'];
    actionTarget?: string;
    enabled?: boolean;
  };
  if (!body.rewardTitle?.trim() || !body.actionType) {
    res.status(400).json({ error: 'Reward title and action type are required.' });
    return;
  }
  const saved = db.upsertTwitchRewardMapping({
    id: body.id,
    rewardTitle: body.rewardTitle,
    actionType: body.actionType,
    actionTarget: body.actionTarget,
    enabled: body.enabled,
  });
  res.json({ mapping: saved, mappings: db.listTwitchRewardMappings() });
});

app.delete('/api/twitch/reward-mappings/:id', (req, res) => {
  const deleted = db.deleteTwitchRewardMapping(Number(req.params.id));
  res.json({ deleted, mappings: db.listTwitchRewardMappings() });
});

// ---------------------------------------------------------------------------
// Post-Stream Recap & Stream Deck / Touch Portal Local Hotkey Webhooks
// ---------------------------------------------------------------------------

app.get('/api/stream/recap', (_req, res) => {
  const st = orchestrator.getStreamStatus();
  res.json(db.getStreamRecap(st.startedAt, st.endedAt));
});

app.get('/api/hotkey/token', (_req, res) => {
  res.json({ token: db.getWebhookToken() });
});

app.post('/api/hotkey/rotate', (_req, res) => {
  res.json({ token: db.rotateWebhookToken() });
});

function isLocalOrLanRequest(req: express.Request): boolean {
  const ip = (req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (!ip || ip === '127.0.0.1' || ip === '::1') return true;
  if (/^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  return false;
}

app.all('/api/hotkey/:action', async (req, res) => {
  if (!isLocalOrLanRequest(req)) {
    res.status(403).json({ error: 'Hotkey webhooks are restricted to localhost and local LAN devices.' });
    return;
  }
  const provided =
    (typeof req.query['token'] === 'string' ? req.query['token'] : '') ||
    (typeof req.headers['x-bruiser-token'] === 'string' ? req.headers['x-bruiser-token'] : '');
  const expected = db.getWebhookToken();
  if (!provided || provided.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) {
    res.status(401).json({ error: 'Invalid or missing Bruiser hotkey token.' });
    return;
  }

  const action = (req.params.action || '').toLowerCase();
  const target =
    (typeof req.query['target'] === 'string' ? req.query['target'] : '') ||
    ((req.body as { target?: string })?.target || '');
  const settings = db.getSettings();
  const channel = settings.twitchChannel || 'studio-live';
  const replyFn =
    twitchIrc.isConnected() || youtubeLive.isConnected()
      ? broadcastToConnectedPlatforms
      : undefined;

  try {
    if (action === 'toggle-mute' || action === 'mute' || action === 'unmute') {
      const nextMuted = action === 'mute' ? true : action === 'unmute' ? false : !settings.emergencyMuted;
      const updated = db.updateSettings({ emergencyMuted: nextMuted });
      orchestrator.emit({ type: 'settings:updated', settings: updated });
      res.json({ ok: true, emergencyMuted: nextMuted });
      return;
    }
    if (action === 'clip') {
      const clip = await orchestrator.triggerClip({
        requestedBy: 'Stream Deck',
        source: 'hotkey',
        channel,
        platform: 'twitch',
        role: 'broadcaster',
        replyFn,
      });
      res.json({ ok: true, clip });
      return;
    }
    if (action === 'replay') {
      await obsBridge.saveReplayBuffer();
      res.json({ ok: true });
      return;
    }
    if (action === 'record') {
      const rec = await obsBridge.toggleRecording();
      res.json({ ok: true, ...rec });
      return;
    }
    if (action === 'scene' && target) {
      await obsBridge.setCurrentScene(target);
      res.json({ ok: true, scene: target });
      return;
    }
    if (action === 'layout' && target) {
      const activeLayout = activateOverlayLayout(target);
      res.json({ ok: true, layout: activeLayout });
      return;
    }
    if (action === 'sfx' && target) {
      orchestrator.playSfx(target);
      res.json({ ok: true, sfxId: target });
      return;
    }
    if (action === 'trivia') {
      const trivia = await orchestrator.startTriviaRound(channel, replyFn);
      res.json({ ok: true, trivia });
      return;
    }
    if (action === 'scramble') {
      const scramble = await orchestrator.startScrambleRound(channel, replyFn);
      res.json({ ok: true, scramble });
      return;
    }
    if (action === 'boss') {
      const boss = await orchestrator.startBossRaid(channel, replyFn);
      res.json({ ok: true, boss });
      return;
    }
    if (action === 'vision') {
      const shot = await obsBridge.captureSceneScreenshot();
      const result = await orchestrator.reactToScreenSnapshot({
        imageBase64: shot.base64,
        mimeType: shot.mimeType,
        prompt: target || undefined,
        channel,
        replyFn,
      });
      res.json({ ok: true, ...result });
      return;
    }
    if (action === 'say' && target) {
      const entry = await orchestrator.sayAsBruiser({
        text: target,
        channel,
        replyFn,
      });
      res.json({ ok: true, entry });
      return;
    }
    res.status(400).json({ error: `Unknown hotkey action "${action}".` });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Hotkey action failed.' });
  }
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

app.patch('/api/rewards/:id', (req, res) => {
  const id = Number(req.params.id);
  const { title, cost, description, type, enabled } = req.body as {
    title?: string;
    cost?: number;
    description?: string;
    type?: 'shoutout' | 'tts' | 'challenge' | 'custom';
    enabled?: boolean;
  };
  const updated = db.updateReward(id, {
    title,
    cost: typeof cost === 'number' ? cost : undefined,
    description,
    type,
    enabled,
  });
  if (!updated) {
    res.status(404).json({ error: 'Reward not found.' });
    return;
  }
  res.json(updated);
});

app.delete('/api/rewards/:id', (req, res) => {
  const deleted = db.deleteReward(Number(req.params.id));
  res.json({ deleted });
});

app.get('/api/timers', (_req, res) => {
  res.json(db.listTimers());
});

app.post('/api/timers', (req, res) => {
  const { name, message, intervalMin, minChatLines, enabled } = req.body as {
    name?: string;
    message?: string;
    intervalMin?: number;
    minChatLines?: number;
    enabled?: boolean;
  };
  if (!name?.trim() || !message?.trim()) {
    res.status(400).json({ error: 'Timer name and message are required.' });
    return;
  }
  const created = db.createTimer({
    name: name.trim(),
    message: message.trim(),
    intervalMin: Number(intervalMin) || 15,
    minChatLines: Number.isFinite(Number(minChatLines)) ? Number(minChatLines) : 5,
    enabled: enabled !== false,
  });
  res.json(created);
});

app.patch('/api/timers/:id', (req, res) => {
  const id = Number(req.params.id);
  const { name, message, intervalMin, minChatLines, enabled } = req.body as {
    name?: string;
    message?: string;
    intervalMin?: number;
    minChatLines?: number;
    enabled?: boolean;
  };
  const updated = db.updateTimer(id, {
    name,
    message,
    intervalMin: typeof intervalMin === 'number' ? intervalMin : undefined,
    minChatLines: typeof minChatLines === 'number' ? minChatLines : undefined,
    enabled,
  });
  if (!updated) {
    res.status(404).json({ error: 'Timer not found.' });
    return;
  }
  res.json(updated);
});

app.delete('/api/timers/:id', (req, res) => {
  const deleted = db.deleteTimer(Number(req.params.id));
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
    timers: db.listTimers(),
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

app.post('/api/import/bundle', (req, res) => {
  try {
    const sanitized = sanitizeImportedBundle(req.body, db.getSettings());
    const summary = db.importConfigBundle(sanitized);
    orchestrator.emit({ type: 'settings:updated', settings: summary.settings });
    res.json({
      ...summary,
      commands: db.listCommands(),
      rewards: db.listRewards(),
      timers: db.listTimers(),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid Bruiser AI config bundle format.',
    });
  }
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
      accounts: getAccountsStatus(),
      usage: db.getUsageSummary(),
      avatarExpression: orchestrator.getCurrentExpression(),
      activeTrivia: orchestrator.getActiveTrivia(),
      activePoll: orchestrator.getActivePoll(),
      activeScramble: orchestrator.getActiveScramble(),
      activeBoss: orchestrator.getActiveBoss(),
      activePrediction: orchestrator.getActivePrediction(),
      activeGiveaway: orchestrator.getActiveGiveaway(),
      activeHeist: orchestrator.getActiveHeist(),
      activeChallenge: orchestrator.getActiveChallenge(),
      counters: db.listCounters(),
      goals: db.listStreamGoals(),
      songs: db.listSongQueue(30),
      pendingModReplies: orchestrator.getPendingModReplies(),
      streamStatus: orchestrator.getStreamStatus(),
      pacing: orchestrator.getPacingStatus(),
      obsStatus: obsBridge.getStatus(),
      activeLayout: getActiveOverlayLayout(),
      layouts: db.listOverlayLayouts(),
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
    const distPath = path.join(APP_ROOT_DIR, 'dist');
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
