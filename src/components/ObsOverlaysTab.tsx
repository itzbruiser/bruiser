import { useState } from 'react';
import { Bell, Check, Copy, Download, ExternalLink, MonitorPlay } from 'lucide-react';
import type { AvatarExpression, BruiserSettings } from '../types/bruiser.ts';
import { AvatarStage } from './AvatarStage.tsx';

interface ObsOverlaysTabProps {
  settings: BruiserSettings;
  expression: AvatarExpression;
  onTestOverlay: () => Promise<void>;
}

const OVERLAY_SOURCES = [
  {
    id: 'all',
    title: 'Full Co-Host Stage',
    description: 'Combines animated AI Avatar, live broadcast Subtitles, and Viewer Event Alerts.',
    query: '?overlay=all',
  },
  {
    id: 'avatar',
    title: 'Animated AI Avatar Only',
    description: 'Transparent corner widget showing Bruiser reacting and speaking in real time.',
    query: '?overlay=avatar',
  },
  {
    id: 'subtitles',
    title: 'Live AI Subtitles Only',
    description: 'Lower-third broadcast captions synchronized with Bruiser voice responses.',
    query: '?overlay=subtitles',
  },
  {
    id: 'events',
    title: 'Viewer Interaction Alerts Only',
    description: 'Slide-in notifications for Trivia winners, Point Redemptions, and Challenges.',
    query: '?overlay=events',
  },
];

export function ObsOverlaysTab({ settings, expression, onTestOverlay }: ObsOverlaysTabProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const copyUrl = async (id: string, query: string) => {
    await navigator.clipboard.writeText(`${origin}/${query}`);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      await onTestOverlay();
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live OBS Preview Stage */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <MonitorPlay className="w-4 h-4 text-violet-400" />
              <span>OBS Studio & Streamlabs Browser Overlays</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Add any URL below as a 1920×1080 Browser Source with transparent background enabled.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{testing ? 'Sending...' : 'Test Overlay Alert'}</span>
            </button>

            <a
              href="/api/export/bundle"
              download="bruiser-ai-config.json"
              className="px-4 py-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-blue-400" />
              <span>Export Config Bundle</span>
            </a>
          </div>
        </div>

        {/* Simulated Transparent Checkerboard Preview */}
        <div
          className="relative rounded-xl border border-white/10 p-6 min-h-[240px] flex flex-col justify-between overflow-hidden"
          style={{
            backgroundImage:
              'linear-gradient(45deg, #10121b 25%, transparent 25%), linear-gradient(-45deg, #10121b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #10121b 75%), linear-gradient(-45deg, transparent 75%, #10121b 75%)',
            backgroundSize: '24px 24px',
            backgroundPosition: '0 0, 0 12px, 12px -12px, -12px 0',
            backgroundColor: '#0b0c12',
          }}
        >
          <div className="flex justify-end">
            <div className="bg-[#0b0c14]/90 border border-violet-500/40 rounded-xl px-4 py-3 max-w-sm">
              <p className="text-xs font-semibold text-violet-300">Viewer Event Preview</p>
              <p className="text-xs text-slate-200 mt-0.5">
                Notifications for Trivia, Rewards, and Challenges appear here.
              </p>
            </div>
          </div>

          <div className="flex items-end justify-between gap-6 mt-6">
            <div className="bg-[#0b0c14]/90 border border-white/10 rounded-2xl px-4 py-3">
              <AvatarStage
                avatarId={settings.avatarId}
                expression={expression}
                botName={settings.botName}
                size="sm"
              />
            </div>

            <div className="flex-1 max-w-xl bg-[#0b0c14]/90 border border-blue-500/35 rounded-xl px-5 py-3">
              <p className="text-xs font-semibold text-blue-300">{settings.botName}</p>
              <p className="text-sm text-white mt-0.5">
                Live AI subtitles render here whenever {settings.botName} speaks on stream.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Browser-Source URLs */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {OVERLAY_SOURCES.map((src) => {
          const fullUrl = `${origin}/${src.query}`;
          const isCopied = copiedId === src.id;
          return (
            <div
              key={src.id}
              className="bg-[#11121A] border border-white/8 rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <h3 className="text-sm font-semibold text-white">{src.title}</h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">{src.description}</p>
              </div>

              <div className="space-y-2.5">
                <div className="bg-[#151722] border border-white/8 rounded-lg px-3 py-2 font-mono-tabular text-xs text-slate-300 truncate">
                  {fullUrl}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void copyUrl(src.id, src.query)}
                    className="flex-1 py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{isCopied ? 'Copied URL' : 'Copy Browser-Source URL'}</span>
                  </button>
                  <a
                    href={`/${src.query}`}
                    target="_blank"
                    rel="noreferrer"
                    className="py-2 px-3 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
