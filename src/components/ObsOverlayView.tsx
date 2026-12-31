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

export function ObsOverlayView({ mode }: { mode: OverlayMode }) {
  const [settings, setSettings] = useState<BruiserSettings | null>(null);
  const [expression, setExpression] = useState<AvatarExpression>('idle');
  const [subtitle, setSubtitle] = useState<string>('');
  const [notification, setNotification] = useState<OverlayNotification | null>(null);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);

  const subtitleTimerRef = useRef<number | null>(null);
  const notifTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('obs-transparent');
    document.body.classList.add('obs-transparent');
    return () => {
      document.documentElement.classList.remove('obs-transparent');
      document.body.classList.remove('obs-transparent');
    };
  }, []);

  useEffect(() => {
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
              setSubtitle(payload.speakingText);
              if (subtitleTimerRef.current) window.clearTimeout(subtitleTimerRef.current);
              subtitleTimerRef.current = window.setTimeout(() => setSubtitle(''), 6500);
            }
          } else if (payload.type === 'tts:audio') {
            setSubtitle(payload.text);
            setExpression(payload.expression);
            if (subtitleTimerRef.current) window.clearTimeout(subtitleTimerRef.current);
            subtitleTimerRef.current = window.setTimeout(() => setSubtitle(''), 7000);

            const audio = new Audio(`data:${payload.mimeType};base64,${payload.audioBase64}`);
            setIsSpeakingAudio(true);
            audio.onended = () => setIsSpeakingAudio(false);
            audio.onerror = () => setIsSpeakingAudio(false);
            void audio.play().catch(() => setIsSpeakingAudio(false));
          } else if (payload.type === 'overlay:event') {
            setNotification(payload.notification);
            if (notifTimerRef.current) window.clearTimeout(notifTimerRef.current);
            notifTimerRef.current = window.setTimeout(() => setNotification(null), 6500);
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
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (subtitleTimerRef.current) window.clearTimeout(subtitleTimerRef.current);
      if (notifTimerRef.current) window.clearTimeout(notifTimerRef.current);
      ws?.close();
    };
  }, []);

  const showAvatar = mode === 'all' || mode === 'avatar';
  const showSubtitles = mode === 'all' || mode === 'subtitles';
  const showEvents = mode === 'all' || mode === 'events';

  return (
    <div className="w-screen h-screen bg-transparent p-8 flex flex-col justify-between select-none pointer-events-none">
      {/* Top Right: Viewer Interaction Event Toast */}
      <div className="flex justify-end">
        {showEvents && notification && (
          <div className="max-w-md bg-[#0b0c14]/92 border border-violet-500/40 rounded-xl px-5 py-4 shadow-2xl backdrop-blur-md transition-all duration-300">
            <div className="flex items-center gap-2 text-xs font-medium text-violet-300 mb-1">
              <Bell className="w-3.5 h-3.5" />
              <span>{notification.title}</span>
            </div>
            <p className="text-sm font-medium text-slate-100 leading-snug">{notification.detail}</p>
          </div>
        )}
      </div>

      {/* Bottom: Avatar + Broadcast Subtitles */}
      <div className="flex items-end justify-between gap-8">
        {showAvatar && (
          <div className="bg-[#0b0c14]/90 border border-white/10 rounded-2xl px-5 py-4 backdrop-blur-md">
            <AvatarStage
              avatarId={settings?.avatarId || 'vanguard'}
              expression={expression}
              botName={settings?.botName || 'Bruiser'}
              size="md"
              isSpeakingAudio={isSpeakingAudio}
            />
          </div>
        )}

        {showSubtitles && subtitle && (
          <div className="flex-1 max-w-3xl mx-auto bg-[#0b0c14]/92 border border-blue-500/35 rounded-2xl px-6 py-4 backdrop-blur-md">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-300 mb-1.5">
              <Mic className="w-3.5 h-3.5" />
              <span>{settings?.botName || 'Bruiser'}</span>
            </div>
            <p className="text-lg font-medium text-white leading-relaxed">{subtitle}</p>
          </div>
        )}
      </div>
    </div>
  );
}
