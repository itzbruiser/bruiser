# Bruiser AI

**AI-Powered Streaming Chatbot, Virtual Co-Host & OBS Browser-Source Overlay Studio**

Bruiser AI is a full-stack virtual co-host for livestreamers. It connects to live chat, responds naturally using Google's Gemini Interactions API, speaks aloud with Gemini Text-to-Speech, animates an expressive studio avatar, tracks returning viewers with loyalty points and memory notes, runs live trivia and custom rewards, and outputs transparent WebSocket-synced browser overlays for OBS Studio and Streamlabs Desktop.

---

## Key Features

- **Multi-Platform Chat Integration**
  - **Twitch:** Instant read-only channel monitoring via anonymous IRC (`justinfan` mode, zero credentials required) or full two-way chat via Twitch OAuth 2.0 (`wss://irc-ws.chat.twitch.tv:443`) with automatic exponential-backoff reconnection.
  - **YouTube Live:** Channel/stream URL linking (`oembed`) plus full two-way Live Chat polling and posting via Google OAuth 2.0 and the YouTube Data API v3.
  - **TikTok:** Creator handle linking plus TikTok Login Kit v2 (OAuth 2.0 with PKCE `S256`).
  - **Extensible Adapter Architecture:** Clean `PlatformAdapter` interface (`server/platforms/`) designed for adding Kick or TikTok Live chat bridges.
- **Customizable AI Personality & Co-Host Engine**
  - 7 built-in presets (`funny`, `sarcastic`, `friendly`, `chaotic`, `intelligent`, `competitive`, `savage`) plus a completely custom personality prompt.
  - Configurable Gemini models (`gemini-4-hydrogen`, `gemini-helium`, `gemini-3.5-flash-lite`), response length (`short`, `balanced`, `detailed`), and spontaneous reply probability.
  - Context-aware `[SKIP]` quiet detection, reply deduplication, and expression tags (`[SPEAKING]`, `[HYPED]`, `[SARCASTIC]`, `[ALERT]`).
- **Gemini Voice (TTS) & Animated Studio Avatar**
  - Server-side `gemini-3.8-flash-lite-tts` speech synthesis with 5 studio voices (`Fenrir`, `Puck`, `Kore`, `Charon`, `Zephyr`), custom delivery style prompts, and adjustable speaking frequency.
  - Three selectable studio avatars (`Vanguard`, `Strategist`, `Phantom`) reacting in real time (`idle`, `thinking`, `speaking`, `hyped`, `sarcastic`, `alert`).
- **Viewer Recognition, Loyalty & Interactive Games**
  - Local SQLite persistence (`data/bruiser.db`) tracking per-viewer points, message counts, roles, and editable memory notes.
  - Live AI-generated `!trivia`, Magic `!8ball`, `!points`, `!leaderboard`, `!redeem` custom rewards, and one-click random stream events/challenges.
- **Safety, Moderation & Telemetry**
  - Emergency AI kill switch in the top bar plus `!bruiser on|off|stop|status` mod/broadcaster controls.
  - Blocked words, restricted topics, leading `/` and `.` command-injection stripping, global/per-user cooldowns, duplicate suppression, and sliding-window anti-flood protection.
  - Token usage, request success rate, and latency tracking stored in SQLite.
- **OBS Studio & Streamlabs Overlays**
  - Standalone transparent browser-source views (`/?overlay=all|avatar|subtitles|events`) synchronized over WebSocket (`/ws`).
  - One-click JSON configuration export (`/api/export/bundle`).

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Runtime** | Node.js `>= 22.0.0` (uses built-in `node:sqlite` `DatabaseSync`) |
| **Backend** | Express 4, `ws` WebSocket server, `cookie-parser`, `tsx` |
| **AI & Voice** | `@google/genai` (`ai.interactions.create` + `gemini-3.8-flash-lite-tts`) |
| **Database** | SQLite (`data/bruiser.db`, WAL mode) |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons |

---

## Quick Start

### 1. Prerequisites

- **Node.js 22+** (required for the built-in `node:sqlite` module — no native C++ build tools needed)
- A **Google Gemini API Key** (`GEMINI_API_KEY`)

### 2. Automated First-Run Setup (Recommended)

Run the setup script for your OS to install/verify Node.js 22+, download all npm dependencies, create `.env`, verify SQLite, and run an initial build check:

- **macOS / Linux:**
  ```bash
  ./scripts/setup.sh
  ```
