# Architecture & Developer Guide

Bruiser AI runs as a single Node.js (`>= 22.0.0`) full-stack server (`server.ts`) hosting:
1. **Express REST API & OAuth Handlers** (`/api/*`, `/auth/callback*`)
2. **Real-Time WebSocket Hub** (`/ws`) synchronizing the dashboard and OBS browser overlays
3. **Platform Ingestion Adapters** (`server/platforms/*`)
4. **Co-Host Orchestrator** (`server/orchestrator.ts`)
5. **Gemini AI & TTS Client** (`server/ai.ts`)
6. **SQLite Persistence** (`server/db.ts`, stored at `data/bruiser.db`)
7. **React + Vite Dashboard & Overlays** (`src/`)

---

## End-to-End Message Pipeline

```text
  Twitch IRC / YouTube Live / Studio Simulator (POST /api/chat/send)
                                  │
                                  ▼
                   NormalizedChatMessage (platform, user, role, text, replyFn)
                                  │
                                  ▼
                   BruiserOrchestrator.processIncomingMessage()
                     ├── 1. Upsert viewer & award loyalty points (SQLite)
                     ├── 2. Persist incoming chat log + emit `chat:message`
                     ├── 3. Check active !trivia answer match
                     ├── 4. Route !<prefix> built-in & custom commands
                     └── 5. Direct mention (@Bruiser) or spontaneousChance roll
                                  │
                                  ▼
                   Moderation, Anti-Flood & Cooldown Gate
                     ├── Emergency mute / aiEnabled check
                     ├── Blocked words & restricted topics check
                     ├── Sliding-window flood + 20s duplicate suppression
                     └── Per-user & global reply cooldowns
                                  │
                                  ▼
                   server/ai.ts -> Gemini Interactions API
                     ├── System instruction (persona, length, safety, [SKIP])
                     ├── Last 14 transcript turns + viewer memory notes
                     ├── Emotion tag parser ([SPEAKING|HYPED|SARCASTIC|ALERT])
                     └── Similarity check (skip if >= 0.78 overlap on non-direct)
                                  │
                                  ▼
                   deliverBotMessage()
                     ├── Sanitize outgoing text (strip leading `/` and `.`, max 460 chars)
                     ├── Save to `chat_logs` + emit `chat:message` + `avatar:state`
                     ├── Invoke `replyFn` -> Twitch PRIVMSG / YouTube liveChat/messages
                     └── Optional `generateSpeechAudio` (gemini-3.8-flash-lite-tts)
                         └── Emit `tts:audio` (base64 WAV) -> Dashboard & OBS Overlay
```

---

## SQLite Database Schema (`server/db.ts`)

Bruiser AI uses Node 22's built-in `node:sqlite` (`DatabaseSync`) with `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON`.

| Table | Purpose | Primary Key |
| --- | --- | --- |
| `settings` | Stores `app_settings` JSON (`BruiserSettings`) with defaults merged on read. | `key` |
| `oauth_connections` | Persists linked OAuth tokens, refresh tokens, usernames, and avatars by platform. | `platform` |
| `viewers` | Tracks returning viewers, roles, loyalty points, message counts, and custom AI memory notes. | `(platform, user_id)` |
| `custom_commands` | Stores streamer-defined `!commands` (`{user}`, `{channel}`, `{args}`), cooldowns, and usage counters. | `name` |
| `rewards` | Stores redeemable loyalty rewards (`shoutout`, `tts`, `challenge`, `custom`). | `id` |
| `chat_logs` | Stores chat history, bot responses, avatar expressions, token counts, and latencies. | `id` |
| `ai_usage` | Telemetry log of every Gemini call (`model`, token counts, `latency_ms`, `success`, `error_message`). | `id` |

---

## WebSocket Event Contract (`/ws`)

Upon connection to `/ws`, the server sends a `state:sync` payload, then streams live `ServerWsEvent` frames:

| Event `type` | Trigger | Payload Summary |
| --- | --- | --- |
| `state:sync` | Initial WebSocket connect | `settings`, `twitch`, `accounts`, `usage`, `avatarExpression`, `activeTrivia` |
| `chat:message` | Viewer or bot message logged | `entry: ChatLogEntry` |
| `avatar:state` | Thinking, speaking, or returning to idle | `expression`, optional `speakingText` |
| `tts:audio` | Gemini TTS WAV clip generated | `audioBase64`, `mimeType`, `text`, `expression` |
| `overlay:event` | Trivia win, reward redemption, challenge, or test alert | `notification: OverlayNotification` |
| `settings:updated` | Settings changed via UI or `!bruiser` command | `settings: BruiserSettings` |
| `twitch:status` | Twitch IRC/OAuth state changed | `twitch: TwitchStatus` |
| `accounts:status` | Any platform account/chat state changed | `accounts: PlatformAccountsStatus` |
| `usage:updated` | AI request completed or failed | `usage: UsageSummary` |
| `trivia:updated` | Trivia started or won | `trivia: ActiveTrivia | null` |
| `ai:error` | Gemini request error | `message: string` |

---

## Extending Bruiser AI with a New Platform Adapter

All platform integrations implement `PlatformAdapter` from `server/platforms/twitchIrc.ts`:

```ts
export interface NormalizedChatMessage {
  platform: PlatformId;
  channel: string;
  userId: string;
  username: string;
  displayName: string;
  role: ViewerProfile['role'];
  text: string;
  replyFn: (replyText: string) => Promise<void>;
}

export interface PlatformAdapter {
  readonly platform: PlatformId;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
}
```

### Steps to Add Kick or TikTok Live Chat

1. Create `server/platforms/kickLive.ts` implementing `PlatformAdapter`.
2. Normalize incoming chat events into `NormalizedChatMessage` and pass them to `orchestrator.processIncomingMessage(msg)`.
3. Implement `replyFn` to post messages back to the platform (respecting platform character limits).
4. Add status helpers and connect/disconnect routes in `server.ts`, plus UI controls in `src/components/PlatformAccountsPanel.tsx`.
