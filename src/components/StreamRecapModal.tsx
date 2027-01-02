import { useEffect, useState } from 'react';
import { Award, Check, Copy, ExternalLink, Scissors, Sparkles, X } from 'lucide-react';
import type { StreamRecap } from '../types/bruiser.ts';

interface StreamRecapModalProps {
  onClose: () => void;
}

export function StreamRecapModal({ onClose }: StreamRecapModalProps) {
  const [recap, setRecap] = useState<StreamRecap | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void fetch('/api/stream/recap')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: StreamRecap | null) => {
        if (d) setRecap(d);
      });
  }, []);

  const handleCopySummary = async () => {
    if (!recap) return;
    const lines = [
      `Stream Recap (${recap.durationMinutes} min)`,
      `Messages: ${recap.totalMessages} · Unique Chatters: ${recap.uniqueChatters} · Co-Host Replies: ${recap.botReplies}`,
      `Clips Saved: ${recap.clipsCreated} · AI Tokens: ${recap.aiTotalTokens}`,
      recap.topChatters.length > 0
        ? `Top Chatters: ${recap.topChatters.map((c) => `${c.displayName} (${c.messageCount} msgs)`).join(', ')}`
        : '',
      ...recap.recentClips.map((c) => `Clip: ${c.url}`),
    ].filter(Boolean);
    await navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stream-recap-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-[#11121A] border border-white/12 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/8 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-violet-400" />
            <h2 id="stream-recap-title" className="text-base font-semibold text-white">
              Post-Stream Summary & Highlight Recap
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recap modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {!recap ? (
            <p className="text-xs text-slate-400 py-8 text-center">Generating stream recap...</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-[#151722] border border-white/8 rounded-xl p-3">
                  <p className="text-[11px] text-slate-400">Chat Messages</p>
                  <p className="font-mono-tabular text-lg font-bold text-white mt-0.5">
                    {recap.totalMessages}
                  </p>
                </div>
                <div className="bg-[#151722] border border-white/8 rounded-xl p-3">
                  <p className="text-[11px] text-slate-400">Unique Chatters</p>
                  <p className="font-mono-tabular text-lg font-bold text-blue-300 mt-0.5">
                    {recap.uniqueChatters}
                  </p>
                </div>
                <div className="bg-[#151722] border border-white/8 rounded-xl p-3">
                  <p className="text-[11px] text-slate-400">Clips Saved</p>
                  <p className="font-mono-tabular text-lg font-bold text-emerald-300 mt-0.5">
                    {recap.clipsCreated}
                  </p>
                </div>
                <div className="bg-[#151722] border border-white/8 rounded-xl p-3">
                  <p className="text-[11px] text-slate-400">Co-Host Replies</p>
                  <p className="font-mono-tabular text-lg font-bold text-violet-300 mt-0.5">
                    {recap.botReplies}
                  </p>
                </div>
              </div>

              {recap.topChatters.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-300">Top Community Chatters</h3>
                  <div className="flex flex-wrap gap-2">
                    {recap.topChatters.map((c, idx) => (
                      <span
                        key={c.displayName}
                        className="px-3 py-1.5 rounded-lg bg-[#151722] border border-white/8 text-xs text-slate-200"
                      >
                        <span className="text-violet-300 font-semibold mr-1.5">#{idx + 1}</span>
                        {c.displayName}
                        <span className="font-mono-tabular text-slate-400 ml-1.5">
                          ({c.messageCount} msgs)
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {recap.recentClips.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5">
                    <Scissors className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Session Clips & Replays</span>
                  </h3>
                  <div className="space-y-1.5">
                    {recap.recentClips.map((clip) => (
                      <div
                        key={clip.id}
                        className="bg-[#151722] border border-white/8 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-slate-200 truncate">{clip.url}</span>
                        {clip.url.startsWith('http') && (
                          <a
                            href={clip.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-emerald-300 hover:text-white inline-flex items-center gap-1 shrink-0"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {recap.standoutMoments.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                    <span>Standout Co-Host Lines</span>
                  </h3>
                  <div className="space-y-1.5">
                    {recap.standoutMoments.map((line, i) => (
                      <p
                        key={i}
                        className="text-xs text-slate-200 bg-[#151722] border border-white/8 rounded-lg px-3 py-2"
                      >
                        “{line}”
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-6 py-4 bg-[#0D0E15] border-t border-white/8 flex items-center justify-between">
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            disabled={!recap}
            className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied Summary' : 'Copy Recap for Discord'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#151722] hover:bg-white/10 text-xs text-slate-200 font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
