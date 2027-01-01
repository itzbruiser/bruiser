# Bruiser AI

**Version `0.5.1`** · **AI-Powered Streaming Chatbot, Virtual Co-Host & OBS Browser-Source Overlay Studio** · [GitHub](https://github.com/itzbruiser/bruiser) · [Patch Notes](PATCH_NOTES.md)

Bruiser AI is a full-stack virtual co-host for livestreamers. It connects to live chat, responds naturally using Google's Gemini Interactions API, speaks aloud with Gemini Text-to-Speech, animates an expressive studio avatar, tracks returning viewers with loyalty points and memory notes, runs live trivia and custom rewards, and outputs transparent WebSocket-synced browser overlays for OBS Studio and Streamlabs Desktop.

---

## Key Features

- **Multi-Platform Chat Integration**
  - **Twitch:** Instant read-only channel monitoring via anonymous IRC (`justinfan` mode, zero credentials required) or full two-way chat via Twitch OAuth 2.0 (`wss://irc-ws.chat.twitch.tv:443`) with automatic exponential-backoff reconnection.
  - **YouTube Live:** Channel/stream URL linking (`oembed`) plus full two-way Live Chat polling and posting via Google OAuth 2.0 and the YouTube Data API v3.
  - **TikTok:** Creator handle linking plus TikTok Login Kit v2 (OAuth 2.0 with PKCE `S256`).
  - **Extensible Adapter Architecture:** Clean `PlatformAdapter` interface (`server/platforms/`) designed for adding Kick or TikTok Live chat bridges.
- **Multi-Provider AI Personality & Co-Host Engine**
  - Supports **Google Gemini** (default), **keyless local Ollama**, and **OpenAI-compatible** providers — switch anytime from **Personality & Voice** without changing code.
  - Default model: **`gemma-4-26b-a4b-it`** (highest free-tier daily quota via Gemini API), plus `gemini-4-hydrogen`, `gemini-helium`, `gemini-3.5-flash-lite`, local Ollama models (e.g., `llama3.2`), or OpenAI models.
  - Automatically skips Gemini-only options (`thinking_level` and strict JSON `response_format.schema`) when running Gemma models to avoid HTTP 400 errors.
  - 7 built-in presets (`funny`, `sarcastic`, `friendly`, `chaotic`, `intelligent`, `competitive`, `savage`) plus a completely custom personality prompt.
  - Configurable response length (`short`, `balanced`, `detailed`), spontaneous reply probability, context-aware `[SKIP]` quiet detection, reply deduplication, and expression tags (`[SPEAKING]`, `[HYPED]`, `[SARCASTIC]`, `[ALERT]`).
- **Voice (TTS) & Animated Studio Avatar**
  - Server-side `gemini-3.8-flash-lite-tts` speech synthesis with 5 studio voices (`Fenrir`, `Puck`, `Kore`, `Charon`, `Zephyr`), custom delivery style prompts, and adjustable speaking frequency.
  - Automatic browser **`window.speechSynthesis` fallback** (`tts:speak` WebSocket event) when server-side Gemini TTS is unavailable or running on keyless local Ollama.
  - Three selectable studio avatars (`Vanguard`, `Strategist`, `Phantom`) reacting in real time (`idle`, `thinking`, `speaking`, `hyped`, `sarcastic`, `alert`).
- **Viewer Recognition, Loyalty & Interactive Games**
  - Local SQLite persistence (`data/bruiser.db`) tracking per-viewer points, message counts, roles, and editable memory notes.
  - Live AI-generated `!trivia`, Magic `!8ball`, `!points`, `!leaderboard`, `!redeem` custom rewards, and one-click random stream events/challenges.
- **Safety, Prompt-Injection Hardening & Stability**
  - Emergency AI kill switch in the top bar plus `!bruiser on|off|stop|status` mod/broadcaster controls.
  - Untrusted viewer input isolation (`<chat_history>`, `<viewer_memory>`, `<viewer_message>`) plus pre-flight filtering for prompt-override, secret-disclosure, code/SQL/HTML/shell injection, and moderation-command attempts.
  - Outgoing reply sanitization stripping hidden/control characters, code fences, leading `/` & `.` prefixes, AI-generated URLs, and sensitive key/env patterns.
  - Blocked words, restricted topics, global/per-user cooldowns, duplicate suppression, and sliding-window anti-flood protection.
  - Heavy-chat freeze protection: `25s` AI / `20s` TTS request timeouts, single-flight AI concurrency guard, automatic in-memory map pruning, debounced dashboard refreshes, and guarded audio/speech playback.
  - Token usage, request success rate, and latency tracking stored in SQLite.
- **OBS Studio & Streamlabs Overlays**
  - Standalone transparent browser-source views (`/?overlay=all|avatar|subtitles|events`) synchronized over WebSocket (`/ws`).
  - Replies and event alerts stay visible **3x longer** (`19.5s` for replies/alerts, `21s` for TTS replies), stack up to **3 visible cards** at a time, and buffer overflow in a **FIFO queue** (up to 25 pending items with a `+{N} queued` counter) so new replies never immediately dismiss older ones.
  - One-click JSON configuration export (`/api/export/bundle`).

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Runtime** | Node.js `>= 22.0.0` (built-in `node:sqlite` `DatabaseSync`; compatible with Node 26) |
| **Backend** | Express 4, `ws` WebSocket server, `cookie-parser`, `tsx` |
| **AI & Voice** | `@google/genai` (`gemma-4-26b-a4b-it` default, Gemini models, `gemini-3.8-flash-lite-tts`), optional local Ollama, optional OpenAI-compatible API, browser `speechSynthesis` fallback |
| **Database** | SQLite (`data/bruiser.db`, WAL mode) |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons |

---

## Quick Start

### 1. Prerequisites

- **Node.js 22+** (required for the built-in `node:sqlite` module — no native C++ build tools needed)
- **At least one AI provider:** a **Google Gemini API Key** (`GEMINI_API_KEY`, default — works with `gemma-4-26b-a4b-it` on the free tier), a running local **Ollama** server (no API key required), or an **OpenAI-compatible API key** (`OPENAI_API_KEY`).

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

### Windows One-Click Background Launcher

Double-click **`Start-Bruiser-AI.bat`** in the project root to start Bruiser AI silently in the background. It automatically refreshes your Windows `Path`, runs first-time setup if needed, writes rotating logs to `logs/bruiser.log` and `logs/bruiser.log.1` (5 MB max per file, 2 files max), and opens `http://localhost:3000`. Double-click **`Stop-Bruiser-AI.bat`** anytime to shut down the background server cleanly.

### 3. Manual Installation

```bash
git clone <your-repository-url>
cd bruiser-ai
npm install
```

### 4. Configure Environment Variables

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

### 7. In-App Updates (No Local Recompile)

Bruiser AI includes an **Updates & Releases** card in the dashboard rail that checks [`https://github.com/itzbruiser/bruiser/releases`](https://github.com/itzbruiser/bruiser/releases), shows the latest patch notes, and lets you click **Upgrade** to download and apply pre-built release bundles automatically (built on demand via the manual **Build & Publish Release (Manual)** workflow in `.github/workflows/release.yml`). Your `.env`, `data/`, and `logs/` folders are always preserved.

---

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Recommended | Server-side Google Gemini API key for co-host replies (default `gemma-4-26b-a4b-it`), trivia generation, and Gemini TTS audio. Optional if using local Ollama or OpenAI. |
| `OLLAMA_BASE_URL` | Optional | Base URL for a keyless local Ollama server (defaults to `http://127.0.0.1:11434`). |
| `OPENAI_API_KEY` | Optional | Server-side API key if switching the AI provider to `openai`. |
| `OPENAI_BASE_URL` | Optional | Custom OpenAI-compatible API base URL (defaults to `https://api.openai.com/v1`). |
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
| `!bot <prompt>` (alias: `!ask`) | Directly asks Bruiser AI a question in character. |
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
├── Start-Bruiser-AI.bat           # Windows one-click silent background launcher
├── Stop-Bruiser-AI.bat            # Windows background server shutdown script
├── scripts/
│   ├── setup.sh                   # macOS / Linux automated first-run setup
│   ├── setup.ps1                  # Windows PowerShell automated first-run setup (optional -Start)
│   ├── start-background.ps1       # Background starter with Windows Path refresh
│   ├── stop-background.ps1        # Stops background Bruiser AI process
│   └── run-with-logs.mjs          # Rotating file logger (5 MB max × 2 files in logs/)
├── server.ts                      # Express app, OAuth routes, REST API, WebSocket (/ws), Vite middleware
├── server/
│   ├── ai.ts                      # Multi-provider AI (Gemini/Gemma, Ollama, OpenAI), prompt isolation, timeouts & TTS
│   ├── db.ts                      # Node 22+ SQLite persistence (settings, oauth, viewers, commands, rewards, logs)
│   ├── oauth.ts                   # CSRF state/nonce verification, PKCE helpers, popup callback renderer
│   ├── orchestrator.ts            # Safety/injection gate, cooldowns, concurrency lock, trivia, games, WS broadcasting
│   └── platforms/
│       ├── twitchIrc.ts           # Twitch IRC WebSocket adapter (authenticated + read-only justinfan, output stripping)
│       └── youtubeLive.ts         # YouTube Data API v3 polling, token refresh, and live chat posting
├── src/
│   ├── App.tsx                    # Dashboard shell, debounced refreshes, WebSocket client, TTS + speechSynthesis fallback
│   ├── types/bruiser.ts           # Shared TypeScript interfaces, AI providers & avatar presets
│   ├── assets/images/             # Generated 3D studio avatar portraits (Vanguard, Strategist, Phantom)
│   └── components/
│       ├── AvatarStage.tsx        # Animated avatar display with expression states
│       ├── PlatformAccountsPanel.tsx # Multi-platform Twitch / YouTube / TikTok connection drawer & panel
│       ├── LiveStudioTab.tsx      # Live chat monitor, simulator, active trivia & quick triggers
│       ├── PersonalityVoiceTab.tsx# AI provider/model selector, persona presets, custom prompt, TTS & avatar config
│       ├── ViewersGamesTab.tsx    # Loyalty settings, viewer memory editor, rewards & games
│       ├── ModerationCommandsTab.tsx # Safety filters, cooldowns, custom commands & API usage telemetry
│       ├── ObsOverlaysTab.tsx     # Overlay preview, URL copy tools & config bundle export
│       └── ObsOverlayView.tsx     # Transparent OBS/Streamlabs overlay with 19.5s–21s queued reply & alert stacks
└── docs/
    ├── ARCHITECTURE.md            # System architecture, security pipeline, DB schema, WS events & adapter guide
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
- [Patch Notes](PATCH_NOTES.md)
- [Changelog](CHANGELOG.md)
- [GitHub Repository](https://github.com/itzbruiser/bruiser)

---

## License

Licensed under the [Apache License 2.0](LICENSE).
