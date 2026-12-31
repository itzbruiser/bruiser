import { useState } from 'react';
import { Gift, HelpCircle, Plus, Save, Trash2, Trophy, Zap } from 'lucide-react';
import type {
  ActiveTrivia,
  BruiserSettings,
  ViewerProfile,
  ViewerReward,
} from '../types/bruiser.ts';

interface ViewersGamesTabProps {
  settings: BruiserSettings;
  viewers: ViewerProfile[];
  rewards: ViewerReward[];
  activeTrivia: ActiveTrivia | null;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onUpdateViewer: (viewer: ViewerProfile, notes: string, points: number) => Promise<void>;
  onCreateReward: (reward: {
    title: string;
    cost: number;
    description: string;
    type: ViewerReward['type'];
  }) => Promise<void>;
  onDeleteReward: (id: number) => Promise<void>;
  onStartTrivia: () => Promise<void>;
  onTriggerEvent: () => Promise<void>;
}

export function ViewersGamesTab({
  settings,
  viewers,
  rewards,
  activeTrivia,
  onUpdateSettings,
  onUpdateViewer,
  onCreateReward,
  onDeleteReward,
  onStartTrivia,
  onTriggerEvent,
}: ViewersGamesTabProps) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [pointsDraft, setPointsDraft] = useState(0);

  const [rewardTitle, setRewardTitle] = useState('');
  const [rewardCost, setRewardCost] = useState(250);
  const [rewardDesc, setRewardDesc] = useState('');
  const [rewardType, setRewardType] = useState<ViewerReward['type']>('custom');
  const [busyGame, setBusyGame] = useState<string | null>(null);

  const startEditingViewer = (v: ViewerProfile) => {
    setEditingKey(`${v.platform}:${v.userId}`);
    setNotesDraft(v.notes);
    setPointsDraft(v.points);
  };

  const handleSaveViewer = async (v: ViewerProfile) => {
    await onUpdateViewer(v, notesDraft, pointsDraft);
    setEditingKey(null);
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
    <div className="space-y-6">
      {/* Interactive Games & Currency Settings */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Chat Games & Loyalty Economy</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Customize your channel currency and launch AI-hosted trivia or stream events.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => runGameAction('trivia', onStartTrivia)}
              disabled={busyGame !== null}
              className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{busyGame === 'trivia' ? 'Generating...' : 'Launch AI Trivia'}</span>
            </button>
            <button
              type="button"
              onClick={() => runGameAction('event', onTriggerEvent)}
              disabled={busyGame !== null}
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{busyGame === 'event' ? 'Generating...' : 'Trigger Challenge'}</span>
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
              value={settings.currencyName}
              onChange={(e) =>
                void onUpdateSettings({ currencyName: e.target.value || 'Bruiser Bucks' })
              }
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
              value={settings.pointsPerMessage}
              onChange={(e) =>
                void onUpdateSettings({ pointsPerMessage: Math.max(0, Number(e.target.value)) })
              }
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        {activeTrivia && (
          <div className="p-4 rounded-xl bg-[#151722] border border-blue-500/30 space-y-1">
            <div className="flex items-center justify-between text-xs text-blue-300 font-medium">
              <span>Current Trivia · {activeTrivia.category}</span>
              <span className="font-mono-tabular">
                {activeTrivia.answeredBy
                  ? `Won by ${activeTrivia.answeredBy}`
                  : `Reward: +${activeTrivia.rewardPoints} ${settings.currencyName}`}
              </span>
            </div>
            <p className="text-sm font-medium text-white">{activeTrivia.question}</p>
            <p className="text-xs text-slate-400">
              Answer: <span className="text-slate-200">{activeTrivia.answer}</span> · Hint:{' '}
              {activeTrivia.hint}
            </p>
          </div>
        )}
      </section>

      {/* Viewer Recognition & Leaderboard */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Trophy className="w-4 h-4 text-violet-400" />
              <span>Viewer Recognition & Leaderboard</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Edit memory notes per viewer so Bruiser recalls inside jokes, favorite games, or lore.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-slate-400">
            {viewers.length} tracked viewers
          </span>
        </div>

        {viewers.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-white/10 rounded-xl">
            <p className="text-sm text-slate-400">
              No viewers tracked yet. Send a message in Live Studio or connect Twitch chat to populate the leaderboard.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Viewer</th>
                  <th className="py-2.5 pr-4 font-medium">Role</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Messages</th>
                  <th className="py-2.5 pr-4 font-medium text-right">{settings.currencyName}</th>
                  <th className="py-2.5 pr-4 font-medium">AI Memory Note</th>
                  <th className="py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-sm">
                {viewers.map((v) => {
                  const key = `${v.platform}:${v.userId}`;
                  const isEditing = editingKey === key;
                  return (
                    <tr key={key} className="hover:bg-white/[0.02]">
                      <td className="py-3 pr-4 font-medium text-white">{v.displayName}</td>
                      <td className="py-3 pr-4 text-xs text-slate-400 capitalize">{v.role}</td>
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
                          <button
                            type="button"
                            onClick={() => void handleSaveViewer(v)}
                            className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-xs inline-flex items-center gap-1"
                          >
                            <Save className="w-3 h-3" />
                            <span>Save</span>
                          </button>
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
            <span>Custom Channel Rewards (!redeem)</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Viewers spend {settings.currencyName} in chat using <span className="font-mono-tabular text-slate-300">!redeem &lt;title&gt;</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rewards.map((r) => (
            <div
              key={r.id}
              className="p-4 rounded-xl bg-[#151722] border border-white/8 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-white">{r.title}</h3>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-mono-tabular text-xs text-violet-300">
                    {r.cost} {settings.currencyName}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">{r.description}</p>
                <p className="font-mono-tabular text-[11px] text-slate-500 mt-2">
                  Type: {r.type} · Redemptions: {r.redemptions}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onDeleteReward(r.id)}
                className="p-1.5 text-slate-500 hover:text-rose-300 rounded-lg hover:bg-white/5"
                title="Delete reward"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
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
    </div>
  );
}
