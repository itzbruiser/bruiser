import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Brain,
  Check,
  Copy,
  Dices,
  ExternalLink,
  Eye,
  EyeOff,
  Gift,
  Hash,
  HelpCircle,
  Lightbulb,
  Lock,
  Music,
  Pencil,
  Plus,
  Quote,
  RotateCcw,
  Save,
  Scissors,
  Search,
  Send,
  SkipForward,
  Sparkles,
  Square,
  Swords,
  Ticket,
  Trash2,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { sanitizeCommandPrefix } from '../../server/utils/logic.ts';
import { SectionSubNav } from './SectionSubNav.tsx';
import type {
  ActiveBossRaid,
  ActiveChallenge,
  ActiveGiveaway,
  ActiveHeist,
  ActivePoll,
  ActivePrediction,
  ActiveScramble,
  ActiveTrivia,
  BruiserSettings,
  CreatedClip,
  SongRequestItem,
  StreamCounter,
  StreamQuote,
  ViewerProfile,
  ViewerReward,
} from '../types/bruiser.ts';

interface ViewersGamesTabProps {
  settings: BruiserSettings;
  viewers: ViewerProfile[];
  rewards: ViewerReward[];
  clips: CreatedClip[];
  quotes: StreamQuote[];
  counters: StreamCounter[];
  songs: SongRequestItem[];
  activeTrivia: ActiveTrivia | null;
  activePoll: ActivePoll | null;
  activeScramble: ActiveScramble | null;
  activeBoss: ActiveBossRaid | null;
  activePrediction: ActivePrediction | null;
  activeGiveaway: ActiveGiveaway | null;
  activeHeist: ActiveHeist | null;
  activeChallenge: ActiveChallenge | null;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onUpdateViewer: (viewer: ViewerProfile, notes: string, points: number) => Promise<void>;
  onCreateReward: (reward: {
    title: string;
    cost: number;
    description: string;
    type: ViewerReward['type'];
  }) => Promise<void>;
  onUpdateReward: (
    id: number,
    patch: Partial<Omit<ViewerReward, 'id' | 'redemptions'>>,
  ) => Promise<void>;
  onDeleteReward: (id: number) => Promise<void>;
  onStartTrivia: () => Promise<void>;
  onSendTriviaHint: () => Promise<void>;
  onEndTrivia: () => Promise<void>;
  onStartPoll: (question: string, options: string[]) => Promise<void>;
  onEndPoll: () => Promise<void>;
  onStartScramble: () => Promise<void>;
  onEndScramble: () => Promise<void>;
  onStartBoss: (bossName?: string, maxHp?: number) => Promise<void>;
  onEndBoss: () => Promise<void>;
  onCancelHeist: () => Promise<void>;
  onCompleteChallenge: () => Promise<void>;
  onCancelChallenge: () => Promise<void>;
  onTriggerEvent: () => Promise<void>;
  onStartPrediction: (question: string, option1: string, option2: string) => Promise<void>;
  onLockPrediction: () => Promise<void>;
  onResolvePrediction: (winner: 1 | 2) => Promise<void>;
  onCancelPrediction: () => Promise<void>;
  onStartGiveaway: (title: string, keyword: string, subLuck: number) => Promise<void>;
  onDrawGiveaway: () => Promise<void>;
  onEndGiveaway: () => Promise<void>;
  onAddQuote: (text: string, game?: string) => Promise<void>;
  onDeleteQuote: (id: number) => Promise<void>;
  onAdjustCounter: (name: string, delta?: number, value?: number) => Promise<void>;
  onDeleteCounter: (name: string) => Promise<void>;
  onAddSong: (title: string) => Promise<void>;
  onSkipSong: () => Promise<void>;
  onClearSongs: () => Promise<void>;
  onRepostClip: (clip: CreatedClip) => Promise<void>;
}

