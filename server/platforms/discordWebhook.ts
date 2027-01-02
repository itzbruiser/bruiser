import type { CreatedClip, StreamRecap } from '../../src/types/bruiser.ts';

const DISCORD_WEBHOOK_RE =
  /^https:\/\/(?:canary\.|ptb\.)?(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/;

export function isValidDiscordWebhookUrl(url: string): boolean {
  return DISCORD_WEBHOOK_RE.test(url.trim());
}

interface DiscordEmbed {
  title: string;
  description?: string;
  url?: string;
  color?: number;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: { text: string };
  timestamp?: string;
}

export async function postDiscordWebhook(params: {
  webhookUrl: string;
  botName: string;
  content?: string;
  embed?: DiscordEmbed;
}): Promise<void> {
  const cleanUrl = params.webhookUrl.trim();
  if (!isValidDiscordWebhookUrl(cleanUrl)) {
    throw new Error(
      'Invalid Discord Webhook URL. Copy the webhook URL directly from Discord Server Settings → Integrations → Webhooks.',
    );
  }

  const body: Record<string, unknown> = {
    username: `${params.botName || 'Bruiser'} (Bruiser AI)`,
  };
  if (params.content) body['content'] = params.content.slice(0, 1900);
  if (params.embed) body['embeds'] = [params.embed];

  const resp = await fetch(cleanUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Discord webhook failed (${resp.status}): ${errText.slice(0, 180) || resp.statusText}`);
  }
}

export async function sendDiscordGoLiveAlert(params: {
  webhookUrl: string;
  botName: string;
  channel: string;
  title: string;
  gameName: string;
  streamUrl?: string;
}): Promise<void> {
  await postDiscordWebhook({
    webhookUrl: params.webhookUrl,
    botName: params.botName,
    embed: {
      title: `${params.channel || 'The stream'} is LIVE now!`,
      description: params.title || 'Jump in and hang out with the community.',
      url: params.streamUrl || (params.channel ? `https://twitch.tv/${params.channel}` : undefined),
      color: 0x7c3aed,
      fields: [
        { name: 'Playing', value: params.gameName || 'Just Chatting', inline: true },
        { name: 'Co-Host', value: params.botName || 'Bruiser', inline: true },
      ],
      footer: { text: 'Bruiser AI Live Broadcast Alert' },
      timestamp: new Date().toISOString(),
    },
  });
}

export async function sendDiscordClipAlert(params: {
  webhookUrl: string;
  botName: string;
  clip: CreatedClip;
}): Promise<void> {
  await postDiscordWebhook({
    webhookUrl: params.webhookUrl,
    botName: params.botName,
    embed: {
      title: `New Clip Captured on ${params.clip.channel}`,
      description: `Clipped by **${params.clip.createdBy}**`,
      url: params.clip.url,
      color: 0x10b981,
      fields: [
        { name: 'Watch Clip', value: params.clip.url, inline: false },
      ],
      footer: { text: `${params.botName || 'Bruiser'} • Bruiser AI` },
      timestamp: params.clip.createdAt || new Date().toISOString(),
    },
  });
}

export async function sendDiscordRecapAlert(params: {
  webhookUrl: string;
  botName: string;
  recap: StreamRecap;
  channel?: string;
}): Promise<void> {
  const top =
    params.recap.topChatters
      .slice(0, 3)
      .map((c, idx) => `${idx + 1}. **${c.displayName}** (${c.messageCount} msgs)`)
      .join('\n') || 'Quiet lobby today!';

  await postDiscordWebhook({
    webhookUrl: params.webhookUrl,
    botName: params.botName,
    embed: {
      title: `Stream Recap${params.channel ? ` — ${params.channel}` : ''}`,
      description: `Thanks for hanging out! Stream lasted **${params.recap.durationMinutes} min**.`,
      color: 0x3b82f6,
      fields: [
        { name: 'Chat Messages', value: String(params.recap.totalMessages), inline: true },
        { name: 'Unique Chatters', value: String(params.recap.uniqueChatters), inline: true },
        { name: 'Clips Created', value: String(params.recap.clipsCreated), inline: true },
        { name: 'Top Chatters', value: top, inline: false },
      ],
      footer: { text: `Powered by Bruiser AI` },
      timestamp: params.recap.generatedAt,
    },
  });
}
