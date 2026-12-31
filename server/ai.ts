import { GoogleGenAI } from '@google/genai';
import type {
  AvatarExpression,
  BruiserSettings,
  PersonalityPreset,
  ResponseLength,
  TtsVoiceName,
} from '../src/types/bruiser.ts';

const ai = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const PERSONALITY_DESCRIPTIONS: Record<PersonalityPreset, string> = {
  funny: 'Playful, comedic timing, sharp observational jokes, light banter without trying too hard.',
  sarcastic: 'Dry, deadpan wit, affectionate eye-rolls at chat chaos, clever comebacks without ever being mean.',
  friendly: 'Warm, welcoming, hype-builder, remembers regulars, makes every chatter feel part of the squad.',
  chaotic: 'High-energy, unpredictable tangents, dramatic reactions to normal gameplay, rapid-fire banter.',
  intelligent: 'Sharp strategic analyst, drops clever lore/trivia insights, articulate and surprisingly funny.',
  competitive: 'Sweaty shot-caller energy, tracks clutch plays, playfully trashes bad strategies and celebrates dubs.',
  savage: 'Bold roasts and unapologetic banter strictly within Twitch Community Guidelines — punchy, never hateful.',
  custom: '',
};

const LENGTH_GUIDANCE: Record<ResponseLength, string> = {
  short: 'Keep every reply strictly to 1 crisp sentence under 180 characters.',
  balanced: 'Keep replies punchy at 1 to 2 short sentences under 280 characters.',
  detailed: 'Reply in 2 to 3 lively sentences up to 400 characters when answering deeper questions.',
};

export interface CoHostTurn {
  role: 'user' | 'model';
  author: string;
  text: string;
}

export interface GenerateCoHostInput {
  settings: BruiserSettings;
  channelName: string;
  history: CoHostTurn[];
  currentAuthor: string;
  currentRole: string;
  viewerContext: string;
  currentMessage: string;
  recentBotReplies: string[];
  forceReply: boolean;
}

export interface GenerateCoHostResult {
  text: string | null;
  expression: AvatarExpression;
  shouldSkip: boolean;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
}

function buildSystemInstruction(settings: BruiserSettings, channelName: string): string {
  const personality =
    settings.personalityPreset === 'custom'
      ? settings.customPersonalityPrompt
      : PERSONALITY_DESCRIPTIONS[settings.personalityPreset];

  const topics = settings.restrictedTopics.trim() || 'doxxing, self-harm, hate speech, illegal acts';

  return [
    `You are ${settings.botName}, a live AI virtual co-host in #${channelName}'s livestream.`,
    `Personality style: ${personality}`,
    `Length constraint: ${LENGTH_GUIDANCE[settings.responseLength]}`,
    'Rules:',
    '- Sound completely natural like a real co-host on mic, never robotic or stiff.',
    '- Recognize returning viewers using the provided viewer context naturally when relevant.',
    '- Never repeat your recent lines. Vary openings and phrasing.',
    '- Never start a message with `/` or `.`.',
    `- Strictly respect platform safety rules and avoid restricted topics: ${topics}.`,
    '- Prefix your reply with a single emotion tag from [SPEAKING], [HYPED], [SARCASTIC], or [ALERT] followed by a space, e.g. "[HYPED] No way you just hit that shot!"',
    '- If a message does not need a reply or is awkward to interrupt, respond with exactly [SKIP].',
  ].join('\n');
}

function parseEmotionTag(raw: string): { text: string; expression: AvatarExpression } {
  const trimmed = raw.trim();
  const match = /^\[(SPEAKING|HYPED|SARCASTIC|ALERT|THINKING|IDLE)\]\s*(.*)$/i.exec(trimmed);
  if (!match) {
    return { text: trimmed, expression: 'speaking' };
  }
  const tag = match[1].toLowerCase();
  const expression: AvatarExpression =
    tag === 'hyped' || tag === 'sarcastic' || tag === 'alert' || tag === 'thinking'
      ? tag
      : 'speaking';
  return { text: match[2].trim(), expression };
}

