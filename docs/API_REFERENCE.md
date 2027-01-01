# REST API & WebSocket Reference

All REST endpoints are served on the same origin as the dashboard (`http://localhost:3000` in local development).

---

## Bootstrap & Settings

### `GET /api/bootstrap`
Returns the full initial studio state: `settings`, `twitch`, `accounts`, `chatLogs` (last 80), `commands`, `viewers` (top 50), `rewards`, `usage`, `usageLogs` (last 25), `activeTrivia`, and `avatarExpression`.

### `GET /api/providers/status`
Checks which AI providers are configured or reachable without returning any API keys:
```json
{
  "geminiConfigured": true,
  "openaiConfigured": false,
  "ollamaAvailable": false,
  "ollamaModels": [],
  "ollamaBaseUrl": "http://127.0.0.1:11434"
}
```

### `PUT /api/settings`
Merges a partial `BruiserSettings` JSON body (including `aiProvider`: `'gemini' | 'ollama' | 'openai'`, `model` defaulting to `'gemma-4-26b-a4b-it'`, and `ollamaModel`) into SQLite and emits `settings:updated` to all WebSocket clients.

### `GET /api/export/bundle`
Downloads `bruiser-ai-config.json` containing current `settings`, `commands`, `rewards`, registered `oauthCallbacks`, and `obsOverlays` URLs.

---

## Chat, TTS & Games

### `POST /api/chat/send`
Injects a simulated or streamer chat message through the full `BruiserOrchestrator` pipeline (and broadcasts any AI reply to connected Twitch/YouTube chats).

- **Body:**
  ```json
  {
    "author": "Streamer",
    "role": "broadcaster",
    "text": "!bot what should we play next?",
    "platform": "twitch"
  }
  ```
- **Response:** `{ "ok": true }`

### `DELETE /api/chat`
Clears all rows in `chat_logs`.

### `POST /api/tts/test`
Generates a test Gemini TTS WAV clip (`gemini-3.8-flash-lite-tts`, 20s timeout) using current `ttsVoice` and `ttsStyle`, emits `tts:audio` over WebSocket, and returns `{ audioBase64, mimeType }`. When Gemini TTS is unavailable or running without a Gemini key, emits `tts:speak` for browser `window.speechSynthesis` playback instead.

- **Optional Body:** `{ "text": "Custom mic check phrase" }`

### `POST /api/games/trivia`
Generates a live AI trivia question (`ActiveTrivia`), announces it in chat/TTS, and pushes an overlay notification.

### `POST /api/games/event`
Triggers a spontaneous 60-second AI chat challenge/event and pushes an overlay notification.

### `POST /api/overlay/test`
Pushes a test notification to OBS overlay clients (`?overlay=all|events|subtitles|avatar`) and cycles avatar expression to `hyped` for 4 seconds.

- **Optional Body:** `{ "title": "Co-Host Alert", "detail": "...", "kind": "event" }`

---

## Commands, Viewers, Rewards & Telemetry

### `GET /api/commands`
Lists all custom commands ordered alphabetically.

### `POST /api/commands`
Creates or updates a custom command.
- **Body:** `{ "name": "discord", "response": "Join the squad, {user}!", "cooldownSec": 10, "enabled": true }`

### `DELETE /api/commands/:name`
Deletes a custom command. Returns `{ "deleted": true | false }`.

### `GET /api/viewers`
Lists up to 100 viewer profiles sorted by loyalty points and message count.

### `PATCH /api/viewers/:platform/:userId`
Updates a viewer's AI memory `notes` and optionally adjusts `points`.
- **Body:** `{ "notes": "Plays healer main, loves Elden Ring", "points": 500 }`

### `GET /api/rewards`
Lists all loyalty rewards ordered by cost.

### `POST /api/rewards`
Creates a custom viewer reward.
- **Body:** `{ "title": "Hydration Check", "cost": 150, "description": "...", "type": "challenge" }`

### `DELETE /api/rewards/:id`
Deletes a reward by numeric ID. Returns `{ "deleted": true | false }`.

### `GET /api/usage`
Returns `{ summary: UsageSummary, logs: UsageLogEntry[] }` for Gemini API token and latency tracking.

---

## Platform Connections & OAuth 2.0

### `GET /api/auth/status`
Returns `{ twitch, youtube, tiktok }` account and live chat connection statuses.

### `GET /api/auth/twitch/url` · `GET /api/auth/youtube/url` · `GET /api/auth/tiktok/url`
Generates a CSRF-protected authorization URL (`{ "url": "https://..." }`) and sets the `HttpOnly`, `Secure`, `SameSite=None` `oauth_state_nonce` cookie. Returns `400` if required developer credentials are missing from environment variables.

### `GET /auth/callback` · `GET /auth/callback/youtube` · `GET /auth/callback/tiktok`
OAuth redirect endpoints. Validates `state` against the nonce cookie, exchanges `code` for tokens (with PKCE `code_verifier` for TikTok), stores the profile in `oauth_connections`, auto-connects Twitch IRC if applicable, and posts `OAUTH_AUTH_SUCCESS` or `OAUTH_AUTH_ERROR` back to `window.opener`.

### `POST /api/auth/logout`
Disconnects chat and removes stored OAuth tokens for a platform.
- **Body:** `{ "platform": "twitch" | "youtube" | "tiktok" }`

### `POST /api/twitch/irc`
Connects or disconnects Twitch IRC (`authenticated` if OAuth is linked, or anonymous `justinfan` `readonly` mode if no OAuth session exists).
- **Body:** `{ "action": "connect" | "disconnect", "channel": "channelname" }`

### `POST /api/youtube/chat`
Connects or disconnects YouTube Live Chat polling/posting (requires YouTube OAuth).
- **Body:** `{ "action": "connect" | "disconnect", "videoId": "optional_url_or_video_id" }`

### `POST /api/youtube/link`
Saves a YouTube stream URL/ID without OAuth and resolves stream metadata via YouTube `oembed` when a valid official YouTube URL (`youtube.com`, `www.youtube.com`, `m.youtube.com`, or `youtu.be` over `http:`/`https:`) is provided (`5s` timeout).
- **Body:** `{ "channelOrUrl": "https://www.youtube.com/watch?v=..." }`

### `POST /api/tiktok/link`
Saves a creator `@handle` in settings.
- **Body:** `{ "handle": "@creator" }`

---

## Updates & Releases

### `GET /api/update/check`
Checks the latest GitHub Release on `https://github.com/itzbruiser/bruiser`, compares it against `package.json`'s version, checks whether a pre-built `.zip` asset is attached, and returns patch notes (falling back to local `PATCH_NOTES.md` if no GitHub Release exists yet or GitHub is unreachable).

### `POST /api/update/apply`
Downloads the latest pre-built release bundle (`bruiser-ai-prebuilt.zip`) from the pinned GitHub repository (`itzbruiser/bruiser`), validates all paths and size limits, safely replaces app files and `dist/` while preserving `.env*`, `data/`, `logs/`, `node_modules/`, and `.git/`, runs `npm install` only if dependencies changed, and triggers a clean restart (automatic when running under `Start-Bruiser-AI.bat`). Disabled on managed cloud containers (`K_SERVICE`). Requires same-origin verification or `X-Requested-With: bruiser-updater`.

---

## WebSocket Endpoint

- **URL:** `ws://<host>/ws` (or `wss://<host>/ws` over HTTPS)
- **Direction:** Server-to-client broadcast stream (`ServerWsEvent` JSON frames).