- **Windows (PowerShell):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
  ```

### 3. Manual Installation

```bash
git clone <your-repository-url>
cd bruiser-ai
npm install
```

### 3. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

Minimal `.env` for local testing and read-only Twitch IRC + Studio Chat Simulator:

```env
GEMINI_API_KEY="your_gemini_api_key"
APP_URL="http://localhost:3000"
```

See [Environment Variables](#environment-variables) and [`docs/OAUTH_AND_PLATFORMS.md`](docs/OAUTH_AND_PLATFORMS.md) for optional Twitch, YouTube, and TikTok OAuth credentials.

### 4. Run in Development

```bash
npm run dev
```

Open `http://localhost:3000` in your browser. The Express server runs on port `3000` with Vite middleware and WebSocket `/ws` mounted on the same origin.

### 5. Build & Run in Production

```bash
npm run build
npm start
```

### 6. Type Check

```bash
npm run lint
```

---

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | **Yes** | Server-side Google Gemini API key for co-host replies, trivia generation, and TTS audio. |
| `APP_URL` | **Yes** (for OAuth) | Public base URL of your deployment (no trailing slash), e.g. `http://localhost:3000` or your Cloud Run URL. |
| `PORT` | No | HTTP/WebSocket server port (defaults to `3000`). |
| `TWITCH_CLIENT_ID` | Optional | Twitch Developer app Client ID for 2-way OAuth chat. |
| `TWITCH_CLIENT_SECRET` | Optional | Twitch Developer app Client Secret. |
| `YOUTUBE_CLIENT_ID` | Optional | Google Cloud OAuth 2.0 Client ID for YouTube Live chat. |
| `YOUTUBE_CLIENT_SECRET` | Optional | Google Cloud OAuth 2.0 Client Secret. |
| `TIKTOK_CLIENT_KEY` | Optional | TikTok Login Kit v2 Client Key. |
| `TIKTOK_CLIENT_SECRET` | Optional | TikTok Login Kit v2 Client Secret. |

> **Security note:** Never commit `.env` or expose API keys or OAuth client secrets in client-side code. All AI calls and OAuth token exchanges execute exclusively on the Express backend.

---

## Platform Connection Modes

You do **not** need OAuth credentials to start testing Bruiser AI:

1. **Twitch (No OAuth required for read-only):** Enter any channel name in the **Twitch** tab and click **Listen to Chat**. Bruiser connects via anonymous `justinfan` IRC and displays/responds in the Studio Feed and Overlays. Add `TWITCH_CLIENT_ID` + `TWITCH_CLIENT_SECRET` to post replies directly back to Twitch chat.
2. **YouTube (No OAuth required for link preview):** Paste a stream URL or handle in the **YouTube** tab to link your broadcast metadata. Add `YOUTUBE_CLIENT_ID` + `YOUTUBE_CLIENT_SECRET` to poll and reply in live chat.
3. **TikTok:** Link your `@handle` immediately, or configure `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET` for Login Kit v2 OAuth authentication.

### OAuth Redirect URIs

Register the exact callback URLs matching your `APP_URL`:

| Platform | Callback Path | Example (`http://localhost:3000`) |
| --- | --- | --- |
| **Twitch** | `/auth/callback` | `http://localhost:3000/auth/callback` |
| **YouTube** | `/auth/callback/youtube` | `http://localhost:3000/auth/callback/youtube` |
| **TikTok** | `/auth/callback/tiktok` | `http://localhost:3000/auth/callback/tiktok` |

Full developer console setup instructions live in [`docs/OAUTH_AND_PLATFORMS.md`](docs/OAUTH_AND_PLATFORMS.md).

---

## Chat Commands

Default prefix is `!` (customizable in **Moderation & Commands**).

### Viewer Commands

| Command | Description |
| --- | --- |
| `!ask <prompt>` | Directly asks Bruiser AI a question in character. |
| `!trivia` | Starts a live AI-generated trivia round (`+150` loyalty points to the first correct chatter). |
| `!answer <guess>` | Submits a trivia guess (chatters can also type the answer directly in chat). |
| `!8ball <question>` | Answers a yes/no question using the active AI persona. |
| `!points` | Displays your current loyalty balance and message count. |
| `!leaderboard` | Shows the top 5 viewers by loyalty points. |
| `!redeem` / `!redeem <name>` | Lists available channel rewards or redeems one with loyalty points. |
| `!commands` | Lists all built-in and enabled custom commands. |
| `!ping`, `!about`, `!lurk` | Pre-seeded custom commands (editable/deletable from the dashboard). |

