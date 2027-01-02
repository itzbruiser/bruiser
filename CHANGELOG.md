# Changelog

All notable changes to **Bruiser AI** are documented in this file.

## [0.6.1] - 2027-01-01

### Added
- **Speech Audience & Selective Read Filter (`ttsReadMode`, `ttsReadCategories`, `ttsCooldownSec`):**
  - Added `evaluateTtsDecision` and `privateStreamerOnly` OBS isolation in `server/utils/logic.ts` so **Streamer Only** mode speaks only alerts and streamer-direct actions privately in the Studio tab and suppresses OBS overlay audio even when `?audio=1` is set.
  - Tagged all orchestrator speech dispatches by category (`streamerDirect`, `alerts`, `mentions`, `spontaneous`, `games`, `community`) with busy-chat cooldown throttling (`ttsCooldownSec`) while bypassing cooldown for priority alerts and streamer commands.
  - Added shared `src/components/TtsFilterPanel.tsx`, a 1-click **Read Mode** quick-filter popover button in the **Live Studio** toolbar, and synchronized controls inside **Personality & Voice → Voice, TTS & Mic**.

### Fixed
- **Windows Installer Release Workflow (`.github/workflows/release.yml`, `installer/BruiserSetup.cs`, `scripts/bruiser-icon.ico`):** Replaced C# 6 dictionary index initializer syntax with C# 5 collection initializer syntax for `.NET Framework v4.0.30319\csc.exe` compatibility, converted `scripts/bruiser-icon.ico` to a multi-resolution 32-bit DIB `.ico` (`16×16`, `32×32`, `48×48`), hardened staging/cleanup and `ISCC.exe` detection, and upgraded all workflow actions to Node.js 24 major versions (`checkout@v7`, `setup-node@v6`, `upload-artifact@v7`, `download-artifact@v8`, `action-gh-release@v3`).
- **Emotion Tag Stripping (`server/ai.ts`, `server/orchestrator.ts`):** Updated `parseEmotionTag` and `sanitizeOutgoing` to strip repeated, inline, and multiline `[SPEAKING]` / `[HYPED]` / `[SARCASTIC]` / `[ALERT]` / `[THINKING]` / `[IDLE]` tags before chat delivery and TTS playback.
- **OBS Overlay 1:1 Stage Scaling for `1080p` & `1440p` (`server/utils/logic.ts`, `server/platforms/obsBridge.ts`, `server.ts`, `ObsOverlayView.tsx`, `ObsOverlaysTab.tsx`):** Added `computeStageTransform`, `percentToPixelCoords`, and `sanitizeOverlayDimensions` to render all 7 widgets inside a canonical `1920×1080` scaled stage across both the editor preview and live Browser Sources (`scale = 1.0` at `1080p`, `scale = 4/3` at `1440p`). Added a **`1080p` / `1440p`** target selector with live pixel coordinate/width readouts, floating non-expanding drag handles, and `width`/`height` + `?res=1440p` support on `/api/obs/add-overlay-source` and `/api/obs/scene-collection`.
- **Full API Contract Audit & Route Fixes (`src/App.tsx`, `server.ts`):** Fixed `POST /api/predictions` → `/api/predictions/start`, `winner` → `winnerOptionId` (server accepts both), `POST /api/giveaways` → `/api/giveaways/start`, `DELETE /api/songs` → `POST /api/songs/clear`, `POST /api/shoutout` `targetUser` → `username` (plus returned `message`), `POST /api/counters` honoring `delta`, `POST /api/moderation/shield` `enabled` → `active` (plus returning `settings`), `POST /api/twitch/channel-info` `game` → `gameName` (plus returning `message`), and Discord webhook `status`/`message` response shapes. Added error banner reporting on prediction, giveaway, and game handlers.
- **Rebuilt Built-In Soundboard SFX (`src/utils/sfx.ts`):** Replaced all 7 built-in Web Audio soundboard effects (`rimshot`, `airhorn`, `victory`, `buzzer`, `shutter`, `chime`, `drumroll`) with authentic multi-layered synthesis routed through a shared `DynamicsCompressorNode`, cached noise buffer, and soft-clip waveshaper.
- **15s API Timeout & Fast Recovery (`server/ai.ts`):** Introduced `API_TIMEOUT_MS = 15_000` across Ollama, OpenAI, Gemini chat, trivia, TTS, and vision calls with explicit `TimeoutError`/`AbortError` detection and recovery messages.
- **Game End & Refund Controls (`server/orchestrator.ts`, `server.ts`, `ViewersGamesTab.tsx`, `LiveStudioTab.tsx`):** Added `endScrambleRound`, `endBossRaid`, `cancelHeist` (with wager refunds), `POST /api/games/scramble/end`, `POST /api/games/boss/end`, `POST /api/games/heist/end`, dashboard **End Round** / **End Raid** / **Cancel & Refund** buttons, and chat commands (`!endscramble`, `!scramble end`, `!endboss`, `!boss end`, `!endheist`, `!endchallenge`, `!done`).
- **Interactive & Refundable Challenges (`src/types/bruiser.ts`, `server/orchestrator.ts`, `server.ts`, `src/App.tsx`, `ViewersGamesTab.tsx`, `LiveStudioTab.tsx`):** Added `ActiveChallenge` state + `challenge:updated` WS events, rebuilt `triggerRandomEvent()` with trackable chat challenges (`Fastest Fingers`, `Quick Math Sprint`, `Hype Wave`, `Phrase Race`) and automatic point payouts, and tracked `!redeem` `type: 'challenge'` rewards with **Mark Complete** (`/api/games/challenge/complete`) and **Refund Points** (`/api/games/challenge/cancel`).

