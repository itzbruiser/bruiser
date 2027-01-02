import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Link2,
  LogOut,
  Radio,
  Sparkles,
  Unplug,
} from 'lucide-react';
import type {
  BruiserSettings,
  PlatformAccountsStatus,
  StreamLiveStatus,
} from '../types/bruiser.ts';

type ProviderTab = 'twitch' | 'youtube' | 'tiktok';

interface PlatformAccountsPanelProps {
  accounts: PlatformAccountsStatus;
  settings: BruiserSettings;
  streamStatus?: StreamLiveStatus | null;
  onAccountsChange: (next: PlatformAccountsStatus) => void;
}

export function PlatformAccountsPanel({
  accounts,
  settings,
  streamStatus,
  onAccountsChange,
}: PlatformAccountsPanelProps) {
  const [selectedTab, setSelectedTab] = useState<ProviderTab>('twitch');
  const [connectingProvider, setConnectingProvider] = useState<ProviderTab | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [openGuide, setOpenGuide] = useState<ProviderTab | null>(null);
  const [youtubeMeta, setYoutubeMeta] = useState<{ title: string | null; author: string | null } | null>(null);

  const [twitchChannelInput, setTwitchChannelInput] = useState(
    accounts.twitch.channel || settings.twitchChannel || '',
  );
  const [youtubeVideoInput, setYoutubeVideoInput] = useState(
    accounts.youtube.videoId || settings.youtubeVideoId || '',
  );
  const [tiktokHandleInput, setTiktokHandleInput] = useState(
    accounts.tiktok.handle || settings.tiktokHandle || '',
  );

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (accounts.twitch.channel && !twitchChannelInput) {
      setTwitchChannelInput(accounts.twitch.channel);
    }
  }, [accounts.twitch.channel, twitchChannelInput]);

  useEffect(() => {
    if (accounts.youtube.videoId && !youtubeVideoInput) {
      setYoutubeVideoInput(accounts.youtube.videoId);
    }
  }, [accounts.youtube.videoId, youtubeVideoInput]);

  useEffect(() => {
    if (accounts.tiktok.handle && !tiktokHandleInput) {
      setTiktokHandleInput(accounts.tiktok.handle);
    }
  }, [accounts.tiktok.handle, tiktokHandleInput]);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const refreshStatus = async () => {
    const res = await fetch('/api/auth/status', { credentials: 'include' });
    if (res.ok) {
      const data = (await res.json()) as PlatformAccountsStatus;
      onAccountsChange(data);
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        setOpenGuide(null);
        setError(null);
        void refreshStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        setError(event.data.error || 'Account authorization failed');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, []);

  const handleConnectOAuth = async (provider: ProviderTab, isConfigured: boolean) => {
    setError(null);
    if (!isConfigured) {
      setOpenGuide((prev) => (prev === provider ? null : provider));
      return;
    }

    setConnectingProvider(provider);
    try {
      const res = await fetch(`/api/auth/${provider}/url`, { credentials: 'include' });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || `Could not start ${provider} OAuth flow.`);
      }

      const popup = window.open(data.url, `${provider}_oauth_popup`, 'width=600,height=720');
      if (!popup) {
        setConnectingProvider(null);
        setError('Popup blocked. Allow popups for this site to connect your account.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(() => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        void refreshStatus();
      }, 500);
    } catch (err) {
      setConnectingProvider(null);
      setError(err instanceof Error ? err.message : 'OAuth error');
    }
  };

  const handleDisconnect = async (provider: ProviderTab) => {
    setError(null);
    const res = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: provider }),
    });
    if (res.ok) {
      onAccountsChange((await res.json()) as PlatformAccountsStatus);
    } else {
      await refreshStatus();
    }
  };

  const handleToggleTwitchIrc = async () => {
    setError(null);
    setBusyAction(true);
    try {
      const action = accounts.twitch.ircConnected ? 'disconnect' : 'connect';
      const res = await fetch('/api/twitch/irc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, channel: twitchChannelInput }),
      });
      const data = (await res.json()) as PlatformAccountsStatus & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to update Twitch chat.');
      onAccountsChange(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Twitch chat error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleLinkYouTubeChannel = async () => {
    setError(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/youtube/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelOrUrl: youtubeVideoInput }),
      });
      const data = (await res.json()) as {
        accounts: PlatformAccountsStatus;
        title: string | null;
        author: string | null;
      };
      if (res.ok) {
        onAccountsChange(data.accounts);
        setYoutubeMeta(data.title || data.author ? { title: data.title, author: data.author } : null);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleYouTubeChat = async () => {
    setError(null);
    setBusyAction(true);
    try {
      const action = accounts.youtube.chatConnected ? 'disconnect' : 'connect';
      const res = await fetch('/api/youtube/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, videoId: youtubeVideoInput }),
      });
      const data = (await res.json()) as PlatformAccountsStatus & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to connect YouTube Live chat.');
      onAccountsChange(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'YouTube chat error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleLinkTikTokHandle = async () => {
    setError(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/tiktok/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: tiktokHandleInput }),
      });
      if (res.ok) {
        onAccountsChange((await res.json()) as PlatformAccountsStatus);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyCallback = async (path: string) => {
    const uri = `${window.location.origin}${path}`;
    await navigator.clipboard.writeText(uri);
    setCopiedPath(path);
    window.setTimeout(() => setCopiedPath(null), 1800);
  };

  const { twitch, youtube, tiktok } = accounts;
  const twitchLinked = twitch.connected || twitch.ircConnected || Boolean(twitch.channel);
  const youtubeLinked = youtube.connected || youtube.chatConnected || Boolean(youtube.videoId);
  const tiktokLinked = tiktok.connected || Boolean(tiktok.handle);
  const linkedCount = [twitchLinked, youtubeLinked, tiktokLinked].filter(Boolean).length;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-100">Connected Platforms</h2>
        <span className="font-mono-tabular text-xs text-slate-400">{linkedCount}/3 linked</span>
      </div>

      {/* Platform Switcher Tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-[#151722] rounded-xl border border-white/8">
        {(
          [
            {
              id: 'twitch',
              label: 'Twitch',
              live: twitch.ircConnected,
              linked: twitchLinked,
            },
            {
              id: 'youtube',
              label: 'YouTube',
              live: youtube.chatConnected,
              linked: youtubeLinked,
            },
            {
              id: 'tiktok',
              label: 'TikTok',
              live: false,
              linked: tiktokLinked,
            },
          ] as const
        ).map((item) => {
          const active = selectedTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSelectedTab(item.id);
                setError(null);
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex flex-col items-center gap-0.5 ${
                active ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{item.label}</span>
              <span
                className={`text-[10px] ${
                  active
                    ? 'text-violet-100'
                    : item.live
                      ? 'text-emerald-400'
                      : item.linked
                        ? 'text-blue-400'
                        : 'text-slate-500'
                }`}
              >
                {item.live ? 'Chat Live' : item.linked ? 'Linked' : 'Unlinked'}
              </span>
            </button>
          );
        })}
      </div>

      {/* TWITCH TAB */}
      {selectedTab === 'twitch' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs text-slate-300 font-medium" htmlFor="twitch-channel-input">
                Twitch Channel Chat
              </label>
              {twitch.ircConnected && (
                <span className="text-[11px] text-emerald-400 font-medium">
                  {twitch.ircMode === 'authenticated' ? '2-Way Live' : 'Read-Only'}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                id="twitch-channel-input"
                type="text"
                value={twitchChannelInput}
                onChange={(e) => setTwitchChannelInput(e.target.value)}
                placeholder="Enter Twitch username"
                className="flex-1 min-w-0 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
              />
              <button
                type="button"
                onClick={() => void handleToggleTwitchIrc()}
                disabled={busyAction || (!twitch.ircConnected && !twitchChannelInput.trim())}
                className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 disabled:opacity-50 ${
                  twitch.ircConnected
                    ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    : 'bg-violet-600 hover:bg-violet-500 text-white'
                }`}
              >
                {twitch.ircConnected ? (
                  <>
                    <Unplug className="w-3.5 h-3.5" />
                    <span>Leave</span>
                  </>
                ) : (
                  <>
                    <Radio className="w-3.5 h-3.5" />
                    <span>{busyAction ? 'Joining...' : 'Join Chat'}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {twitch.connected ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 bg-[#151722] border border-white/8 rounded-xl p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">
                    {twitch.displayName || twitch.username}
                  </p>
                  <p className="text-xs text-slate-400 truncate">@{twitch.username} · OAuth Linked</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDisconnect('twitch')}
                  className="p-2 text-slate-400 hover:text-rose-300 rounded-lg hover:bg-white/5"
                  title="Unlink Twitch account"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
              {streamStatus?.isLive && streamStatus.platform === 'twitch' && (
                <p className="text-[11px] text-emerald-300 font-medium">
                  Stream LIVE · {streamStatus.viewerCount} watching
                  {streamStatus.gameName ? ` · ${streamStatus.gameName}` : ''}
                </p>
              )}
              {twitch.eventSubConnected && (
                <p className="text-[11px] text-emerald-300 inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>EventSub Live Alerts &amp; stream-end watcher active</span>
                </p>
              )}
              {twitch.eventSubError && !twitch.eventSubConnected && (
                <p className="text-[11px] text-slate-400 leading-snug">{twitch.eventSubError}</p>
              )}
            </div>
          ) : (
            <div className="space-y-2 pt-2 border-t border-white/8">
              <button
                type="button"
                onClick={() => void handleConnectOAuth('twitch', twitch.oauthConfigured)}
                disabled={connectingProvider !== null}
                className="w-full py-2 px-3 rounded-xl bg-[#151722] hover:bg-white/10 border border-white/10 text-white text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Link2 className="w-3.5 h-3.5 text-violet-400" />
                <span>
                  {connectingProvider === 'twitch'
                    ? 'Waiting for Twitch...'
                    : 'Link Twitch OAuth (2-Way & Alerts)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOpenGuide((prev) => (prev === 'twitch' ? null : 'twitch'))}
                className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200 px-1"
              >
                <span>
                  {twitch.oauthConfigured ? 'OAuth redirect URI' : 'OAuth setup guide (.env)'}
                </span>
                {openGuide === 'twitch' ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {openGuide === 'twitch' && (
                <CallbackBox
                  portalName="Twitch Developer Console"
                  portalUrl="https://dev.twitch.tv/console/apps"
                  path="/auth/callback"
                  secretHint="TWITCH_CLIENT_ID & TWITCH_CLIENT_SECRET"
                  configured={twitch.oauthConfigured}
                  copied={copiedPath === '/auth/callback'}
                  onCopy={() => void handleCopyCallback('/auth/callback')}
                />
              )}
            </div>
          )}
          {twitch.ircError && <ErrorBox message={twitch.ircError} />}
        </div>
      )}

      {/* YOUTUBE TAB */}
      {selectedTab === 'youtube' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300 font-medium" htmlFor="youtube-video-input">
              YouTube Channel or Live Stream URL
            </label>
            <div className="flex gap-2">
              <input
                id="youtube-video-input"
                type="text"
                value={youtubeVideoInput}
                onChange={(e) => setYoutubeVideoInput(e.target.value)}
                placeholder="https://youtube.com/watch?v=... or @handle"
                className="flex-1 min-w-0 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              {youtube.connected ? (
                <button
                  type="button"
                  onClick={() => void handleToggleYouTubeChat()}
                  disabled={busyAction}
                  className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                    youtube.chatConnected
                      ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  }`}
                >
                  {youtube.chatConnected ? (
                    <>
                      <Unplug className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <Radio className="w-3.5 h-3.5" />
                      <span>{busyAction ? 'Connecting...' : 'Read Chat'}</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleLinkYouTubeChannel()}
                  disabled={busyAction}
                  className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0"
                >
                  {busyAction ? 'Saving...' : 'Link'}
                </button>
              )}
            </div>
            {(youtubeMeta?.title || youtube.videoId) && !youtube.connected && (
              <p className="text-[11px] text-blue-300 truncate">
                Linked: {youtubeMeta?.title || youtube.videoId}
                {youtubeMeta?.author ? ` · ${youtubeMeta.author}` : ''}
              </p>
            )}
          </div>

          {youtube.connected ? (
            <div className="flex items-center justify-between gap-3 bg-[#151722] border border-white/8 rounded-xl p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">
                  {youtube.displayName || 'YouTube Channel'}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {youtube.chatConnected
                    ? `Live: ${youtube.liveTitle || 'Active Stream'}`
                    : 'OAuth Linked'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDisconnect('youtube')}
                className="p-2 text-slate-400 hover:text-rose-300 rounded-lg hover:bg-white/5"
                title="Unlink YouTube account"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-2 pt-2 border-t border-white/8">
              <button
                type="button"
                onClick={() => void handleConnectOAuth('youtube', youtube.oauthConfigured)}
                disabled={connectingProvider !== null}
                className="w-full py-2 px-3 rounded-xl bg-[#151722] hover:bg-white/10 border border-white/10 text-white text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Link2 className="w-3.5 h-3.5 text-blue-400" />
                <span>
                  {connectingProvider === 'youtube'
                    ? 'Waiting for Google...'
                    : 'Link YouTube OAuth (Live Chat)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOpenGuide((prev) => (prev === 'youtube' ? null : 'youtube'))}
                className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200 px-1"
              >
                <span>
                  {youtube.oauthConfigured ? 'OAuth redirect URI' : 'OAuth setup guide (.env)'}
                </span>
                {openGuide === 'youtube' ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {openGuide === 'youtube' && (
                <CallbackBox
                  portalName="Google Cloud Console"
                  portalUrl="https://console.cloud.google.com/apis/credentials"
                  path="/auth/callback/youtube"
                  secretHint="YOUTUBE_CLIENT_ID & YOUTUBE_CLIENT_SECRET"
                  configured={youtube.oauthConfigured}
                  copied={copiedPath === '/auth/callback/youtube'}
                  onCopy={() => void handleCopyCallback('/auth/callback/youtube')}
                />
              )}
            </div>
          )}
          {youtube.chatError && <ErrorBox message={youtube.chatError} />}
        </div>
      )}

      {/* TIKTOK TAB */}
      {selectedTab === 'tiktok' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300 font-medium" htmlFor="tiktok-handle-input">
              TikTok Live @Handle
            </label>
            <div className="flex gap-2">
              <input
                id="tiktok-handle-input"
                type="text"
                value={tiktokHandleInput}
                onChange={(e) => setTiktokHandleInput(e.target.value)}
                placeholder="@yourhandle"
                className="flex-1 min-w-0 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
              />
              <button
                type="button"
                onClick={() => void handleLinkTikTokHandle()}
                disabled={busyAction}
                className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0"
              >
                {busyAction ? 'Saving...' : 'Link'}
              </button>
            </div>
            {tiktok.handle && !tiktok.connected && (
              <p className="text-[11px] text-blue-300 truncate">Linked handle: {tiktok.handle}</p>
            )}
          </div>

          {tiktok.connected ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3 bg-[#151722] border border-white/8 rounded-xl p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">
                    {tiktok.displayName || 'TikTok Creator'}
                  </p>
                  <p className="text-xs text-slate-400 truncate">Linked via TikTok Login Kit v2</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDisconnect('tiktok')}
                  className="p-2 text-slate-400 hover:text-rose-300 rounded-lg hover:bg-white/5"
                  title="Unlink TikTok account"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
              {tiktok.statusNote && (
                <p className="text-[11px] text-slate-400 leading-relaxed bg-[#151722] border border-white/8 rounded-lg p-2.5">
                  {tiktok.statusNote}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2 pt-2 border-t border-white/8">
              <button
                type="button"
                onClick={() => void handleConnectOAuth('tiktok', tiktok.oauthConfigured)}
                disabled={connectingProvider !== null}
                className="w-full py-2 px-3 rounded-xl bg-[#151722] hover:bg-white/10 border border-white/10 text-white text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Link2 className="w-3.5 h-3.5 text-violet-400" />
                <span>
                  {connectingProvider === 'tiktok' ? 'Waiting for TikTok...' : 'Link TikTok OAuth'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOpenGuide((prev) => (prev === 'tiktok' ? null : 'tiktok'))}
                className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200 px-1"
              >
                <span>
                  {tiktok.oauthConfigured ? 'OAuth redirect URI' : 'OAuth setup guide (.env)'}
                </span>
                {openGuide === 'tiktok' ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {openGuide === 'tiktok' && (
                <CallbackBox
                  portalName="TikTok Developer Portal"
                  portalUrl="https://developers.tiktok.com/apps"
                  path="/auth/callback/tiktok"
                  secretHint="TIKTOK_CLIENT_KEY & TIKTOK_CLIENT_SECRET"
                  configured={tiktok.oauthConfigured}
                  copied={copiedPath === '/auth/callback/tiktok'}
                  onCopy={() => void handleCopyCallback('/auth/callback/tiktok')}
                />
              )}
            </div>
          )}
        </div>
      )}

      <p className="text-[11px] text-slate-500 leading-relaxed pt-1 border-t border-white/6">
        Linked accounts &amp; OAuth tokens stay saved locally and auto-refresh across restarts and
        updates. Re-link Twitch once if upgrading for <span className="font-mono-tabular text-slate-400">clips:edit</span>.
      </p>

      {error && <ErrorBox message={error} />}
    </div>
  );
}

function CallbackBox({
  portalName,
  portalUrl,
  path,
  secretHint,
  configured,
  copied,
  onCopy,
}: {
  portalName: string;
  portalUrl: string;
  path: string;
  secretHint: string;
  configured: boolean;
  copied: boolean;
  onCopy: () => void;
}) {
  const fullUrl = typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;

  return (
    <div className="bg-[#151722] border border-violet-500/35 rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-300">OAuth Redirect URI</span>
        <button
          type="button"
          onClick={onCopy}
          className="text-xs text-blue-400 hover:text-blue-300 inline-flex items-center gap-1 whitespace-nowrap"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <p className="font-mono-tabular text-[11px] text-slate-400 break-all">{fullUrl}</p>
      {!configured && (
        <p className="text-[11px] text-slate-300 leading-relaxed">
          Create an app in{' '}
          <a
            href={portalUrl}
            target="_blank"
            rel="noreferrer"
            className="text-blue-400 underline hover:text-blue-300"
          >
            {portalName}
          </a>
          , add the URI above, and save{' '}
          <span className="font-mono-tabular text-white">{secretHint}</span> in{' '}
          <strong className="text-white">.env</strong>.
        </p>
      )}
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5"
    >
      {message}
    </p>
  );
}
