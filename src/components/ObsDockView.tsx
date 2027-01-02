import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Film,
  HelpCircle,
  Megaphone,
  Power,
  Scissors,
  Send,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BruiserSettings,
  ChatLogEntry,
  ObsBridgeStatus,
  PendingModReply,
  ServerWsEvent,
} from '../types/bruiser.ts';
import { BUILT_IN_SFX } from '../utils/sfx.ts';

export function ObsDockView() {
  const [settings, setSettings] = useState<BruiserSettings | null>(null);
  const [chatLogs, setChatLogs] = useState<ChatLogEntry[]>([]);
  const [obsStatus, setObsStatus] = useState<ObsBridgeStatus | null>(null);
  const [modQueue, setModQueue] = useState<PendingModReply[]>([]);
  const [sayText, setSayText] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void fetch('/api/bootstrap')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            settings: BruiserSettings;
            chatLogs: ChatLogEntry[];
            obsStatus: ObsBridgeStatus;
            pendingModReplies: PendingModReply[];
          } | null,
        ) => {
          if (!data) return;
          setSettings(data.settings);
          setChatLogs(data.chatLogs || []);
          setObsStatus(data.obsStatus || null);
          setModQueue(data.pendingModReplies || []);
        },
      );
  }, []);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket | null = null;
    let timer: number | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data) as ServerWsEvent;
          if (payload.type === 'state:sync') {
            setSettings(payload.settings);
            setObsStatus(payload.obsStatus);
            setModQueue(payload.pendingModReplies || []);
          } else if (payload.type === 'settings:updated') {
            setSettings(payload.settings);
          } else if (payload.type === 'obs:status') {
            setObsStatus(payload.status);
          } else if (payload.type === 'modqueue:updated') {
            setModQueue(payload.items);
          } else if (payload.type === 'chat:message') {
            setChatLogs((prev) => {
              if (prev.some((m) => m.id === payload.entry.id)) return prev;
              return [...prev.slice(-79), payload.entry];
            });
          }
        } catch {
          // Ignore
        }
      };
      ws.onclose = () => {
        if (!unmounted) timer = window.setTimeout(connect, 2500);
      };
    };

    connect();
    return () => {
      unmounted = true;
      if (timer) window.clearTimeout(timer);
      ws?.close();
    };
  }, []);

  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chatLogs.length]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setStatusMsg(null);
    try {
      await fn();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(null);
    }
  };

  const toggleAi = async () => {
    if (!settings) return;
    const aiIsLive = settings.aiEnabled && !settings.emergencyMuted;
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiEnabled: !aiIsLive, emergencyMuted: false }),
    });
  };

  const handleSay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sayText.trim()) return;
    const text = sayText.trim();
    setSayText('');
    await fetch('/api/chat/say', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, expression: 'speaking', broadcastToChat: true }),
    });
  };

  const aiIsLive = Boolean(settings && settings.aiEnabled && !settings.emergencyMuted);

  return (
    <div className="h-screen w-screen bg-[#09090E] text-slate-100 flex flex-col overflow-hidden">
      {/* Compact Dock Header */}
      <header className="px-3 py-2.5 bg-[#0D0E15] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <p className="font-display text-sm font-bold text-white truncate">
            {settings?.botName || 'Bruiser AI'} Dock
          </p>
          <p className="text-[10px] text-slate-400 truncate">
            {obsStatus?.connected ? `OBS: ${obsStatus.currentScene || 'Connected'}` : 'OBS Bridge Standby'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggleAi()}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 ${
            aiIsLive ? 'bg-violet-600 text-white' : 'bg-rose-600 text-white'
          }`}
        >
          <Power className="w-3 h-3" />
          <span>{aiIsLive ? 'AI On' : 'Paused'}</span>
        </button>
      </header>

      {/* Quick Streamer Action Bar */}
      <div className="px-3 py-2 bg-[#11121A] border-b border-white/8 space-y-2 shrink-0">
        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void runAction('clip', async () => {
                const res = await fetch('/api/twitch/clip', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ requestedBy: 'OBS Dock', source: 'obs' }),
                });
                const d = (await res.json()) as { error?: string };
                if (!res.ok) throw new Error(d.error || 'Clip failed');
                setStatusMsg('Twitch clip created!');
              })
            }
            className="py-1.5 px-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-[11px] font-medium flex flex-col items-center gap-0.5"
          >
            <Scissors className="w-3.5 h-3.5 text-emerald-400" />
            <span>Clip</span>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void runAction('replay', async () => {
                const res = await fetch('/api/obs/replay-buffer', { method: 'POST' });
                const d = (await res.json()) as { error?: string };
                if (!res.ok) throw new Error(d.error || 'Replay Buffer unavailable');
                setStatusMsg('OBS Replay Buffer saved!');
              })
            }
            className="py-1.5 px-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-[11px] font-medium flex flex-col items-center gap-0.5"
          >
            <Film className="w-3.5 h-3.5 text-blue-400" />
            <span>Replay</span>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void runAction('vision', async () => {
                const res = await fetch('/api/vision/analyze', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ useObs: true }),
                });
                const d = (await res.json()) as { error?: string };
                if (!res.ok) throw new Error(d.error || 'Connect OBS bridge for 1-click Vision');
                setStatusMsg('Bruiser reacted to your screen!');
              })
            }
            className="py-1.5 px-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-[11px] font-medium flex flex-col items-center gap-0.5"
          >
            <Camera className="w-3.5 h-3.5 text-cyan-400" />
            <span>Look</span>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void runAction('trivia', async () => {
                const res = await fetch('/api/games/trivia', { method: 'POST' });
                const d = (await res.json()) as { error?: string };
                if (!res.ok) throw new Error(d.error || 'Trivia failed');
                setStatusMsg('Trivia started!');
              })
            }
            className="py-1.5 px-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-[11px] font-medium flex flex-col items-center gap-0.5"
          >
            <HelpCircle className="w-3.5 h-3.5 text-violet-400" />
            <span>Trivia</span>
          </button>
        </div>

        {/* Live OBS Scene Buttons */}
        {obsStatus?.connected && obsStatus.scenes.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {obsStatus.scenes.slice(0, 6).map((scene) => (
              <button
                key={scene}
                type="button"
                onClick={() =>
                  void fetch('/api/obs/scene', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ sceneName: scene }),
                  })
                }
                className={`px-2 py-1 rounded text-[10px] font-medium truncate max-w-[120px] ${
                  obsStatus.currentScene === scene
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#151722] text-slate-300 hover:bg-white/10 border border-white/8'
                }`}
              >
                {scene}
              </button>
            ))}
          </div>
        )}

        {/* Quick SFX Strip */}
        <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
          <Volume2 className="w-3 h-3 text-slate-400 shrink-0" />
          {BUILT_IN_SFX.slice(0, 5).map((sfx) => (
            <button
              key={sfx.id}
              type="button"
              onClick={() =>
                void fetch('/api/sfx/play', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ sfxId: sfx.id }),
                })
              }
              className="px-2 py-0.5 rounded bg-[#151722] hover:bg-violet-600/30 border border-white/8 text-[10px] text-slate-300 whitespace-nowrap"
            >
              {sfx.label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded px-2 py-1">
            {statusMsg}
          </p>
        )}
      </div>

      {/* Mod Approval Queue (when active) */}
      {modQueue.length > 0 && (
        <div className="px-3 py-2 bg-amber-950/35 border-b border-amber-500/30 space-y-1.5 shrink-0 max-h-36 overflow-y-auto">
          <p className="text-[10px] font-semibold text-amber-300 uppercase tracking-wide">
            Approval Queue ({modQueue.length})
          </p>
          {modQueue.map((item) => (
            <div key={item.id} className="bg-[#11121A] border border-white/10 rounded-lg p-2 space-y-1">
              <p className="text-[11px] text-slate-200 leading-snug">{item.text}</p>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => void fetch(`/api/modqueue/${item.id}/approve`, { method: 'POST' })}
                  className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold inline-flex items-center gap-1"
                >
                  <Check className="w-3 h-3" /> Send
                </button>
                <button
                  type="button"
                  onClick={() => void fetch(`/api/modqueue/${item.id}/discard`, { method: 'POST' })}
                  className="px-2 py-0.5 rounded bg-white/10 text-slate-300 text-[10px] inline-flex items-center gap-1"
                >
                  <X className="w-3 h-3" /> Drop
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Compact Live Chat Feed */}
      <div ref={feedRef} className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
        {chatLogs.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-8">Waiting for live chat messages...</p>
        ) : (
          chatLogs.map((entry) => (
            <div
              key={entry.id}
              className={`px-2.5 py-1.5 rounded-lg text-xs border ${
                entry.isBot
                  ? 'bg-violet-950/30 border-violet-500/25'
                  : 'bg-[#151722] border-white/6'
              }`}
            >
              <span className={`font-semibold mr-1.5 ${entry.isBot ? 'text-violet-300' : 'text-blue-300'}`}>
                {entry.author}:
              </span>
              <span className="text-slate-100 break-words">{entry.text}</span>
            </div>
          ))
        )}
      </div>

      {/* Quick "Say as Bruiser" Bar */}
      <form
        onSubmit={handleSay}
        className="p-2.5 bg-[#0D0E15] border-t border-white/10 flex items-center gap-1.5 shrink-0"
      >
        <Megaphone className="w-3.5 h-3.5 text-blue-400 shrink-0" />
        <input
          type="text"
          value={sayText}
          onChange={(e) => setSayText(e.target.value)}
          placeholder={`Speak as ${settings?.botName || 'Bruiser'}...`}
          className="flex-1 min-w-0 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-violet-500"
        />
        <button
          type="submit"
          disabled={!sayText.trim()}
          aria-label="Send message"
          className="p-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
