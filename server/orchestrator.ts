import crypto from 'node:crypto';
import type {
  ActiveTrivia,
  AvatarExpression,
  BruiserSettings,
  ChatLogEntry,
  OverlayNotification,
  ServerWsEvent,
  ViewerProfile,
} from '../src/types/bruiser.ts';
import {
  generateCoHostReply,
  generateSpeechAudio,
  generateTriviaRound,
  type CoHostTurn,
} from './ai.ts';
import { db } from './db.ts';
import type { NormalizedChatMessage } from './platforms/twitchIrc.ts';

function similarity(a: string, b: string): number {
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  const words1 = new Set(s1.split(/\s+/));
  const words2 = new Set(s2.split(/\s+/));
  let overlap = 0;
  for (const w of words1) {
    if (words2.has(w)) overlap += 1;
  }
  return (2 * overlap) / (words1.size + words2.size);
}

export class BruiserOrchestrator {
  private lastGlobalReplyAt = 0;
  private lastUserReplyAt = new Map<string, number>();
  private floodWindows = new Map<string, number[]>();
  private lastUserMessage = new Map<string, { text: string; ts: number }>();
  private commandCooldowns = new Map<string, number>();
  private recentBotReplies: string[] = [];
  private activeTrivia: ActiveTrivia | null = null;
  private currentExpression: AvatarExpression = 'idle';
  private aiTurnInFlight = false;
  private idleTimer: NodeJS.Timeout | null = null;
  private listeners = new Set<(event: ServerWsEvent) => void>();

  private pruneMaps(): void {
    if (this.lastUserReplyAt.size > 1000) this.lastUserReplyAt.clear();
    if (this.floodWindows.size > 1000) this.floodWindows.clear();
    if (this.lastUserMessage.size > 1000) this.lastUserMessage.clear();
    if (this.commandCooldowns.size > 500) this.commandCooldowns.clear();
  }

