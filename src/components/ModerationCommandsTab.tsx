import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Clock,
  Gauge,
  Megaphone,
  Music2,
  Pencil,
  Play,
  Plus,
  Radio,
  Save,
  Scissors,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  computeEffectiveGlobalCooldownSec,
  getModelRateProfile,
  sanitizeCommandPrefix,
} from '../../server/utils/logic.ts';
import { BUILT_IN_SFX } from '../utils/sfx.ts';
import { SectionSubNav } from './SectionSubNav.tsx';
import type {
  BruiserSettings,
  CustomCommand,
  CustomSoundEffect,
  DiscordWebhookStatus,
  PacingStatus,
  SafetyProfileId,
  ScheduledTimer,
  UsageLogEntry,
  UsageSummary,
} from '../types/bruiser.ts';

interface ModerationCommandsTabProps {
  settings: BruiserSettings;
  pacing: PacingStatus | null;
  commands: CustomCommand[];
  timers: ScheduledTimer[];
  customSfx: CustomSoundEffect[];
  usage: UsageSummary;
  usageLogs: UsageLogEntry[];
  discordStatus: DiscordWebhookStatus;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onToggleShieldMode: (enabled: boolean) => Promise<void>;
  onTriggerShoutout: (targetUser: string) => Promise<string | void>;
  onSaveDiscordWebhook: (webhookUrl: string) => Promise<void>;
  onTestDiscordWebhook: () => Promise<string | void>;
  onSaveCommand: (cmd: {
    name: string;
    response: string;
    cooldownSec: number;
    enabled?: boolean;
  }) => Promise<void>;
  onDeleteCommand: (name: string) => Promise<void>;
  onCreateTimer: (timer: {
    name: string;
    message: string;
    intervalMin: number;
    minChatLines: number;
  }) => Promise<void>;
  onUpdateTimer: (
    id: number,
    patch: Partial<Omit<ScheduledTimer, 'id' | 'lastTriggeredAt'>>,
  ) => Promise<void>;
  onDeleteTimer: (id: number) => Promise<void>;
  onPlaySfx: (sfxId: string) => Promise<void>;
  onUploadSfx: (name: string, dataUrl: string) => Promise<void>;
  onDeleteSfx: (id: string) => Promise<void>;
}

const SAFETY_PROFILES: Array<{ id: SafetyProfileId; label: string; hint: string }> = [
  { id: 'chill', label: 'Chill Community', hint: 'Standard platform-safe playful banter' },
  { id: 'family_pg', label: 'Family-Friendly PG', hint: 'Strict G/PG tone, zero profanity or adult jokes' },
  { id: 'no_spoilers', label: 'No Spoilers Mode', hint: 'Never reveal story plot twists, endings, or boss secrets' },
];

