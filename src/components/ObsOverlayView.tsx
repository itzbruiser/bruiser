import { useEffect, useRef, useState } from 'react';
import { BarChart3, Bell, Flame, Mic, Music, Skull, Target, TrendingUp } from 'lucide-react';
import {
  BASE_OVERLAY_HEIGHT,
  BASE_OVERLAY_WIDTH,
  DEFAULT_OVERLAY_LAYOUTS,
  computeStageTransform,
  getBrowserVoiceParams,
  shouldPlayAudioOnTarget,
} from '../../server/utils/logic.ts';
import type {
  ActivePoll,
  ActivePrediction,
  AvatarExpression,
  BruiserSettings,
  OverlayAccentColor,
  OverlayLayout,
  OverlayNotification,
  ServerWsEvent,
  ShoutoutCard,
  SongRequestItem,
  StreamCounter,
  StreamGoal,
} from '../types/bruiser.ts';
import { playSfxEvent } from '../utils/sfx.ts';
import { AvatarStage } from './AvatarStage.tsx';

export type OverlayMode =
  | 'all'
  | 'avatar'
  | 'subtitles'
  | 'events'
  | 'poll'
  | 'counters'
  | 'goals'
  | 'nowplaying';

interface QueuedReply {
  id: number;
  text: string;
  expression: AvatarExpression;
  durationMs: number;
  expiresAt: number;
}

interface QueuedNotification extends OverlayNotification {
  expiresAt: number;
}

const MAX_VISIBLE_REPLIES = 3;
const MAX_VISIBLE_NOTIFICATIONS = 3;
const MAX_PENDING_QUEUE = 25;

const ACCENT_THEME: Record<
  OverlayAccentColor,
  { border: string; titleText: string; latestBorder: string; barFill: string }
> = {
  violet: {
    border: 'border-violet-500/45',
    titleText: 'text-violet-300',
    latestBorder: 'border-violet-500/50 shadow-xl',
    barFill: 'bg-violet-500',
  },
  blue: {
    border: 'border-blue-500/45',
    titleText: 'text-blue-300',
    latestBorder: 'border-blue-500/50 shadow-xl',
    barFill: 'bg-blue-500',
  },
  emerald: {
    border: 'border-emerald-500/45',
    titleText: 'text-emerald-300',
    latestBorder: 'border-emerald-500/50 shadow-xl',
    barFill: 'bg-emerald-500',
  },
  rose: {
    border: 'border-rose-500/45',
    titleText: 'text-rose-300',
    latestBorder: 'border-rose-500/50 shadow-xl',
    barFill: 'bg-rose-500',
  },
  amber: {
    border: 'border-amber-500/45',
    titleText: 'text-amber-300',
    latestBorder: 'border-amber-500/50 shadow-xl',
    barFill: 'bg-amber-500',
  },
};