---

## [0.6.0] - 2027-01-01

### Added
- **Single-Click Windows `.exe` Installer & Native GUI Setup Helper:**
  - Added `installer/BruiserLauncher.cs` (zero-console `BruiserAI.exe` launcher prioritizing bundled portable `runtime/node.exe`), `installer/BruiserSetup.cs` (WinForms `BruiserSetup.exe` local `.env` editor with automatic `.env.bak` backup and direct console links), `installer/Bruiser-AI-Setup.iss` (Inno Setup 6 script), and `Configure-Bruiser-AI.bat` + `scripts/configure-gui.ps1` fallback helper.
  - Updated `.github/workflows/release.yml` to run unit tests and publish BOTH `bruiser-ai-prebuilt.zip` (in-app auto-updater) and `Bruiser-AI-Setup-vX.Y.Z.exe` (self-contained Windows installer with portable Node.js 22).
  - Added `'runtime'` to `PROTECTED_ROOT_ENTRIES` in `server/updater.ts` so in-app upgrades never disturb the bundled Node runtime.
- **Clean Segmented Studio Navigation (`SectionSubNav`):**
  - Added `src/components/SectionSubNav.tsx` and segmented **Personality & Voice** (3 sub-tabs), **Community & Games** (4 sub-tabs), **Safety & Tools** (3 sub-tabs), and **OBS & Overlays** (3 sub-tabs) to eliminate vertical clutter.
- **Animated High-Resolution Built-In Avatars & Custom Bot Name:**
  - Generated matched talking frames for `Vanguard`, `Strategist`, and `Phantom` and upgraded `AvatarStage.tsx` with rhythmic mouth animation and expression-reactive motion while preserving exact image detail.
  - Distinguished **Bruiser AI** (program name) from `settings.botName` (customizable bot name) across chat triggers (`!<botName>`, `@<botName>`, `!bot`), OBS overlays, setup guide, and documentation.
- **5-Step Beginner Setup Guide & System Check / Backups:**
  - Expanded `OnboardingWizardModal.tsx` to 5 interactive steps (Bot Name & Avatar, Free AI Key check, Twitch/YouTube console links + copyable Redirect URIs, 1-click OBS overlay install & Scene Pack download, Readiness Checklist).
  - Added **System Check & Backups** tab in `AppUpdateCard.tsx` backed by `GET /api/diagnostics` and `POST /api/diagnostics/backup`.
- **OBS Deep Integration, Goal Bars & Visual Automation Builder:**
  - Added `GET /api/obs/scene-items`, `POST /api/obs/source-visibility`, `POST /api/obs/filter-toggle`, `POST /api/obs/add-overlay-source`, and `GET /api/obs/scene-collection` in `server/platforms/obsBridge.ts` and `server.ts`.
  - Added `stream_goals` and `automation_rules` SQLite tables, CRUD endpoints (`/api/goals`, `/api/automations`, `/api/automations/:id/test`), auto-increment on Twitch EventSub alerts, draggable OBS Goal Bars widget (`?overlay=goals`), and visual "When X → Do Y" rule editor.
