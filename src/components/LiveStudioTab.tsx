import { useEffect, useRef, useState } from 'react';
import {
  Dices,
  HelpCircle,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type {
  ActiveTrivia,
  BruiserSettings,
  ChatLogEntry,
  ViewerProfile,
} from '../types/bruiser.ts';

interface LiveStudioTabProps {
  settings: BruiserSettings;
  chatLogs: ChatLogEntry[];
  activeTrivia: ActiveTrivia | null;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onClearChat: () => Promise<void>;
  onStartTrivia: () => Promise<void>;
  onTriggerEvent: () => Promise<void>;
  onSendMessage: (payload: {
    author: string;
    role: ViewerProfile['role'];
    text: string;
  }) => Promise<void>;
}

export function LiveStudioTab({
  settings,
  chatLogs,
  activeTrivia,
  audioEnabled,
  onToggleAudio,
  onClearChat,
  onStartTrivia,
  onTriggerEvent,
  onSendMessage,
}: LiveStudioTabProps) {
  const [author, setAuthor] = useState('KairoGG');
  const [role, setRole] = useState<ViewerProfile['role']>('viewer');
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatLogs.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageText.trim() || sending) return;
    setSending(true);
    try {
      const textToSend = messageText.trim();
      setMessageText('');
      await onSendMessage({ author, role, text: textToSend });
    } finally {
      setSending(false);
    }
  };

  const runQuickPrompt = async (text: string) => {
    if (sending) return;
    setSending(true);
    try {
      await onSendMessage({ author, role, text });
    } finally {
      setSending(false);
    }
  };

  const handleAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-11rem)] min-h-[540px] bg-[#11121A] border border-white/8 rounded-2xl overflow-hidden">
      {/* Studio Toolbar */}
      <div className="px-6 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-white">Live Chat & Co-Host Feed</h1>
          <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
            <span>Channel: #{settings.twitchChannel || 'studio-live'}</span>
            <span aria-hidden="true">·</span>
            <span>Personality: {settings.personalityPreset}</span>
            <span aria-hidden="true">·</span>
            <span>Model: {settings.model}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleAudio}
            className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors ${
              audioEnabled
                ? 'bg-violet-600/15 border-violet-500/40 text-violet-200 hover:bg-violet-600/25'
                : 'bg-[#151722] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{audioEnabled ? 'Studio Audio On' : 'Studio Audio Muted'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleAction('trivia', onStartTrivia)}
            disabled={busyAction !== null}
            className="px-3 py-2 rounded-lg text-xs font-medium bg-[#151722] hover:bg-white/8 border border-white/10 text-slate-200 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <HelpCircle className="w-3.5 h-3.5 text-blue-400" />
            <span>{busyAction === 'trivia' ? 'Starting...' : 'Start AI Trivia'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleAction('event', onTriggerEvent)}
            disabled={busyAction !== null}
            className="px-3 py-2 rounded-lg text-xs font-medium bg-[#151722] hover:bg-white/8 border border-white/10 text-slate-200 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Zap className="w-3.5 h-3.5 text-violet-400" />
            <span>{busyAction === 'event' ? 'Generating...' : 'Random Event'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleAction('clear', onClearChat)}
            disabled={busyAction !== null}
            className="p-2 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-white/5 transition-colors"
            title="Clear Chat History"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Active Trivia Banner (if active) */}
      {activeTrivia && !activeTrivia.answeredBy && (
        <div className="px-6 py-3 bg-blue-950/35 border-b border-blue-500/25 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-blue-300">
              Active Trivia · {activeTrivia.category} · +{activeTrivia.rewardPoints} {settings.currencyName}
            </p>
            <p className="text-sm text-white truncate">{activeTrivia.question}</p>
          </div>
          <span className="font-mono-tabular text-xs text-slate-400 shrink-0">
            Hint: {activeTrivia.hint}
          </span>
        </div>
      )}

      {/* Chat Log Stream */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
        {chatLogs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3">
            <Dices className="w-9 h-9 text-violet-400/70" />
            <h2 className="text-base font-semibold text-white">Chat Feed Ready</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Send a message below or connect your Twitch channel to watch Bruiser AI interact with viewers in real time.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => runQuickPrompt('!ask Roast my aim and tell me what game we should play next')}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-violet-200 transition-colors"
              >
                Try !ask prompt
              </button>
              <button
                type="button"
                onClick={() => runQuickPrompt(`@${settings.botName} are you ready for tonight's stream?`)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-200 transition-colors"
              >
                Mention @{settings.botName}
              </button>
              <button
                type="button"
                onClick={() => runQuickPrompt('!ping')}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 transition-colors"
              >
                Test !ping
              </button>
            </div>
          </div>
        ) : (
          chatLogs.map((entry) => (
            <div
              key={entry.id}
              className={`px-4 py-3 rounded-xl border transition-colors ${
                entry.isBot
                  ? 'bg-violet-950/25 border-violet-500/25'
                  : 'bg-[#151722] border-white/6'
              }`}
            >
              <div className="flex items-center justify-between gap-3 mb-1">
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`font-semibold ${
                      entry.isBot
                        ? 'text-violet-300'
                        : entry.role === 'broadcaster'
                          ? 'text-rose-300'
                          : entry.role === 'moderator'
                            ? 'text-emerald-300'
                            : 'text-blue-300'
                    }`}
                  >
                    {entry.author}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-slate-400 capitalize">{entry.platform}</span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-slate-400 capitalize">{entry.role}</span>
                  {entry.isBot && entry.tokens > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span className="font-mono-tabular text-slate-400">
                        {entry.tokens} tok · {Math.round(entry.latencyMs)}ms
                      </span>
                    </>
                  )}
                </div>
                <span className="font-mono-tabular text-[11px] text-slate-500">
                  {new Date(entry.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>
              <p className="text-sm text-slate-100 leading-relaxed break-words">{entry.text}</p>
            </div>
          ))
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Interactive Chat Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-4 border-t border-white/8 bg-[#0D0E15] flex flex-wrap sm:flex-nowrap items-center gap-2.5"
      >
        <input
          type="text"
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          aria-label="Sender username"
          placeholder="Username"
          className="w-32 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as ViewerProfile['role'])}
          aria-label="Sender role"
          className="bg-[#151722] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
        >
          <option value="viewer">Viewer</option>
          <option value="subscriber">Subscriber</option>
          <option value="vip">VIP</option>
          <option value="moderator">Moderator</option>
          <option value="broadcaster">Broadcaster</option>
        </select>
        <input
          type="text"
          value={messageText}
          onChange={(e) => setMessageText(e.target.value)}
          placeholder={`Send chat message, !ask <prompt>, !trivia, or @${settings.botName}...`}
          className="flex-1 min-w-[200px] bg-[#151722] border border-white/10 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
        />
        <button
          type="submit"
          disabled={sending || !messageText.trim()}
          className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{sending ? 'Sending...' : 'Send'}</span>
        </button>
      </form>
    </div>
  );
}