export function ObsOverlayView({ mode }: { mode: OverlayMode }) {
  const [settings, setSettings] = useState<BruiserSettings | null>(null);
  const [layout, setLayout] = useState<OverlayLayout>(DEFAULT_OVERLAY_LAYOUTS[0]);
  const [expression, setExpression] = useState<AvatarExpression>('idle');
  const [visibleReplies, setVisibleReplies] = useState<QueuedReply[]>([]);
  const [queuedReplyCount, setQueuedReplyCount] = useState(0);
  const [visibleNotifications, setVisibleNotifications] = useState<QueuedNotification[]>([]);
  const [activePoll, setActivePoll] = useState<ActivePoll | null>(null);
  const [activePrediction, setActivePrediction] = useState<ActivePrediction | null>(null);
  const [counters, setCounters] = useState<StreamCounter[]>([]);
  const [goals, setGoals] = useState<StreamGoal[]>([]);
  const [songs, setSongs] = useState<SongRequestItem[]>([]);
  const [activeShoutout, setActiveShoutout] = useState<ShoutoutCard | null>(null);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: BASE_OVERLAY_WIDTH, h: BASE_OVERLAY_HEIGHT },
  );

  const settingsRef = useRef<BruiserSettings | null>(null);
  settingsRef.current = settings;

  const nextReplyIdRef = useRef(1);
  const replyQueueRef = useRef<QueuedReply[]>([]);
  const visibleRepliesRef = useRef<QueuedReply[]>([]);
  const notifQueueRef = useRef<QueuedNotification[]>([]);
  const visibleNotifsRef = useRef<QueuedNotification[]>([]);
  const lastReplyDedupRef = useRef<{ text: string; ts: number }>({ text: '', ts: 0 });
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioMeterRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastSpeechAtRef = useRef<number>(0);
  const shoutoutTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('obs-transparent');
    document.body.classList.add('obs-transparent');
    const handleResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      document.documentElement.classList.remove('obs-transparent');
      document.body.classList.remove('obs-transparent');
    };
  }, []);

  useEffect(() => {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const urlAudioParam = params?.get('audio') ?? null;
    const pinnedLayoutId = params?.get('layout')?.trim() || '';

    const getDurationMs = (extraMs = 0) => {
      const sec = settingsRef.current?.overlayDurationSec ?? 19.5;
      return Math.max(5000, Math.min(45000, Math.round(sec * 1000))) + extraMs;
    };

    const canPlayAudio = (
      eventAudience?: BruiserSettings['audioOutputTarget'],
      privateStreamerOnly?: boolean,
    ) =>
      shouldPlayAudioOnTarget({
        target: eventAudience || settingsRef.current?.audioOutputTarget,
        surface: 'obs',
        overlayMode:
          mode === 'poll' || mode === 'counters' || mode === 'goals' || mode === 'nowplaying'
            ? 'events'
            : mode,
        urlAudioParam,
        privateStreamerOnly,
      });

    const stopMeter = () => {
      if (audioMeterRafRef.current !== null) {
        window.cancelAnimationFrame(audioMeterRafRef.current);
        audioMeterRafRef.current = null;
      }
      setAudioLevel(0);
    };

    const startAudioWithMeter = (audio: HTMLAudioElement) => {
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          if (!audioCtxRef.current) {
            audioCtxRef.current = new Ctx();
          }
          const ctx = audioCtxRef.current;
          if (ctx.state === 'suspended') void ctx.resume();
          const source = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          analyser.connect(ctx.destination);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i += 1) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.min(1, Math.sqrt(sum / buf.length) * 3.8);
            setAudioLevel(rms);
            audioMeterRafRef.current = window.requestAnimationFrame(tick);
          };
          audioMeterRafRef.current = window.requestAnimationFrame(tick);
        }
      } catch {
        // Fallback to synthetic pulse
      }
    };

    const resolveLayout = (active: OverlayLayout, list: OverlayLayout[]) => {
      if (pinnedLayoutId) {
        const found = list.find((l) => l.id === pinnedLayoutId);
        if (found) {
          setLayout(found);
          return;
        }
      }
      setLayout(active);
    };

    const syncReplies = () => {
      const now = Date.now();
      let changed = false;

      const kept = visibleRepliesRef.current.filter((item) => item.expiresAt > now);
      if (kept.length !== visibleRepliesRef.current.length) {
        visibleRepliesRef.current = kept;
        changed = true;
      }

      while (
        visibleRepliesRef.current.length < MAX_VISIBLE_REPLIES &&
        replyQueueRef.current.length > 0
      ) {
        const next = replyQueueRef.current.shift()!;
        visibleRepliesRef.current = [
          ...visibleRepliesRef.current,
          { ...next, expiresAt: now + next.durationMs },
        ];
        changed = true;
      }

      if (changed) {
        setVisibleReplies([...visibleRepliesRef.current]);
        setQueuedReplyCount(replyQueueRef.current.length);
      }
    };

    const syncNotifications = () => {
      const now = Date.now();
      let changed = false;

      const kept = visibleNotifsRef.current.filter((item) => item.expiresAt > now);
      if (kept.length !== visibleNotifsRef.current.length) {
        visibleNotifsRef.current = kept;
        changed = true;
      }

      while (
        visibleNotifsRef.current.length < MAX_VISIBLE_NOTIFICATIONS &&
        notifQueueRef.current.length > 0
      ) {
        const next = notifQueueRef.current.shift()!;
        visibleNotifsRef.current = [
          ...visibleNotifsRef.current,
          { ...next, expiresAt: now + getDurationMs() },
        ];
        changed = true;
      }

      if (changed) {
        setVisibleNotifications([...visibleNotifsRef.current]);
      }
    };

    const enqueueReply = (text: string, expr: AvatarExpression, durationMs: number) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const now = Date.now();

      if (
        lastReplyDedupRef.current.text === trimmed &&
        now - lastReplyDedupRef.current.ts < 8000
      ) {
        const idx = visibleRepliesRef.current.findIndex((r) => r.text === trimmed);
        if (idx !== -1) {
          const updated = [...visibleRepliesRef.current];
          updated[idx] = {
            ...updated[idx],
            expression: expr,
            expiresAt: Math.max(updated[idx].expiresAt, now + durationMs),
          };
          visibleRepliesRef.current = updated;
          setVisibleReplies(updated);
          return;
        }
        const qIdx = replyQueueRef.current.findIndex((r) => r.text === trimmed);
        if (qIdx !== -1) {
          replyQueueRef.current[qIdx] = {
            ...replyQueueRef.current[qIdx],
            expression: expr,
            durationMs: Math.max(replyQueueRef.current[qIdx].durationMs, durationMs),
          };
          return;
        }
      }

      lastReplyDedupRef.current = { text: trimmed, ts: now };
      const item: QueuedReply = {
        id: nextReplyIdRef.current++,
        text: trimmed,
        expression: expr,
        durationMs,
        expiresAt: now + durationMs,
      };

      if (visibleRepliesRef.current.length < MAX_VISIBLE_REPLIES) {
        visibleRepliesRef.current = [...visibleRepliesRef.current, item];
        setVisibleReplies(visibleRepliesRef.current);
      } else {
        if (replyQueueRef.current.length >= MAX_PENDING_QUEUE) {
          replyQueueRef.current.shift();
        }
        replyQueueRef.current.push(item);
        setQueuedReplyCount(replyQueueRef.current.length);
      }
    };

    const enqueueNotification = (notification: OverlayNotification) => {
      const now = Date.now();
      const item: QueuedNotification = {
        ...notification,
        expiresAt: now + getDurationMs(),
      };

      if (visibleNotifsRef.current.length < MAX_VISIBLE_NOTIFICATIONS) {
        visibleNotifsRef.current = [...visibleNotifsRef.current, item];
        setVisibleNotifications(visibleNotifsRef.current);
      } else {
        if (notifQueueRef.current.length >= MAX_PENDING_QUEUE) {
          notifQueueRef.current.shift();
        }
        notifQueueRef.current.push(item);
      }
    };

    const expiryInterval = window.setInterval(() => {
      syncReplies();
      syncNotifications();
    }, 500);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data) as ServerWsEvent;
          if (payload.type === 'state:sync') {
            settingsRef.current = payload.settings;
            setSettings(payload.settings);
            setExpression(payload.avatarExpression);
            setActivePoll(payload.activePoll ?? null);
            setActivePrediction(payload.activePrediction ?? null);
            setCounters(payload.counters ?? []);
            setGoals(payload.goals ?? []);
            setSongs(payload.songs ?? []);
            if (payload.activeLayout) {
              resolveLayout(payload.activeLayout, payload.layouts || [payload.activeLayout]);
            }
          } else if (payload.type === 'settings:updated') {
            settingsRef.current = payload.settings;
            setSettings(payload.settings);
          } else if (payload.type === 'layout:updated') {
            resolveLayout(payload.activeLayout, payload.layouts);
          } else if (payload.type === 'poll:updated') {
            setActivePoll(payload.poll);
          } else if (payload.type === 'prediction:updated') {
            setActivePrediction(payload.prediction);
          } else if (payload.type === 'counters:updated') {
            setCounters(payload.counters);
          } else if (payload.type === 'goals:updated') {
            setGoals(payload.goals);
          } else if (payload.type === 'songs:updated') {
            setSongs(payload.songs);
          } else if (payload.type === 'shoutout:show') {
            setActiveShoutout(payload.shoutout);
            if (shoutoutTimerRef.current !== null) {
              window.clearTimeout(shoutoutTimerRef.current);
            }
            shoutoutTimerRef.current = window.setTimeout(() => {
              setActiveShoutout(null);
            }, getDurationMs());
          } else if (payload.type === 'sfx:play') {
            if (canPlayAudio()) {
              playSfxEvent(payload.sfxId, payload.dataUrl);
            }
          } else if (payload.type === 'avatar:state') {
            setExpression(payload.expression);
            if (payload.speakingText) {
              enqueueReply(payload.speakingText, payload.expression, getDurationMs());
            }
          } else if (payload.type === 'tts:audio') {
            setExpression(payload.expression);
            enqueueReply(payload.text, payload.expression, getDurationMs(1500));

            if (!canPlayAudio(payload.audience, payload.privateStreamerOnly)) return;

            if (activeAudioRef.current) {
              activeAudioRef.current.pause();
              activeAudioRef.current.onended = null;
              activeAudioRef.current.onerror = null;
              activeAudioRef.current.src = '';
            }
            stopMeter();
            const audio = new Audio(`data:${payload.mimeType};base64,${payload.audioBase64}`);
            activeAudioRef.current = audio;
            setIsSpeakingAudio(true);
            startAudioWithMeter(audio);
            const done = () => {
              if (activeAudioRef.current === audio) activeAudioRef.current = null;
              stopMeter();
              setIsSpeakingAudio(false);
            };
            audio.onended = done;
            audio.onerror = done;
            void audio.play().catch(done);
          } else if (payload.type === 'tts:speak') {
            setExpression(payload.expression);
            enqueueReply(payload.text, payload.expression, getDurationMs(1500));

            if (!canPlayAudio(payload.audience, payload.privateStreamerOnly)) return;

            const now = Date.now();
            if (
              'speechSynthesis' in window &&
              !(window.speechSynthesis.speaking && now - lastSpeechAtRef.current < 2500)
            ) {
              lastSpeechAtRef.current = now;
              try {
                if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
                  window.speechSynthesis.cancel();
                }
                const utterance = new SpeechSynthesisUtterance(payload.text);
                const voiceParams = getBrowserVoiceParams(
                  settingsRef.current?.ttsVoice || 'Fenrir',
                  settingsRef.current?.ttsStyle || '',
                );
                utterance.rate = voiceParams.rate;
                utterance.pitch = voiceParams.pitch;
                const availableVoices = window.speechSynthesis.getVoices();
                if (availableVoices.length > 0) {
                  const enVoices = availableVoices.filter((v) =>
                    v.lang.toLowerCase().startsWith('en'),
                  );
                  const pool = enVoices.length > 0 ? enVoices : availableVoices;
                  const matched = pool.find((v) =>
                    voiceParams.preferredVoiceHints.some((kw) =>
                      v.name.toLowerCase().includes(kw),
                    ),
                  );
                  if (matched) utterance.voice = matched;
                }
                const safetyTimer = window.setTimeout(() => setIsSpeakingAudio(false), 12000);
                utterance.onstart = () => setIsSpeakingAudio(true);
                utterance.onend = () => {
                  window.clearTimeout(safetyTimer);
                  setIsSpeakingAudio(false);
                };
                utterance.onerror = () => {
                  window.clearTimeout(safetyTimer);
                  setIsSpeakingAudio(false);
                };
                window.speechSynthesis.speak(utterance);
              } catch {
                setIsSpeakingAudio(false);
              }
            }
          } else if (payload.type === 'overlay:event') {
            enqueueNotification(payload.notification);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!unmounted) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      unmounted = true;
      window.clearInterval(expiryInterval);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (shoutoutTimerRef.current !== null) window.clearTimeout(shoutoutTimerRef.current);
      stopMeter();
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      ws?.close();
    };
  }, [mode]);

  const countersPos = layout.counters ?? DEFAULT_OVERLAY_LAYOUTS[0].counters;
  const goalsPos = layout.goals ?? DEFAULT_OVERLAY_LAYOUTS[0].goals;
  const nowPlayingPos = layout.nowPlaying ?? DEFAULT_OVERLAY_LAYOUTS[0].nowPlaying;

  const showAvatar = (mode === 'all' || mode === 'avatar') && layout.avatar.visible;
  const showSubtitles = (mode === 'all' || mode === 'subtitles') && layout.subtitles.visible;
  const showEvents = (mode === 'all' || mode === 'events') && layout.events.visible;
  const showPoll = (mode === 'all' || mode === 'poll') && layout.poll.visible;
  const showCounters = (mode === 'all' || mode === 'counters') && countersPos.visible;
  const showGoals = (mode === 'all' || mode === 'goals') && goalsPos.visible;
  const showNowPlaying = (mode === 'all' || mode === 'nowplaying') && nowPlayingPos.visible;

  const accentKey = layout.accentColor || settings?.overlayAccentColor || 'violet';
  const theme = ACCENT_THEME[accentKey] ?? ACCENT_THEME.violet;
  const fontSize = layout.fontSize || settings?.overlayFontSize || 'md';
  const botDisplayName = settings?.botName || 'Bruiser';

  const latestTextSize =
    fontSize === 'lg' ? 'text-xl' : fontSize === 'sm' ? 'text-base' : 'text-lg';
  const olderTextSize =
    fontSize === 'lg' ? 'text-lg' : fontSize === 'sm' ? 'text-sm' : 'text-base';

  const enabledGoals = goals.filter((g) => g.enabled);
  const currentSong =
    songs.find((s) => s.status === 'playing') || songs.find((s) => s.status === 'queued') || null;
  const queuedSongsCount = songs.filter((s) => s.status === 'queued').length;

  const totalPredictionPoints = activePrediction
    ? activePrediction.options.reduce((sum, o) => sum + o.totalPoints, 0)
    : 0;

  const stageTransform = computeStageTransform({
    viewportWidth: viewport.w,
    viewportHeight: viewport.h,
    baseWidth: BASE_OVERLAY_WIDTH,
    baseHeight: BASE_OVERLAY_HEIGHT,
  });

  return (
    <div className="relative w-screen h-screen bg-transparent overflow-hidden select-none pointer-events-none">
      <div
        data-testid="obs-canonical-stage"
        style={{
          position: 'absolute',
          left: `${stageTransform.offsetX}px`,
          top: `${stageTransform.offsetY}px`,
          width: `${BASE_OVERLAY_WIDTH}px`,
          height: `${BASE_OVERLAY_HEIGHT}px`,
          transform: `scale(${stageTransform.scale})`,
          transformOrigin: 'top left',
        }}
      >
      {/* Avatar Widget */}
      {showAvatar && (
        <div
          style={{
            left: `${layout.avatar.x}%`,
            top: `${layout.avatar.y}%`,
            transform: `scale(${layout.avatar.scale})`,
            transformOrigin: 'top left',
          }}
          className="absolute bg-[#0b0c14]/90 border border-white/10 rounded-2xl px-5 py-4 backdrop-blur-md"
        >
          <AvatarStage
            avatarId={settings?.avatarId || 'cyber-live'}
            expression={expression}
            botName={botDisplayName}
            size="md"
            isSpeakingAudio={isSpeakingAudio}
            audioLevel={audioLevel}
            customIdleUrl={settings?.customAvatarIdleUrl}
            customTalkingUrl={settings?.customAvatarTalkingUrl}
            customHypedUrl={settings?.customAvatarHypedUrl}
            customSarcasticUrl={settings?.customAvatarSarcasticUrl}
            customAlertUrl={settings?.customAvatarAlertUrl}
          />
        </div>
      )}

      {/* Event Notifications + Shoutout Card Widget */}
      {showEvents && (visibleNotifications.length > 0 || activeShoutout) && (
        <div
          style={{
            left: `${layout.events.x}%`,
            top: `${layout.events.y}%`,
            width: `${layout.events.widthPct}%`,
            transform: `scale(${layout.events.scale})`,
            transformOrigin: 'top left',
          }}
          className="absolute flex flex-col gap-3"
        >
          {activeShoutout && (
            <div
              className={`bg-[#0b0c14]/95 border ${theme.border} rounded-2xl px-5 py-4 shadow-2xl backdrop-blur-md`}
            >
              <div className={`flex items-center gap-2 text-xs font-semibold ${theme.titleText} mb-1`}>
                <Flame className="w-3.5 h-3.5" />
                <span>Creator Shoutout</span>
              </div>
              <p className="text-base font-bold text-white">{activeShoutout.displayName}</p>
              <p className="text-xs text-slate-300 mt-0.5">
                {activeShoutout.gameName
                  ? `Last seen playing ${activeShoutout.gameName}`
                  : 'Check out their channel!'}
              </p>
              <p className="font-mono-tabular text-[11px] text-violet-300 mt-1 truncate">
                {activeShoutout.channelUrl}
              </p>
            </div>
          )}

          {visibleNotifications.map((notification) => (
            <div
              key={notification.id}
              className={`bg-[#0b0c14]/92 border ${theme.border} rounded-xl px-5 py-4 shadow-2xl backdrop-blur-md transition-all duration-300`}
            >
              <div className={`flex items-center gap-2 text-xs font-medium ${theme.titleText} mb-1`}>
                <Bell className="w-3.5 h-3.5" />
                <span>{notification.title}</span>
              </div>
              <p className="text-sm font-medium text-slate-100 leading-snug">
                {notification.detail}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Live Chat Poll or Active Prediction Widget */}
      {showPoll && (activePoll || activePrediction) && (
        <div
          style={{
            left: `${layout.poll.x}%`,
            top: `${layout.poll.y}%`,
            width: `${layout.poll.widthPct}%`,
            transform: `scale(${layout.poll.scale})`,
            transformOrigin: 'top left',
          }}
          className="absolute flex flex-col gap-3"
        >
          {activePoll && (
            <div
              className={`bg-[#0b0c14]/92 border ${theme.border} rounded-2xl px-5 py-4 shadow-2xl backdrop-blur-md`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${theme.titleText}`}>
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>{activePoll.closed ? 'Poll Results' : 'Live Chat Poll'}</span>
                </span>
                <span className="font-mono-tabular text-[11px] text-slate-400">
                  {activePoll.totalVotes} vote{activePoll.totalVotes === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-sm font-semibold text-white mb-3">{activePoll.question}</p>
              <div className="space-y-2">
                {activePoll.options.map((opt) => {
                  const pct =
                    activePoll.totalVotes > 0
                      ? Math.round((opt.votes / activePoll.totalVotes) * 100)
                      : 0;
                  return (
                    <div key={opt.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-100 font-medium truncate">
                          [{opt.id}] {opt.label}
                        </span>
                        <span className="font-mono-tabular text-slate-300 shrink-0 ml-2">
                          {pct}% ({opt.votes})
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${theme.barFill} transition-all duration-300`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              {!activePoll.closed && (
                <p className="text-[11px] text-slate-400 mt-2.5">
                  Type 1–{activePoll.options.length} in chat to vote!
                </p>
              )}
            </div>
          )}

          {activePrediction && activePrediction.status !== 'cancelled' && (
            <div
              className={`bg-[#0b0c14]/92 border ${theme.border} rounded-2xl px-5 py-4 shadow-2xl backdrop-blur-md`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${theme.titleText}`}>
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>
                    {activePrediction.status === 'open'
                      ? 'Prediction Open'
                      : activePrediction.status === 'locked'
                        ? 'Bets Locked'
                        : 'Prediction Settled'}
                  </span>
                </span>
                <span className="font-mono-tabular text-[11px] text-slate-400">
                  {totalPredictionPoints.toLocaleString()} {settings?.currencyName || 'pts'}
                </span>
              </div>
              <p className="text-sm font-semibold text-white mb-2.5">{activePrediction.question}</p>
              <div className="space-y-2">
                {activePrediction.options.map((opt) => {
                  const pct =
                    totalPredictionPoints > 0
                      ? Math.round((opt.totalPoints / totalPredictionPoints) * 100)
                      : 0;
                  const isWinner = activePrediction.winnerOptionId === opt.id;
                  return (
                    <div key={opt.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className={`font-medium truncate ${
                            isWinner ? 'text-emerald-300 font-semibold' : 'text-slate-100'
                          }`}
                        >
                          [{opt.id}] {opt.label} {isWinner ? '★' : ''}
                        </span>
                        <span className="font-mono-tabular text-slate-300 shrink-0 ml-2">
                          {pct}% ({opt.totalPoints})
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isWinner ? 'bg-emerald-400' : theme.barFill
                          } transition-all duration-300`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              {activePrediction.status === 'open' && (
                <p className="text-[11px] text-slate-400 mt-2">
                  Type !bet 1 50 or !bet 2 50 in chat!
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Live Counters Widget */}
      {showCounters && counters.length > 0 && (
        <div
          style={{
            left: `${countersPos.x}%`,
            top: `${countersPos.y}%`,
            width: `${countersPos.widthPct}%`,
            transform: `scale(${countersPos.scale})`,
            transformOrigin: 'top left',
          }}
          className={`absolute bg-[#0b0c14]/92 border ${theme.border} rounded-2xl px-4 py-3 shadow-2xl backdrop-blur-md`}
        >
          <div className={`flex items-center gap-1.5 text-[11px] font-semibold ${theme.titleText} mb-2`}>
            <Skull className="w-3.5 h-3.5" />
            <span>Stream Counters</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {counters.slice(0, 4).map((c) => (
              <div
                key={c.name}
                className="bg-white/5 border border-white/8 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
              >
                <span className="text-xs text-slate-300 truncate">{c.label}</span>
                <span className="font-mono-tabular text-base font-bold text-white">{c.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Stream Goals Widget */}
      {showGoals && enabledGoals.length > 0 && (
        <div
          style={{
            left: `${goalsPos.x}%`,
            top: `${goalsPos.y}%`,
            width: `${goalsPos.widthPct}%`,
            transform: `scale(${goalsPos.scale})`,
            transformOrigin: 'top left',
          }}
          className={`absolute bg-[#0b0c14]/92 border ${theme.border} rounded-2xl px-4 py-3 shadow-2xl backdrop-blur-md space-y-2.5`}
        >
          {enabledGoals.slice(0, 3).map((goal) => {
            const pct =
              goal.targetValue > 0
                ? Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100))
                : 0;
            return (
              <div key={goal.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className={`inline-flex items-center gap-1.5 font-semibold ${theme.titleText} truncate`}>
                    <Target className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate text-white">{goal.title}</span>
                  </span>
                  <span className="font-mono-tabular text-slate-200 shrink-0 ml-2">
                    {goal.currentValue} / {goal.targetValue} ({pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      pct >= 100 ? 'bg-emerald-400' : theme.barFill
                    } transition-all duration-300`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Now Playing Song Widget */}
      {showNowPlaying && currentSong && (
        <div
          style={{
            left: `${nowPlayingPos.x}%`,
            top: `${nowPlayingPos.y}%`,
            width: `${nowPlayingPos.widthPct}%`,
            transform: `scale(${nowPlayingPos.scale})`,
            transformOrigin: 'top left',
          }}
          className={`absolute bg-[#0b0c14]/92 border ${theme.border} rounded-2xl px-4 py-3 shadow-2xl backdrop-blur-md`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
            <span className={`inline-flex items-center gap-1.5 font-semibold ${theme.titleText}`}>
              <Music className="w-3.5 h-3.5" />
              <span>Now Playing</span>
            </span>
            {queuedSongsCount > 0 && (
              <span className="font-mono-tabular text-slate-400">+{queuedSongsCount} in queue</span>
            )}
          </div>
          <p className="text-sm font-semibold text-white truncate">{currentSong.title}</p>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">
            Requested by {currentSong.requestedBy}
          </p>
        </div>
      )}

      {/* Broadcast Subtitles Widget */}
      {showSubtitles && visibleReplies.length > 0 && (
        <div
          style={{
            left: `${layout.subtitles.x}%`,
            top: `${layout.subtitles.y}%`,
            width: `${layout.subtitles.widthPct}%`,
            transform: `scale(${layout.subtitles.scale})`,
            transformOrigin: 'top left',
          }}
          className="absolute flex flex-col gap-3"
        >
          {visibleReplies.map((reply, idx) => {
            const isLatest = idx === visibleReplies.length - 1;
            return (
              <div
                key={reply.id}
                className={`bg-[#0b0c14]/92 border rounded-2xl px-6 py-4 backdrop-blur-md transition-all duration-300 ${
                  isLatest ? theme.latestBorder : 'border-white/15 opacity-90'
                }`}
              >
                <div
                  className={`flex items-center justify-between gap-3 text-xs font-semibold ${theme.titleText} mb-1.5`}
                >
                  <div className="flex items-center gap-2">
                    <Mic className="w-3.5 h-3.5" />
                    <span>{botDisplayName}</span>
                  </div>
                  {isLatest && queuedReplyCount > 0 && (
                    <span className="font-mono-tabular text-[11px] font-medium text-slate-400">
                      +{queuedReplyCount} queued
                    </span>
                  )}
                </div>
                <p
                  className={`font-medium leading-relaxed break-words ${
                    isLatest ? `${latestTextSize} text-white` : `${olderTextSize} text-slate-200`
                  }`}
                >
                  {reply.text}
                </p>
              </div>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}
