import { useEffect, useRef, useState } from 'react';
import { Bell, Mic } from 'lucide-react';
import type {
  AvatarExpression,
  BruiserSettings,
  OverlayNotification,
  ServerWsEvent,
} from '../types/bruiser.ts';
import { AvatarStage } from './AvatarStage.tsx';

type OverlayMode = 'all' | 'avatar' | 'subtitles' | 'events';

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

const SUBTITLE_DURATION_MS = 19500; // 3x previous 6500ms
const TTS_SUBTITLE_DURATION_MS = 21000; // 3x previous 7000ms
const NOTIFICATION_DURATION_MS = 19500; // 3x previous 6500ms
const MAX_VISIBLE_REPLIES = 3;
const MAX_VISIBLE_NOTIFICATIONS = 3;
const MAX_PENDING_QUEUE = 25;

export function ObsOverlayView({ mode }: { mode: OverlayMode }) {
  const [settings, setSettings] = useState<BruiserSettings | null>(null);
  const [expression, setExpression] = useState<AvatarExpression>('idle');
  const [visibleReplies, setVisibleReplies] = useState<QueuedReply[]>([]);
  const [queuedReplyCount, setQueuedReplyCount] = useState(0);
  const [visibleNotifications, setVisibleNotifications] = useState<QueuedNotification[]>([]);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);

  const nextReplyIdRef = useRef(1);
  const replyQueueRef = useRef<QueuedReply[]>([]);
  const visibleRepliesRef = useRef<QueuedReply[]>([]);
  const notifQueueRef = useRef<QueuedNotification[]>([]);
  const visibleNotifsRef = useRef<QueuedNotification[]>([]);
  const lastReplyDedupRef = useRef<{ text: string; ts: number }>({ text: '', ts: 0 });
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastSpeechAtRef = useRef<number>(0);

  useEffect(() => {
    document.documentElement.classList.add('obs-transparent');
    document.body.classList.add('obs-transparent');
    return () => {
      document.documentElement.classList.remove('obs-transparent');
      document.body.classList.remove('obs-transparent');
    };
  }, []);

  useEffect(() => {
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
          { ...next, expiresAt: now + NOTIFICATION_DURATION_MS },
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

      // Deduplicate avatar:state + tts:audio/tts:speak emitted for the same reply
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
        expiresAt: now + NOTIFICATION_DURATION_MS,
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
            setSettings(payload.settings);
            setExpression(payload.avatarExpression);
          } else if (payload.type === 'settings:updated') {
            setSettings(payload.settings);
          } else if (payload.type === 'avatar:state') {
            setExpression(payload.expression);
            if (payload.speakingText) {
              enqueueReply(payload.speakingText, payload.expression, SUBTITLE_DURATION_MS);
            }
          } else if (payload.type === 'tts:audio') {
            setExpression(payload.expression);
            enqueueReply(payload.text, payload.expression, TTS_SUBTITLE_DURATION_MS);

            if (activeAudioRef.current) {
              activeAudioRef.current.pause();
              activeAudioRef.current.onended = null;
              activeAudioRef.current.onerror = null;
              activeAudioRef.current.src = '';
            }
            const audio = new Audio(`data:${payload.mimeType};base64,${payload.audioBase64}`);
            activeAudioRef.current = audio;
            setIsSpeakingAudio(true);
            const done = () => {
              if (activeAudioRef.current === audio) activeAudioRef.current = null;
              setIsSpeakingAudio(false);
            };
            audio.onended = done;
            audio.onerror = done;
            void audio.play().catch(done);
          } else if (payload.type === 'tts:speak') {
            setExpression(payload.expression);
            enqueueReply(payload.text, payload.expression, TTS_SUBTITLE_DURATION_MS);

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
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      ws?.close();
    };
  }, []);

  const showAvatar = mode === 'all' || mode === 'avatar';
  const showSubtitles = mode === 'all' || mode === 'subtitles';
  const showEvents = mode === 'all' || mode === 'events';

  return (
    <div className="w-screen h-screen bg-transparent p-8 flex flex-col justify-between select-none pointer-events-none">
      {/* Top Right: Stacked Viewer Interaction Event Toasts (each stays 19.5s) */}
      <div className="flex flex-col items-end gap-3">
        {showEvents &&
          visibleNotifications.map((notification) => (
            <div
              key={notification.id}
              className="max-w-md bg-[#0b0c14]/92 border border-violet-500/40 rounded-xl px-5 py-4 shadow-2xl backdrop-blur-md transition-all duration-300"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-violet-300 mb-1">
                <Bell className="w-3.5 h-3.5" />
                <span>{notification.title}</span>
              </div>
              <p className="text-sm font-medium text-slate-100 leading-snug">
                {notification.detail}
              </p>
            </div>
          ))}
      </div>

      {/* Bottom: Avatar + Queued Broadcast Subtitles (each stays 19.5s–21s) */}
      <div className="flex items-end justify-between gap-8">
        {showAvatar && (
          <div className="bg-[#0b0c14]/90 border border-white/10 rounded-2xl px-5 py-4 backdrop-blur-md shrink-0">
            <AvatarStage
              avatarId={settings?.avatarId || 'vanguard'}
              expression={expression}
              botName={settings?.botName || 'Bruiser'}
              size="md"
              isSpeakingAudio={isSpeakingAudio}
            />
          </div>
        )}

        {showSubtitles && visibleReplies.length > 0 && (
          <div className="flex-1 max-w-3xl mx-auto flex flex-col gap-3">
            {visibleReplies.map((reply, idx) => {
              const isLatest = idx === visibleReplies.length - 1;
              return (
                <div
                  key={reply.id}
                  className={`bg-[#0b0c14]/92 border rounded-2xl px-6 py-4 backdrop-blur-md transition-all duration-300 ${
                    isLatest
                      ? 'border-blue-500/45 shadow-xl'
                      : 'border-white/15 opacity-90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 text-xs font-semibold text-blue-300 mb-1.5">
                    <div className="flex items-center gap-2">
                      <Mic className="w-3.5 h-3.5" />
                      <span>{settings?.botName || 'Bruiser'}</span>
                    </div>
                    {isLatest && queuedReplyCount > 0 && (
                      <span className="font-mono-tabular text-[11px] font-medium text-slate-400">
                        +{queuedReplyCount} queued
                      </span>
                    )}
                  </div>
                  <p
                    className={`font-medium leading-relaxed break-words ${
                      isLatest ? 'text-lg text-white' : 'text-base text-slate-200'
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
