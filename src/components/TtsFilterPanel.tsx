import { Headphones, Radio, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { DEFAULT_TTS_READ_CATEGORIES } from '../../server/utils/logic.ts';
import type {
  AudioOutputTarget,
  BruiserSettings,
  TtsCategory,
  TtsReadMode,
} from '../types/bruiser.ts';

interface TtsFilterPanelProps {
  settings: BruiserSettings;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  compact?: boolean;
  showMasterToggle?: boolean;
  hideAudiencePicker?: boolean;
}

export const TTS_READ_MODES: Array<{
  id: TtsReadMode;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    id: 'streamer_only',
    label: 'Streamer Only',
    shortLabel: 'Streamer Only',
    hint: 'Private to your headphones (Studio). Only reads alerts & your voice commands; OBS stays silent.',
  },
  {
    id: 'selective',
    label: 'Selective',
    shortLabel: 'Selective',
    hint: 'Only reads the categories you enable below so busy chats never overwhelm the stream.',
  },
  {
    id: 'everything',
    label: 'Everyone (All)',
    shortLabel: 'Everyone',
    hint: 'Reads all bot replies, alerts, games, and shoutouts aloud to your selected audio target.',
  },
];

export const TTS_CATEGORY_META: Array<{
  key: TtsCategory;
  label: string;
  detail: string;
  priority?: boolean;
}> = [
  {
    key: 'streamerDirect',
    label: 'Streamer & Voice Cmds',
    detail: 'Your mic questions, Look at Screen, clips & Say as Bot',
    priority: true,
  },
  {
    key: 'alerts',
    label: 'Stream Alerts & Points',
    detail: 'Follows, subs, gift subs, bits, raids & redemptions',
    priority: true,
  },
  {
    key: 'mentions',
    label: 'Direct Chat Mentions',
    detail: 'Viewers tagging the co-host (!bot / @name)',
  },
  {
    key: 'spontaneous',
    label: 'Spontaneous Banter',
    detail: 'Unprompted AI remarks jumping into chat',
  },
  {
    key: 'games',
    label: 'Games, Polls & Betting',
    detail: 'Trivia, Scramble, Boss Raid, Polls, Predictions & Raffles',
  },
  {
    key: 'community',
    label: 'Greetings & Commands',
    detail: 'First-time welcomes, !so shoutouts, quotes, timers & counters',
  },
];

const AUDIENCE_OPTIONS: Array<{ id: AudioOutputTarget; label: string }> = [
  { id: 'studio', label: 'Headphones (Studio)' },
  { id: 'obs', label: 'Stream (OBS)' },
  { id: 'both', label: 'Both' },
];