export function ModerationCommandsTab({
  settings,
  pacing,
  commands,
  timers,
  customSfx,
  usage,
  usageLogs,
  discordStatus,
  onUpdateSettings,
  onToggleShieldMode,
  onTriggerShoutout,
  onSaveDiscordWebhook,
  onTestDiscordWebhook,
  onSaveCommand,
  onDeleteCommand,
  onCreateTimer,
  onUpdateTimer,
  onDeleteTimer,
  onPlaySfx,
  onUploadSfx,
  onDeleteSfx,
}: ModerationCommandsTabProps) {
  const [subTab, setSubTab] = useState<'safety' | 'commands' | 'community'>('safety');
  // Debounced moderation/prefix drafts
  const [blockedWordsDraft, setBlockedWordsDraft] = useState(settings.blockedWords);
  const [restrictedTopicsDraft, setRestrictedTopicsDraft] = useState(settings.restrictedTopics);
  const [globalCdDraft, setGlobalCdDraft] = useState(settings.globalCooldownSec);
  const [userCdDraft, setUserCdDraft] = useState(settings.userCooldownSec);
  const [floodMaxDraft, setFloodMaxDraft] = useState(settings.floodMaxMessages);
  const [floodWinDraft, setFloodWinDraft] = useState(settings.floodWindowSec);
  const [maxPerMinDraft, setMaxPerMinDraft] = useState(settings.maxRepliesPerMinute ?? 3);
  const [maxPerHourDraft, setMaxPerHourDraft] = useState(settings.maxRepliesPerHour ?? 60);
  const [minViewerMsgsDraft, setMinViewerMsgsDraft] = useState(
    settings.minViewerMessagesBetweenSpontaneous ?? 4,
  );
  const [clipCdDraft, setClipCdDraft] = useState(settings.clipCooldownSec ?? 30);
  const [prefixDraft, setPrefixDraft] = useState(sanitizeCommandPrefix(settings.commandPrefix));
  const debounceRef = useRef<Record<string, number>>({});

  // AutoMod, Shoutout & Discord state
  const [shoutoutTarget, setShoutoutTarget] = useState('');
  const [shoutoutNotice, setShoutoutNotice] = useState<string | null>(null);
  const [discordUrlDraft, setDiscordUrlDraft] = useState('');
  const [discordNotice, setDiscordNotice] = useState<string | null>(null);
  const [busyShield, setBusyShield] = useState(false);

  // Custom commands state
  const [cmdName, setCmdName] = useState('');
  const [cmdResponse, setCmdResponse] = useState('');
  const [cmdCooldown, setCmdCooldown] = useState(5);
  const [editingCmdName, setEditingCmdName] = useState<string | null>(null);
  const [editCmdResponse, setEditCmdResponse] = useState('');
  const [editCmdCooldown, setEditCmdCooldown] = useState(5);

  // Scheduled timers state
  const [timerName, setTimerName] = useState('');
  const [timerMessage, setTimerMessage] = useState('');
  const [timerInterval, setTimerInterval] = useState(15);
  const [timerMinLines, setTimerMinLines] = useState(5);
  const [editingTimerId, setEditingTimerId] = useState<number | null>(null);
  const [editTimerName, setEditTimerName] = useState('');
  const [editTimerMessage, setEditTimerMessage] = useState('');
  const [editTimerInterval, setEditTimerInterval] = useState(15);
  const [editTimerMinLines, setEditTimerMinLines] = useState(5);

  // Custom SFX upload state
  const [sfxName, setSfxName] = useState('');
  const [sfxError, setSfxError] = useState<string | null>(null);

  const prefix = sanitizeCommandPrefix(settings.commandPrefix);

  useEffect(() => setBlockedWordsDraft(settings.blockedWords), [settings.blockedWords]);
  useEffect(() => setRestrictedTopicsDraft(settings.restrictedTopics), [settings.restrictedTopics]);
  useEffect(() => setGlobalCdDraft(settings.globalCooldownSec), [settings.globalCooldownSec]);
  useEffect(() => setUserCdDraft(settings.userCooldownSec), [settings.userCooldownSec]);
  useEffect(() => setFloodMaxDraft(settings.floodMaxMessages), [settings.floodMaxMessages]);
  useEffect(() => setFloodWinDraft(settings.floodWindowSec), [settings.floodWindowSec]);
  useEffect(() => setMaxPerMinDraft(settings.maxRepliesPerMinute ?? 3), [settings.maxRepliesPerMinute]);
  useEffect(() => setMaxPerHourDraft(settings.maxRepliesPerHour ?? 60), [settings.maxRepliesPerHour]);
  useEffect(
    () => setMinViewerMsgsDraft(settings.minViewerMessagesBetweenSpontaneous ?? 4),
    [settings.minViewerMessagesBetweenSpontaneous],
  );
  useEffect(() => setClipCdDraft(settings.clipCooldownSec ?? 30), [settings.clipCooldownSec]);
  useEffect(() => setPrefixDraft(sanitizeCommandPrefix(settings.commandPrefix)), [settings.commandPrefix]);

  const effectiveCooldownSec =
    pacing?.effectiveGlobalCooldownSec ??
    computeEffectiveGlobalCooldownSec(settings).effectiveGlobalCooldownSec;
  const modelProfile = getModelRateProfile(settings);

  useEffect(() => {
    return () => {
      for (const t of Object.values(debounceRef.current)) {
        window.clearTimeout(t);
      }
    };
  }, []);

  const debouncedSave = (key: string, patch: Partial<BruiserSettings>) => {
    if (debounceRef.current[key]) window.clearTimeout(debounceRef.current[key]);
    debounceRef.current[key] = window.setTimeout(() => {
      delete debounceRef.current[key];
      void onUpdateSettings(patch);
    }, 350);
  };

  const handleAddCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdName.trim() || !cmdResponse.trim()) return;
    await onSaveCommand({
      name: cmdName.trim().replace(/^[!?$./]+/, '').toLowerCase(),
      response: cmdResponse.trim(),
      cooldownSec: cmdCooldown,
      enabled: true,
    });
    setCmdName('');
    setCmdResponse('');
  };

  const startEditCommand = (cmd: CustomCommand) => {
    setEditingCmdName(cmd.name);
    setEditCmdResponse(cmd.response);
    setEditCmdCooldown(cmd.cooldownSec);
  };

  const saveEditCommand = async (cmd: CustomCommand) => {
    if (!editCmdResponse.trim()) return;
    await onSaveCommand({
      name: cmd.name,
      response: editCmdResponse.trim(),
      cooldownSec: editCmdCooldown,
      enabled: cmd.enabled,
    });
    setEditingCmdName(null);
  };

  const handleAddTimer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!timerName.trim() || !timerMessage.trim()) return;
    await onCreateTimer({
      name: timerName.trim(),
      message: timerMessage.trim(),
      intervalMin: Math.max(1, timerInterval),
      minChatLines: Math.max(0, timerMinLines),
    });
    setTimerName('');
    setTimerMessage('');
  };

  const startEditTimer = (t: ScheduledTimer) => {
    setEditingTimerId(t.id);
    setEditTimerName(t.name);
    setEditTimerMessage(t.message);
    setEditTimerInterval(t.intervalMin);
    setEditTimerMinLines(t.minChatLines);
  };

  const saveEditTimer = async (id: number) => {
    if (!editTimerName.trim() || !editTimerMessage.trim()) return;
    await onUpdateTimer(id, {
      name: editTimerName.trim(),
      message: editTimerMessage.trim(),
      intervalMin: Math.max(1, editTimerInterval),
      minChatLines: Math.max(0, editTimerMinLines),
    });
    setEditingTimerId(null);
  };

  return (
    <div className="space-y-5">
      <SectionSubNav
        ariaLabel="Moderation and commands sections"
        activeId={subTab}
        onChange={setSubTab}
        items={[
          {
            id: 'safety',
            label: 'Safety, AutoMod & Pacing',
            badge: settings.shieldModeActive ? 'SHIELD' : undefined,
          },
          {
            id: 'commands',
            label: 'Commands, Timers & SFX',
            badge: commands.length + timers.length,
          },
          {
            id: 'community',
            label: 'Shoutouts, Relay & Discord',
          },
        ]}
      />

      {/* Safety & Moderation */}
      {subTab === 'safety' && (
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span>Safety, Anti-Flood & Moderation Guardrails</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Enforced on every incoming chat prompt and every outgoing AI reply.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void onUpdateSettings({
                emergencyMuted: !settings.emergencyMuted,
                aiEnabled: settings.emergencyMuted ? true : false,
              })
            }
            className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              settings.emergencyMuted
                ? 'bg-rose-600 text-white border-rose-500'
                : 'bg-rose-500/10 text-rose-300 border-rose-500/30 hover:bg-rose-500/20'
            }`}
          >
            {settings.emergencyMuted
              ? 'Emergency Mute Active — Click to Restore'
              : 'Emergency AI Shutdown'}
          </button>
        </div>

        {/* Stream-Safe Filter Presets & Mod Approval Queue */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
          <div className="lg:col-span-8 space-y-2">
            <p className="text-xs font-medium text-slate-300">Stream-Safe Content Profile</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {SAFETY_PROFILES.map((profile) => {
                const active = (settings.safetyProfile || 'chill') === profile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => void onUpdateSettings({ safetyProfile: profile.id })}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-violet-600/15 border-violet-500 text-white'
                        : 'bg-[#151722] border-white/8 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <p className="text-xs font-semibold">{profile.label}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{profile.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-4 rounded-xl bg-[#151722] border border-white/8 p-3.5 flex flex-col justify-between gap-2.5">
            <div>
              <p className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                <span>Mod Approval Queue</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                Hold spontaneous AI replies in Live Studio for 1-click approve, edit, or discard before airing.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void onUpdateSettings({ modApprovalMode: !settings.modApprovalMode })
              }
              className={`w-full py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                settings.modApprovalMode
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                  : 'bg-[#0D0E15] border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              {settings.modApprovalMode ? 'Approval Queue Active' : 'Direct Broadcast (Default)'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300" htmlFor="blocked-words-input">
              Blocked Words (comma-separated)
            </label>
            <input
              id="blocked-words-input"
              type="text"
              value={blockedWordsDraft}
              onChange={(e) => {
                setBlockedWordsDraft(e.target.value);
                debouncedSave('blockedWords', { blockedWords: e.target.value });
              }}
              placeholder="word1, word2, slur..."
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300" htmlFor="restricted-topics-input">
              Restricted Topics (comma-separated)
            </label>
            <input
              id="restricted-topics-input"
              type="text"
              value={restrictedTopicsDraft}
              onChange={(e) => {
                setRestrictedTopicsDraft(e.target.value);
                debouncedSave('restrictedTopics', { restrictedTopics: e.target.value });
              }}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 pt-2">
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="command-prefix-input">
              Command Prefix
            </label>
            <input
              id="command-prefix-input"
              type="text"
              maxLength={2}
              value={prefixDraft}
              onChange={(e) => {
                const raw = e.target.value.replace(/\s+/g, '').slice(0, 2);
                setPrefixDraft(raw);
                if (raw) {
                  debouncedSave('commandPrefix', { commandPrefix: raw });
                }
              }}
              placeholder="!"
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-violet-300 focus:outline-none focus:border-violet-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="global-cd-input">
              Global Cooldown (s)
            </label>
            <input
              id="global-cd-input"
              type="number"
              min={0}
              max={120}
              value={globalCdDraft}
              onChange={(e) => {
                const val = Number(e.target.value);
                setGlobalCdDraft(val);
                debouncedSave('globalCooldownSec', { globalCooldownSec: val });
              }}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="user-cd-input">
              Per-User Cooldown (s)
            </label>
            <input
              id="user-cd-input"
              type="number"
              min={0}
              max={300}
              value={userCdDraft}
              onChange={(e) => {
                const val = Number(e.target.value);
                setUserCdDraft(val);
                debouncedSave('userCooldownSec', { userCooldownSec: val });
              }}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="flood-max-input">
              Anti-Flood Max Msgs
            </label>
            <input
              id="flood-max-input"
              type="number"
              min={2}
              max={30}
              value={floodMaxDraft}
              onChange={(e) => {
                const val = Number(e.target.value);
                setFloodMaxDraft(val);
                debouncedSave('floodMaxMessages', { floodMaxMessages: val });
              }}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="flood-win-input">
              Flood Window (s)
            </label>
            <input
              id="flood-win-input"
              type="number"
              min={2}
              max={120}
              value={floodWinDraft}
              onChange={(e) => {
                const val = Number(e.target.value);
                setFloodWinDraft(val);
                debouncedSave('floodWindowSec', { floodWindowSec: val });
              }}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
        </div>

        {/* Smart Co-Host Pacing, Overlay Sync & Model Quota Guardrails */}
        <div className="pt-4 border-t border-white/8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
                <Gauge className="w-4 h-4 text-blue-400" />
                <span>Smart Co-Host Pacing & Model Quota Protection</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Keeps Bruiser as a fun sidekick — waits for on-screen overlay messages, respects model rate limits, and avoids talking over chat.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void onUpdateSettings({
                  syncCooldownToOverlay: !settings.syncCooldownToOverlay,
                })
              }
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                settings.syncCooldownToOverlay
                  ? 'bg-blue-600/20 border-blue-500/50 text-blue-200'
                  : 'bg-[#151722] border-white/10 text-slate-400'
              }`}
            >
              {settings.syncCooldownToOverlay
                ? `Overlay-Synced (${settings.overlayDurationSec}s hold)`
                : 'Overlay Sync Off'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs text-slate-400" htmlFor="max-per-min-input">
                Max AI Replies / Minute
              </label>
              <input
                id="max-per-min-input"
                type="number"
                min={1}
                max={20}
                value={maxPerMinDraft}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setMaxPerMinDraft(val);
                  debouncedSave('maxRepliesPerMinute', { maxRepliesPerMinute: val });
                }}
                className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-400" htmlFor="max-per-hour-input">
                Max AI Replies / Hour
              </label>
              <input
                id="max-per-hour-input"
                type="number"
                min={5}
                max={500}
                value={maxPerHourDraft}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setMaxPerHourDraft(val);
                  debouncedSave('maxRepliesPerHour', { maxRepliesPerHour: val });
                }}
                className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-400" htmlFor="min-viewer-msgs-input">
                Min Chat Msgs Before Auto-Reply
              </label>
              <input
                id="min-viewer-msgs-input"
                type="number"
                min={0}
                max={30}
                value={minViewerMsgsDraft}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setMinViewerMsgsDraft(val);
                  debouncedSave('minViewerMessagesBetweenSpontaneous', {
                    minViewerMessagesBetweenSpontaneous: val,
                  });
                }}
                className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
              />
            </div>
          </div>

          <div className="rounded-xl bg-[#151722] border border-white/8 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="text-slate-200 font-medium">
                Effective Reply Spacing:{' '}
                <span className="font-mono-tabular text-blue-300">{effectiveCooldownSec}s</span>
                <span className="text-slate-500 mx-2">·</span>
                Budget Used:{' '}
                <span className="font-mono-tabular text-violet-300">
                  {pacing?.repliesLastMinute ?? 0}/
                  {pacing?.maxRepliesPerMinute ?? settings.maxRepliesPerMinute} min
                </span>
                <span className="text-slate-500 mx-1.5">·</span>
                <span className="font-mono-tabular text-slate-300">
                  {pacing?.repliesLastHour ?? 0}/
                  {pacing?.maxRepliesPerHour ?? settings.maxRepliesPerHour} hr
                </span>
              </p>
              <p className="text-[11px] text-slate-400">{pacing?.modelNote || modelProfile.note}</p>
            </div>
            {pacing && pacing.quotaBackoffRemainingSec > 0 && (
              <span className="font-mono-tabular text-amber-300 font-medium">
                Quota Backoff: {pacing.quotaBackoffRemainingSec}s
              </span>
            )}
          </div>
        </div>

        {/* Twitch Clip Controls */}
        <div className="pt-4 border-t border-white/8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <Scissors className="w-4 h-4 text-emerald-400" />
              <span>Twitch Clipping ({prefix}clip &amp; &ldquo;clip that&rdquo;)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Create Twitch clips on command from Voice Cmds, Studio toolbar, or chat.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                void onUpdateSettings({ clipCommandEnabled: !settings.clipCommandEnabled })
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                settings.clipCommandEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  : 'bg-[#151722] border-white/10 text-slate-400'
              }`}
            >
              {settings.clipCommandEnabled ? 'Clipping Enabled' : 'Clipping Off'}
            </button>
            <button
              type="button"
              onClick={() =>
                void onUpdateSettings({ clipBroadcasterOnly: !settings.clipBroadcasterOnly })
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                settings.clipBroadcasterOnly
                  ? 'bg-violet-600/20 border-violet-500/40 text-violet-200'
                  : 'bg-[#151722] border-white/10 text-slate-300'
              }`}
            >
              {settings.clipBroadcasterOnly ? 'Host & Mods Only' : 'Anyone in Chat'}
            </button>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <span>Cooldown</span>
              <input
                type="number"
                min={5}
                max={300}
                value={clipCdDraft}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setClipCdDraft(val);
                  debouncedSave('clipCooldownSec', { clipCooldownSec: val });
                }}
                aria-label="Clip cooldown seconds"
                className="w-16 bg-[#151722] border border-white/10 rounded-lg px-2 py-1.5 text-xs font-mono-tabular text-white"
              />
              <span>s</span>
            </label>
          </div>
        </div>
      </section>
      )}

      {/* Custom Chat Commands */}
      {subTab === 'commands' && (
      <>
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
            <Terminal className="w-4 h-4 text-violet-400" />
            <span>Custom Chat Commands</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Supports <span className="font-mono-tabular text-slate-300">{'{user}'}</span>,{' '}
            <span className="font-mono-tabular text-slate-300">{'{channel}'}</span>,{' '}
            <span className="font-mono-tabular text-slate-300">{'{args}'}</span>, and{' '}
            <span className="font-mono-tabular text-slate-300">{'{prefix}'}</span>. Editable in chat via{' '}
            <span className="font-mono-tabular text-slate-300">{prefix}addcmd</span> /{' '}
            <span className="font-mono-tabular text-slate-300">{prefix}delcmd</span>.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/8 text-xs text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Trigger</th>
                <th className="py-2.5 pr-4 font-medium">Response</th>
                <th className="py-2.5 pr-4 font-medium text-right">Cooldown</th>
                <th className="py-2.5 pr-4 font-medium text-right">Uses</th>
                <th className="py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-sm">
              {commands.map((cmd) => {
                const isEditing = editingCmdName === cmd.name;
                return (
                  <tr
                    key={cmd.name}
                    className={`hover:bg-white/[0.02] ${cmd.enabled ? '' : 'opacity-60'}`}
                  >
                    <td className="py-3 pr-4 font-mono-tabular text-violet-300 whitespace-nowrap">
                      {prefix}
                      {cmd.name}
                    </td>
                    <td className="py-3 pr-4 text-slate-200">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editCmdResponse}
                          onChange={(e) => setEditCmdResponse(e.target.value)}
                          className="w-full bg-[#151722] border border-white/15 rounded-lg px-2.5 py-1 text-xs text-white"
                        />
                      ) : (
                        cmd.response
                      )}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono-tabular text-slate-400">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          max={300}
                          value={editCmdCooldown}
                          onChange={(e) => setEditCmdCooldown(Number(e.target.value))}
                          className="w-16 bg-[#151722] border border-white/15 rounded px-2 py-1 text-right text-xs text-white"
                        />
                      ) : (
                        `${cmd.cooldownSec}s`
                      )}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono-tabular text-slate-300">
                      {cmd.usageCount}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void saveEditCommand(cmd)}
                            className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-xs inline-flex items-center gap-1"
                          >
                            <Save className="w-3 h-3" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCmdName(null)}
                            className="p-1 rounded bg-white/5 hover:bg-white/10 text-slate-300"
                            aria-label="Cancel edit"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              void onSaveCommand({
                                name: cmd.name,
                                response: cmd.response,
                                cooldownSec: cmd.cooldownSec,
                                enabled: !cmd.enabled,
                              })
                            }
                            className={`px-2 py-1 rounded text-[11px] font-medium border ${
                              cmd.enabled
                                ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                                : 'bg-white/5 border-white/10 text-slate-400'
                            }`}
                          >
                            {cmd.enabled ? 'On' : 'Off'}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditCommand(cmd)}
                            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/5"
                            title={`Edit ${prefix}${cmd.name}`}
                            aria-label={`Edit ${cmd.name}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteCommand(cmd.name)}
                            className="p-1.5 text-slate-500 hover:text-rose-300 rounded-lg hover:bg-white/5"
                            title={`Delete ${prefix}${cmd.name}`}
                            aria-label={`Delete ${cmd.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddCommand} className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2">
          <input
            type="text"
            value={cmdName}
            onChange={(e) => setCmdName(e.target.value)}
            placeholder="Command (e.g. discord)"
            className="md:col-span-3 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
          />
          <input
            type="text"
            value={cmdResponse}
            onChange={(e) => setCmdResponse(e.target.value)}
            placeholder="Response text (use {user} for chatter name)"
            className="md:col-span-6 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
          />
          <input
            type="number"
            min={0}
            max={300}
            value={cmdCooldown}
            onChange={(e) => setCmdCooldown(Number(e.target.value))}
            aria-label="Command cooldown seconds"
            className="md:col-span-1 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono-tabular text-white"
          />
          <button
            type="submit"
            className="md:col-span-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save Command</span>
          </button>
        </form>
      </section>

      {/* Scheduled Chat Timers */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-400" />
            <span>Scheduled Chat Timers</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Automatically post recurring stream links, Discord invites, or hydration reminders when chat is active.
          </p>
        </div>

        {timers.length > 0 && (
          <div className="space-y-2.5">
            {timers.map((t) => {
              const isEditing = editingTimerId === t.id;
              return (
                <div
                  key={t.id}
                  className={`p-3.5 rounded-xl border ${
                    t.enabled
                      ? 'bg-[#151722] border-white/8'
                      : 'bg-[#12131C] border-white/5 opacity-65'
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={editTimerName}
                          onChange={(e) => setEditTimerName(e.target.value)}
                          className="md:col-span-3 bg-[#0E0F17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={editTimerMessage}
                          onChange={(e) => setEditTimerMessage(e.target.value)}
                          className="md:col-span-5 bg-[#0E0F17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          type="number"
                          min={1}
                          max={240}
                          value={editTimerInterval}
                          onChange={(e) => setEditTimerInterval(Number(e.target.value))}
                          aria-label="Interval minutes"
                          className="md:col-span-2 bg-[#0E0F17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-white"
                        />
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={editTimerMinLines}
                          onChange={(e) => setEditTimerMinLines(Number(e.target.value))}
                          aria-label="Minimum chat lines"
                          className="md:col-span-2 bg-[#0E0F17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-white"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingTimerId(null)}
                          className="px-2.5 py-1 rounded bg-white/5 text-xs text-slate-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void saveEditTimer(t.id)}
                          className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-1"
                        >
                          <Save className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-white">{t.name}</span>
                          <span aria-hidden="true" className="text-slate-600">
                            ·
                          </span>
                          <span className="font-mono-tabular text-blue-300">
                            Every {t.intervalMin}m
                          </span>
                          <span aria-hidden="true" className="text-slate-600">
                            ·
                          </span>
                          <span className="font-mono-tabular text-slate-400">
                            Min {t.minChatLines} chat lines
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 mt-1 break-words">{t.message}</p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void onUpdateTimer(t.id, { enabled: !t.enabled })}
                          className={`px-2 py-1 rounded text-[11px] font-medium border ${
                            t.enabled
                              ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                              : 'bg-white/5 border-white/10 text-slate-400'
                          }`}
                        >
                          {t.enabled ? 'On' : 'Off'}
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditTimer(t)}
                          className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/5"
                          aria-label={`Edit timer ${t.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteTimer(t.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-300 rounded-lg hover:bg-white/5"
                          aria-label={`Delete timer ${t.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <form onSubmit={handleAddTimer} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-1">
          <label className="md:col-span-2 block space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Timer Name</span>
            <input
              type="text"
              value={timerName}
              onChange={(e) => setTimerName(e.target.value)}
              placeholder="e.g. Discord"
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
            />
          </label>
          <label className="md:col-span-4 block space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Message</span>
            <input
              type="text"
              value={timerMessage}
              onChange={(e) => setTimerMessage(e.target.value)}
              placeholder="Scheduled message to post in chat..."
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
            />
          </label>
          <label className="md:col-span-2 block space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Every (min)</span>
            <input
              type="number"
              min={1}
              max={240}
              value={timerInterval}
              onChange={(e) => setTimerInterval(Number(e.target.value))}
              aria-label="Interval in minutes"
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono-tabular text-white"
            />
          </label>
          <label className="md:col-span-2 block space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Min Chat Lines</span>
            <input
              type="number"
              min={0}
              max={500}
              value={timerMinLines}
              onChange={(e) => setTimerMinLines(Number(e.target.value))}
              aria-label="Minimum chat lines"
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono-tabular text-white"
            />
          </label>
          <button
            type="submit"
            className="md:col-span-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Timer</span>
          </button>
        </form>
      </section>

      {/* Soundboard & Reaction SFX Manager */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
            <Music2 className="w-4 h-4 text-amber-400" />
            <span>Soundboard &amp; Reaction SFX</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Trigger built-in Web Audio broadcast stingers or upload custom MP3/WAV/OGG/WebM clips (up to 1.2 MB) for OBS scenes, EventSub alerts, and Stream Deck hotkeys.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {BUILT_IN_SFX.map((sfx) => (
            <button
              key={sfx.id}
              type="button"
              onClick={() => void onPlaySfx(sfx.id)}
              title={sfx.description}
              className="p-3 rounded-xl bg-[#151722] hover:bg-amber-500/15 border border-white/8 hover:border-amber-500/40 text-left transition-colors space-y-1"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-white">
                <span className="truncate">{sfx.label}</span>
                <Play className="w-3 h-3 text-amber-400 shrink-0" />
              </div>
              <p className="text-[10px] text-slate-400 truncate">{sfx.description}</p>
            </button>
          ))}
        </div>

        {customSfx.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {customSfx.map((sfx) => (
              <div
                key={sfx.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#151722] border border-violet-500/25"
              >
                <button
                  type="button"
                  onClick={() => void onPlaySfx(sfx.id)}
                  className="flex items-center gap-2 text-xs font-medium text-violet-200 hover:text-white min-w-0 truncate"
                >
                  <Play className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  <span className="truncate">{sfx.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteSfx(sfx.id)}
                  aria-label={`Delete SFX ${sfx.name}`}
                  className="p-1 text-slate-500 hover:text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <input
            type="text"
            value={sfxName}
            onChange={(e) => setSfxName(e.target.value)}
            placeholder="Custom clip name (e.g. Bruh Moment)"
            className="w-60 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
          />
          <label className="px-3.5 py-2 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-xs font-semibold text-amber-200 cursor-pointer inline-flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Audio Clip</span>
            <input
              type="file"
              accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/webm"
              className="hidden"
              onChange={(e) => {
                setSfxError(null);
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.size > 1_200_000) {
                  setSfxError('Custom sound effects must be under 1.2 MB.');
                  return;
                }
                const label = sfxName.trim() || file.name.replace(/\.[^.]+$/, '').slice(0, 32);
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    void onUploadSfx(label, reader.result);
                    setSfxName('');
                  }
                };
                reader.readAsDataURL(file);
              }}
            />
          </label>
          {sfxError && <span className="text-xs text-rose-300">{sfxError}</span>}
        </div>
      </section>
      </>
      )}

      {/* AutoMod & 1-Click Anti-Raid Shield Mode */}
      {subTab === 'safety' && (
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              <span>AutoMod Filters &amp; Anti-Raid Shield Mode</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Automatically protect chat from spam links, excessive caps, and raids (zero AI quota). Mods can grant temporary link access with <code className="font-mono-tabular text-slate-200">{prefix}permit @user</code> or toggle <code className="font-mono-tabular text-slate-200">{prefix}shield</code>.
            </p>
          </div>
          <button
            type="button"
            disabled={busyShield}
            onClick={async () => {
              setBusyShield(true);
              try {
                await onToggleShieldMode(!settings.shieldModeActive);
              } finally {
                setBusyShield(false);
              }
            }}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-2 transition-colors ${
              settings.shieldModeActive
                ? 'bg-rose-600 hover:bg-rose-500 border-rose-500 text-white'
                : 'bg-[#151722] hover:bg-rose-500/15 border-white/10 hover:border-rose-500/40 text-slate-200'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>
              {settings.shieldModeActive ? 'Disable Anti-Raid Shield' : 'Activate Anti-Raid Shield'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            {
              key: 'automodBlockLinks' as const,
              label: 'Block Unpermitted Links',
              desc: `Flags URLs from non-VIP/mods unless granted ${prefix}permit @user (60s).`,
              enabled: settings.automodBlockLinks === true,
            },
            {
              key: 'automodBlockCaps' as const,
              label: 'Block Excessive ALL-CAPS',
              desc: 'Catches long shout-spam messages (>80% uppercase).',
              enabled: settings.automodBlockCaps === true,
            },
            {
              key: 'automodBlockSpam' as const,
              label: 'Block Symbol / Repeat Spam',
              desc: 'Filters repeated character walls and excessive symbol floods.',
              enabled: settings.automodBlockSpam === true,
            },
          ].map((rule) => (
            <button
              key={rule.key}
              type="button"
              onClick={() => void onUpdateSettings({ [rule.key]: !rule.enabled })}
              className={`p-3.5 rounded-xl border text-left transition-colors space-y-1 ${
                rule.enabled
                  ? 'bg-rose-500/12 border-rose-500/40 text-white'
                  : 'bg-[#151722] border-white/8 text-slate-300 hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>{rule.label}</span>
                <span className={rule.enabled ? 'text-rose-300' : 'text-slate-500'}>
                  {rule.enabled ? 'ON' : 'OFF'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">{rule.desc}</p>
            </button>
          ))}
        </div>
      </section>
      )}

      {/* Community Greetings, Raid Shoutouts & Multistream Relay */}
      {subTab === 'community' && (
      <>
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
            <Radio className="w-4 h-4 text-emerald-400" />
            <span>Greetings, Raid Shoutouts &amp; Multistream Relay</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Welcome new chatters &amp; VIPs once per stream, auto-shoutout raiders with an OBS card, and bridge Twitch &amp; YouTube chat in real time.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {[
            {
              key: 'greetFirstTimeChatters' as const,
              label: 'First-Time Chatter Welcome',
              enabled: settings.greetFirstTimeChatters !== false,
            },
            {
              key: 'greetReturningVips' as const,
              label: 'Returning VIP / Sub Greeting',
              enabled: settings.greetReturningVips !== false,
            },
            {
              key: 'autoShoutoutOnRaid' as const,
              label: 'Auto-Shoutout on Raids',
              enabled: settings.autoShoutoutOnRaid !== false,
            },
            {
              key: 'multistreamRelayEnabled' as const,
              label: 'Twitch ↔ YouTube Relay',
              enabled: settings.multistreamRelayEnabled === true,
            },
            {
              key: 'multistreamBroadcastReplies' as const,
              label: 'Broadcast Bot to All Chats',
              enabled: settings.multistreamBroadcastReplies !== false,
            },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => void onUpdateSettings({ [item.key]: !item.enabled })}
              className={`p-3 rounded-xl border text-left transition-colors ${
                item.enabled
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-white'
                  : 'bg-[#151722] border-white/8 text-slate-400 hover:border-white/20'
              }`}
            >
              <p className="text-xs font-semibold leading-snug">{item.label}</p>
              <p className={`text-[10px] font-semibold mt-1 ${item.enabled ? 'text-emerald-300' : 'text-slate-500'}`}>
                {item.enabled ? 'Enabled' : 'Disabled'}
              </p>
            </button>
          ))}
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!shoutoutTarget.trim()) return;
            const msg = await onTriggerShoutout(shoutoutTarget.trim());
            setShoutoutNotice(msg || `Shoutout sent for ${shoutoutTarget.trim()}!`);
            setShoutoutTarget('');
          }}
          className="flex flex-wrap items-center gap-2.5 pt-1"
        >
          <input
            type="text"
            value={shoutoutTarget}
            onChange={(e) => setShoutoutTarget(e.target.value)}
            placeholder="Quick Shoutout username (e.g. @Shroud)"
            className="flex-1 min-w-[220px] bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
          />
          <button
            type="submit"
            disabled={!shoutoutTarget.trim()}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>Fire Shoutout ({prefix}so)</span>
          </button>
          {shoutoutNotice && <span className="text-xs text-emerald-300">{shoutoutNotice}</span>}
        </form>
      </section>

      {/* Discord Webhook Integration */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-indigo-400" />
              <span>Discord Webhook Announcements</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Automatically post Go-Live announcements, newly clipped highlights, and Post-Stream Recaps directly to your Discord server. Stored locally in SQLite.
            </p>
          </div>
          <span
            className={`text-xs font-semibold ${
              discordStatus.configured ? 'text-emerald-300' : 'text-slate-400'
            }`}
          >
            {discordStatus.configured ? 'Webhook Configured' : 'Not Configured'}
          </span>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onSaveDiscordWebhook(discordUrlDraft.trim());
            setDiscordUrlDraft('');
            setDiscordNotice('Discord webhook saved locally.');
          }}
          className="flex flex-wrap items-center gap-2.5"
        >
          <input
            type="password"
            value={discordUrlDraft}
            onChange={(e) => setDiscordUrlDraft(e.target.value)}
            placeholder={
              discordStatus.configured
                ? 'Paste a new Discord Webhook URL to replace (or leave blank & clear)'
                : 'https://discord.com/api/webhooks/...'
            }
            className="flex-1 min-w-[260px] bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            disabled={!discordUrlDraft.trim()}
            className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Webhook</span>
          </button>
          {discordStatus.configured && (
            <>
              <button
                type="button"
                onClick={async () => {
                  const res = await onTestDiscordWebhook();
                  setDiscordNotice(res || 'Test message sent to Discord!');
                }}
                className="px-3.5 py-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-xs font-semibold text-indigo-200 inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Test Ping</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSaveDiscordWebhook('');
                  setDiscordNotice('Discord webhook cleared.');
                }}
                className="px-3 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs text-rose-300"
              >
                Clear
              </button>
            </>
          )}
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {[
            { key: 'discordNotifyGoLive' as const, label: 'Announce Go-Live', enabled: settings.discordNotifyGoLive !== false },
            { key: 'discordNotifyClips' as const, label: 'Post New Clips', enabled: settings.discordNotifyClips !== false },
            { key: 'discordNotifyRecap' as const, label: 'Post Stream Recap', enabled: settings.discordNotifyRecap !== false },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => void onUpdateSettings({ [item.key]: !item.enabled })}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
                item.enabled
                  ? 'bg-indigo-500/12 border-indigo-500/35 text-white'
                  : 'bg-[#151722] border-white/8 text-slate-400'
              }`}
            >
              <span>{item.label}</span>
              <span className={item.enabled ? 'text-indigo-300 font-semibold' : 'text-slate-500'}>
                {item.enabled ? 'ON' : 'OFF'}
              </span>
            </button>
          ))}
        </div>
        {discordNotice && <p className="text-xs text-indigo-300">{discordNotice}</p>}
      </section>

      {/* AI Usage Telemetry */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-400" />
              <span>AI Provider Usage Telemetry</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Request latency and token metrics across Gemini, Ollama, and OpenAI stored in SQLite.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono-tabular text-slate-300">
            <span>Requests: {usage.totalRequests}</span>
            <span>Tokens: {usage.totalTokens}</span>
            <span>Avg Latency: {usage.avgLatencyMs}ms</span>
          </div>
        </div>

        {usageLogs.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center border border-dashed border-white/10 rounded-xl">
            No AI provider requests logged yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-xs text-slate-400">
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Model</th>
                  <th className="py-2 pr-4 font-medium text-right">Prompt</th>
                  <th className="py-2 pr-4 font-medium text-right">Output</th>
                  <th className="py-2 pr-4 font-medium text-right">Total</th>
                  <th className="py-2 pr-4 font-medium text-right">Latency</th>
                  <th className="py-2 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-xs font-mono-tabular">
                {usageLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pr-4 text-slate-400">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-200">{log.model}</td>
                    <td className="py-2.5 pr-4 text-right text-slate-300">{log.promptTokens}</td>
                    <td className="py-2.5 pr-4 text-right text-slate-300">{log.completionTokens}</td>
                    <td className="py-2.5 pr-4 text-right text-violet-300">{log.totalTokens}</td>
                    <td className="py-2.5 pr-4 text-right text-slate-300">{log.latencyMs}ms</td>
                    <td className="py-2.5 text-right">
                      <span className={log.success ? 'text-emerald-400' : 'text-rose-400'}>
                        {log.success ? 'OK' : log.errorMessage || 'Error'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </>
      )}
    </div>
  );
}