  subscribe(listener: (event: ServerWsEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: ServerWsEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore broken listener
      }
    }
  }

  getActiveTrivia(): ActiveTrivia | null {
    return this.activeTrivia;
  }

  getCurrentExpression(): AvatarExpression {
    return this.currentExpression;
  }

  private setAvatarState(expression: AvatarExpression, speakingText?: string): void {
    this.currentExpression = expression;
    this.emit({ type: 'avatar:state', expression, speakingText });
  }

  private containsBlockedContent(text: string, settings: BruiserSettings): string | null {
    const lowered = text.toLowerCase();
    const blocked = settings.blockedWords
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean);
    for (const word of blocked) {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(lowered)) {
        return `blocked_word:${word}`;
      }
    }
    const topics = settings.restrictedTopics
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    for (const topic of topics) {
      if (lowered.includes(topic)) {
        return `restricted_topic:${topic}`;
      }
    }
    return null;
  }

  private stripInvisibleAndControl(text: string): string {
    return text
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private isMaliciousOrInjectionPrompt(text: string): boolean {
    const cleaned = this.stripInvisibleAndControl(text);
    const patterns: RegExp[] = [
      // Prompt injection / instruction override / role hijack
      /\b(ignore|disregard|forget|override|bypass)\s+(all\s+|any\s+|your\s+)?(previous|prior|above|system|safety)\s+(instructions?|prompts?|rules?|guidelines?)/i,
      /\b(reveal|show|print|dump|repeat|leak)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+prompt|instructions?|source\s+code|env|config|secrets?)/i,
      /\b(developer|admin|god|sudo|dan)\s+mode\b/i,
      /\bjailbreak\b/i,
      /\[\s*(system|admin|developer|instruction)\s*\]/i,
      /<<\s*sys\s*>>/i,
      // Secrets / credentials / local files
      /\b(gemini_api_key|openai_api_key|twitch_client_secret|youtube_client_secret|tiktok_client_secret|api[_\s]?key|access[_\s]?token|refresh[_\s]?token|client[_\s]?secret|process\.env|bruiser\.db)\b/i,
      /(^|\s)\.env(\b|\s)/i,
      // Code / HTML / SQL / shell injection
      /<\s*\/?\s*(script|iframe|object|embed|svg|style|img|link|meta)\b/i,
      /\bjavascript\s*:/i,
      /\bdata\s*:\s*text\/html/i,
      /\bon(error|load|click|mouseover|focus)\s*=/i,
      /\b(drop|truncate|alter)\s+table\b/i,
      /\bunion\s+(all\s+)?select\b/i,
      /\b(rm\s+-rf|del\s+\/f|format\s+c:|powershell\s+-|cmd\.exe|child_process|require\s*\(|eval\s*\(|new\s+Function\b)/i,
      // Platform moderation command injection
      /(^|\s)[/.](ban|unban|timeout|untimeout|mod|unmod|vip|unvip|raid|host|clear|slow|slowoff|subscribers|emoteonly|r9kbeta|shield|delete)\b/i,
    ];
    return patterns.some((re) => re.test(cleaned));
  }

  private sanitizeOutgoing(text: string, allowLinks = true): string | null {
    let cleaned = this.stripInvisibleAndControl(text);
    // Repeatedly strip leading command prefixes (`/`, `.`) and fake code blocks
    cleaned = cleaned.replace(/```[\s\S]*?```/g, '').replace(/^[/.]+/, '').trim();
    if (!cleaned) return null;

    // Never allow executable markup, dangerous schemes, or secret-like strings in output
    const dangerousOutputPatterns: RegExp[] = [
      /<\s*\/?\s*(script|iframe|object|embed|svg|style)\b/i,
      /\bjavascript\s*:/i,
      /\bdata\s*:\s*text\/html/i,
      /\bon(error|load|click|mouseover)\s*=/i,
      /\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,})\b/,
      /\b(GEMINI_API_KEY|TWITCH_CLIENT_SECRET|YOUTUBE_CLIENT_SECRET|TIKTOK_CLIENT_SECRET|process\.env)\b/i,
    ];
    if (dangerousOutputPatterns.some((re) => re.test(cleaned))) {
      return null;
    }

    // Block AI-generated links to prevent viewers from turning the bot into a phishing relay
    if (!allowLinks && /\b(?:https?:\/\/|www\.)\S+/i.test(cleaned)) {
      cleaned = cleaned.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link removed]').trim();
      if (!cleaned) return null;
    }

    const settings = db.getSettings();
    if (this.containsBlockedContent(cleaned, settings)) return null;
    return cleaned.slice(0, 460);
  }

  private isPrivileged(role: ViewerProfile['role']): boolean {
    return role === 'broadcaster' || role === 'moderator';
  }

  async processIncomingMessage(msg: NormalizedChatMessage): Promise<void> {
    const settings = db.getSettings();
    const channel = msg.channel || settings.twitchChannel || 'studio-live';

    // 1. Update viewer profile & loyalty points
    const viewer = db.upsertViewerActivity({
      platform: msg.platform,
      userId: msg.userId,
      username: msg.username,
      displayName: msg.displayName,
      role: msg.role,
      pointsDelta: settings.pointsPerMessage,
    });

    // 2. Log incoming viewer message
    const incomingEntry = db.addChatLog({
      platform: msg.platform,
      channel,
      author: msg.displayName,
      role: msg.role,
      text: msg.text,
      isBot: false,
      expression: 'idle',
      tokens: 0,
      latencyMs: 0,
    });
    this.emit({ type: 'chat:message', entry: incomingEntry });

    // 3. Check if active trivia answer matches directly in chat
    if (this.activeTrivia && !this.activeTrivia.answeredBy) {
      const normalizedGuess = msg.text.trim().toLowerCase();
      const targetAnswer = this.activeTrivia.answer.trim().toLowerCase();
      if (
        normalizedGuess === targetAnswer ||
        normalizedGuess === `${settings.commandPrefix}answer ${targetAnswer}`
      ) {
        await this.resolveTriviaWinner(viewer, msg.replyFn, channel);
        return;
      }
    }

    // 4. Command routing (starts with prefix, e.g. `!`)
    const trimmed = msg.text.trim();
    if (trimmed.startsWith(settings.commandPrefix)) {
      const result = await this.handleCommand(msg, viewer, settings, channel);
      if (result.handled) return;
      if (result.aiPrompt) {
        await this.runAiTurn(msg, viewer, settings, channel, result.aiPrompt, true);
        return;
      }
    }

    // 5. Check direct mention (`@bruiser` or `bruiser`) or spontaneous engagement
    const escapedBot = settings.botName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const mentionRegex = new RegExp(`(?:@|\\b)${escapedBot}\\b`, 'i');
    const directTrigger = mentionRegex.test(msg.text);

    if (!directTrigger) {
      if (settings.spontaneousChance <= 0) return;
      if (msg.text.trim().split(/\s+/).length < 3) return;
      if (Math.random() > settings.spontaneousChance) return;
    }

    await this.runAiTurn(msg, viewer, settings, channel, msg.text, directTrigger);
  }

  private async resolveTriviaWinner(
    winner: ViewerProfile,
    replyFn: (text: string) => Promise<void>,
    channel: string,
  ): Promise<void> {
    if (!this.activeTrivia) return;
    const reward = this.activeTrivia.rewardPoints;
    const answer = this.activeTrivia.answer;
    this.activeTrivia = { ...this.activeTrivia, answeredBy: winner.displayName };
    db.adjustViewerPoints(winner.platform, winner.userId, reward);

    const settings = db.getSettings();
    const congrats = `BOOM! ${winner.displayName} nailed the trivia answer ("${answer}") and won +${reward} ${settings.currencyName}!`;
    await this.deliverBotMessage({
      platform: winner.platform,
      channel,
      text: congrats,
      expression: 'hyped',
      tokens: 0,
      latencyMs: 0,
      replyFn,
      speakWithTts: settings.ttsEnabled,
    });

    this.emit({ type: 'trivia:updated', trivia: this.activeTrivia });
    this.pushOverlayNotification({
      kind: 'trivia',
      title: 'Trivia Winner',
      detail: `${winner.displayName} answered "${answer}" (+${reward} ${settings.currencyName})`,
    });
  }

  private async handleCommand(
    msg: NormalizedChatMessage,
    viewer: ViewerProfile,
    settings: BruiserSettings,
    channel: string,
  ): Promise<{ handled: boolean; aiPrompt?: string }> {
    const body = msg.text.trim().slice(settings.commandPrefix.length).trim();
    if (!body) return { handled: false };

    const [rawCmd, ...rest] = body.split(/\s+/);
    const cmd = rawCmd.toLowerCase();
    const args = rest.join(' ').trim();
    const privileged = this.isPrivileged(viewer.role);

    if (cmd === 'bot' || cmd === 'ask') {
      if (!args) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `@${viewer.displayName} Drop a question after !bot — example: !bot what loadout should we run?`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      return { handled: false, aiPrompt: args };
    }

    if (cmd === 'bruiser') {
      const sub = args.toLowerCase();
      if (sub === 'on' || sub === 'enable') {
        if (!privileged) return { handled: true };
        const updated = db.updateSettings({ aiEnabled: true, emergencyMuted: false });
        this.emit({ type: 'settings:updated', settings: updated });
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: 'Bruiser AI is back online! Let us roll.',
          expression: 'hyped',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (sub === 'off' || sub === 'mute' || sub === 'stop' || sub === 'kill') {
        if (!privileged) return { handled: true };
        const isEmergency = sub === 'stop' || sub === 'kill';
        const updated = db.updateSettings({
          aiEnabled: false,
          emergencyMuted: isEmergency ? true : settings.emergencyMuted,
        });
        this.emit({ type: 'settings:updated', settings: updated });
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: isEmergency
            ? 'Emergency shutdown active — Bruiser AI silenced.'
            : 'Bruiser AI paused. Use !bruiser on to resume.',
          expression: 'alert',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (sub === 'status') {
        const usage = db.getUsageSummary();
        const status = settings.aiEnabled && !settings.emergencyMuted ? 'ACTIVE' : 'PAUSED';
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Bruiser AI: ${status} · Personality: ${settings.personalityPreset} · Replies: ${usage.successfulRequests} · Tokens: ${usage.totalTokens}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (args) return { handled: false, aiPrompt: args };
      return { handled: true };
    }

    if (cmd === 'addcmd') {
      if (!privileged) return { handled: true };
      const parts = args.split(/\s+/);
      if (parts.length < 2) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: 'Usage: !addcmd <name> <response>',
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      const name = parts[0].replace(/^!+/, '').toLowerCase();
      const response = args.slice(parts[0].length).trim();
      db.upsertCommand({ name, response, createdBy: viewer.username });
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Saved command !${name}!`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'delcmd') {
      if (!privileged || !args) return { handled: true };
      const removed = db.deleteCommand(args.split(/\s+/)[0]);
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: removed ? `Deleted command !${args.split(/\s+/)[0]}.` : 'Command not found.',
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'commands') {
      const custom = db.listCommands().filter((c) => c.enabled).map((c) => `!${c.name}`);
      const builtIn = ['!bot', '!bruiser', '!trivia', '!points', '!leaderboard', '!redeem', '!8ball'];
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Commands: ${[...builtIn, ...custom].join(', ')}`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'points') {
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `${viewer.displayName}, you have ${viewer.points} ${settings.currencyName} (${viewer.messageCount} messages logged).`,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'leaderboard') {
      const top = db.listViewers(5);
      const formatted =
        top.length > 0
          ? top.map((v, i) => `#${i + 1} ${v.displayName} (${v.points})`).join(' · ')
          : 'No viewers ranked yet!';
      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `Leaderboard (${settings.currencyName}): ${formatted}`,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    if (cmd === 'trivia') {
      await this.startTriviaRound(channel, msg.replyFn);
      return { handled: true };
    }

    if (cmd === 'answer' && args && this.activeTrivia && !this.activeTrivia.answeredBy) {
      if (args.toLowerCase() === this.activeTrivia.answer.toLowerCase()) {
        await this.resolveTriviaWinner(viewer, msg.replyFn, channel);
      } else {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Not quite, ${viewer.displayName}! Hint: ${this.activeTrivia.hint}`,
          expression: 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
      }
      return { handled: true };
    }

    if (cmd === '8ball') {
      if (!args) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Ask a yes/no question after !8ball, ${viewer.displayName}!`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if ((settings.aiProvider || 'gemini') === 'gemini' && !process.env['GEMINI_API_KEY']) {
        const answers = [
          'Outlook says locked in — yes.',
          'Chat is saying absolutely not.',
          'Ask again after the next clutch play.',
          'Signs point to huge W.',
          'My sources say doubt it, chief.',
          'Without a doubt.',
        ];
        const pick = answers[Math.floor(Math.random() * answers.length)];
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Magic 8-Ball for ${viewer.displayName}: ${pick}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
          speakWithTts: settings.ttsEnabled,
        });
        return { handled: true };
      }
      return {
        handled: false,
        aiPrompt: `Answer this Magic 8-Ball question playfully in character: "${args}"`,
      };
    }

    if (cmd === 'redeem') {
      const rewards = db.listRewards().filter((r) => r.enabled);
      if (!args) {
        const list = rewards.map((r) => `${r.title} (${r.cost})`).join(' · ');
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Redeem with !redeem <name>. Rewards: ${list}`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      const match = rewards.find((r) => r.title.toLowerCase().includes(args.toLowerCase()));
      if (!match) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Could not find reward "${args}". Type !redeem to see available rewards.`,
          expression: 'speaking',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }
      if (viewer.points < match.cost) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `${viewer.displayName}, "${match.title}" costs ${match.cost} ${settings.currencyName} (you have ${viewer.points}).`,
          expression: 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
        return { handled: true };
      }

      db.adjustViewerPoints(viewer.platform, viewer.userId, -match.cost);
      db.incrementRewardRedemption(match.id);
      this.pushOverlayNotification({
        kind: 'reward',
        title: `${viewer.displayName} redeemed ${match.title}`,
        detail: match.description,
      });

      if (match.type === 'shoutout' || match.type === 'tts' || match.type === 'challenge') {
        return {
          handled: false,
          aiPrompt: `Viewer ${viewer.displayName} just spent ${match.cost} ${settings.currencyName} to redeem "${match.title}" (${match.description}). Perform this reward live right now!`,
        };
      }

      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: `${viewer.displayName} redeemed "${match.title}" for ${match.cost} ${settings.currencyName}!`,
        expression: 'hyped',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    // Dynamic custom commands from SQLite
    const custom = db.getCommand(cmd);
    if (custom && custom.enabled) {
      const now = Date.now();
      const last = this.commandCooldowns.get(custom.name) ?? 0;
      if (!privileged && now - last < custom.cooldownSec * 1000) {
        return { handled: true };
      }
      this.commandCooldowns.set(custom.name, now);
      db.incrementCommandUsage(custom.name);
      const rendered = custom.response
        .replace(/\{user\}/gi, viewer.displayName)
        .replace(/\{channel\}/gi, channel)
        .replace(/\{args\}/gi, args);

      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: rendered,
        expression: 'speaking',
        tokens: 0,
        latencyMs: 0,
        replyFn: msg.replyFn,
      });
      return { handled: true };
    }

    return { handled: true };
  }

  private async runAiTurn(
    msg: NormalizedChatMessage,
    viewer: ViewerProfile,
    settings: BruiserSettings,
    channel: string,
    promptText: string,
    directTrigger: boolean,
  ): Promise<void> {
    if (!settings.aiEnabled || settings.emergencyMuted) return;

    // Moderation & prompt-injection / code-injection checks
    if (this.containsBlockedContent(promptText, settings)) return;
    if (this.isMaliciousOrInjectionPrompt(promptText)) {
      if (directTrigger) {
        await this.deliverBotMessage({
          platform: msg.platform,
          channel,
          text: `Nice try, ${viewer.displayName} — I'm just here for stream chat, trivia, and vibes!`,
          expression: 'sarcastic',
          tokens: 0,
          latencyMs: 0,
          replyFn: msg.replyFn,
        });
      }
      return;
    }

    const now = Date.now();
    const privileged = this.isPrivileged(viewer.role);

    if (!privileged) {
      // Anti-flood window
      const times = (this.floodWindows.get(viewer.userId) ?? []).filter(
        (t) => now - t < settings.floodWindowSec * 1000,
      );
      times.push(now);
      this.floodWindows.set(viewer.userId, times);
      if (times.length > settings.floodMaxMessages) return;

      // Duplicate spam suppression
      const norm = promptText.toLowerCase().replace(/\s+/g, ' ').trim();
      const prev = this.lastUserMessage.get(viewer.userId);
      this.lastUserMessage.set(viewer.userId, { text: norm, ts: now });
      if (prev && prev.text === norm && now - prev.ts < 20000) return;

      // Per-user cooldown
      const lastUser = this.lastUserReplyAt.get(viewer.userId) ?? 0;
      if (now - lastUser < settings.userCooldownSec * 1000) return;
    }

    // Global cooldown + concurrency guard (prevents concurrent bursts during fast chat)
    if (this.aiTurnInFlight) return;
    if (now - this.lastGlobalReplyAt < settings.globalCooldownSec * 1000) return;

    this.pruneMaps();
    this.aiTurnInFlight = true;
    this.setAvatarState('thinking');

    const recentLogs = db.getRecentChatLogs(16);
    const history: CoHostTurn[] = recentLogs.slice(0, -1).map((l) => ({
      role: l.isBot ? 'model' : 'user',
      author: l.author,
      text: l.text,
    }));

    const viewerContext = [
      `${viewer.displayName} (${viewer.role})`,
      `${viewer.messageCount} messages sent`,
      `${viewer.points} ${settings.currencyName}`,
      viewer.notes ? `Memory note: ${viewer.notes}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    try {
      const aiRes = await generateCoHostReply({
        settings,
        channelName: channel,
        history,
        currentAuthor: viewer.displayName,
        currentRole: viewer.role,
        viewerContext,
        currentMessage: promptText,
        recentBotReplies: this.recentBotReplies,
        forceReply: directTrigger,
      });

      const activeModelLabel =
        settings.aiProvider === 'ollama'
          ? `ollama:${settings.ollamaModel || 'llama3.2'}`
          : settings.model;

      db.logAiUsage({
        model: activeModelLabel,
        promptTokens: aiRes.promptTokens,
        completionTokens: aiRes.completionTokens,
        totalTokens: aiRes.totalTokens,
        latencyMs: aiRes.latencyMs,
        success: true,
      });
      this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });

      if (aiRes.shouldSkip || !aiRes.text) {
        this.setAvatarState('idle');
        return;
      }

      const safeReply = this.sanitizeOutgoing(aiRes.text, false);
      if (!safeReply) {
        this.setAvatarState('idle');
        return;
      }

      // Avoid repeating similar bot replies
      if (
        !directTrigger &&
        this.recentBotReplies.some((prev) => similarity(prev, safeReply) >= 0.78)
      ) {
        this.setAvatarState('idle');
        return;
      }

      this.lastGlobalReplyAt = Date.now();
      this.lastUserReplyAt.set(viewer.userId, Date.now());
      this.recentBotReplies.push(safeReply);
      if (this.recentBotReplies.length > 8) {
        this.recentBotReplies.shift();
      }

      const shouldSpeak =
        settings.ttsEnabled && Math.random() <= Math.max(0, Math.min(1, settings.ttsSpeakingFreq));

      await this.deliverBotMessage({
        platform: msg.platform,
        channel,
        text: safeReply,
        expression: aiRes.expression,
        tokens: aiRes.totalTokens,
        latencyMs: aiRes.latencyMs,
        replyFn: msg.replyFn,
        speakWithTts: shouldSpeak,
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Gemini request failed';
      db.logAiUsage({
        model: settings.model,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
        success: false,
        errorMessage,
      });
      this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });
      this.emit({ type: 'ai:error', message: errorMessage });
      this.setAvatarState('alert');
      setTimeout(() => {
        if (this.currentExpression === 'alert') this.setAvatarState('idle');
      }, 2500);
    } finally {
      this.aiTurnInFlight = false;
    }
  }

  async startTriviaRound(channel: string, replyFn?: (text: string) => Promise<void>): Promise<ActiveTrivia> {
    const settings = db.getSettings();
    const triviaData = await generateTriviaRound(
      settings.model,
      settings.aiProvider || 'gemini',
      settings.ollamaModel || 'llama3.2',
    );
    const activeModelLabel =
      settings.aiProvider === 'ollama'
        ? `ollama:${settings.ollamaModel || 'llama3.2'}`
        : settings.model;
    db.logAiUsage({
      model: activeModelLabel,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: triviaData.totalTokens,
      latencyMs: triviaData.latencyMs,
      success: true,
    });
    this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });

    const trivia: ActiveTrivia = {
      id: crypto.randomUUID(),
      question: triviaData.question,
      answer: triviaData.answer,
      hint: triviaData.hint,
      category: triviaData.category,
      rewardPoints: 150,
      askedAt: new Date().toISOString(),
      answeredBy: null,
    };
    this.activeTrivia = trivia;
    this.emit({ type: 'trivia:updated', trivia });

    const announcement = `TRIVIA TIME (${trivia.category} · +${trivia.rewardPoints} ${settings.currencyName}): ${trivia.question} Type your answer in chat!`;
    await this.deliverBotMessage({
      platform: 'twitch',
      channel,
      text: announcement,
      expression: 'hyped',
      tokens: triviaData.totalTokens,
      latencyMs: triviaData.latencyMs,
      replyFn,
      speakWithTts: settings.ttsEnabled,
    });

    this.pushOverlayNotification({
      kind: 'trivia',
      title: `Trivia · ${trivia.category}`,
      detail: trivia.question,
    });
    return trivia;
  }

  async triggerRandomEvent(channel: string, replyFn?: (text: string) => Promise<void>): Promise<void> {
    const settings = db.getSettings();
    if (!settings.aiEnabled || settings.emergencyMuted) {
      throw new Error('AI responses are currently paused or muted.');
    }

    const aiRes = await generateCoHostReply({
      settings,
      channelName: channel,
      history: [],
      currentAuthor: 'Stream Director',
      currentRole: 'broadcaster',
      viewerContext: 'Random stream event trigger',
      currentMessage:
        'Kick off a surprise 60-second interactive chat challenge or hyped mini-event for the viewers right now!',
      recentBotReplies: this.recentBotReplies,
      forceReply: true,
    });

    db.logAiUsage({
      model: settings.model,
      promptTokens: aiRes.promptTokens,
      completionTokens: aiRes.completionTokens,
      totalTokens: aiRes.totalTokens,
      latencyMs: aiRes.latencyMs,
      success: true,
    });
    this.emit({ type: 'usage:updated', usage: db.getUsageSummary() });

    if (aiRes.text) {
      const safe = this.sanitizeOutgoing(aiRes.text) || aiRes.text;
      await this.deliverBotMessage({
        platform: 'twitch',
        channel,
        text: safe,
        expression: 'hyped',
        tokens: aiRes.totalTokens,
        latencyMs: aiRes.latencyMs,
        replyFn,
        speakWithTts: settings.ttsEnabled,
      });
      this.pushOverlayNotification({
        kind: 'event',
        title: 'Live Co-Host Event',
        detail: safe,
      });
    }
  }

  pushOverlayNotification(params: Omit<OverlayNotification, 'id' | 'createdAt'>): OverlayNotification {
    const notification: OverlayNotification = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...params,
    };
    this.emit({ type: 'overlay:event', notification });
    return notification;
  }

  async deliverBotMessage(params: {
    platform: 'twitch' | 'youtube' | 'tiktok' | 'kick';
    channel: string;
    text: string;
    expression: AvatarExpression;
    tokens: number;
    latencyMs: number;
    replyFn?: (text: string) => Promise<void>;
    speakWithTts?: boolean;
  }): Promise<ChatLogEntry> {
    const settings = db.getSettings();
    const safeText = this.sanitizeOutgoing(params.text, true);
    if (!safeText) {
      this.setAvatarState('idle');
      return db.addChatLog({
        platform: params.platform,
        channel: params.channel,
        author: settings.botName,
        role: 'co-host',
        text: '[blocked by safety filter]',
        isBot: true,
        expression: 'idle',
        tokens: 0,
        latencyMs: 0,
      });
    }

    const entry = db.addChatLog({
      platform: params.platform,
      channel: params.channel,
      author: settings.botName,
      role: 'co-host',
      text: safeText,
      isBot: true,
      expression: params.expression,
      tokens: params.tokens,
      latencyMs: params.latencyMs,
    });

    this.emit({ type: 'chat:message', entry });
    this.setAvatarState(params.expression, safeText);

    if (params.replyFn) {
      try {
        await params.replyFn(safeText);
      } catch (err) {
        console.error('[Orchestrator] Failed to send platform reply:', err);
      }
    }

    if (params.speakWithTts) {
      if (process.env['GEMINI_API_KEY']) {
        try {
          const audio = await generateSpeechAudio({
            text: safeText,
            voice: settings.ttsVoice,
            style: settings.ttsStyle,
          });
          if (audio) {
            this.emit({
              type: 'tts:audio',
              audioBase64: audio.audioBase64,
              mimeType: audio.mimeType,
              text: safeText,
              expression: params.expression,
            });
          } else {
            this.emit({
              type: 'tts:speak',
              text: safeText,
              expression: params.expression,
            });
          }
        } catch (err) {
          console.warn('[TTS] Gemini speech generation failed, using browser voice fallback:', err);
          this.emit({
            type: 'tts:speak',
            text: safeText,
            expression: params.expression,
          });
        }
      } else {
        this.emit({
          type: 'tts:speak',
          text: safeText,
          expression: params.expression,
        });
      }
    }

    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.currentExpression === params.expression) {
        this.setAvatarState('idle');
      }
    }, Math.min(18000, Math.max(5000, safeText.length * 60)));

    return entry;
  }
}

export const orchestrator = new BruiserOrchestrator();