export function TtsFilterPanel({
  settings,
  onUpdateSettings,
  compact = false,
  showMasterToggle = false,
  hideAudiencePicker = false,
}: TtsFilterPanelProps) {
  const readMode: TtsReadMode = settings.ttsReadMode || 'selective';
  const categories = {
    ...DEFAULT_TTS_READ_CATEGORIES,
    ...(settings.ttsReadCategories || {}),
  };
  const cooldownSec = settings.ttsCooldownSec ?? 4;

  const toggleCategory = (key: TtsCategory) => {
    void onUpdateSettings({
      ttsReadMode: 'selective',
      ttsReadCategories: {
        ...categories,
        [key]: !categories[key],
      },
    });
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-white">What Gets Read Aloud</p>
          <p className="text-[11px] text-slate-400 leading-snug">
            Control whether only you hear key cues, only selected categories speak, or everyone hears everything.
          </p>
        </div>
        {showMasterToggle && (
          <button
            type="button"
            onClick={() => void onUpdateSettings({ ttsEnabled: !settings.ttsEnabled })}
            className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1.5 transition-colors ${
              settings.ttsEnabled
                ? 'bg-blue-600/20 border-blue-500/50 text-blue-200'
                : 'bg-[#151722] border-white/10 text-slate-400'
            }`}
          >
            {settings.ttsEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
            <span>{settings.ttsEnabled ? 'Voice On' : 'Voice Off'}</span>
          </button>
        )}
      </div>

      {/* 3 Primary Speech Modes */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {TTS_READ_MODES.map((m) => {
          const active = readMode === m.id;
          const activeClasses =
            m.id === 'streamer_only'
              ? 'bg-amber-500/15 border-amber-400/70 text-white'
              : m.id === 'selective'
                ? 'bg-blue-600/15 border-blue-500 text-white'
                : 'bg-violet-600/15 border-violet-500 text-white';

          const Icon =
            m.id === 'streamer_only'
              ? Headphones
              : m.id === 'selective'
                ? SlidersHorizontal
                : Radio;

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                void onUpdateSettings({
                  ttsEnabled: true,
                  ttsReadMode: m.id,
                });
              }}
              className={`${compact ? 'p-2' : 'p-2.5'} rounded-xl border text-left transition-colors ${
                active
                  ? activeClasses
                  : 'bg-[#151722] border-white/8 text-slate-300 hover:border-white/20'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{m.label}</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 leading-snug">{m.hint}</p>
            </button>
          );
        })}
      </div>

      {/* Selective Category Toggles */}
      {readMode === 'selective' && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-300">Categories Spoken Aloud</p>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    ttsReadCategories: {
                      streamerDirect: true,
                      alerts: true,
                      mentions: false,
                      spontaneous: false,
                      games: false,
                      community: false,
                    },
                  })
                }
                className="text-slate-400 hover:text-white"
              >
                Essentials Only
              </button>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    ttsReadCategories: {
                      streamerDirect: true,
                      alerts: true,
                      mentions: true,
                      spontaneous: true,
                      games: true,
                      community: true,
                    },
                  })
                }
                className="text-slate-400 hover:text-white"
              >
                Enable All
              </button>
            </div>
          </div>

          <div
            className={`grid gap-1.5 ${
              compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {TTS_CATEGORY_META.map((cat) => {
              const checked = Boolean(categories[cat.key]);
              return (
                <button
                  key={cat.key}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleCategory(cat.key)}
                  className={`${compact ? 'p-2' : 'p-2.5'} rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                    checked
                      ? 'bg-blue-600/12 border-blue-500/50 text-white'
                      : 'bg-[#151722] border-white/8 text-slate-400 hover:border-white/20'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 text-[10px] font-bold ${
                      checked
                        ? 'bg-blue-500 border-blue-400 text-white'
                        : 'border-white/20 bg-black/30 text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold leading-tight">{cat.label}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">{cat.detail}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Audience & Anti-Spam Voice Cooldown */}
      <div
        className={`grid grid-cols-1 ${hideAudiencePicker ? '' : 'sm:grid-cols-2'} gap-3 pt-2 border-t border-white/8`}
      >
        {!hideAudiencePicker && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-300">Who Hears Spoken Audio</p>
            {readMode === 'streamer_only' ? (
              <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-center gap-2">
                <Headphones className="w-3.5 h-3.5 shrink-0" />
                <span>Private to your Studio headphones — OBS stays silent.</span>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1 bg-[#151722] p-1 rounded-lg border border-white/8">
                {AUDIENCE_OPTIONS.map((opt) => {
                  const active = (settings.audioOutputTarget || 'studio') === opt.id;
                  const compactLabel =
                    opt.id === 'studio' ? 'Headphones' : opt.id === 'obs' ? 'OBS Only' : 'Both';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void onUpdateSettings({ audioOutputTarget: opt.id })}
                      className={`px-2 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-violet-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {compact ? compactLabel : opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor={compact ? 'tts-cd-compact' : 'tts-cd-full'} className="font-medium text-slate-300">
              Busy-Chat Voice Cooldown
            </label>
            <span className="font-mono-tabular text-blue-300">
              {cooldownSec === 0 ? 'Off' : `${cooldownSec}s`}
            </span>
          </div>
          <input
            id={compact ? 'tts-cd-compact' : 'tts-cd-full'}
            type="range"
            min={0}
            max={30}
            step={1}
            value={cooldownSec}
            onChange={(e) => void onUpdateSettings({ ttsCooldownSec: Number(e.target.value) })}
            className="w-full accent-blue-500"
          />
          <p className="text-[10px] text-slate-500">
            Spaces out chat &amp; game speech during busy moments (alerts &amp; your voice commands never wait).
          </p>
        </div>
      </div>
    </div>
  );
}
