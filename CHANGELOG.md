# Changelog

All notable changes to **Bruiser AI** are documented in this file.

## [Unreleased]

_No unreleased changes yet._

## [0.5.2] - 2026-12-31

### Added
- **Auto-Reconnect Last Chat on Startup:** Remembers the last connected Twitch channel (both OAuth two-way and anonymous read-only mode) and YouTube Live Chat session, automatically reconnecting when Bruiser AI restarts or finishes an in-app upgrade. Clicking **Disconnect** or logging out turns auto-reconnect off for that platform until you connect again.

## [0.5.1] - 2026-12-31

### Changed
- Renamed the primary AI prompt command from `!ask` to **`!bot`** (while keeping `!ask` working as an alias).
- Updated default `!about` command text, `!commands` list, dashboard hints, and docs to reference `!bot`.

## [0.5.0] - 2026-12-31

### Added
- **Multi-Provider AI & Keyless Local Fallback**
  - Added selectable AI providers (`gemini`, keyless local `ollama`, and `openai`-compatible APIs) in `server/ai.ts`, `server.ts` (`GET /api/providers/status`), and `PersonalityVoiceTab.tsx`.
  - Added browser `window.speechSynthesis` fallback (`tts:speak` WebSocket event) in the dashboard and OBS overlays when Gemini TTS audio is unavailable.
  - Documented `OLLAMA_BASE_URL` and `OPENAI_API_KEY` in `.env.example`.
- **One-Click Setup & Windows Background Launcher**
  - Added automated first-run setup scripts (`scripts/setup.sh` and pure-ASCII `scripts/setup.ps1` with optional `-Start` flag and automatic `Path` refresh).
  - Added Windows silent background launcher (`Start-Bruiser-AI.bat` / `scripts/start-background.ps1`), shutdown script (`Stop-Bruiser-AI.bat` / `scripts/stop-background.ps1`), and rotating file logger (`scripts/run-with-logs.mjs`, 5 MB max × 2 files in `logs/`).
- **Multi-Platform Integration**
  - Twitch IRC WebSocket adapter (`wss://irc-ws.chat.twitch.tv:443`) supporting both instant read-only (`justinfan`) channel listening and full 2-way OAuth 2.0 chat.
  - YouTube Live Chat adapter with Google OAuth 2.0, token refresh, active broadcast discovery, live chat polling, reply truncation (`195` chars), and instant URL/channel `oembed` linking.
  - TikTok Login Kit v2 OAuth 2.0 (PKCE `S256`) and instant `@handle` linking.
- **AI Co-Host & Voice**
  - Default model set to **`gemma-4-26b-a4b-it`** for maximum free-tier daily quota, with support for `gemini-4-hydrogen`, `gemini-helium`, `gemini-3.5-flash-lite`, Ollama models, and OpenAI models.
  - 7 personality presets + custom prompt, `[SKIP]` quiet detection, expression tags, and reply deduplication.
  - Gemini TTS (`gemini-3.8-flash-lite-tts`) with 5 studio voices (`Fenrir`, `Puck`, `Kore`, `Charon`, `Zephyr`) and customizable delivery style.
  - 3 studio avatar portraits (`Vanguard`, `Strategist`, `Phantom`) with reactive animation states.
- **Viewer Loyalty, Games & Moderation**
  - SQLite (`node:sqlite`) persistence for settings, OAuth connections, viewer profiles, memory notes, custom commands, rewards, chat logs, and AI usage telemetry.
  - Built-in `!ask`, `!trivia`, `!answer`, `!8ball`, `!points`, `!leaderboard`, `!redeem`, `!commands`, `!bruiser`, `!addcmd`, and `!delcmd`.
- **OBS Studio & Streamlabs Overlays**
  - Transparent WebSocket-synced browser sources at `/?overlay=all`, `/?overlay=avatar`, `/?overlay=subtitles`, and `/?overlay=events`.
  - JSON configuration export via `/api/export/bundle`.

### Changed
- **OBS Overlays Stay 3× Longer & Queue Without Overwriting**
  - Increased display duration to `19.5s` for replies/alerts (`SUBTITLE_DURATION_MS`, `NOTIFICATION_DURATION_MS`) and `21s` for TTS replies (`TTS_SUBTITLE_DURATION_MS`).
  - Replaced single-slot subtitle and notification states with stacked cards (up to 3 visible replies and 3 visible alerts) plus a FIFO pending queue (up to 25 items with `+{N} queued` counter) and 8-second duplicate suppression across `avatar:state` + `tts:audio`/`tts:speak`.
  - Extended orchestrator avatar idle reset timeout dynamically (up to `18s`) to match longer on-screen replies.
- **Node 26 & Dependency Compatibility**
  - Converted TypeScript constructor parameter properties in `server/platforms/twitchIrc.ts` and `server/platforms/youtubeLive.ts` to explicit class fields for Node 26 compatibility.
  - Bumped `esbuild` from `^0.25.0` to `^0.28.0` to align with Vite 8.

### Fixed & Hardened
- **Gemma Model Compatibility:** Guarded `generation_config.thinking_level` and strict JSON `response_format.schema` in `server/ai.ts` to `model.startsWith('gemini-')` to prevent HTTP 400 errors on `gemma-4-26b-a4b-it`.
- **Heavy-Chat Stability & Freeze Prevention:**
  - Added `25s` AI and `20s` TTS request timeouts (`withTimeout`) in `server/ai.ts`.
  - Added `aiTurnInFlight` single-flight concurrency lock, `pruneMaps()` memory bounds, and single `idleTimer` management in `server/orchestrator.ts`.
  - Debounced dashboard `refreshViewersAndCommands` (`1500ms`) with in-flight guard, cleaned up `Audio` instances on replacement/unmount, and throttled `speechSynthesis` bursts in `src/App.tsx` and `src/components/ObsOverlayView.tsx`.
- **Viewer Prompt-Injection & Code-Injection Defense:**
  - Isolated untrusted chat history, viewer memory, and viewer messages inside `<chat_history>`, `<viewer_memory>`, and `<viewer_message>` blocks with control/invisible character and angle-bracket stripping (`neutralizeUntrustedText`).
  - Strengthened system instructions to strictly restrict Bruiser to casual livestream chat (no code, scripts, HTML/JS/SQL/shell, URLs, slash/dot/bang commands, or prompt/secret disclosure).
  - Added pre-flight `isMaliciousOrInjectionPrompt()` filtering in `server/orchestrator.ts` for prompt-override, secret-access, code/SQL/HTML/shell injection, and moderation-command attempts.
  - Hardened `sanitizeOutgoing()` across all bot delivery paths to strip code fences, invisible/control characters, leading `/` and `.` prefixes, AI-generated URLs, `<script`/`iframe`/event handlers, and sensitive key/env patterns.
  - Hardened Twitch IRC `sendChatMessage()` to strip control/invisible characters and leading `[/.]+` before sending `PRIVMSG`.
  - Restricted `/api/youtube/link` `oembed` lookups strictly to official YouTube hostnames (`youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`) with `http:`/`https:` scheme verification and a `5s` timeout.

