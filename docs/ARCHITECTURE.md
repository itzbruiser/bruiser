# Bruiser AI — Architecture Overview (v0.6.1)

Bruiser AI is a single-process Node.js + React TypeScript studio application designed to run locally on a streamer's PC with zero cloud database dependencies.

---

## High-Level Components

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Desktop Launchers (Windows BruiserAI.exe / BruiserSetup.exe / macOS)   │
│  + Bundled Portable Node.js 22 Runtime (runtime/) + System Tray Icon    │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼─────────────────────────────────────┐
│  Express + WebSocket Server (server.ts, port 3000)                      │
│  ├─ server/orchestrator.ts     Core bot engine, games, AutoMod, rules   │
│  ├─ server/ai.ts               Gemini/Gemma, Vision, TTS, Ollama, OpenAI│
│  ├─ server/db.ts               Node built-in SQLite (data/bruiser.db)   │
│  ├─ server/utils/logic.ts      Pure testable logic & rate profiles      │
│  ├─ server/updater.ts          GitHub Release prebuilt zip updater      │
│  ├─ server/oauth.ts            Twitch, YouTube, TikTok OAuth + refresh  │
│  └─ server/platforms/          twitchIrc, twitchEventSub, youtubeLive,  │
│                                obsBridge (OBS v5 & Streamlabs), discord │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ HTTP REST + /ws Broadcast
┌───────────────────────────────────▼─────────────────────────────────────┐
│  React 19 + Tailwind CSS v4 Frontend (src/)                             │
│  ├─ Streamer Studio Dashboard  5 top tabs + segmented SectionSubNav     │
│  ├─ OBS Browser Sources        /?overlay=all|avatar|subtitles|events|   │
│  │                             poll|counters|goals|nowplaying           │
│  └─ OBS Custom Browser Dock    /?dock=chat                              │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Data Persistence & Safety

- **SQLite (`node:sqlite`) at `data/bruiser.db`:** Anchored to `APP_ROOT_DIR` (or `BRUISER_APP_ROOT`) so Desktop shortcuts and updates always use the same database.
  - Tables: `settings`, `oauth_connections`, `local_secrets`, `viewers` (includes `watch_minutes` & rank), `custom_commands`, `rewards`, `scheduled_timers`, `chat_logs`, `usage_logs`, `clips`, `overlay_layouts`, `obs_scene_rules`, `custom_sfx`, `twitch_reward_mappings`, `quotes`, `counters`, `stream_goals`, `automation_rules`, `song_queue`.
  - Automatic WAL checkpoints, log retention pruning (`2,000` chat logs, `1,000` usage logs), and rolling backups in `data/backups/` before upgrades or on manual trigger.
- **Credential Isolation:**
  - Cloud API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, OAuth client secrets) live exclusively in local `.env` (edited via `BruiserSetup.exe` / `Configure-Bruiser-AI.bat` or manually) — never exposed to the browser.
  - Local integration secrets (OBS WebSocket password, Discord Webhook URL, Stream Deck token) live in SQLite `local_secrets` and are masked or kept server-side.
- **In-App Updater Protection:**
  - `server/updater.ts` downloads `bruiser-ai-prebuilt.zip` from GitHub Releases, validates entry paths against traversal, backs up SQLite, and protects `.env`, `data/`, `logs/`, `node_modules/`, and `runtime/` from ever being overwritten.
- **Zero-Quota Stream-Bot Architecture:**
  - All chat commands, AutoMod filters, Shield Mode, Predictions, Giveaways, Slots, Roulette, Heist, Duels, Scramble, Boss Raids, Polls, Quotes, Counters, Song Requests, Greetings, Shoutouts, Loyalty Ranks, Stream Goals, and Visual Automations execute locally with **zero AI API calls**, reserving your Gemini / Gemma 4 free-tier quota strictly for AI co-host replies, AI trivia generation, TTS, and on-demand Vision.
