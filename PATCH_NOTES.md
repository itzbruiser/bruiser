# Bruiser AI Patch Notes

Official release notes for [itzbruiser/bruiser](https://github.com/itzbruiser/bruiser).  
Bruiser AI reads the latest release notes automatically inside the dashboard under **System → Updates & Patch Notes**.

---

## 0.6.1 - 2027-01-01

### Added
- **Speech Audience & Selective Read Filter:** Added a 1-click **Read Mode** button and popover right in the **Live Studio** toolbar (and mirrored in **Personality & Voice → Voice, TTS & Mic**) so broadcasters can switch instantaneously between:
  - **Streamer Only:** Private headphone mode that speaks only high-priority cues (stream alerts, channel point redemptions, clips, Look at Screen, and your own voice commands) strictly in the Studio tab while keeping OBS completely silent.
  - **Selective:** Per-category speech toggles (`Streamer & Voice Cmds`, `Stream Alerts & Points`, `Direct Chat Mentions`, `Spontaneous Banter`, `Games, Polls & Betting`, `Greetings & Commands`) with quick `Essentials Only` / `Enable All` presets.
  - **Everyone (All):** Speaks all enabled co-host output to your chosen playback destination (`Headphones (Studio)`, `Stream (OBS)`, or `Both`).
- **Busy-Chat Voice Cooldown:** Added an adjustable `0–30s` voice cooldown slider that spaces out spoken chat and game messages during high-traffic moments while letting stream alerts and streamer voice commands play immediately.

### Fixed
- **Windows `.exe` Release Build (`release.yml`):** Fixed a C# 5 compiler incompatibility in `BruiserSetup.cs` that caused the Windows installer build job to fail on `.NET Framework` `csc.exe`, re-encoded `scripts/bruiser-icon.ico` as a native multi-resolution 32-bit DIB icon (`16×16`, `32×32`, `48×48`), hardened PowerShell staging/Inno Setup lookup, and upgraded GitHub Actions (`checkout`, `setup-node`, `upload-artifact`, `download-artifact`, `action-gh-release`) to Node.js 24 versions to eliminate deprecation warnings.
- **Emotion Tag Cleanup:** Fixed an issue where repeated or multiline avatar emotion tags (such as `[SPEAKING]`) could appear verbatim in chat messages and be read aloud by TTS.
- **1:1 OBS Overlay Scaling (`1080p` & `1440p`):** Fixed a scaling mismatch between the **Stage Editor** preview and live OBS Browser Sources by rendering all 7 overlay widgets on a canonical `1920×1080` stage that scales uniformly across the editor preview, `1920×1080`, and `2560×1440`. Added a **`1080p` / `1440p`** target resolution switcher with exact pixel coordinate/width readouts (`px`) and automatic `2560×1440` sizing for **Add Overlay to Current Scene** and **OBS Scene Pack** downloads.
- **Predictions, Giveaways, Shoutouts, Counters & API Sync Fixes:** Fixed route and payload mismatches that blocked starting or resolving **Predictions**, opening **Giveaways**, clearing the **Song Queue**, firing **Shoutouts**, incrementing **Live Counters**, toggling **Shield Mode**, pushing **Twitch Title/Game**, and saving/testing **Discord Webhooks**. Added visible error banners on game, prediction, and giveaway actions.
- **Rebuilt All 7 Soundboard SFX:** Re-engineered all 7 built-in Web Audio soundboard effects (`Rimshot`, `Airhorn`, `Victory Fanfare`, `Wrong Buzzer`, `Camera Shutter`, `Alert Chime`, and `Drumroll`) with dedicated multi-layer synthesis and a master dynamics compressor so each sounds unmistakable and clean.
- **Faster 15-Second API Timeout Recovery:** Lowered AI and TTS request timeouts from `25s`/`20s` to `15s` with clear timeout recovery messaging so stalled calls reset quickly for the next message.
- **End Round / Cancel & Refund Controls:** Added **End Round** for Word Scramble, **End Raid** for Boss Raids, **Cancel & Refund** for recruiting Heists, and matching moderator chat commands (`!endscramble`, `!scramble end`, `!endboss`, `!boss end`, `!endheist`, `!endchallenge`, `!done`).
- **Interactive Chat & Reward Challenges:** Replaced open-ended challenge prompts with trackable interactive chat challenges (with exact chat instructions, live progress counters, and automatic point payouts) and added **Mark Complete** / **Refund Points** tracking for `!redeem` challenge rewards.

---

## 0.6.0 - 2027-01-01

### Major Release Highlights
- **Single-Click Windows `.exe` Installer & Portable Runtime:** GitHub Releases now ship `Bruiser-AI-Setup-v0.6.0.exe` with a bundled portable Node.js 22 runtime, zero-console `BruiserAI.exe` launcher, native Windows `BruiserSetup.exe` GUI credential helper, Desktop & Start Menu shortcuts, and System Tray status indicator — while keeping 1-click in-app auto-updates (`bruiser-ai-prebuilt.zip`) working seamlessly without overwriting `.env`, `data/`, or `runtime/`.
- **Clean, Segmented Studio UI:** Reorganized **Personality & Voice**, **Community & Games**, **Safety & Tools**, and **OBS & Overlays** into focused segmented sub-tabs so every workspace stays calm, scannable, and clutter-free.
- **Customizable Bot Name Everywhere:** Clearly separated **Bruiser AI** (the desktop program) from your **virtual co-host's name** (configurable in the Setup Guide and Personality tab). Chatters can trigger your bot using `!<yourbotname>`, `@<yourbotname>`, or `!bot`.
- **Animated High-Resolution Built-In Avatars:** Upgraded `Vanguard`, `Strategist`, and `Phantom` with full-detail talking animation frames and expression reactions (`Listening`, `Speaking`, `Hyped`, `Sarcastic`, `Alert`) alongside the audio-reactive 2D SVG `Bruiser Live` avatar and 5-slot custom PNGTuber uploads.
- **5-Step Beginner Visual Setup Guide & System Check:** Added a guided setup wizard (bot naming, animated avatar picker, direct links to Google AI Studio / Twitch / YouTube with copyable Redirect URIs, 1-click OBS overlay install, and readiness check) plus a **System Check & Backups** tab inside the System modal with plain-English diagnostics and 1-click SQLite snapshots.

### Stream-Bot Features & Free-Tier Mini-Games (0 Extra AI Quota)
- **OBS Studio & Streamlabs Deep Integration:** Added 1-click **"Add Overlay to Current Scene"**, downloadable **OBS Scene Pack (`.json`)**, live OBS **Source Visibility & 5s Pop-up / Camera Filter toggles**, draggable **Stream Goal Bars** (Followers, Subs, Bits, Custom with 100% fanfare), and a visual **"When X Happens → Do Y" Automation Builder** with Test Fire.
- **AutoMod Filters & 1-Click Anti-Raid Shield Mode:** Added automated protection against unpermitted links (with mod `!permit @user` 60s bypass), excessive ALL-CAPS, and symbol/repeat spam, plus a 1-click **Anti-Raid Shield Mode** (`!shield` + Twitch Helix Shield Mode sync).
- **Predictions, Giveaways & Zero-Quota Casino/Co-Op Games:** Added point-betting **Predictions** (`!predict`, `!bet <1|2> <amount>` with parimutuel payouts + OBS bar), **Chat Giveaways / Raffles** (`!raffle`, `!enter` with 1x–3x sub-luck multiplier and instant re-roll), **Slots** (`!slots`), **Roulette** (`!roulette`), **Co-Op Bank Heist** (`!heist`), **Word Scramble** (`!scramble`), **Boss Raids** (`!boss` / `!attack`), **Viewer Duels** (`!duel`), and **Live Polls** (`!poll` / `!vote`).
- **Stream Quotes, Live Counters & Song Requests:** Added a persistent **Quotes Database** (`!addquote`, `!quote`, `!delquote`), **Live Counters** (`!deaths`, `!wins`, `!deaths+`, voice `"add a death"`/`"add a win"`, draggable OBS Counter widget), and a **Song Request Queue** (`!sr`, `!song`, `!queue`, `!skip`, draggable OBS Now Playing bar).
- **Community Greetings, Raid Shoutouts, Ranks & Multistream Relay:** Added once-per-session greetings for first-time chatters and returning VIPs/subs, automatic Raid Shoutouts + mod `!so @streamer` with Twitch Helix lookup and OBS Shoutout cards, 60-second **Watch-Time Tracking & Loyalty Ranks** (`Rookie` → `Regular` → `Veteran` → `Legend` → `Mythic` via `!rank` / `!watchtime`), live **Twitch Title & Game Updater** (`!title`, `!game`, **Push to Twitch** button), **Discord Webhook** Go-Live / Clip / Recap announcements, and **Twitch ↔ YouTube Multistream Chat Relay**.

### Earlier Pre-Release Upgrades Bundled Into 0.6.0
- **Twitch EventSub Live Alerts & Channel Points Mapper:** Real-time EventSub WebSocket reactions with per-event thresholds, custom prompt templates, SFX triggers, and Channel Points auto-sync action mapping.
- **Drag-and-Drop 16:9 Overlay Editor & OBS Custom Browser Dock (`/?dock=chat`):** Drag, resize, and save unlimited named OBS layouts (`?overlay=all|avatar|subtitles|events|poll|counters|goals|nowplaying`) and dock a vertical control panel directly inside OBS or Streamlabs.
- **Free-Tier Screen Vision, Twitch Clipping & Soundboard:** On-demand **Look at Screen** (OBS screenshot or browser frame via free-tier Gemini Vision), hands-free Twitch clipping (`"clip that"`, `!clip`, `Alt+Shift+C`), 7 built-in Web Audio broadcast SFX + custom audio uploads, Stream Deck local hotkey webhooks (`/api/hotkey/:action`), Mod Approval Queue, Stream-End Watcher with taskbar notifications, and macOS/Linux desktop launchers.

### Stability & Security Hardening
- Hardened platform OAuth persistence across restarts and upgrades with `APP_ROOT_DIR`-anchored SQLite storage, automatic WAL checkpoints, pre-update backups (`data/backups/`), and background OAuth token refresh.
- Protected `runtime/`, `.env`, `data/`, and `logs/` during in-app GitHub upgrades.
- Kept all cloud API credentials strictly server-side (`.env`) and stored OBS/Streamlabs passwords and Discord Webhook URLs locally in SQLite `local_secrets` (never sent back raw to the browser).
- Enforced overlay-synced pacing cooldowns, model rate profiles, and 60-second automatic `429` backoff to stay well within Gemini / Gemma 4 free-tier limits.

---

## 0.5.2 - 2026-12-31

### Added
- **Auto-Reconnect Last Chat:** Bruiser AI now remembers the last Twitch channel (both signed-in two-way and read-only mode) and YouTube Live Chat you connected to and automatically reconnects on startup or after an in-app upgrade.
- **Disconnect Control:** Clicking **Disconnect** or signing out turns auto-reconnect off for that platform until you connect again.

---

## 0.5.1 - 2026-12-31

### Changed
- **`!bot` Command:** Renamed the primary chat command from `!ask` to **`!bot <prompt>`** across the bot, `!commands` list, `!about` text, dashboard buttons/placeholders, and documentation.
- **Backwards Compatibility:** `!ask` continues to work as an alias so existing viewers aren't interrupted.

---

## 0.5.0 - 2026-12-31

### Highlights
- **In-App Updates & Patch Notes:** Check for the latest GitHub Release right from the dashboard, view patch notes, open the repo directly, and upgrade pre-built releases without recompiling on your PC (keeps `.env`, `data/`, and `logs/` intact).
- **Multi-Provider AI & Keyless Local Option:** Switch anytime between **Google Gemini / Gemma** (default `gemma-4-26b-a4b-it` for maximum free-tier quota), keyless **local Ollama**, and **OpenAI-compatible** providers.
- **Browser Speech Fallback:** Automatically falls back to browser speech synthesis when server-side Gemini TTS is unavailable.
- **Windows One-Click Background Launcher:** Double-click `Start-Bruiser-AI.bat` to launch silently with automatic `Path` refresh and rotating logs (`5 MB` max × `2` files in `logs/`). Stop anytime with `Stop-Bruiser-AI.bat`.
- **3× Longer Queued OBS Overlays:** Replies and alerts stay visible longer and stack up to **3 cards** at a time with a FIFO queue so busy chat never cuts off older replies.

---

## How to Publish a New Release (Maintainers)

The release workflow runs **manually** (never automatically on push) to protect your GitHub Actions free-tier minutes:

1. Bump `"version"` in `package.json` (for example `0.6.0`).
2. Add a new `## 0.6.0 - YYYY-MM-DD` section at the top of this file (and mirror details in `CHANGELOG.md`).
3. Commit and push to `main`.
4. Open your repo on GitHub → **Actions** → **Build & Publish Release (Manual)** → **Run workflow**.
   - Leave the `tag` field blank to publish `v<package.json version>`, or enter a tag like `v0.6.0`.
   - The workflow builds and publishes BOTH **`bruiser-ai-prebuilt.zip`** (for 1-click in-app auto-updates) AND **`Bruiser-AI-Setup-vX.Y.Z.exe`** (complete single-click Windows installer with bundled portable Node.js 22 runtime).