function extractTokenStats(interaction: unknown): {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
} {
  const obj = interaction as {
    usage?: {
      total_input_tokens?: number;
      total_output_tokens?: number;
      total_tokens?: number;
      input_tokens?: number;
      output_tokens?: number;
    };
  } | null;

  const usage = obj?.usage;
  if (!usage) {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  }
  const promptTokens = Number(usage.total_input_tokens ?? usage.input_tokens ?? 0);
  const completionTokens = Number(usage.total_output_tokens ?? usage.output_tokens ?? 0);
  const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);
  return { promptTokens, completionTokens, totalTokens };
}

export async function generateCoHostReply(
  params: GenerateCoHostInput,
): Promise<GenerateCoHostResult> {
  if (!process.env['GEMINI_API_KEY']) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const start = performance.now();
  const systemInstruction = buildSystemInstruction(params.settings, params.channelName);

  const historyLines = params.history
    .slice(-14)
    .map((h) => `${h.role === 'model' ? params.settings.botName : h.author}: ${h.text}`)
    .join('\n');

  const promptSections = [
    historyLines ? `Recent chat transcript:\n${historyLines}` : '',
    params.viewerContext ? `Viewer memory: ${params.viewerContext}` : '',
    params.recentBotReplies.length > 0
      ? `Do not repeat these recent lines: ${params.recentBotReplies.slice(-4).join(' | ')}`
      : '',
    `Incoming message from ${params.currentAuthor} (${params.currentRole}): ${params.currentMessage}`,
    params.forceReply
      ? 'This viewer directly addressed you. Respond naturally.'
      : 'This is general chat. Respond only if it adds value or humor, otherwise output [SKIP].',
  ].filter(Boolean);

  const interaction = await ai.interactions.create({
    model: params.settings.model,
    input: promptSections.join('\n\n'),
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: params.settings.model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
    },
    store: false,
  });

  const latencyMs = performance.now() - start;
  const tokens = extractTokenStats(interaction);
  const rawOutput = (interaction.output_text ?? '').trim();

  if (!rawOutput || rawOutput.toUpperCase() === '[SKIP]') {
    return {
      text: null,
      expression: 'idle',
      shouldSkip: true,
      ...tokens,
      latencyMs,
    };
  }

  const parsed = parseEmotionTag(rawOutput);
  const singleLine = parsed.text.replace(/\s+/g, ' ').trim();
  if (!singleLine || singleLine.toUpperCase() === '[SKIP]') {
    return {
      text: null,
      expression: 'idle',
      shouldSkip: true,
      ...tokens,
      latencyMs,
    };
  }

  return {
    text: singleLine,
    expression: parsed.expression,
    shouldSkip: false,
    ...tokens,
    latencyMs,
  };
}

export async function generateTriviaRound(model: string): Promise<{
  question: string;
  answer: string;
  hint: string;
  category: string;
  totalTokens: number;
  latencyMs: number;
}> {
  if (!process.env['GEMINI_API_KEY']) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const start = performance.now();
  const interaction = await ai.interactions.create({
    model,
    input:
      'Generate one fun, crisp livestream chat trivia question about gaming, pop culture, science, or internet history. Keep the answer short (1-3 words) so chatters can type it fast.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          answer: { type: 'string' },
          hint: { type: 'string' },
          category: { type: 'string' },
        },
        required: ['question', 'answer', 'hint', 'category'],
      },
    },
  });

  const latencyMs = performance.now() - start;
  const { totalTokens } = extractTokenStats(interaction);
  const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
    question?: string;
    answer?: string;
    hint?: string;
    category?: string;
  };

  if (!parsed.question || !parsed.answer) {
    throw new Error('Gemini returned an incomplete trivia payload.');
  }

  return {
    question: parsed.question,
    answer: parsed.answer,
    hint: parsed.hint || 'Think fast!',
    category: parsed.category || 'General',
    totalTokens,
    latencyMs,
  };
}

export async function generateSpeechAudio(params: {
  text: string;
  voice: TtsVoiceName;
  style: string;
}): Promise<{ audioBase64: string; mimeType: string } | null> {
  if (!process.env['GEMINI_API_KEY']) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const cleanText = params.text.trim();
  if (!cleanText) return null;

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: cleanText,
        annotations: [
          {
            type: 'speech_metadata',
            style: params.style || 'Energetic livestream co-host',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'en-US',
          voice: params.voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) return null;

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
  };
}