- **AutoMod, 1-Click Anti-Raid Shield Mode & Twitch Channel Info Push:**
  - Added AutoMod link/caps/spam filtering (`evaluateAutoMod` in `server/utils/logic.ts`), `!permit @user` 60-second link bypass, `!shield` + `POST /api/moderation/shield` syncing with Twitch Helix Shield Mode, and `!title` / `!game` + **Push to Twitch** (`POST /api/twitch/channel-info`).
- **Predictions, Giveaways, Zero-Quota Mini-Games, Quotes, Counters & Song Requests:**
  - Added parimutuel **Predictions** (`!predict`, `!bet`, `/api/predictions/*`), **Chat Giveaways / Raffles** (`!raffle`, `!enter`, `/api/giveaways/*` with sub-luck multiplier), **Slots** (`!slots`), **Roulette** (`!roulette`), **Co-Op Heist** (`!heist`), **Quotes Database** (`!addquote`, `!quote`, `!delquote`, `/api/quotes`), **Live Counters** (`!deaths`, `!wins`, `!deaths+`, voice `"add a death"`/`"add a win"`, `/api/counters`, `?overlay=counters`), and **Song Request Queue** (`!sr`, `!song`, `!queue`, `!skip`, `/api/songs/*`, `?overlay=nowplaying`).
- **Community Greetings, Raid Shoutouts, Watch-Time Loyalty Ranks, Discord Webhooks & Multistream Relay:**
  - Added first-time chatter & returning VIP/sub session greetings, automatic Raid Shoutouts + `!so @user` (`POST /api/shoutout`) with Twitch Helix lookup and OBS Shoutout cards, 60-second watch-time tracking & loyalty ranks (`Rookie`–`Mythic`, `!rank`, `!watchtime`), server-side **Discord Webhook** notifications (`server/platforms/discordWebhook.ts`, `/api/discord/*`), and Twitch ↔ YouTube **Multistream Chat Relay**.
- **Twitch EventSub, 16:9 Visual Overlay Editor, OBS Custom Dock, Free-Tier Vision, Soundboard & Cross-Platform Launchers:**
  - Consolidated all pre-release capabilities including `server/platforms/twitchEventSub.ts`, `ObsDockView.tsx` (`/?dock=chat`), `analyzeScreenSnapshot()` Vision, 7 Web Audio SFX + custom uploads, Stream Deck `/api/hotkey/:action`, Mod Approval Queue, Stream-End Watcher with taskbar notifications, `StreamRecapModal.tsx`, and macOS/Linux desktop launchers.

### Changed
- **Persistent Platform Linking & Database Hygiene:** Anchored SQLite (`data/bruiser.db`), `.env`, and `dist/` paths via `APP_ROOT_DIR`; added automatic WAL checkpoints, rolling pre-update backups (`data/backups/`), background OAuth token refresh, debounced settings saves, and automatic chat/usage log retention pruning.
- **Documentation & GitHub Presentation:** Created comprehensive `/docs/COMPLETE_USER_GUIDE.md`, refreshed `/README.md` with embedded studio screenshots, and updated `/docs/API_REFERENCE.md`, `/docs/ARCHITECTURE.md`, `/docs/OBS_OVERLAYS.md`, and `/docs/OAUTH_AND_PLATFORMS.md`.

### Fixed
- Fixed initial Live Studio scroll jump, avatar expression preview broadcast, provider model normalization, command prefix consistency, and lazy Gemini SDK initialization.

---

## [0.5.2] - 2026-12-31

### Added
- **Auto-Reconnect Last Chat on Startup:** Remembers the last connected Twitch channel and YouTube Live Chat session and automatically reconnects after restarts or in-app upgrades.

## [0.5.1] - 2026-12-31

### Changed
- Renamed primary AI prompt command from `!ask` to **`!bot`** (while keeping `!ask` as a backwards-compatible alias).

## [0.5.0] - 2026-12-31

### Added
- Multi-provider AI (`gemini`, keyless local `ollama`, `openai`), browser speech fallback, in-app GitHub Release updater, Windows background launchers, stacked 3× longer OBS overlays, prompt-injection hardening, and SQLite persistence.