function formatWatchTime(minutes: number | undefined): string {
  const m = Math.max(0, Math.floor(minutes || 0));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

export function ViewersGamesTab({
  settings,
  viewers,
  rewards,
  clips,
  quotes,
  counters,
  songs,
  activeTrivia,
  activePoll,
  activeScramble,
  activeBoss,
  activePrediction,
  activeGiveaway,
  activeHeist,
  activeChallenge,
  onUpdateSettings,
  onUpdateViewer,
  onCreateReward,
  onUpdateReward,
  onDeleteReward,
  onStartTrivia,
  onSendTriviaHint,
  onEndTrivia,
  onStartPoll,
  onEndPoll,
  onStartScramble,
  onEndScramble,
  onStartBoss,
  onEndBoss,
  onCancelHeist,
  onCompleteChallenge,
  onCancelChallenge,
  onTriggerEvent,
  onStartPrediction,
  onLockPrediction,
  onResolvePrediction,
  onCancelPrediction,
  onStartGiveaway,
  onDrawGiveaway,
  onEndGiveaway,
  onAddQuote,
  onDeleteQuote,
  onAdjustCounter,
  onDeleteCounter,
  onAddSong,
  onSkipSong,
  onClearSongs,
  onRepostClip,
}: ViewersGamesTabProps) {
  const [subTab, setSubTab] = useState<'games' | 'counters' | 'media' | 'viewers'>('games');
  const [currencyDraft, setCurrencyDraft] = useState(settings.currencyName);
  const [pointsPerMsgDraft, setPointsPerMsgDraft] = useState(settings.pointsPerMessage);
  const debounceRef = useRef<Record<string, number>>({});

  const [revealAnswer, setRevealAnswer] = useState(false);
  const [viewerSearch, setViewerSearch] = useState('');

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [pointsDraft, setPointsDraft] = useState(0);

  const [editingRewardId, setEditingRewardId] = useState<number | null>(null);
  const [editRewardTitle, setEditRewardTitle] = useState('');
  const [editRewardCost, setEditRewardCost] = useState(100);
  const [editRewardType, setEditRewardType] = useState<ViewerReward['type']>('custom');
  const [editRewardDesc, setEditRewardDesc] = useState('');

  const [rewardTitle, setRewardTitle] = useState('');
  const [rewardCost, setRewardCost] = useState(250);
  const [rewardDesc, setRewardDesc] = useState('');
  const [rewardType, setRewardType] = useState<ViewerReward['type']>('custom');
  const [busyGame, setBusyGame] = useState<string | null>(null);

  // Live Poll Creator state
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsText, setPollOptionsText] = useState('Ranked Grind, Story Game, Viewer Games');
  const [copiedClipId, setCopiedClipId] = useState<string | null>(null);

  // Prediction, Giveaway, Quote, Counter, Song Queue forms
  const [predQuestion, setPredQuestion] = useState('');
  const [predOpt1, setPredOpt1] = useState('Win the match');
  const [predOpt2, setPredOpt2] = useState('Lose / Choke');
  const [raffleTitle, setRaffleTitle] = useState('VIP Role / Gift Sub Giveaway');
  const [raffleKeyword, setRaffleKeyword] = useState('!enter');
  const [raffleSubLuck, setRaffleSubLuck] = useState(2);
  const [quoteText, setQuoteText] = useState('');
  const [newCounterName, setNewCounterName] = useState('');
  const [newSongTitle, setNewSongTitle] = useState('');

  const prefix = sanitizeCommandPrefix(settings.commandPrefix);

  useEffect(() => {
    setCurrencyDraft(settings.currencyName);
  }, [settings.currencyName]);

  useEffect(() => {
    setPointsPerMsgDraft(settings.pointsPerMessage);
  }, [settings.pointsPerMessage]);

  useEffect(() => {
    setRevealAnswer(false);
  }, [activeTrivia?.id]);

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

  const filteredViewers = useMemo(() => {
    const q = viewerSearch.trim().toLowerCase();
    if (!q) return viewers;
    return viewers.filter(
      (v) =>
        v.displayName.toLowerCase().includes(q) ||
        v.username.toLowerCase().includes(q) ||
        v.role.toLowerCase().includes(q) ||
        v.notes.toLowerCase().includes(q),
    );
  }, [viewers, viewerSearch]);

  const startEditingViewer = (v: ViewerProfile) => {
    setEditingKey(`${v.platform}:${v.userId}`);
    setNotesDraft(v.notes);
    setPointsDraft(v.points);
  };

  const handleSaveViewer = async (v: ViewerProfile) => {
    await onUpdateViewer(v, notesDraft, pointsDraft);
    setEditingKey(null);
  };

  const startEditingReward = (r: ViewerReward) => {
    setEditingRewardId(r.id);
    setEditRewardTitle(r.title);
    setEditRewardCost(r.cost);
    setEditRewardType(r.type);
    setEditRewardDesc(r.description);
  };

  const handleSaveRewardEdit = async (id: number) => {
    if (!editRewardTitle.trim()) return;
    await onUpdateReward(id, {
      title: editRewardTitle.trim(),
      cost: Math.max(1, editRewardCost),
      type: editRewardType,
      description: editRewardDesc.trim() || 'Custom viewer reward',
    });
    setEditingRewardId(null);
  };

  const handleAddReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rewardTitle.trim()) return;
    await onCreateReward({
      title: rewardTitle.trim(),
      cost: rewardCost,
      description: rewardDesc.trim() || 'Custom viewer reward',
      type: rewardType,
    });
    setRewardTitle('');
    setRewardDesc('');
  };

  const runGameAction = async (key: string, fn: () => Promise<void>) => {
    setBusyGame(key);
    try {
      await fn();
    } finally {
      setBusyGame(null);
    }
  };

  return (
    <div className="space-y-5">
      <SectionSubNav
        ariaLabel="Community and games sections"
        activeId={subTab}
        onChange={setSubTab}
        items={[
          { id: 'games', label: 'Games, Polls & Betting' },
          {
            id: 'counters',
            label: 'Counters & Quotes',
            badge: counters.length + quotes.length || undefined,
          },
          {
            id: 'media',
            label: 'Song Queue & Clips',
            badge: songs.length + clips.length || undefined,
          },
          {
            id: 'viewers',
            label: 'Viewers, Ranks & Rewards',
            badge: viewers.length || undefined,
          },
        ]}
      />

      {/* Interactive Games & Currency Settings */}
      {subTab === 'games' && (
      <>
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Chat Games & Loyalty Economy</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Customize channel currency and run Trivia, Word Scramble ({prefix}scramble), Boss Raids ({prefix}boss / {prefix}attack), and Viewer Duels ({prefix}duel @user &lt;pts&gt;).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runGameAction('trivia', onStartTrivia)}
              disabled={busyGame !== null}
              className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{busyGame === 'trivia' ? 'Starting...' : 'AI Trivia'}</span>
            </button>
            <button
              type="button"
              onClick={() => void runGameAction('scramble', onStartScramble)}
              disabled={busyGame !== null}
              className="px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{busyGame === 'scramble' ? 'Starting...' : 'Word Scramble'}</span>
            </button>
            <button
              type="button"
              onClick={() => void runGameAction('boss', () => onStartBoss())}
              disabled={busyGame !== null}
              className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Swords className="w-3.5 h-3.5" />
              <span>{busyGame === 'boss' ? 'Spawning...' : 'Boss Raid'}</span>
            </button>
            <button
              type="button"
              onClick={() => void runGameAction('event', onTriggerEvent)}
              disabled={busyGame !== null}
              className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{busyGame === 'event' ? 'Generating...' : 'Challenge'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="currency-name-input">
              Virtual Currency Name
            </label>
            <input
              id="currency-name-input"
              type="text"
              value={currencyDraft}
              onChange={(e) => {
                setCurrencyDraft(e.target.value);
                debouncedSave('currencyName', { currencyName: e.target.value || 'Bruiser Bucks' });
              }}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-500"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="points-per-msg-input">
              Points Awarded Per Chat Message
            </label>
            <input
              id="points-per-msg-input"
              type="number"
              min={0}
              max={500}
              value={pointsPerMsgDraft}
              onChange={(e) => {
                const val = Math.max(0, Number(e.target.value));
                setPointsPerMsgDraft(val);
                debouncedSave('pointsPerMessage', { pointsPerMessage: val });
              }}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        {activeTrivia && (
          <div className="p-4 rounded-xl bg-[#151722] border border-blue-500/30 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-blue-300 font-medium">
              <span>Current Trivia · {activeTrivia.category}</span>
              <span className="font-mono-tabular">
                {activeTrivia.answeredBy
                  ? `Won by ${activeTrivia.answeredBy}`
                  : `Reward: +${activeTrivia.rewardPoints} ${settings.currencyName}`}
              </span>
            </div>
            <p className="text-sm font-medium text-white">{activeTrivia.question}</p>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                <span>
                  Answer:{' '}
                  {revealAnswer || activeTrivia.answeredBy ? (
                    <span className="text-slate-100 font-medium">{activeTrivia.answer}</span>
                  ) : (
                    <span className="text-slate-500 italic">Hidden (spoiler-safe on stream)</span>
                  )}
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span>Hint: {activeTrivia.hint}</span>
              </div>

              <div className="flex items-center gap-2">
                {!activeTrivia.answeredBy && (
                  <>
                    <button
                      type="button"
                      onClick={() => setRevealAnswer((prev) => !prev)}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 inline-flex items-center gap-1"
                    >
                      {revealAnswer ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      <span>{revealAnswer ? 'Hide Answer' : 'Reveal Answer'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void runGameAction('hint', onSendTriviaHint)}
                      disabled={busyGame !== null}
                      className="px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/35 text-xs text-blue-200 inline-flex items-center gap-1"
                    >
                      <Lightbulb className="w-3 h-3" />
                      <span>Send Hint</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void runGameAction('end', onEndTrivia)}
                  disabled={busyGame !== null}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs text-rose-200 inline-flex items-center gap-1"
                >
                  <Square className="w-3 h-3" />
                  <span>End Round</span>
                </button>
              </div>
            </div>
          </div>
        )}
        {activeScramble && (
          <div className="p-4 rounded-xl bg-[#151722] border border-cyan-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-cyan-300">
                Word Scramble · +{activeScramble.rewardPoints} {settings.currencyName}
              </p>
              <p className="text-base font-mono-tabular font-bold text-white tracking-widest mt-0.5">
                {activeScramble.scrambled}
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                Hint: {activeScramble.hint}
                {activeScramble.solvedBy ? ` · Solved by ${activeScramble.solvedBy} (${activeScramble.answer})` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono-tabular text-cyan-200">
                {activeScramble.solvedBy ? 'Solved' : 'Active in chat'}
              </span>
              <button
                type="button"
                onClick={() => void runGameAction('end-scramble', onEndScramble)}
                disabled={busyGame !== null}
                className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs text-rose-200 inline-flex items-center gap-1"
              >
                <Square className="w-3 h-3" />
                <span>End Round</span>
              </button>
            </div>
          </div>
        )}

        {activeBoss && (
          <div className="p-4 rounded-xl bg-[#151722] border border-rose-500/30 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-rose-300 inline-flex items-center gap-1.5">
                <Swords className="w-3.5 h-3.5" />
                <span>
                  Co-Op Boss Raid: {activeBoss.bossName} ({activeBoss.rewardPool} {settings.currencyName} pool)
                </span>
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono-tabular text-white">
                  {activeBoss.defeated ? 'DEFEATED!' : `${activeBoss.currentHp} / ${activeBoss.maxHp} HP`}
                </span>
                <button
                  type="button"
                  onClick={() => void runGameAction('end-boss', onEndBoss)}
                  disabled={busyGame !== null}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs text-rose-200 inline-flex items-center gap-1"
                >
                  <Square className="w-3 h-3" />
                  <span>End Raid</span>
                </button>
              </div>
            </div>
            <div className="h-2.5 rounded-full bg-black/50 overflow-hidden">
              <div
                className="h-full bg-rose-500 transition-all duration-300"
                style={{
                  width: `${Math.max(0, Math.round((activeBoss.currentHp / Math.max(1, activeBoss.maxHp)) * 100))}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-slate-400">
              Viewers type <span className="font-mono-tabular text-slate-200">{prefix}attack</span> to deal damage.{' '}
              {activeBoss.attackers.length > 0 &&
                `Top strikers: ${activeBoss.attackers
                  .slice(0, 3)
                  .map((a) => `${a.displayName} (${a.damage})`)
                  .join(', ')}`}
            </p>
          </div>
        )}

        {activeChallenge && (
          <div className="p-4 rounded-xl bg-[#151722] border border-indigo-500/30 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-semibold text-indigo-300 inline-flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5" />
                <span>
                  {activeChallenge.title}
                  {activeChallenge.rewardPoints > 0
                    ? ` · +${activeChallenge.rewardPoints} ${settings.currencyName}`
                    : activeChallenge.refundCost
                      ? ` · ${activeChallenge.refundCost} ${settings.currencyName} reward`
                      : ''}
                </span>
              </p>
              <p className="text-xs text-slate-200">{activeChallenge.prompt}</p>
              <p className="text-[11px] text-slate-400 font-mono-tabular">
                {activeChallenge.status === 'completed'
                  ? `Completed${activeChallenge.completedBy ? ` by ${activeChallenge.completedBy}` : ''}`
                  : activeChallenge.kind === 'reward'
                    ? `Redeemed by ${activeChallenge.viewerDisplayName || 'Viewer'} · Type ${prefix}done or click Mark Complete`
                    : activeChallenge.title === 'Quick Math Sprint'
                      ? `Chat instruction: Solve & type the answer in chat (${activeChallenge.progressCount}/${activeChallenge.goalCount})`
                      : `Chat instruction: Type "${activeChallenge.expectedResponse}" (${activeChallenge.progressCount}/${activeChallenge.goalCount})`}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activeChallenge.status === 'active' && (
                <button
                  type="button"
                  onClick={() => void runGameAction('complete-challenge', onCompleteChallenge)}
                  disabled={busyGame !== null}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs text-emerald-200 inline-flex items-center gap-1"
                >
                  <Check className="w-3 h-3" />
                  <span>Mark Complete</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void runGameAction('cancel-challenge', onCancelChallenge)}
                disabled={busyGame !== null}
                className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs text-rose-200 inline-flex items-center gap-1"
              >
                <Square className="w-3 h-3" />
                <span>
                  {activeChallenge.kind === 'reward' && activeChallenge.status === 'active' && (activeChallenge.refundCost ?? 0) > 0
                    ? 'Refund Points'
                    : 'End'}
                </span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Live Chat Polls (Synced with OBS Poll Widget) */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-violet-400" />
              <span>Interactive Live Chat Polls</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Viewers vote with <span className="font-mono-tabular text-slate-300">1</span>,{' '}
              <span className="font-mono-tabular text-slate-300">2</span>, or{' '}
              <span className="font-mono-tabular text-slate-300">{prefix}vote 1</span>. Renders live on the OBS Poll overlay widget.
            </p>
          </div>
          {activePoll && !activePoll.closed && (
            <button
              type="button"
              onClick={() => void runGameAction('end-poll', onEndPoll)}
              disabled={busyGame !== null}
              className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-semibold text-rose-200 inline-flex items-center gap-1.5"
            >
              <Square className="w-3 h-3" />
              <span>End Poll &amp; Announce Winner</span>
            </button>
          )}
        </div>

        {activePoll && (
          <div className="p-4 rounded-xl bg-[#151722] border border-violet-500/30 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">{activePoll.question}</span>
              <span className="font-mono-tabular text-violet-300">
                {activePoll.totalVotes} votes {activePoll.closed ? '· Closed' : '· Live'}
              </span>
            </div>
            <div className="space-y-2">
              {activePoll.options.map((opt) => {
                const pct =
                  activePoll.totalVotes > 0
                    ? Math.round((opt.votes / activePoll.totalVotes) * 100)
                    : 0;
                return (
                  <div key={opt.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-200">
                      <span>
                        <span className="font-mono-tabular text-violet-400 mr-1.5">#{opt.id}</span>
                        {opt.label}
                      </span>
                      <span className="font-mono-tabular text-slate-400">
                        {opt.votes} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-black/40 overflow-hidden">
                      <div
                        className="h-full bg-violet-500 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const opts = pollOptionsText
              .split(/[,|]/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (!pollQuestion.trim() || opts.length < 2) return;
            await runGameAction('poll', () => onStartPoll(pollQuestion.trim(), opts));
            setPollQuestion('');
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-3"
        >
          <input
            type="text"
            value={pollQuestion}
            onChange={(e) => setPollQuestion(e.target.value)}
            placeholder="Poll question (e.g. What should we play next?)"
            className="md:col-span-5 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
          />
          <input
            type="text"
            value={pollOptionsText}
            onChange={(e) => setPollOptionsText(e.target.value)}
            placeholder="Options separated by commas (2–6)"
            className="md:col-span-5 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
          />
          <button
            type="submit"
            disabled={busyGame !== null || !pollQuestion.trim()}
            className="md:col-span-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Start Poll</span>
          </button>
        </form>
      </section>

      {/* Predictions & Chat Giveaways Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Point Betting Predictions */}
        <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Predictions &amp; Point Betting ({prefix}bet)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Zero-AI-quota parimutuel betting! Viewers bet with <code className="font-mono-tabular text-slate-200">{prefix}bet 1 100</code> or <code className="font-mono-tabular text-slate-200">{prefix}bet 2 250</code>.
            </p>
          </div>

          {activePrediction && activePrediction.status !== 'resolved' && activePrediction.status !== 'cancelled' ? (
            <div className="rounded-xl bg-[#151722] border border-amber-500/30 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">{activePrediction.question}</span>
                <span className="text-[11px] font-semibold uppercase text-amber-300">
                  {activePrediction.status}
                </span>
              </div>
              <div className="space-y-2 text-xs">
                {(() => {
                  const pool = activePrediction.options.reduce((sum, o) => sum + (o.totalPoints || 0), 0);
                  return activePrediction.options.map((opt, i) => {
                    const total = opt.totalPoints || 0;
                    const pct = pool > 0 ? Math.round((total / pool) * 100) : 0;
                    const barColor = i === 0 ? 'bg-blue-500' : 'bg-rose-500';
                    return (
                      <div key={opt.id} className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-slate-200">[{opt.id}] {opt.label}</span>
                          <span className="font-mono-tabular text-slate-300">
                            {total} {settings.currencyName} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#0B0C14] overflow-hidden">
                          <div className={`h-full ${barColor} transition-all duration-300`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {activePrediction.status === 'open' && (
                  <button
                    type="button"
                    onClick={() => void runGameAction('pred-lock', onLockPrediction)}
                    className="px-3 py-1.5 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/40 text-amber-200 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Lock className="w-3 h-3" />
                    <span>Lock Bets</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void runGameAction('pred-w1', () => onResolvePrediction(1))}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                >
                  Pay Winner [1]
                </button>
                <button
                  type="button"
                  onClick={() => void runGameAction('pred-w2', () => onResolvePrediction(2))}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                >
                  Pay Winner [2]
                </button>
                <button
                  type="button"
                  onClick={() => void runGameAction('pred-cancel', onCancelPrediction)}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-xs"
                >
                  Refund All
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!predQuestion.trim() || !predOpt1.trim() || !predOpt2.trim()) return;
                void runGameAction('pred-start', async () => {
                  await onStartPrediction(predQuestion.trim(), predOpt1.trim(), predOpt2.trim());
                  setPredQuestion('');
                });
              }}
              className="space-y-2.5"
            >
              <input
                type="text"
                value={predQuestion}
                onChange={(e) => setPredQuestion(e.target.value)}
                placeholder="Prediction (e.g. Will we clutch this match?)"
                className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={predOpt1}
                  onChange={(e) => setPredOpt1(e.target.value)}
                  placeholder="Option 1"
                  className="bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  value={predOpt2}
                  onChange={(e) => setPredOpt2(e.target.value)}
                  placeholder="Option 2"
                  className="bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={!predQuestion.trim() || busyGame !== null}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Start Prediction
              </button>
            </form>
          )}
        </section>

        {/* Chat Giveaways & Raffles */}
        <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Ticket className="w-4 h-4 text-emerald-400" />
              <span>Chat Giveaways &amp; Raffles</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Run keyword raffles with optional Subscriber/VIP luck multipliers and instant winner drawing or re-rolling.
            </p>
          </div>

          {activeGiveaway && activeGiveaway.active ? (
            <div className="rounded-xl bg-[#151722] border border-emerald-500/30 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">{activeGiveaway.title}</span>
                <span className="font-mono-tabular text-emerald-300">
                  {activeGiveaway.entries.length} entries · {activeGiveaway.subLuckMultiplier}x sub luck
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Keyword: <code className="font-mono-tabular text-white">{activeGiveaway.keyword}</code>
              </p>
              {activeGiveaway.winner && (
                <p className="text-xs font-semibold text-amber-200 bg-amber-500/15 border border-amber-500/30 rounded-lg px-3 py-2">
                  Winner: {activeGiveaway.winner.displayName}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void runGameAction('raffle-draw', onDrawGiveaway)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  {activeGiveaway.winner ? 'Re-roll Winner' : 'Draw Winner'}
                </button>
                <button
                  type="button"
                  onClick={() => void runGameAction('raffle-end', onEndGiveaway)}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 text-xs"
                >
                  End Giveaway
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!raffleTitle.trim()) return;
                void runGameAction('raffle-start', () =>
                  onStartGiveaway(raffleTitle.trim(), raffleKeyword.trim() || '!enter', raffleSubLuck),
                );
              }}
              className="space-y-2.5"
            >
              <input
                type="text"
                value={raffleTitle}
                onChange={(e) => setRaffleTitle(e.target.value)}
                placeholder="Giveaway prize title"
                className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={raffleKeyword}
                  onChange={(e) => setRaffleKeyword(e.target.value)}
                  placeholder="Keyword (e.g. !enter)"
                  className="bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono-tabular text-white"
                />
                <select
                  value={raffleSubLuck}
                  onChange={(e) => setRaffleSubLuck(Number(e.target.value))}
                  className="bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
                >
                  <option value={1}>1x Equal Luck</option>
                  <option value={2}>2x Sub / VIP Luck</option>
                  <option value={3}>3x Sub / VIP Luck</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={!raffleTitle.trim() || busyGame !== null}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Open Giveaway
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Zero-Quota Chat Mini-Games Reference */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <Dices className="w-4 h-4 text-violet-400" />
            <span>Free-Tier Chat Mini-Games (Zero AI Quota Used)</span>
          </h3>
          {activeHeist && activeHeist.status === 'recruiting' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-violet-300">
                Heist Recruiting: {activeHeist.participants.length} crew joined
              </span>
              <button
                type="button"
                onClick={() => void runGameAction('cancel-heist', onCancelHeist)}
                disabled={busyGame !== null}
                className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs text-rose-200 inline-flex items-center gap-1"
              >
                <Square className="w-3 h-3" />
                <span>Cancel & Refund</span>
              </button>
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          {[
            { cmd: `${prefix}slots <amount>`, desc: 'Spin the 3-reel slot machine for up to 5x jackpot.' },
            { cmd: `${prefix}roulette <amount>`, desc: '50/50 double-or-nothing point gamble.' },
            { cmd: `${prefix}heist <amount>`, desc: '20-second co-op bank heist with chat crew!' },
            { cmd: `${prefix}duel @user <amount>`, desc: 'Head-to-head point duel against another viewer.' },
          ].map((g) => (
            <div key={g.cmd} className="rounded-xl bg-[#151722] border border-white/8 p-3 space-y-1">
              <p className="font-mono-tabular font-semibold text-violet-300">{g.cmd}</p>
              <p className="text-[11px] text-slate-400">{g.desc}</p>
            </div>
          ))}
        </div>
      </section>
      </>
      )}

      {/* Counters & Quotes Sub-Tab */}
      {subTab === 'counters' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* Live Stream Counters */}
          <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
                <Hash className="w-4 h-4 text-rose-400" />
                <span>Live Counters ({prefix}deaths, {prefix}wins, Custom)</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Syncs live to your draggable OBS Counter widget. Mods can type <code className="font-mono-tabular text-slate-200">{prefix}deaths+</code> or say &ldquo;add a death&rdquo; via voice.
              </p>
            </div>

            <div className="space-y-2">
              {counters.map((c) => (
                <div
                  key={c.name}
                  className="flex items-center justify-between gap-3 bg-[#151722] border border-white/8 rounded-xl px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-white capitalize">{c.label}</p>
                    <p className="text-[11px] font-mono-tabular text-slate-400">{prefix}{c.name} / {prefix}{c.name}+</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void onAdjustCounter(c.name, -1)}
                      className="w-7 h-7 rounded-lg bg-white/8 hover:bg-white/15 text-white font-bold text-xs"
                    >
                      -1
                    </button>
                    <span className="font-mono-tabular text-lg font-bold text-violet-300 w-10 text-center">
                      {c.value}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onAdjustCounter(c.name, 1)}
                      className="w-7 h-7 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs"
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      onClick={() => void onAdjustCounter(c.name, undefined, 0)}
                      title="Reset to 0"
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    {c.name !== 'deaths' && c.name !== 'wins' && (
                      <button
                        type="button"
                        onClick={() => void onDeleteCounter(c.name)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newCounterName.trim()) return;
                void onAdjustCounter(newCounterName.trim(), undefined, 0).then(() => setNewCounterName(''));
              }}
              className="flex gap-2 pt-1"
            >
              <input
                type="text"
                value={newCounterName}
                onChange={(e) => setNewCounterName(e.target.value)}
                placeholder="New counter name (e.g. falls, clutches)"
                className="flex-1 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={!newCounterName.trim()}
                className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Add Counter
              </button>
            </form>
          </section>

          {/* Stream Quotes Database */}
          <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
                  <Quote className="w-4 h-4 text-blue-400" />
                  <span>Stream Quotes Database ({prefix}quote)</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Save iconic stream moments! Chat uses <code className="font-mono-tabular text-slate-200">{prefix}quote</code> or <code className="font-mono-tabular text-slate-200">{prefix}addquote &lt;text&gt;</code>.
                </p>
              </div>
              <span className="font-mono-tabular text-xs text-slate-400">{quotes.length} saved</span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!quoteText.trim()) return;
                void onAddQuote(quoteText.trim(), settings.streamGame).then(() => setQuoteText(''));
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
                placeholder="Add a memorable quote..."
                className="flex-1 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={!quoteText.trim()}
                className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Save Quote
              </button>
            </form>

            {quotes.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center border border-dashed border-white/10 rounded-xl">
                No quotes saved yet. Add one above or type {prefix}addquote in chat!
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {quotes.map((q) => (
                  <div
                    key={q.id}
                    className="flex items-start justify-between gap-2 bg-[#151722] border border-white/8 rounded-xl p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="text-white leading-relaxed">
                        <span className="font-mono-tabular text-blue-300 font-semibold mr-1.5">#{q.id}</span>
                        &ldquo;{q.text}&rdquo;
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {q.game ? `${q.game} · ` : ''}Added by {q.addedBy}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDeleteQuote(q.id)}
                      className="p-1 text-slate-500 hover:text-rose-300 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Song Requests Queue (inside media sub-tab) */}
      {subTab === 'media' && (
        <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
                <Music className="w-4 h-4 text-cyan-400" />
                <span>Song Requests &amp; Now Playing Queue ({prefix}sr)</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Viewers request tracks via <code className="font-mono-tabular text-slate-200">{prefix}sr &lt;song&gt;</code>, check <code className="font-mono-tabular text-slate-200">{prefix}song</code>, and see the active track on your OBS Now Playing widget.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({ songRequestsEnabled: !settings.songRequestsEnabled })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  settings.songRequestsEnabled !== false
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                    : 'bg-[#151722] border-white/10 text-slate-400'
                }`}
              >
                {settings.songRequestsEnabled !== false ? 'Requests Open' : 'Requests Paused'}
              </button>
              <button
                type="button"
                onClick={() => void onSkipSong()}
                disabled={songs.length === 0}
                className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Skip Track</span>
              </button>
              {songs.length > 0 && (
                <button
                  type="button"
                  onClick={() => void onClearSongs()}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 text-xs"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newSongTitle.trim()) return;
              void onAddSong(newSongTitle.trim()).then(() => setNewSongTitle(''));
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={newSongTitle}
              onChange={(e) => setNewSongTitle(e.target.value)}
              placeholder="Add song title or artist (e.g. Daft Punk - Harder Better Faster Stronger)"
              className="flex-1 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={!newSongTitle.trim()}
              className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              Add to Queue
            </button>
          </form>

          {songs.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center border border-dashed border-white/10 rounded-xl">
              Queue is empty. Add a track above or let viewers type {prefix}sr &lt;song&gt;.
            </p>
          ) : (
            <div className="space-y-2">
              {songs.map((song, idx) => (
                <div
                  key={song.id}
                  className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs ${
                    idx === 0
                      ? 'bg-cyan-500/12 border-cyan-500/35 text-white'
                      : 'bg-[#151722] border-white/8 text-slate-300'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="font-mono-tabular text-[11px] text-cyan-300 font-semibold shrink-0">
                      {idx === 0 ? 'NOW' : `#${idx + 1}`}
                    </span>
                    <span className="font-medium truncate">{song.title}</span>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    requested by {song.requestedBy}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Viewer Recognition & Leaderboard */}
      {subTab === 'viewers' && (
      <>
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Trophy className="w-4 h-4 text-violet-400" />
              <span>Viewer Recognition & Leaderboard</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Edit memory notes per viewer so Bruiser recalls inside jokes or lore. Viewers can type{' '}
              <span className="font-mono-tabular text-slate-300">{prefix}forgetme</span> anytime to clear their notes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() =>
                void onUpdateSettings({
                  autoLearnViewerMemory: !settings.autoLearnViewerMemory,
                })
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                settings.autoLearnViewerMemory
                  ? 'bg-violet-600/15 border-violet-500/40 text-violet-200'
                  : 'bg-[#151722] border-white/10 text-slate-400'
              }`}
              title="Automatically remember viewer mains, favorite games, or facts with zero extra AI calls"
            >
              <Brain className="w-3.5 h-3.5" />
              <span>{settings.autoLearnViewerMemory ? 'Auto-Learn Memory On' : 'Auto-Learn Off'}</span>
            </button>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={viewerSearch}
                onChange={(e) => setViewerSearch(e.target.value)}
                aria-label="Search viewers"
                placeholder="Search viewer or note..."
                className="w-52 bg-[#151722] border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
              />
            </div>
            <span className="font-mono-tabular text-xs text-slate-400 whitespace-nowrap">
              {filteredViewers.length}/{viewers.length} viewers
            </span>
          </div>
        </div>

        {filteredViewers.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-white/10 rounded-xl">
            <p className="text-sm text-slate-400">
              {viewers.length === 0
                ? 'No viewers tracked yet. Send a message in Live Studio or connect Twitch chat to populate the leaderboard.'
                : `No viewers match "${viewerSearch}".`}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Viewer</th>
                  <th className="py-2.5 pr-4 font-medium">Rank &amp; Role</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Watch Time</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Messages</th>
                  <th className="py-2.5 pr-4 font-medium text-right">{settings.currencyName}</th>
                  <th className="py-2.5 pr-4 font-medium">AI Memory Note</th>
                  <th className="py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-sm">
                {filteredViewers.map((v) => {
                  const key = `${v.platform}:${v.userId}`;
                  const isEditing = editingKey === key;
                  return (
                    <tr key={key} className="hover:bg-white/[0.02]">
                      <td className="py-3 pr-4 font-medium text-white">{v.displayName}</td>
                      <td className="py-3 pr-4 text-xs">
                        <span className="text-violet-300 font-semibold">{v.rank || 'Rookie'}</span>
                        <span className="text-slate-500 ml-1.5 capitalize">({v.role})</span>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono-tabular text-xs text-slate-300">
                        {formatWatchTime(v.watchMinutes)}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono-tabular text-slate-300">
                        {v.messageCount}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono-tabular text-violet-300">
                        {isEditing ? (
                          <input
                            type="number"
                            value={pointsDraft}
                            onChange={(e) => setPointsDraft(Number(e.target.value))}
                            className="w-24 bg-[#151722] border border-white/15 rounded px-2 py-1 text-right text-xs text-white"
                          />
                        ) : (
                          v.points
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-300 max-w-xs">
                        {isEditing ? (
                          <input
                            type="text"
                            value={notesDraft}
                            onChange={(e) => setNotesDraft(e.target.value)}
                            placeholder="e.g. Mains Viper, loves Elden Ring"
                            className="w-full bg-[#151722] border border-white/15 rounded px-2.5 py-1 text-xs text-white"
                          />
                        ) : (
                          <span className="text-slate-400">
                            {v.notes || 'No memory note saved'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleSaveViewer(v)}
                              className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-xs inline-flex items-center gap-1"
                            >
                              <Save className="w-3 h-3" />
                              <span>Save</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingKey(null)}
                              className="p-1 rounded bg-white/5 hover:bg-white/10 text-slate-300"
                              aria-label="Cancel edit"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditingViewer(v)}
                            className="px-2.5 py-1 rounded bg-[#151722] hover:bg-white/10 border border-white/10 text-xs text-slate-300"
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Custom Rewards */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
            <Gift className="w-4 h-4 text-blue-400" />
            <span>Custom Channel Rewards ({prefix}redeem)</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Viewers spend {settings.currencyName} in chat using{' '}
            <span className="font-mono-tabular text-slate-300">{prefix}redeem &lt;title&gt;</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rewards.map((r) => {
            const isEditing = editingRewardId === r.id;
            return (
              <div
                key={r.id}
                className={`p-4 rounded-xl border transition-colors ${
                  r.enabled
                    ? 'bg-[#151722] border-white/8'
                    : 'bg-[#12131C] border-white/5 opacity-65'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={editRewardTitle}
                        onChange={(e) => setEditRewardTitle(e.target.value)}
                        className="col-span-6 bg-[#0E0F17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                      <input
                        type="number"
                        min={1}
                        value={editRewardCost}
                        onChange={(e) => setEditRewardCost(Number(e.target.value))}
                        className="col-span-3 bg-[#0E0F17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-white"
                      />
                      <select
                        value={editRewardType}
                        onChange={(e) => setEditRewardType(e.target.value as ViewerReward['type'])}
                        className="col-span-3 bg-[#0E0F17] border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
                      >
                        <option value="shoutout">Shoutout</option>
                        <option value="tts">Voice</option>
                        <option value="challenge">Challenge</option>
                        <option value="custom">Custom</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      value={editRewardDesc}
                      onChange={(e) => setEditRewardDesc(e.target.value)}
                      className="w-full bg-[#0E0F17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingRewardId(null)}
                        className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveRewardEdit(r.id)}
                        className="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white inline-flex items-center gap-1"
                      >
                        <Save className="w-3 h-3" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-white truncate">{r.title}</h3>
                        <span aria-hidden="true" className="text-slate-600">
                          ·
                        </span>
                        <span className="font-mono-tabular text-xs text-violet-300 whitespace-nowrap">
                          {r.cost} {settings.currencyName}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{r.description}</p>
                      <p className="font-mono-tabular text-[11px] text-slate-500 mt-2">
                        Type: {r.type} · Redemptions: {r.redemptions} ·{' '}
                        {r.enabled ? 'Enabled' : 'Disabled'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onUpdateReward(r.id, { enabled: !r.enabled })}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                          r.enabled
                            ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                            : 'bg-white/5 border-white/10 text-slate-400'
                        }`}
                      >
                        {r.enabled ? 'On' : 'Off'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditingReward(r)}
                        className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/5"
                        title="Edit reward"
                        aria-label={`Edit ${r.title}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteReward(r.id)}
                        className="p-1.5 text-slate-500 hover:text-rose-300 rounded-lg hover:bg-white/5"
                        title="Delete reward"
                        aria-label={`Delete ${r.title}`}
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

        <form onSubmit={handleAddReward} className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2">
          <input
            type="text"
            value={rewardTitle}
            onChange={(e) => setRewardTitle(e.target.value)}
            placeholder="Reward title (e.g. Pick Next Weapon)"
            className="md:col-span-3 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
          />
          <input
            type="number"
            min={10}
            value={rewardCost}
            onChange={(e) => setRewardCost(Number(e.target.value))}
            placeholder="Cost"
            className="md:col-span-2 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono-tabular text-white focus:outline-none focus:border-violet-500"
          />
          <select
            value={rewardType}
            onChange={(e) => setRewardType(e.target.value as ViewerReward['type'])}
            className="md:col-span-2 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
          >
            <option value="shoutout">AI Shoutout</option>
            <option value="tts">Voice Reaction</option>
            <option value="challenge">Challenge</option>
            <option value="custom">Custom</option>
          </select>
          <input
            type="text"
            value={rewardDesc}
            onChange={(e) => setRewardDesc(e.target.value)}
            placeholder="What happens when redeemed?"
            className="md:col-span-3 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
          />
          <button
            type="submit"
            className="md:col-span-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Reward</span>
          </button>
        </form>
      </section>
      </>
      )}

      {/* Clip Library & Replay Gallery */}
      {subTab === 'media' && (
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Scissors className="w-4 h-4 text-emerald-400" />
              <span>Clip Library &amp; Replay Gallery</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Every clip created via &ldquo;clip that&rdquo;, {prefix}clip, Stream Deck, or Studio toolbar is archived here.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-slate-400">{clips.length} saved clips</span>
        </div>

        {clips.length === 0 ? (
          <div className="py-8 text-center border border-dashed border-white/10 rounded-xl">
            <p className="text-sm text-slate-400">
              No clips saved yet. Trigger a clip from Live Studio, voice command, or Stream Deck while live on Twitch.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {clips.map((clip) => (
              <div
                key={clip.id}
                className="p-4 rounded-xl bg-[#151722] border border-white/8 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white truncate">
                      #{clip.channel} · by {clip.createdBy}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                      {new Date(clip.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs font-mono-tabular text-emerald-300 truncate">{clip.url}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(clip.url);
                      setCopiedClipId(clip.id);
                      window.setTimeout(() => setCopiedClipId(null), 1600);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 inline-flex items-center gap-1"
                  >
                    {copiedClipId === clip.id ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedClipId === clip.id ? 'Copied' : 'Copy Link'}</span>
                  </button>
                  <a
                    href={clip.editUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Trim on Twitch</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void onRepostClip(clip)}
                    className="px-2.5 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/35 text-violet-200 inline-flex items-center gap-1"
                  >
                    <Send className="w-3 h-3" />
                    <span>Post in Chat</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      )}
    </div>
  );
}
