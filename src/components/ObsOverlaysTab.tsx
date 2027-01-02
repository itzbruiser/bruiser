import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Grid,
  KeyRound,
  Layers,
  LayoutGrid,
  Link2,
  MonitorPlay,
  Move,
  Music,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Skull,
  Sparkles,
  Target,
  Trash2,
  Upload,
  Video,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  BASE_OVERLAY_HEIGHT,
  BASE_OVERLAY_WIDTH,
  DEFAULT_OVERLAY_LAYOUTS,
  OVERLAY_RESOLUTIONS,
  computeStageTransform,
  percentToPixelCoords,
  type OverlayResolutionId,
} from '../../server/utils/logic.ts';
import type {
  AutomationActionType,
  AutomationRule,
  AutomationTriggerType,
  AvatarExpression,
  BruiserSettings,
  CustomSoundEffect,
  ObsBridgeStatus,
  ObsBridgeType,
  ObsSceneRule,
  OverlayAccentColor,
  OverlayFontSize,
  OverlayLayout,
  OverlayWidgetPosition,
  StreamGoal,
  StreamGoalType,
} from '../types/bruiser.ts';
import { BUILT_IN_SFX } from '../utils/sfx.ts';
import { AvatarStage } from './AvatarStage.tsx';
import { SectionSubNav } from './SectionSubNav.tsx';

type WidgetKey =
  | 'avatar'
  | 'subtitles'
  | 'events'
  | 'poll'
  | 'counters'
  | 'goals'
  | 'nowPlaying';

interface ObsOverlaysTabProps {
  settings: BruiserSettings;
  expression: AvatarExpression;
  layouts: OverlayLayout[];
  activeLayout: OverlayLayout;
  obsStatus: ObsBridgeStatus;
  obsRules: ObsSceneRule[];
  goals: StreamGoal[];
  automations: AutomationRule[];
  customSfx: CustomSoundEffect[];
  webhookToken: string;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onSaveLayout: (layout: OverlayLayout) => Promise<void>;
  onCreateLayout: (layout: Omit<OverlayLayout, 'id' | 'updatedAt'>) => Promise<void>;
  onActivateLayout: (id: string) => Promise<void>;
  onDeleteLayout: (id: string) => Promise<void>;
  onConnectObs: (params: {
    type: ObsBridgeType;
    host: string;
    port: number;
    password?: string;
    autoConnect: boolean;
  }) => Promise<void>;
  onDisconnectObs: () => Promise<void>;
  onSwitchObsScene: (sceneName: string) => Promise<void>;
  onToggleObsRecord: () => Promise<void>;
  onSaveObsReplay: () => Promise<void>;
  onSaveObsRule: (rule: Omit<ObsSceneRule, 'id'> & { id?: number }) => Promise<void>;
  onDeleteObsRule: (id: number) => Promise<void>;
  onSaveGoal: (goal: {
    id?: number;
    title: string;
    goalType: StreamGoalType;
    currentValue: number;
    targetValue: number;
    enabled?: boolean;
  }) => Promise<void>;
  onDeleteGoal: (id: number) => Promise<void>;
  onSaveAutomation: (rule: Omit<AutomationRule, 'id' | 'lastFiredAt'> & { id?: number }) => Promise<void>;
  onDeleteAutomation: (id: number) => Promise<void>;
  onTestAutomation: (id: number) => Promise<void>;
  onRotateWebhookToken: () => Promise<void>;
  onTestOverlay: () => Promise<void>;
  onImportBundle: (bundle: unknown) => Promise<{
    commandsImported: number;
    rewardsImported: number;
    timersImported: number;
  }>;
}

const ACCENT_STYLES: Record<
  OverlayAccentColor,
  { label: string; dot: string; border: string; text: string }
> = {
  violet: { label: 'Violet', dot: 'bg-violet-500', border: 'border-violet-500/50', text: 'text-violet-300' },
  blue: { label: 'Blue', dot: 'bg-blue-500', border: 'border-blue-500/50', text: 'text-blue-300' },
  emerald: { label: 'Emerald', dot: 'bg-emerald-500', border: 'border-emerald-500/50', text: 'text-emerald-300' },
  rose: { label: 'Rose', dot: 'bg-rose-500', border: 'border-rose-500/50', text: 'text-rose-300' },
  amber: { label: 'Amber', dot: 'bg-amber-500', border: 'border-amber-500/50', text: 'text-amber-300' },
};

const WIDGET_LABELS: Record<WidgetKey, string> = {
  avatar: 'Avatar',
  subtitles: 'Subtitles',
  events: 'Alerts',
  poll: 'Poll / Bets',
  counters: 'Counters',
  goals: 'Goals',
  nowPlaying: 'Now Playing',
};

const TRIGGER_LABELS: Record<AutomationTriggerType, string> = {
  chat_keyword: 'Chat Keyword / Phrase',
  twitch_follow: 'Twitch New Follow',
  twitch_sub: 'Twitch New Sub',
  twitch_raid: 'Twitch Incoming Raid',
  twitch_cheer: 'Twitch Bits / Cheer',
  obs_scene: 'OBS Scene Changed',
  voice_phrase: 'Streamer Voice Phrase',
};

const ACTION_LABELS: Record<AutomationActionType, string> = {
  play_sfx: 'Play Sound Effect',
  obs_scene: 'Switch OBS Scene',
  obs_source_toggle: 'Pop-up OBS Source (5s)',
  switch_layout: 'Switch Overlay Layout',
  chat_message: 'Send Chat Message',
  counter_increment: 'Increment Counter (+1)',
  create_clip: 'Create Twitch Clip',
};

function ensureFullLayout(layout: OverlayLayout): OverlayLayout {
  const def = DEFAULT_OVERLAY_LAYOUTS[0];
  return {
    ...layout,
    counters: layout.counters ?? def.counters,
    goals: layout.goals ?? def.goals,
    nowPlaying: layout.nowPlaying ?? def.nowPlaying,
  };
}