### Broadcaster & Moderator Commands

| Command | Description |
| --- | --- |
| `!bruiser on` / `!bruiser enable` | Enables AI replies and clears any emergency mute. |
| `!bruiser off` / `!bruiser mute` | Pauses AI replies. |
| `!bruiser stop` / `!bruiser kill` | Activates the emergency AI shutdown mute. |
| `!bruiser status` | Reports active/paused state, personality preset, reply count, and token usage. |
| `!addcmd <name> <response>` | Creates or updates a custom command. Supports `{user}`, `{channel}`, and `{args}`. |
| `!delcmd <name>` | Deletes a custom command. |

---

## OBS & Streamlabs Browser Overlays

Add a **Browser Source** in OBS Studio or Streamlabs Desktop (`1920 × 1080`, transparent background) pointing to any of these endpoints on your running server:

| Overlay Mode | URL Query | Contents |
| --- | --- | --- |
| **Full Co-Host Stage** | `/?overlay=all` | Animated AI Avatar + Live Subtitles + Viewer Event Alerts |
| **Avatar Only** | `/?overlay=avatar` | Expressive corner avatar widget synced with AI & TTS state |
| **Subtitles Only** | `/?overlay=subtitles` | Lower-third broadcast captions for AI voice responses |
| **Event Alerts Only** | `/?overlay=events` | Slide-in notifications for Trivia winners, Redemptions, and Challenges |

See [`docs/OBS_OVERLAYS.md`](docs/OBS_OVERLAYS.md) for recommended OBS audio/CSS settings and browser-source tips.

---

## Project Structure

```text
.
├── server.ts                      # Express app, OAuth routes, REST API, WebSocket (/ws), Vite middleware
├── server/
│   ├── ai.ts                      # @google/genai Interactions API (chat, trivia JSON, TTS WAV audio)
│   ├── db.ts                      # Node 22 SQLite persistence (settings, oauth, viewers, commands, rewards, logs)
│   ├── oauth.ts                   # CSRF state/nonce verification, PKCE helpers, popup callback renderer
│   ├── orchestrator.ts            # Message pipeline, moderation, cooldowns, trivia, games, WS broadcasting
│   └── platforms/
│       ├── twitchIrc.ts           # Twitch IRC WebSocket adapter (authenticated + read-only justinfan)
│       └── youtubeLive.ts         # YouTube Data API v3 polling, token refresh, and live chat posting
├── src/
│   ├── App.tsx                    # Dashboard shell, WebSocket client, audio playback, overlay router
│   ├── types/bruiser.ts           # Shared TypeScript interfaces & avatar presets
│   ├── assets/images/             # Generated 3D studio avatar portraits (Vanguard, Strategist, Phantom)
│   └── components/
│       ├── AvatarStage.tsx        # Animated avatar display with expression states
│       ├── PlatformAccountsPanel.tsx # Multi-platform Twitch / YouTube / TikTok connection drawer & panel
│       ├── LiveStudioTab.tsx      # Live chat monitor, simulator, active trivia & quick triggers
│       ├── PersonalityVoiceTab.tsx# AI model, persona presets, custom prompt, TTS & avatar config
│       ├── ViewersGamesTab.tsx    # Loyalty settings, viewer memory editor, rewards & games
│       ├── ModerationCommandsTab.tsx # Safety filters, cooldowns, custom commands & API usage telemetry
│       ├── ObsOverlaysTab.tsx     # Overlay preview, URL copy tools & config bundle export
│       └── ObsOverlayView.tsx     # Transparent OBS/Streamlabs browser-source view
└── docs/
    ├── ARCHITECTURE.md            # System architecture, database schema, WebSocket events & adapter guide
    ├── API_REFERENCE.md           # Full REST API & OAuth endpoint documentation
    ├── OAUTH_AND_PLATFORMS.md     # Twitch, YouTube & TikTok developer setup guide
    └── OBS_OVERLAYS.md            # OBS Studio & Streamlabs Desktop setup guide
```

---

## Documentation

- [Architecture & Extending Platforms](docs/ARCHITECTURE.md)
- [REST API & WebSocket Reference](docs/API_REFERENCE.md)
- [OAuth & Platform Setup Guide](docs/OAUTH_AND_PLATFORMS.md)
- [OBS & Streamlabs Overlay Guide](docs/OBS_OVERLAYS.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

---

## License

Licensed under the [Apache License 2.0](LICENSE).
