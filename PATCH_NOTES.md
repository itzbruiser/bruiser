# Bruiser AI Patch Notes

Official release notes for [itzbruiser/bruiser](https://github.com/itzbruiser/bruiser).  
Bruiser AI reads the latest release notes automatically inside the dashboard under **Updates & Releases**.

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
- **3× Longer Queued OBS Overlays:** Replies and alerts now stay visible for **19.5–21 seconds** and stack up to **3 cards** at a time with a FIFO queue (up to 25 pending items) so busy chat never cuts off older replies.

### Safety & Stability
- **Prompt & Code Injection Hardening:** Viewer messages are isolated from bot instructions and filtered for override, secret-access, code/SQL/HTML/shell, and moderation-command attempts.
- **Outgoing Reply Filtering:** Strips hidden characters, code fences, leading `/` and `.` command prefixes, AI-generated links, and sensitive key/env patterns across chat and overlays.
- **Platform Validation:** Hardened Twitch IRC message sending and restricted YouTube stream link lookups strictly to official YouTube hosts with a 5-second timeout.
- **Heavy-Chat Freeze Fixes:** Added AI/TTS request timeouts (`25s` / `20s`), single-flight AI turn locking, memory pruning, debounced dashboard refreshes, and audio playback cleanup.

### Compatibility
- Fixed HTTP 400 error on `gemma-4-26b-a4b-it` by guarding Gemini-only thinking/schema parameters.
- Added Node 26 compatibility across platform adapters and aligned `esbuild` with Vite 8.

---

## How to Publish a New Release (Maintainers)

The release workflow only runs **manually** (never automatically on push or tag) to protect your GitHub Actions free-tier minutes:

1. Bump `"version"` in `package.json` (for example `0.5.1`).
2. Add a new `## 0.5.1 - YYYY-MM-DD` section at the top of this file (and mirror details in `CHANGELOG.md`).
3. Commit and push to `main`.
4. Open your repo on GitHub → **Actions** → **Build & Publish Release (Manual)** → **Run workflow**.
   - Leave the `tag` field blank to publish `v<package.json version>`, or enter a tag like `v0.5.1`.
   - The action builds `dist/`, packages `bruiser-ai-prebuilt.zip`, pulls your notes from this file, and publishes the GitHub Release so users can click **Upgrade** in the app without recompiling.
