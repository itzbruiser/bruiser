import { useState } from 'react';
import { Activity, Plus, ShieldAlert, Terminal, Trash2 } from 'lucide-react';
import type {
  BruiserSettings,
  CustomCommand,
  UsageLogEntry,
  UsageSummary,
} from '../types/bruiser.ts';

interface ModerationCommandsTabProps {
  settings: BruiserSettings;
  commands: CustomCommand[];
  usage: UsageSummary;
  usageLogs: UsageLogEntry[];
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onSaveCommand: (cmd: { name: string; response: string; cooldownSec: number }) => Promise<void>;
  onDeleteCommand: (name: string) => Promise<void>;
}

export function ModerationCommandsTab({
  settings,
  commands,
  usage,
  usageLogs,
  onUpdateSettings,
  onSaveCommand,
  onDeleteCommand,
}: ModerationCommandsTabProps) {
  const [cmdName, setCmdName] = useState('');
  const [cmdResponse, setCmdResponse] = useState('');
  const [cmdCooldown, setCmdCooldown] = useState(5);

  const handleAddCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdName.trim() || !cmdResponse.trim()) return;
    await onSaveCommand({
      name: cmdName.trim().replace(/^!+/, '').toLowerCase(),
      response: cmdResponse.trim(),
      cooldownSec: cmdCooldown,
    });
    setCmdName('');
    setCmdResponse('');
  };

  return (
    <div className="space-y-6">
      {/* Safety & Moderation */}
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
            {settings.emergencyMuted ? 'Emergency Mute Active — Click to Restore' : 'Emergency AI Shutdown'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300" htmlFor="blocked-words-input">
              Blocked Words (comma-separated)
            </label>
            <input
              id="blocked-words-input"
              type="text"
              value={settings.blockedWords}
              onChange={(e) => void onUpdateSettings({ blockedWords: e.target.value })}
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
              value={settings.restrictedTopics}
              onChange={(e) => void onUpdateSettings({ restrictedTopics: e.target.value })}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="global-cd-input">
              Global Cooldown (sec)
            </label>
            <input
              id="global-cd-input"
              type="number"
              min={0}
              max={120}
              value={settings.globalCooldownSec}
              onChange={(e) =>
                void onUpdateSettings({ globalCooldownSec: Number(e.target.value) })
              }
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="user-cd-input">
              Per-User Cooldown (sec)
            </label>
            <input
              id="user-cd-input"
              type="number"
              min={0}
              max={300}
              value={settings.userCooldownSec}
              onChange={(e) =>
                void onUpdateSettings({ userCooldownSec: Number(e.target.value) })
              }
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
              value={settings.floodMaxMessages}
              onChange={(e) =>
                void onUpdateSettings({ floodMaxMessages: Number(e.target.value) })
              }
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400" htmlFor="flood-win-input">
              Flood Window (sec)
            </label>
            <input
              id="flood-win-input"
              type="number"
              min={2}
              max={120}
              value={settings.floodWindowSec}
              onChange={(e) =>
                void onUpdateSettings({ floodWindowSec: Number(e.target.value) })
              }
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
        </div>
      </section>

      {/* Custom Chat Commands */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
            <Terminal className="w-4 h-4 text-violet-400" />
            <span>Custom Chat Commands</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Supports <span className="font-mono-tabular text-slate-300">{'{user}'}</span>,{' '}
            <span className="font-mono-tabular text-slate-300">{'{channel}'}</span>, and{' '}
            <span className="font-mono-tabular text-slate-300">{'{args}'}</span> variables. Also editable in chat via !addcmd / !delcmd.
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
                <th className="py-2.5 font-medium text-right">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-sm">
              {commands.map((cmd) => (
                <tr key={cmd.name} className="hover:bg-white/[0.02]">
                  <td className="py-3 pr-4 font-mono-tabular text-violet-300">!{cmd.name}</td>
                  <td className="py-3 pr-4 text-slate-200">{cmd.response}</td>
                  <td className="py-3 pr-4 text-right font-mono-tabular text-slate-400">
                    {cmd.cooldownSec}s
                  </td>
                  <td className="py-3 pr-4 text-right font-mono-tabular text-slate-300">
                    {cmd.usageCount}
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void onDeleteCommand(cmd.name)}
                      className="p-1.5 text-slate-500 hover:text-rose-300 rounded-lg hover:bg-white/5"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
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

      {/* AI Usage Telemetry */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-400" />
              <span>Gemini API Usage Telemetry</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Real request latency and token metrics logged directly in SQLite.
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
            No Gemini API requests logged yet.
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
    </div>
  );
}