export function ObsOverlaysTab({
  settings,
  expression,
  layouts,
  activeLayout,
  obsStatus,
  obsRules,
  goals,
  automations,
  customSfx,
  webhookToken,
  onSaveLayout,
  onCreateLayout,
  onActivateLayout,
  onDeleteLayout,
  onConnectObs,
  onDisconnectObs,
  onSwitchObsScene,
  onToggleObsRecord,
  onSaveObsReplay,
  onSaveObsRule,
  onDeleteObsRule,
  onSaveGoal,
  onDeleteGoal,
  onSaveAutomation,
  onDeleteAutomation,
  onTestAutomation,
  onRotateWebhookToken,
  onTestOverlay,
  onImportBundle,
}: ObsOverlaysTabProps) {
  const [subTab, setSubTab] = useState<'stage' | 'bridge' | 'automations'>('stage');
  const [draft, setDraft] = useState<OverlayLayout>(() => ensureFullLayout(activeLayout));
  const [selectedWidget, setSelectedWidget] = useState<WidgetKey>('avatar');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [targetRes, setTargetRes] = useState<OverlayResolutionId>(() => {
    if (typeof window === 'undefined') return '1080p';
    const saved = window.localStorage.getItem('bruiser_overlay_target_res');
    return saved === '1440p' ? '1440p' : '1080p';
  });
  const [stageViewport, setStageViewport] = useState<{ w: number; h: number }>({
    w: 960,
    h: 540,
  });
  const [dirty, setDirty] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const [newLayoutName, setNewLayoutName] = useState('');
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [layoutNotice, setLayoutNotice] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // OBS / Streamlabs Bridge Form
  const [bridgeType, setBridgeType] = useState<ObsBridgeType>(settings.obsBridgeType || 'obs');
  const [bridgeHost, setBridgeHost] = useState(settings.obsHost || '127.0.0.1');
  const [bridgePort, setBridgePort] = useState(settings.obsPort || 4455);
  const [bridgePassword, setBridgePassword] = useState('');
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [obsActionNotice, setObsActionNotice] = useState<string | null>(null);
  const [addingOverlayToObs, setAddingOverlayToObs] = useState(false);

  // OBS Source Visibility & Filters
  const [sceneItems, setSceneItems] = useState<
    Array<{ sceneItemId: number; sourceName: string; enabled: boolean }>
  >([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [filterSourceName, setFilterSourceName] = useState('');
  const [filterName, setFilterName] = useState('');

  // New Scene Automation Rule Form
  const [ruleScene, setRuleScene] = useState('');
  const [ruleLayoutId, setRuleLayoutId] = useState(activeLayout.id);
  const [ruleMuteAi, setRuleMuteAi] = useState(false);
  const [ruleSfxId, setRuleSfxId] = useState('');
  const [ruleAnnouncement, setRuleAnnouncement] = useState('');

  // Stream Goals Form
  const [goalTitle, setGoalTitle] = useState('');
  const [goalType, setGoalType] = useState<StreamGoalType>('followers');
  const [goalCurrent, setGoalCurrent] = useState(0);
  const [goalTarget, setGoalTarget] = useState(100);

  // Visual Automation Builder Form
  const [autoName, setAutoName] = useState('');
  const [autoTrigger, setAutoTrigger] = useState<AutomationTriggerType>('chat_keyword');
  const [autoTriggerVal, setAutoTriggerVal] = useState('');
  const [autoAction, setAutoAction] = useState<AutomationActionType>('play_sfx');
  const [autoActionTarget, setAutoActionTarget] = useState('airhorn');
  const [autoCooldown, setAutoCooldown] = useState(10);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    widget: WidgetKey;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    setDraft(ensureFullLayout(activeLayout));
    setDirty(false);
  }, [activeLayout]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('bruiser_overlay_target_res', targetRes);
    }
  }, [targetRes]);

  useEffect(() => {
    if (subTab !== 'stage') return;
    const el = canvasRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageViewport({ w: rect.width, h: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [subTab]);

  useEffect(() => {
    setBridgeType(settings.obsBridgeType || 'obs');
    setBridgeHost(settings.obsHost || '127.0.0.1');
    setBridgePort(settings.obsPort || (settings.obsBridgeType === 'streamlabs' ? 59650 : 4455));
  }, [settings.obsBridgeType, settings.obsHost, settings.obsPort]);

  const loadObsSceneItems = useCallback(async () => {
    if (!obsStatus.connected || obsStatus.type !== 'obs') {
      setSceneItems([]);
      return;
    }
    setLoadingItems(true);
    try {
      const res = await fetch('/api/obs/scene-items');
      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{ sceneItemId: number; sourceName: string; enabled: boolean }>;
        };
        setSceneItems(data.items || []);
      }
    } finally {
      setLoadingItems(false);
    }
  }, [obsStatus.connected, obsStatus.type]);

  useEffect(() => {
    void loadObsSceneItems();
  }, [loadObsSceneItems, obsStatus.currentScene]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const accent = ACCENT_STYLES[draft.accentColor || 'violet'] ?? ACCENT_STYLES.violet;
  const activeWidgetPos = draft[selectedWidget];
  const botDisplayName = settings.botName || 'Bruiser';

  const resMeta = OVERLAY_RESOLUTIONS[targetRes];
  const stageTransform = computeStageTransform({
    viewportWidth: stageViewport.w,
    viewportHeight: stageViewport.h,
    baseWidth: BASE_OVERLAY_WIDTH,
    baseHeight: BASE_OVERLAY_HEIGHT,
  });
  const activeWidgetPx = percentToPixelCoords(activeWidgetPos, targetRes);
  const editorFontSize = draft.fontSize || settings.overlayFontSize || 'md';
  const editorLatestTextSize =
    editorFontSize === 'lg' ? 'text-xl' : editorFontSize === 'sm' ? 'text-base' : 'text-lg';
  const editorThemeBorder = accent.border;

  const overlaySources = [
    {
      id: 'all',
      title: 'Full Co-Host Stage (Follows Active Layout)',
      description: `All enabled widgets in one ${resMeta.width}×${resMeta.height} source: ${botDisplayName} avatar, subtitles, alerts, polls, counters, goals & song bar.`,
      query: '?overlay=all',
    },
    {
      id: 'dock',
      title: 'OBS / Streamlabs Custom Browser Dock',
      description: 'Vertical streamer control panel: Chat, Scene Switcher, Clip, Replay, Vision & SFX.',
      query: '?dock=chat',
    },
    {
      id: 'avatar',
      title: `Animated ${botDisplayName} Avatar Only`,
      description: `Transparent widget showing ${botDisplayName} reacting and moving its mouth when speaking.`,
      query: '?overlay=avatar',
    },
    {
      id: 'subtitles',
      title: 'Live AI Subtitles Only',
      description: `Broadcast captions synchronized with ${botDisplayName} voice responses.`,
      query: '?overlay=subtitles',
    },
    {
      id: 'events',
      title: 'Alerts & Shoutout Cards Only',
      description: 'Notifications for EventSub alerts, Trivia winners, Redemptions, and !so Shoutouts.',
      query: '?overlay=events',
    },
    {
      id: 'poll',
      title: 'Polls & Predictions Only',
      description: 'Real-time voting and point-betting bars controlled by !poll and !predict.',
      query: '?overlay=poll',
    },
    {
      id: 'counters',
      title: 'Live Counters Only',
      description: 'Real-time Death, Win, and custom stream counters updated by voice or chat.',
      query: '?overlay=counters',
    },
    {
      id: 'goals',
      title: 'Stream Goal Bars Only',
      description: 'Follower, Subscriber, Bits, and custom milestone progress bars.',
      query: '?overlay=goals',
    },
    {
      id: 'nowplaying',
      title: 'Now Playing Song Bar Only',
      description: 'Displays the active viewer song request and upcoming queue count.',
      query: '?overlay=nowplaying',
    },
  ];

  const updateWidget = (widget: WidgetKey, patch: Partial<OverlayWidgetPosition>) => {
    setDraft((prev) => ({
      ...prev,
      [widget]: { ...prev[widget], ...patch },
    }));
    setDirty(true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, widget: WidgetKey) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedWidget(widget);
    dragRef.current = {
      widget,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: draft[widget].x,
      origY: draft[widget].y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
    let nextX = Math.max(0, Math.min(92, drag.origX + dxPct));
    let nextY = Math.max(0, Math.min(90, drag.origY + dyPct));
    if (snapToGrid) {
      nextX = Math.round(nextX / 2) * 2;
      nextY = Math.round(nextY / 2) * 2;
    } else {
      nextX = Math.round(nextX * 10) / 10;
      nextY = Math.round(nextY * 10) / 10;
    }
    updateWidget(drag.widget, { x: nextX, y: nextY });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleSaveCurrentLayout = async () => {
    setSavingLayout(true);
    setLayoutNotice(null);
    try {
      await onSaveLayout(draft);
      setDirty(false);
      setLayoutNotice(`Saved layout "${draft.name}" and synced to OBS overlays.`);
    } finally {
      setSavingLayout(false);
    }
  };

  const handleSaveAsNewLayout = async () => {
    const name = newLayoutName.trim();
    if (!name) return;
    setSavingLayout(true);
    setLayoutNotice(null);
    try {
      await onCreateLayout({
        name,
        avatar: draft.avatar,
        subtitles: draft.subtitles,
        events: draft.events,
        poll: draft.poll,
        counters: draft.counters,
        goals: draft.goals,
        nowPlaying: draft.nowPlaying,
        accentColor: draft.accentColor,
        fontSize: draft.fontSize,
        durationSec: draft.durationSec,
      });
      setNewLayoutName('');
      setShowSaveAs(false);
      setDirty(false);
      setLayoutNotice(`Created and activated layout "${name}".`);
    } finally {
      setSavingLayout(false);
    }
  };

  const copyText = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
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

  const handleBridgeConnect = async () => {
    setBridgeBusy(true);
    setBridgeError(null);
    try {
      await onConnectObs({
        type: bridgeType,
        host: bridgeHost,
        port: bridgePort,
        password: bridgePassword || undefined,
        autoConnect: true,
      });
      setBridgePassword('');
    } catch (err) {
      setBridgeError(err instanceof Error ? err.message : 'Unable to connect to OBS/Streamlabs.');
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleAddOverlaySourceToObs = async () => {
    setAddingOverlayToObs(true);
    setObsActionNotice(null);
    try {
      const res = await fetch('/api/obs/add-overlay-source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceName: `${botDisplayName} AI Overlay`,
          overlayUrl: `${origin}/?overlay=all`,
          width: resMeta.width,
          height: resMeta.height,
        }),
      });
      const data = (await res.json()) as {
        sceneName?: string;
        sourceName?: string;
        width?: number;
        height?: number;
        error?: string;
      };
      if (!res.ok) {
        setObsActionNotice(data.error || 'Could not add overlay source to OBS.');
        return;
      }
      setObsActionNotice(
        `Added ${data.width || resMeta.width}×${data.height || resMeta.height} Browser Source "${data.sourceName}" directly into OBS scene "${data.sceneName}"!`,
      );
      await loadObsSceneItems();
    } finally {
      setAddingOverlayToObs(false);
    }
  };

  const handleToggleObsSource = async (sourceName: string, enabled?: boolean, durationSec?: number) => {
    setObsActionNotice(null);
    const res = await fetch('/api/obs/source-visibility', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceName, enabled, durationSec }),
    });
    if (res.ok) {
      setObsActionNotice(
        durationSec
          ? `Popped "${sourceName}" on screen for ${durationSec}s.`
          : `Updated visibility for "${sourceName}".`,
      );
      await loadObsSceneItems();
    }
  };

  const handleToggleObsFilter = async (enabled: boolean) => {
    if (!filterSourceName.trim() || !filterName.trim()) return;
    setObsActionNotice(null);
    const res = await fetch('/api/obs/filter-toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceName: filterSourceName.trim(),
        filterName: filterName.trim(),
        enabled,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setObsActionNotice(data.error || 'Failed to toggle filter.');
    } else {
      setObsActionNotice(
        `${enabled ? 'Enabled' : 'Disabled'} filter "${filterName.trim()}" on "${filterSourceName.trim()}".`,
      );
    }
  };

  const handleAddSceneRule = async () => {
    if (!ruleScene.trim()) return;
    await onSaveObsRule({
      sceneName: ruleScene.trim(),
      layoutId: ruleLayoutId,
      muteAi: ruleMuteAi,
      sfxId: ruleSfxId,
      announcement: ruleAnnouncement.trim(),
      enabled: true,
    });
    setRuleScene('');
    setRuleAnnouncement('');
    setRuleMuteAi(false);
    setRuleSfxId('');
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    await onSaveGoal({
      title: goalTitle.trim(),
      goalType,
      currentValue: Math.max(0, goalCurrent),
      targetValue: Math.max(1, goalTarget),
      enabled: true,
    });
    setGoalTitle('');
    setGoalCurrent(0);
    setGoalTarget(100);
  };

  const handleCreateAutomation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!autoName.trim()) return;
    await onSaveAutomation({
      name: autoName.trim(),
      triggerType: autoTrigger,
      triggerValue: autoTriggerVal.trim(),
      actionType: autoAction,
      actionTarget: autoActionTarget.trim(),
      cooldownSec: Math.max(0, autoCooldown),
      enabled: true,
    });
    setAutoName('');
    setAutoTriggerVal('');
  };

  const handleImportFile = async (file: File | undefined) => {
    setImportStatus(null);
    setImportError(null);
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = await onImportBundle(parsed);
      setImportStatus(
        `Imported settings, ${res.commandsImported} commands, ${res.rewardsImported} rewards, and ${res.timersImported} timers.`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import config bundle.');
    }
  };

  const webhookBase = `${origin}/api/hotkey`;

  return (
    <div className="space-y-5">
      <SectionSubNav
        ariaLabel="OBS and overlay sections"
        activeId={subTab}
        onChange={setSubTab}
        items={[
          { id: 'stage', label: '16:9 Stage Editor & URLs' },
          {
            id: 'bridge',
            label: 'OBS / Streamlabs Bridge',
            badge: obsStatus.connected ? 'Live' : undefined,
          },
          {
            id: 'automations',
            label: 'Goals, Automations & Hotkeys',
            badge: goals.length + automations.length || undefined,
          },
        ]}
      />

      {/* 1. Interactive 16:9 Drag-and-Drop Overlay Layout Editor */}
      {subTab === 'stage' && (
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-violet-400" />
              <span>Visual 16:9 Overlay Editor &amp; Saved Layouts</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Drag any widget on the canvas below, toggle visibility or scale, and save layouts for different OBS scenes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{testing ? 'Sending...' : 'Test Overlay'}</span>
            </button>

            <a
              href={targetRes === '1440p' ? '/api/obs/scene-collection?res=1440p' : '/api/obs/scene-collection'}
              download="Bruiser-AI-OBS-Scene-Collection.json"
              className="px-3 py-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5"
              title={`Import ${resMeta.width}×${resMeta.height} setup into OBS Studio via Scene Collection → Import`}
            >
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
              <span>OBS Scene Pack ({resMeta.label})</span>
            </a>

            <a
              href="/api/export/bundle"
              download="bruiser-ai-config.json"
              className="px-3 py-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-blue-400" />
              <span>Export</span>
            </a>

            <label className="px-3 py-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-emerald-400" />
              <span>Import</span>
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  void handleImportFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {/* Saved Layouts Selector & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#151722] border border-white/8 rounded-xl p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400 mr-1">Saved Layouts:</span>
            {layouts.map((l) => {
              const isActive = l.id === activeLayout.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => void onActivateLayout(l.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-violet-600 text-white'
                      : 'bg-[#0D0E15] text-slate-300 hover:text-white border border-white/8'
                  }`}
                >
                  {l.name}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Target screen resolution"
              className="inline-flex items-center bg-[#0D0E15] border border-white/8 rounded-lg p-0.5"
            >
              {(['1080p', '1440p'] as OverlayResolutionId[]).map((resId) => {
                const active = targetRes === resId;
                return (
                  <button
                    key={resId}
                    type="button"
                    onClick={() => setTargetRes(resId)}
                    title={`${OVERLAY_RESOLUTIONS[resId].width}×${OVERLAY_RESOLUTIONS[resId].height} target canvas`}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? 'bg-violet-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {resId}
                  </button>
                );
              })}
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0D0E15] border border-white/8 text-[11px] font-mono-tabular text-slate-300">
              <span>{resMeta.width}×{resMeta.height}</span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">{Math.round(stageTransform.scale * 100)}% preview</span>
            </span>

            <button
              type="button"
              onClick={() => setSnapToGrid((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border ${
                snapToGrid
                  ? 'bg-blue-500/15 border-blue-500/40 text-blue-200'
                  : 'bg-[#0D0E15] border-white/8 text-slate-400'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              <span>Snap Grid</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveCurrentLayout()}
              disabled={savingLayout || !dirty}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingLayout ? 'Saving...' : 'Save Layout'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSaveAs((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-[#0D0E15] hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save As New</span>
            </button>

            {activeLayout.id !== 'default-stage' && (
              <button
                type="button"
                onClick={() => void onDeleteLayout(activeLayout.id)}
                title="Delete current layout"
                aria-label="Delete current layout"
                className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {showSaveAs && (
          <div className="flex items-center gap-2 bg-[#151722] border border-violet-500/30 rounded-xl p-3">
            <input
              type="text"
              value={newLayoutName}
              onChange={(e) => setNewLayoutName(e.target.value)}
              placeholder="New layout name (e.g. Ranked FPS, BRB, Podcast)"
              className="flex-1 bg-[#0D0E15] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-violet-500"
            />
            <button
              type="button"
              onClick={() => void handleSaveAsNewLayout()}
              disabled={!newLayoutName.trim() || savingLayout}
              className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              Create Layout
            </button>
          </div>
        )}

        {layoutNotice && (
          <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">
            {layoutNotice}
          </p>
        )}
        {importStatus && (
          <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">
            {importStatus}
          </p>
        )}
        {importError && (
          <p role="alert" className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
            {importError}
          </p>
        )}

        {/* Interactive True-Scale 16:9 Canvas (Canonical 1920x1080 Stage Matching Live OBS 1:1) */}
        <div
          ref={canvasRef}
          data-testid="overlay-editor-canvas"
          className="relative w-full aspect-video rounded-xl border border-white/12 overflow-hidden select-none touch-none"
          style={{
            backgroundImage:
              'linear-gradient(45deg, #10121b 25%, transparent 25%), linear-gradient(-45deg, #10121b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #10121b 75%), linear-gradient(-45deg, transparent 75%, #10121b 75%)',
            backgroundSize: '24px 24px',
            backgroundPosition: '0 0, 0 12px, 12px -12px, -12px 0',
            backgroundColor: '#0b0c12',
          }}
        >
          {/* Inner Canonical 1920x1080 Stage — Exact 1:1 Match with ObsOverlayView */}
          <div
            data-testid="editor-canonical-stage"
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
            {/* Subtle 16:9 Action-Safe Border (5% margin) */}
            <div
              className="pointer-events-none absolute inset-[5%] border border-dashed border-white/8 rounded-lg"
              aria-hidden="true"
            />

            {/* Draggable Avatar Widget */}
            {(() => {
              const px = percentToPixelCoords(draft.avatar, targetRes);
              return (
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'avatar')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: `${draft.avatar.x}%`,
                    top: `${draft.avatar.y}%`,
                    transform: `scale(${draft.avatar.scale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`absolute cursor-grab active:cursor-grabbing bg-[#0b0c14]/90 border rounded-2xl px-5 py-4 backdrop-blur-md transition-shadow ${
                    selectedWidget === 'avatar'
                      ? 'border-violet-400 ring-4 ring-violet-500/40 z-20'
                      : 'border-white/15 hover:border-white/30 z-10'
                  } ${draft.avatar.visible ? '' : 'opacity-35'}`}
                >
                  <div className={`pointer-events-none absolute ${draft.avatar.y < 4 ? '-bottom-9' : '-top-9'} left-0 whitespace-nowrap inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0b0c14]/95 border border-white/15 text-[18px] leading-none text-slate-300`}>
                    <Move className="w-4 h-4 text-violet-300" />
                    <span className="font-semibold text-violet-300">Avatar</span>
                    <span className="font-mono-tabular text-slate-400">
                      {px.x},{px.y}px
                    </span>
                  </div>
                  <AvatarStage
                    avatarId={settings.avatarId}
                    expression={expression}
                    botName={botDisplayName}
                    size="md"
                    customIdleUrl={settings.customAvatarIdleUrl}
                    customTalkingUrl={settings.customAvatarTalkingUrl}
                    customHypedUrl={settings.customAvatarHypedUrl}
                    customSarcasticUrl={settings.customAvatarSarcasticUrl}
                    customAlertUrl={settings.customAvatarAlertUrl}
                  />
                </div>
              );
            })()}

            {/* Draggable Event Alerts Widget */}
            {(() => {
              const px = percentToPixelCoords(draft.events, targetRes);
              return (
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'events')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: `${draft.events.x}%`,
                    top: `${draft.events.y}%`,
                    width: `${draft.events.widthPct}%`,
                    transform: `scale(${draft.events.scale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`absolute cursor-grab active:cursor-grabbing bg-[#0b0c14]/92 border rounded-xl px-5 py-4 shadow-2xl backdrop-blur-md ${
                    selectedWidget === 'events'
                      ? 'border-violet-400 ring-4 ring-violet-500/40 z-20'
                      : `${editorThemeBorder} z-10`
                  } ${draft.events.visible ? '' : 'opacity-35'}`}
                >
                  <div className={`pointer-events-none absolute ${draft.events.y < 4 ? '-bottom-9' : '-top-9'} left-0 whitespace-nowrap inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0b0c14]/95 border border-white/15 text-[18px] leading-none text-slate-300`}>
                    <Move className="w-4 h-4 text-violet-300" />
                    <span className={`font-semibold ${accent.text}`}>Alerts</span>
                    <span className="font-mono-tabular text-slate-400">
                      {px.x},{px.y}px
                    </span>
                  </div>
                  <div className={`flex items-center gap-2 text-xs font-medium ${accent.text} mb-1`}>
                    <Bell className="w-3.5 h-3.5" />
                    <span>Event Alerts &amp; Shoutouts</span>
                  </div>
                  <p className="text-sm font-medium text-slate-100 leading-snug">
                    EventSub alerts, Trivia winners &amp; !so shoutouts appear here.
                  </p>
                </div>
              );
            })()}

            {/* Draggable Poll / Prediction Widget */}
            {(() => {
              const px = percentToPixelCoords(draft.poll, targetRes);
              return (
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'poll')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: `${draft.poll.x}%`,
                    top: `${draft.poll.y}%`,
                    width: `${draft.poll.widthPct}%`,
                    transform: `scale(${draft.poll.scale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`absolute cursor-grab active:cursor-grabbing bg-[#0b0c14]/92 border rounded-2xl px-5 py-4 shadow-2xl backdrop-blur-md ${
                    selectedWidget === 'poll'
                      ? 'border-violet-400 ring-4 ring-violet-500/40 z-20'
                      : `${editorThemeBorder} z-10`
                  } ${draft.poll.visible ? '' : 'opacity-35'}`}
                >
                  <div className={`pointer-events-none absolute ${draft.poll.y < 4 ? '-bottom-9' : '-top-9'} left-0 whitespace-nowrap inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0b0c14]/95 border border-white/15 text-[18px] leading-none text-slate-300`}>
                    <BarChart3 className="w-4 h-4 text-violet-300" />
                    <span className={`font-semibold ${accent.text}`}>Poll &amp; Bets</span>
                    <span className="font-mono-tabular text-slate-400">
                      {px.x},{px.y}px
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${accent.text}`}>
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Live Chat Poll</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-400">24 votes</span>
                  </div>
                  <p className="text-sm font-semibold text-white mb-3">Will we clutch this match?</p>
                  <div className="space-y-2">
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full w-2/3 bg-violet-500 rounded-full" />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Draggable Counters Widget */}
            {(() => {
              const px = percentToPixelCoords(draft.counters, targetRes);
              return (
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'counters')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: `${draft.counters.x}%`,
                    top: `${draft.counters.y}%`,
                    width: `${draft.counters.widthPct}%`,
                    transform: `scale(${draft.counters.scale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`absolute cursor-grab active:cursor-grabbing bg-[#0b0c14]/92 border rounded-2xl px-4 py-3 shadow-2xl backdrop-blur-md ${
                    selectedWidget === 'counters'
                      ? 'border-violet-400 ring-4 ring-violet-500/40 z-20'
                      : `${editorThemeBorder} z-10`
                  } ${draft.counters.visible ? '' : 'opacity-35'}`}
                >
                  <div className={`pointer-events-none absolute ${draft.counters.y < 4 ? '-bottom-9' : '-top-9'} left-0 whitespace-nowrap inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0b0c14]/95 border border-white/15 text-[18px] leading-none text-slate-300`}>
                    <Skull className="w-4 h-4 text-violet-300" />
                    <span className={`font-semibold ${accent.text}`}>Counters</span>
                    <span className="font-mono-tabular text-slate-400">
                      {px.x},{px.y}px
                    </span>
                  </div>
                  <div className={`flex items-center gap-1.5 text-[11px] font-semibold ${accent.text} mb-2`}>
                    <Skull className="w-3.5 h-3.5" />
                    <span>Stream Counters</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-white/5 border border-white/8 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-300 truncate">Deaths</span>
                      <span className="font-mono-tabular text-base font-bold text-white">4</span>
                    </div>
                    <div className="bg-white/5 border border-white/8 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-300 truncate">Wins</span>
                      <span className="font-mono-tabular text-base font-bold text-white">7</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Draggable Stream Goals Widget */}
            {(() => {
              const px = percentToPixelCoords(draft.goals, targetRes);
              return (
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'goals')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: `${draft.goals.x}%`,
                    top: `${draft.goals.y}%`,
                    width: `${draft.goals.widthPct}%`,
                    transform: `scale(${draft.goals.scale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`absolute cursor-grab active:cursor-grabbing bg-[#0b0c14]/92 border rounded-2xl px-4 py-3 shadow-2xl backdrop-blur-md space-y-2.5 ${
                    selectedWidget === 'goals'
                      ? 'border-violet-400 ring-4 ring-violet-500/40 z-20'
                      : `${editorThemeBorder} z-10`
                  } ${draft.goals.visible ? '' : 'opacity-35'}`}
                >
                  <div className={`pointer-events-none absolute ${draft.goals.y < 4 ? '-bottom-9' : '-top-9'} left-0 whitespace-nowrap inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0b0c14]/95 border border-white/15 text-[18px] leading-none text-slate-300`}>
                    <Target className="w-4 h-4 text-violet-300" />
                    <span className={`font-semibold ${accent.text}`}>Goals</span>
                    <span className="font-mono-tabular text-slate-400">
                      {px.x},{px.y}px
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className={`inline-flex items-center gap-1.5 font-semibold ${accent.text} truncate`}>
                        <Target className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate text-white">Follower Goal</span>
                      </span>
                      <span className="font-mono-tabular text-slate-200 shrink-0 ml-2">50 / 100 (50%)</span>
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full w-1/2 bg-emerald-400 rounded-full" />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Draggable Now Playing Widget */}
            {(() => {
              const px = percentToPixelCoords(draft.nowPlaying, targetRes);
              return (
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'nowPlaying')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: `${draft.nowPlaying.x}%`,
                    top: `${draft.nowPlaying.y}%`,
                    width: `${draft.nowPlaying.widthPct}%`,
                    transform: `scale(${draft.nowPlaying.scale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`absolute cursor-grab active:cursor-grabbing bg-[#0b0c14]/92 border rounded-2xl px-4 py-3 shadow-2xl backdrop-blur-md ${
                    selectedWidget === 'nowPlaying'
                      ? 'border-violet-400 ring-4 ring-violet-500/40 z-20'
                      : `${editorThemeBorder} z-10`
                  } ${draft.nowPlaying.visible ? '' : 'opacity-35'}`}
                >
                  <div className={`pointer-events-none absolute ${draft.nowPlaying.y < 4 ? '-bottom-9' : '-top-9'} left-0 whitespace-nowrap inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0b0c14]/95 border border-white/15 text-[18px] leading-none text-slate-300`}>
                    <Music className="w-4 h-4 text-violet-300" />
                    <span className={`font-semibold ${accent.text}`}>Now Playing</span>
                    <span className="font-mono-tabular text-slate-400">
                      {px.x},{px.y}px
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                    <span className={`inline-flex items-center gap-1.5 font-semibold ${accent.text}`}>
                      <Music className="w-3.5 h-3.5" />
                      <span>Now Playing</span>
                    </span>
                    <span className="font-mono-tabular text-slate-400">+2 in queue</span>
                  </div>
                  <p className="text-sm font-semibold text-white truncate">Synthwave Beats</p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">Requested by Chat (!sr)</p>
                </div>
              );
            })()}

            {/* Draggable Subtitles Widget */}
            {(() => {
              const px = percentToPixelCoords(draft.subtitles, targetRes);
              return (
                <div
                  onPointerDown={(e) => handlePointerDown(e, 'subtitles')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: `${draft.subtitles.x}%`,
                    top: `${draft.subtitles.y}%`,
                    width: `${draft.subtitles.widthPct}%`,
                    transform: `scale(${draft.subtitles.scale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`absolute cursor-grab active:cursor-grabbing bg-[#0b0c14]/92 border rounded-2xl px-6 py-4 backdrop-blur-md shadow-xl ${
                    selectedWidget === 'subtitles'
                      ? 'border-violet-400 ring-4 ring-violet-500/40 z-20'
                      : `${editorThemeBorder} z-10`
                  } ${draft.subtitles.visible ? '' : 'opacity-35'}`}
                >
                  <div className={`pointer-events-none absolute ${draft.subtitles.y < 4 ? '-bottom-9' : '-top-9'} left-0 whitespace-nowrap inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0b0c14]/95 border border-white/15 text-[18px] leading-none text-slate-300`}>
                    <Move className="w-4 h-4 text-violet-300" />
                    <span className={`font-semibold ${accent.text}`}>{botDisplayName} Subtitles</span>
                    <span className="font-mono-tabular text-slate-400">
                      {px.x},{px.y}px
                    </span>
                  </div>
                  <div className={`flex items-center justify-between gap-3 text-xs font-semibold ${accent.text} mb-1.5`}>
                    <span>{botDisplayName}</span>
                  </div>
                  <p className={`font-medium leading-relaxed text-white ${editorLatestTextSize}`}>
                    Live AI subtitles render here whenever {botDisplayName} speaks on stream.
                  </p>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Selected Widget Inspector + Layout Style Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#151722] border border-white/8 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  ['avatar', 'subtitles', 'events', 'poll', 'counters', 'goals', 'nowPlaying'] as WidgetKey[]
                ).map((wk) => (
                  <button
                    key={wk}
                    type="button"
                    onClick={() => setSelectedWidget(wk)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                      selectedWidget === wk
                        ? 'bg-violet-600 text-white'
                        : 'bg-[#0D0E15] text-slate-400 hover:text-white'
                    }`}
                  >
                    {WIDGET_LABELS[wk]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => updateWidget(selectedWidget, { visible: !activeWidgetPos.visible })}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border ${
                  activeWidgetPos.visible
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                    : 'bg-slate-800 border-white/10 text-slate-400'
                }`}
              >
                {activeWidgetPos.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{activeWidgetPos.visible ? 'Visible' : 'Hidden'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-400">Scale</span>
                  <span className="font-mono-tabular text-violet-300">{activeWidgetPos.scale.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={activeWidgetPos.scale}
                  onChange={(e) => updateWidget(selectedWidget, { scale: Number(e.target.value) })}
                  className="w-full accent-violet-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-400">Width</span>
                  <span className="font-mono-tabular text-violet-300">
                    {activeWidgetPos.widthPct}% ({activeWidgetPx.width}px @ {resMeta.label})
                  </span>
                </div>
                <input
                  type="range"
                  min={18}
                  max={80}
                  step={1}
                  value={activeWidgetPos.widthPct}
                  onChange={(e) => updateWidget(selectedWidget, { widthPct: Number(e.target.value) })}
                  className="w-full accent-violet-500"
                />
              </div>
            </div>
            <p className="text-[11px] font-mono-tabular text-slate-400">
              {resMeta.label} position: X {activeWidgetPx.x}px, Y {activeWidgetPx.y}px (identical proportions on both 1920×1080 and 2560×1440)
            </p>
          </div>

          <div className="bg-[#151722] border border-white/8 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-400">Duration</span>
                <span className="font-mono-tabular text-violet-300">{draft.durationSec}s</span>
              </div>
              <input
                type="range"
                min={5}
                max={45}
                step={0.5}
                value={draft.durationSec}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, durationSec: Number(e.target.value) }));
                  setDirty(true);
                }}
                className="w-full accent-violet-500"
              />
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-1">Font Size</p>
              <div className="grid grid-cols-3 gap-1 bg-[#0D0E15] p-1 rounded-lg border border-white/8">
                {(['sm', 'md', 'lg'] as OverlayFontSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, fontSize: sz }));
                      setDirty(true);
                    }}
                    className={`py-1 rounded text-xs font-medium uppercase ${
                      draft.fontSize === sz ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-1.5">Accent Theme</p>
              <div className="flex items-center gap-2">
                {(Object.keys(ACCENT_STYLES) as OverlayAccentColor[]).map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, accentColor: color }));
                      setDirty(true);
                    }}
                    title={ACCENT_STYLES[color].label}
                    aria-label={`Accent ${ACCENT_STYLES[color].label}`}
                    className={`w-5 h-5 rounded-full ${ACCENT_STYLES[color].dot} ${
                      draft.accentColor === color ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* 2. Direct OBS Studio WebSocket v5 & Streamlabs Desktop Bridge */}
      {subTab === 'bridge' && (
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-400" />
              <span>Direct OBS Studio &amp; Streamlabs Desktop Bridge</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Connect locally to OBS WebSocket v5 (Tools → WebSocket Server Settings) or Streamlabs Remote Control to auto-add overlays, switch scenes, toggle sources/filters, and save Replay Buffers.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
              obsStatus.connected
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                : 'bg-white/5 text-slate-400 border border-white/10'
            }`}
          >
            {obsStatus.connected
              ? `Connected (${obsStatus.type === 'streamlabs' ? 'Streamlabs' : 'OBS'}) · ${obsStatus.currentScene || 'Active'}`
              : 'Not Connected'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 bg-[#151722] border border-white/8 rounded-xl p-4">
          <div>
            <label htmlFor="obs-bridge-type" className="block text-xs text-slate-400 mb-1">
              Software
            </label>
            <select
              id="obs-bridge-type"
              value={bridgeType}
              onChange={(e) => {
                const next = e.target.value as ObsBridgeType;
                setBridgeType(next);
                setBridgePort(next === 'streamlabs' ? 59650 : 4455);
              }}
              className="w-full bg-[#0D0E15] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
            >
              <option value="obs">OBS Studio (WS v5)</option>
              <option value="streamlabs">Streamlabs Desktop</option>
            </select>
          </div>

          <div>
            <label htmlFor="obs-host" className="block text-xs text-slate-400 mb-1">
              Host (Local / LAN)
            </label>
            <input
              id="obs-host"
              type="text"
              value={bridgeHost}
              onChange={(e) => setBridgeHost(e.target.value)}
              className="w-full bg-[#0D0E15] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white font-mono-tabular"
            />
          </div>

          <div>
            <label htmlFor="obs-port" className="block text-xs text-slate-400 mb-1">
              Port
            </label>
            <input
              id="obs-port"
              type="number"
              value={bridgePort}
              onChange={(e) => setBridgePort(Number(e.target.value) || 4455)}
              className="w-full bg-[#0D0E15] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white font-mono-tabular"
            />
          </div>

          <div>
            <label htmlFor="obs-password" className="block text-xs text-slate-400 mb-1">
              {bridgeType === 'streamlabs' ? 'API Token' : 'WS Password'}{' '}
              {obsStatus.hasPassword ? '(saved)' : '(optional)'}
            </label>
            <input
              id="obs-password"
              type="password"
              value={bridgePassword}
              onChange={(e) => setBridgePassword(e.target.value)}
              placeholder={obsStatus.hasPassword ? '•••••••• (saved locally)' : 'Leave blank if none'}
              className="w-full bg-[#0D0E15] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
            />
          </div>

          <div className="flex items-end gap-2">
            {obsStatus.connected ? (
              <button
                type="button"
                onClick={() => void onDisconnectObs()}
                className="w-full py-2 px-3 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white text-xs font-semibold"
              >
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleBridgeConnect()}
                disabled={bridgeBusy}
                className="w-full py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{bridgeBusy ? 'Connecting...' : 'Connect'}</span>
              </button>
            )}
          </div>
        </div>

        {(bridgeError || obsStatus.error) && (
          <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
            {bridgeError || obsStatus.error}
          </p>
        )}

        {obsActionNotice && (
          <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">
            {obsActionNotice}
          </p>
        )}

        {/* Live OBS Scene Switcher, 1-Click Add Overlay, Source Visibility & Filters */}
        {obsStatus.connected && (
          <div className="space-y-4 bg-[#151722] border border-emerald-500/20 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-white">Live Scene Switcher &amp; Quick Actions</p>
              <div className="flex flex-wrap items-center gap-2">
                {obsStatus.type === 'obs' && (
                  <button
                    type="button"
                    onClick={() => void handleAddOverlaySourceToObs()}
                    disabled={addingOverlayToObs}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>{addingOverlayToObs ? 'Adding...' : 'Add Overlay to Current Scene'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void onSaveObsReplay()}
                  className="px-3 py-1.5 rounded-lg bg-blue-600/25 hover:bg-blue-600/40 border border-blue-500/35 text-blue-200 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Save Replay Buffer</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onToggleObsRecord()}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border ${
                    obsStatus.recording
                      ? 'bg-rose-600 text-white border-rose-400'
                      : 'bg-[#0D0E15] hover:bg-white/10 text-slate-200 border-white/10'
                  }`}
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>{obsStatus.recording ? 'Stop Recording' : 'Start Recording'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {obsStatus.scenes.map((scene) => (
                <button
                  key={scene}
                  type="button"
                  onClick={() => void onSwitchObsScene(scene)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    obsStatus.currentScene === scene
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#0D0E15] hover:bg-white/10 text-slate-300 border border-white/10'
                  }`}
                >
                  {scene}
                </button>
              ))}
            </div>

            {obsStatus.type === 'obs' && (
              <div className="pt-3 border-t border-white/8 grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Scene Sources Visibility */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-violet-400" />
                      <span>Sources in "{obsStatus.currentScene}"</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadObsSceneItems()}
                      disabled={loadingItems}
                      className="text-[11px] text-slate-400 hover:text-white inline-flex items-center gap-1"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingItems ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                  {sceneItems.length === 0 ? (
                    <p className="text-[11px] text-slate-500">No sources found in this scene.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {sceneItems.map((item) => (
                        <div
                          key={item.sceneItemId}
                          className="flex items-center justify-between gap-2 bg-[#0D0E15] border border-white/8 rounded-lg px-2.5 py-1.5 text-xs"
                        >
                          <span className="text-slate-200 truncate">{item.sourceName}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleToggleObsSource(item.sourceName, undefined, 5)}
                              className="px-2 py-0.5 rounded bg-blue-500/15 hover:bg-blue-500/25 text-blue-200 text-[11px]"
                              title="Show for 5 seconds then hide"
                            >
                              5s Pop
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleObsSource(item.sourceName, !item.enabled)}
                              className={`px-2 py-0.5 rounded text-[11px] inline-flex items-center gap-1 ${
                                item.enabled
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-white/5 text-slate-400'
                              }`}
                            >
                              {item.enabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                              <span>{item.enabled ? 'Shown' : 'Hidden'}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Camera / Source Filter Toggle */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-200">
                    Camera &amp; Source Filter Toggle
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Turn an OBS filter (e.g. Blur, Color Correction, Meme Shader) on or off live.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={filterSourceName}
                      onChange={(e) => setFilterSourceName(e.target.value)}
                      placeholder="Source (e.g. Webcam)"
                      list="obs-source-datalist"
                      className="bg-[#0D0E15] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    />
                    <datalist id="obs-source-datalist">
                      {sceneItems.map((i) => (
                        <option key={i.sceneItemId} value={i.sourceName} />
                      ))}
                    </datalist>
                    <input
                      type="text"
                      value={filterName}
                      onChange={(e) => setFilterName(e.target.value)}
                      placeholder="Filter name (e.g. Blur)"
                      className="bg-[#0D0E15] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleObsFilter(true)}
                      disabled={!filterSourceName.trim() || !filterName.trim()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-semibold"
                    >
                      Enable Filter
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleObsFilter(false)}
                      disabled={!filterSourceName.trim() || !filterName.trim()}
                      className="px-3 py-1.5 rounded-lg bg-[#0D0E15] hover:bg-white/10 disabled:opacity-45 border border-white/10 text-slate-200 text-xs font-medium"
                    >
                      Disable Filter
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Scene Automation Rules */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-200">
            Scene Automation Rules (auto-switch layout, mute AI on BRB, or play SFX when your OBS scene changes)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-6 gap-2 bg-[#151722] border border-white/8 rounded-xl p-3">
            <input
              type="text"
              value={ruleScene}
              onChange={(e) => setRuleScene(e.target.value)}
              placeholder="OBS Scene Name (e.g. BRB)"
              list="obs-scene-datalist"
              className="md:col-span-2 bg-[#0D0E15] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <datalist id="obs-scene-datalist">
              {obsStatus.scenes.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>

            <select
              value={ruleLayoutId}
              onChange={(e) => setRuleLayoutId(e.target.value)}
              className="bg-[#0D0E15] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="">Keep Layout</option>
              {layouts.map((l) => (
                <option key={l.id} value={l.id}>
                  Layout: {l.name}
                </option>
              ))}
            </select>

            <select
              value={ruleSfxId}
              onChange={(e) => setRuleSfxId(e.target.value)}
              className="bg-[#0D0E15] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="">No SFX</option>
              {BUILT_IN_SFX.map((s) => (
                <option key={s.id} value={s.id}>
                  SFX: {s.label}
                </option>
              ))}
              {customSfx.map((s) => (
                <option key={s.id} value={s.id}>
                  Custom: {s.name}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-2 px-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={ruleMuteAi}
                onChange={(e) => setRuleMuteAi(e.target.checked)}
                className="accent-violet-500"
              />
              <span>Auto-Mute AI</span>
            </label>

            <button
              type="button"
              onClick={() => void handleAddSceneRule()}
              disabled={!ruleScene.trim()}
              className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white text-xs font-semibold"
            >
              Add Rule
            </button>
          </div>

          {obsRules.length > 0 && (
            <div className="space-y-1.5">
              {obsRules.map((rule) => (
                <div
                  key={rule.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-[#151722] border border-white/8 rounded-lg px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">{rule.sceneName}</span>
                    {rule.layoutId && (
                      <span className="text-violet-300">
                        → Layout: {layouts.find((l) => l.id === rule.layoutId)?.name || rule.layoutId}
                      </span>
                    )}
                    {rule.muteAi && <span className="text-amber-300">· Auto-Mute AI</span>}
                    {rule.sfxId && <span className="text-blue-300">· SFX: {rule.sfxId}</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteObsRule(rule.id)}
                    className="text-slate-400 hover:text-rose-400 p-1"
                    title="Remove rule"
                    aria-label={`Remove scene rule ${rule.sceneName}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
      )}

      {/* 3. Stream Goal Bars Manager & Visual Automation Builder */}
      {subTab === 'automations' && (
      <>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Stream Goals Manager */}
        <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Target className="w-4 h-4 text-emerald-400" />
              <span>OBS Stream Goal Bars</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Follower, Subscriber, and Bits goals automatically increment on live Twitch EventSub alerts and celebrate at 100%.
            </p>
          </div>

          <div className="space-y-2.5">
            {goals.map((goal) => {
              const pct =
                goal.targetValue > 0
                  ? Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100))
                  : 0;
              return (
                <div
                  key={goal.id}
                  className="bg-[#151722] border border-white/8 rounded-xl p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{goal.title}</p>
                      <p className="text-[11px] text-slate-400 capitalize">
                        {goal.goalType} · <span className="font-mono-tabular text-slate-200">{goal.currentValue}/{goal.targetValue} ({pct}%)</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void onSaveGoal({
                            id: goal.id,
                            title: goal.title,
                            goalType: goal.goalType,
                            currentValue: Math.max(0, goal.currentValue - 1),
                            targetValue: goal.targetValue,
                            enabled: goal.enabled,
                          })
                        }
                        className="px-2 py-1 rounded bg-[#0D0E15] hover:bg-white/10 text-xs text-slate-200"
                        aria-label={`Decrement ${goal.title}`}
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onSaveGoal({
                            id: goal.id,
                            title: goal.title,
                            goalType: goal.goalType,
                            currentValue: goal.currentValue + 1,
                            targetValue: goal.targetValue,
                            enabled: goal.enabled,
                          })
                        }
                        className="px-2 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/40 text-xs text-emerald-200 font-semibold"
                        aria-label={`Increment ${goal.title}`}
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteGoal(goal.id)}
                        className="p-1 text-slate-500 hover:text-rose-400"
                        aria-label={`Delete goal ${goal.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-400' : 'bg-violet-500'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleCreateGoal} className="grid grid-cols-12 gap-2 pt-2 border-t border-white/8">
            <input
              type="text"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="Goal title (e.g. Monthly Subs)"
              className="col-span-5 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <select
              value={goalType}
              onChange={(e) => setGoalType(e.target.value as StreamGoalType)}
              className="col-span-3 bg-[#151722] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="followers">Followers</option>
              <option value="subscribers">Subscribers</option>
              <option value="bits">Bits</option>
              <option value="custom">Custom</option>
            </select>
            <input
              type="number"
              min={1}
              value={goalTarget}
              onChange={(e) => setGoalTarget(Number(e.target.value) || 10)}
              aria-label="Goal target value"
              className="col-span-2 bg-[#151722] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white font-mono-tabular"
            />
            <button
              type="submit"
              disabled={!goalTitle.trim()}
              className="col-span-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white text-xs font-semibold"
            >
              Add
            </button>
          </form>
        </section>

        {/* Visual "When X Happens → Do Y" Automation Builder */}
        <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <span>Visual Automation Builder (When X → Do Y)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Zero-quota stream automation: trigger SFX, OBS scenes, 5-second source pop-ups, clips, or counters automatically.
            </p>
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {automations.length === 0 ? (
              <p className="text-xs text-slate-500 bg-[#151722] border border-white/8 rounded-xl p-4">
                No automation rules yet. Add one below (for example: When Twitch Raid → Play Airhorn SFX).
              </p>
            ) : (
              automations.map((rule) => (
                <div
                  key={rule.id}
                  className="bg-[#151722] border border-white/8 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{rule.name}</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      When <span className="text-violet-300">{TRIGGER_LABELS[rule.triggerType]}</span>
                      {rule.triggerValue ? ` ("${rule.triggerValue}")` : ''} →{' '}
                      <span className="text-emerald-300">{ACTION_LABELS[rule.actionType]}</span>
                      {rule.actionTarget ? ` (${rule.actionTarget})` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onTestAutomation(rule.id)}
                      className="px-2 py-1 rounded bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 text-[11px] font-medium inline-flex items-center gap-1"
                      title="Test fire this automation"
                    >
                      <Play className="w-3 h-3" />
                      <span>Test</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteAutomation(rule.id)}
                      className="p-1 text-slate-500 hover:text-rose-400"
                      aria-label={`Delete automation ${rule.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleCreateAutomation} className="space-y-2 pt-2 border-t border-white/8">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={autoName}
                onChange={(e) => setAutoName(e.target.value)}
                placeholder="Rule name (e.g. Raid Hype Horn)"
                className="bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
              />
              <select
                value={autoTrigger}
                onChange={(e) => setAutoTrigger(e.target.value as AutomationTriggerType)}
                className="bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                {(Object.keys(TRIGGER_LABELS) as AutomationTriggerType[]).map((t) => (
                  <option key={t} value={t}>
                    When: {TRIGGER_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={autoTriggerVal}
                onChange={(e) => setAutoTriggerVal(e.target.value)}
                placeholder={
                  autoTrigger === 'chat_keyword' || autoTrigger === 'voice_phrase'
                    ? 'Keyword / phrase...'
                    : autoTrigger === 'obs_scene'
                      ? 'Scene name...'
                      : 'Optional filter'
                }
                className="bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
              />
              <select
                value={autoAction}
                onChange={(e) => setAutoAction(e.target.value as AutomationActionType)}
                className="bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                {(Object.keys(ACTION_LABELS) as AutomationActionType[]).map((a) => (
                  <option key={a} value={a}>
                    Do: {ACTION_LABELS[a]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={autoActionTarget}
                onChange={(e) => setAutoActionTarget(e.target.value)}
                placeholder={
                  autoAction === 'play_sfx'
                    ? 'SFX id (airhorn, victory...)'
                    : autoAction === 'counter_increment'
                      ? 'Counter (deaths, wins)'
                      : 'Target scene / source / text'
                }
                className="bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                <span>Cooldown (sec):</span>
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={autoCooldown}
                  onChange={(e) => setAutoCooldown(Number(e.target.value) || 0)}
                  className="w-16 bg-[#151722] border border-white/10 rounded px-2 py-1 text-xs font-mono-tabular text-white"
                />
              </label>
              <button
                type="submit"
                disabled={!autoName.trim()}
                className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Automation</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* 4. Stream Deck / Touch Portal Local Hotkey Webhooks */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-400" />
              <span>Stream Deck, Touch Portal &amp; Local Hotkey Webhooks</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Paste any URL below into Elgato Stream Deck ("Website" GET in background), Touch Portal, or a macro key. Restricted to localhost/LAN + token.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onRotateWebhookToken()}
            className="px-3 py-1.5 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Rotate Token</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {[
            { id: 'hk-clip', label: 'Create Twitch Clip', url: `${webhookBase}/clip?token=${webhookToken}` },
            { id: 'hk-mute', label: 'Toggle AI Mute', url: `${webhookBase}/toggle-mute?token=${webhookToken}` },
            { id: 'hk-replay', label: 'Save OBS Replay Buffer', url: `${webhookBase}/replay?token=${webhookToken}` },
            { id: 'hk-vision', label: `${botDisplayName} Look at OBS Scene`, url: `${webhookBase}/vision?token=${webhookToken}` },
            { id: 'hk-trivia', label: 'Start Chat Trivia', url: `${webhookBase}/trivia?token=${webhookToken}` },
            { id: 'hk-sfx', label: 'Play Hype Horn SFX', url: `${webhookBase}/sfx?target=airhorn&token=${webhookToken}` },
          ].map((hk) => (
            <div
              key={hk.id}
              className="bg-[#151722] border border-white/8 rounded-xl p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">{hk.label}</p>
                <p className="font-mono-tabular text-[11px] text-slate-400 truncate">{hk.url}</p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(hk.id, hk.url)}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 text-xs font-medium inline-flex items-center gap-1"
              >
                {copiedId === hk.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === hk.id ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          ))}
        </div>
      </section>
      </>
      )}

      {/* 5. Browser-Source & OBS Custom Dock URLs */}
      {subTab === 'stage' && (
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
          <MonitorPlay className="w-4 h-4 text-violet-400" />
          <span>OBS / Streamlabs Browser-Source &amp; Custom Dock URLs</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {overlaySources.map((src) => {
            const fullUrl = `${origin}/${src.query}`;
            const isCopied = copiedId === src.id;
            return (
              <div
                key={src.id}
                className="bg-[#11121A] border border-white/8 rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <h4 className="text-sm font-semibold text-white">{src.title}</h4>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">{src.description}</p>
                </div>

                <div className="space-y-2">
                  <div className="bg-[#151722] border border-white/8 rounded-lg px-2.5 py-1.5 font-mono-tabular text-[11px] text-slate-300 truncate">
                    {fullUrl}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText(src.id, fullUrl)}
                      className="flex-1 py-1.5 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{isCopied ? 'Copied' : 'Copy URL'}</span>
                    </button>
                    <a
                      href={`/${src.query}`}
                      target="_blank"
                      rel="noreferrer"
                      className="py-1.5 px-3 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-medium inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open</span>
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      )}
    </div>
  );
}
