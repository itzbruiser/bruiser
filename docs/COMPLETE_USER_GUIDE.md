# Bruiser AI — Complete User & Streamer Guide (v0.6.1)

Welcome to **Bruiser AI** — your all-in-one virtual streaming co-host, community game engine, AutoMod guardian, and OBS / Streamlabs overlay studio.

> **Important Naming Note:** **Bruiser AI** is the name of the desktop program. Your on-screen virtual co-host can have **any name you want** (e.g., *Nova*, *Milo*, *Vex*, *Koda*, or *Bruiser*). Once you set your bot's name, chat triggers (`!<botname>`, `@<botname>`), overlays, voice wake-words, and AI personality all adapt automatically.

---

## Table of Contents

1. [Installation (Windows, macOS & Linux)](#1-installation-windows-macos--linux)
2. [Getting Your Free API Keys (No Terminal Needed)](#2-getting-your-free-api-keys-no-terminal-needed)
3. [First Launch & 5-Step Setup Guide](#3-first-launch--5-step-setup-guide)
4. [Naming Your Bot, Personalities, Voice & Animated Avatars](#4-naming-your-bot-personalities-voice--animated-avatars)
5. [Connecting Twitch, YouTube, TikTok & Discord](#5-connecting-twitch-youtube-tiktok--discord)
6. [OBS Studio & Streamlabs Integration](#6-obs-studio--streamlabs-integration)
7. [Complete Chat Command & Mini-Game Reference](#7-complete-chat-command--mini-game-reference)
8. [AutoMod, Anti-Raid Shield Mode & Pacing Protection](#8-automod-anti-raid-shield-mode--pacing-protection)
9. [Counters, Quotes, Song Requests & Stream Goal Bars](#9-counters-quotes-song-requests--stream-goal-bars)
10. [Visual Automation Builder & Stream Deck Hotkeys](#10-visual-automation-builder--stream-deck-hotkeys)
11. [Updates, Automatic Backups & System Check](#11-updates-automatic-backups--system-check)
12. [Troubleshooting & FAQ](#12-troubleshooting--faq)

---

## 1. Installation (Windows, macOS & Linux)

### Windows (Single-Click `.exe` Installer — Recommended)
1. Open the [Releases page](https://github.com/itzbruiser/bruiser/releases) and download **`Bruiser-AI-Setup-v0.6.1.exe`**.
2. Double-click the `.exe` file and click **Next → Install**.
   - Installs to `%LOCALAPPDATA%\Bruiser AI` (no Administrator password required).
   - Bundles its own portable **Node.js 22** runtime inside `runtime/` — you do **not** need to install Node.js or open PowerShell.
   - Creates a **Bruiser AI** Desktop shortcut and Start Menu entries for **Bruiser AI**, **Bruiser AI Setup Helper**, and **Stop Bruiser AI**.
3. If you reinstall or upgrade later, your `.env` keys and `data/bruiser.db` database are automatically preserved.

### Windows (From Source / Zip Archive)
- Double-click **`Install-Bruiser-AI.bat`** to install dependencies and create Desktop shortcuts.
- Double-click **`Configure-Bruiser-AI.bat`** to open the visual API key setup helper.
- Double-click **`Start-Bruiser-AI.bat`** to run silently in the background (with System Tray icon) and **`Stop-Bruiser-AI.bat`** to stop it.

### macOS
1. Download the release archive or clone the repository.
2. Double-click **`Install-Bruiser-AI-macOS.command`** (if macOS Gatekeeper asks, right-click → **Open**).
3. Includes native macOS notifications when your connected stream goes offline.

### Linux
1. Run `chmod +x scripts/install-linux.sh && ./scripts/install-linux.sh`.
2. Creates an application launcher `.desktop` entry and desktop notifications via `notify-send`.

---

## 2. Getting Your Free API Keys (No Terminal Needed)

Bruiser AI stores API keys strictly on your PC inside a local `.env` file — **never in your browser**. On Windows, open **Bruiser AI Setup Helper** (`BruiserSetup.exe` or `Configure-Bruiser-AI.bat`) to paste keys with clickable links and automatic `.env.bak` backups.

### A. Google Gemini / Gemma 4 Free-Tier Key (Recommended — $0/month)
1. Visit **[https://aistudio.google.com/apikey](https://aistudio.google.com/apikey)** and sign in with a Google account.
2. Click **Create API Key** and copy the key.
3. Paste it into **Google Gemini API Key** inside **Bruiser AI Setup Helper** and click **Save & Launch Bruiser AI**.
4. Bruiser AI defaults to **`gemma-4-26b-a4b-it`** for maximum free-tier daily quota, with automatic rate-limit protection.

> **Prefer 100% Offline AI with Zero Keys?** Install [Ollama](https://ollama.com), run `ollama pull llama3.2`, and select **Ollama (Free Local - No Key)** in **Personality & Voice → Identity & Persona**.

### B. Twitch Developer Credentials (Optional — for 2-Way Bot Replies, Clips, Shield Mode & EventSub)
*(Note: You can read Twitch chat instantly with zero API keys by typing your channel name in the left sidebar!)*
1. Go to **[https://dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps)** → **Register Your Application**.
2. Name it anything (e.g., `My Stream Co-Host`).
3. Add **OAuth Redirect URL**: `http://localhost:3000/api/auth/twitch/callback`
4. Set Category to **Chat Bot**, click **Create**, then click **Manage** to copy your **Client ID** and generate a **Client Secret**.
5. Paste both into **Bruiser AI Setup Helper** and restart Bruiser AI.

### C. YouTube Live OAuth Credentials (Optional)
1. Go to **[https://console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials)**, enable **YouTube Data API v3**, and create an **OAuth Client ID** (Web Application).
2. Add Authorized Redirect URI: `http://localhost:3000/api/auth/youtube/callback`.
3. Paste **Client ID** and **Client Secret** into **Bruiser AI Setup Helper**.

---

## 3. First Launch & 5-Step Setup Guide

When Bruiser AI starts:
- A **System Tray icon** appears in your Windows taskbar (right-click to Open Dashboard, Create Twitch Clip, or Stop Bruiser AI).
- Your browser opens to **`http://localhost:3000`**.
- The **5-Step Beginner Setup Guide** walks you through:
  1. **Bot Identity:** Name your co-host and pick an animated avatar.
  2. **Free AI Key:** Verify your Gemini / Gemma 4 or Ollama connection.
  3. **Link Accounts:** Copy Redirect URIs and verify Twitch / YouTube status.
  4. **OBS / Streamlabs:** 1-click **"Add Overlay to Current Scene"** or download the **OBS Scene Pack (`.json`)**.
  5. **Launch Checklist:** Green readiness check before you go live.

Reopen the Setup Guide anytime via the **Setup Guide** button in the left sidebar.

---

## 4. Naming Your Bot, Personalities, Voice & Animated Avatars

Open **Personality & Voice** — organized into 3 clean sub-tabs:

### Identity & Persona
- **Co-Host Bot Name:** Change your co-host's name anytime. Chat automatically accepts `!<yourname>`, `@<yourname>`, and `!bot`.
- **AI Provider & Model:** Switch seamlessly between **Gemini / Gemma 4** (free tier), **Ollama** (local offline), or **OpenAI-compatible** providers.
- **8 Personality Presets:** `Funny`, `Sarcastic`, `Friendly`, `Chaotic`, `Intelligent`, `Competitive`, `Savage`, and `Custom` (write your own instructions).
- **Spontaneous Chat Rate:** Control how often your co-host chimes in unprompted (`0%` = mentions & commands only).
- **Twitch EventSub Alert Rules & Channel Points Mapper:** Toggle individual alerts (Follows, Subs, Gift Subs, Cheers, Raids, Redemptions), set minimum thresholds, attach SFX, and sync Twitch Channel Points rewards to trigger actions automatically.

### Voice, TTS & Mic
- **What Gets Read Aloud (Live Studio Quick Button & Voice Tab):** Click the **Read Mode** button in the **Live Studio** toolbar (next to **Audio On**) or configure it under **Voice, TTS & Mic** to choose between:
  - **Streamer Only:** Private headphone mode — reads only Stream Alerts & your own voice/studio commands strictly in your Studio tab while keeping OBS completely silent.
  - **Selective:** Toggle exactly which of the 6 speech categories (`Streamer & Voice Cmds`, `Stream Alerts & Points`, `Direct Chat Mentions`, `Spontaneous Banter`, `Games, Polls & Betting`, `Greetings & Commands`) get spoken aloud.
  - **Everyone (All):** Speaks all co-host replies, alerts, games, and shoutouts to your selected playback target.
- **Busy-Chat Voice Cooldown:** Set a `0–30s` minimum gap between spoken chat/game lines so active chats never overwhelm your broadcast (alerts and your voice commands always play immediately).
- **Voice Output Routing:** Pick **Studio Only**, **OBS Overlay Only**, or **Both** so you never get double-audio echo.
- **5 Studio Voices:** `Fenrir`, `Puck`, `Kore`, `Charon`, and `Zephyr` with distinct browser `speechSynthesis` fallback profiles when Gemini TTS quota is saved.
- **Hands-Free Voice Commands & Mic Calibration:** Test your mic input level, pick your microphone, and set a custom wake word (default `"Hey <BotName>"`). In **Live Studio**, enable **Voice Cmds** to say:
  - `"clip that"` — creates a Twitch clip immediately
  - `"look at my screen"` — triggers free-tier Gemini Vision to react to your current OBS scene
  - `"add a death"` / `"add a win"` — increments your live OBS counters hands-free
  - `"Hey <BotName>, roast my aim"` — asks your co-host directly

### Animated Avatar & PNGTuber
- **Built-In Animated Avatars:** **Bruiser Live** (2D audio-reactive SVG), **Vanguard**, **Strategist**, and **Phantom** (full-resolution portraits with natural rhythmic talking mouth movement and expression reactions).
- **Preview Expressions (4s):** Click `Listening`, `Speaking`, `Hyped`, `Sarcastic`, or `Alert` to preview animations on both the Studio stage and OBS overlays.
- **Custom 5-Slot PNGTuber:** Upload your own PNG/WebP/JPG/GIF images (up to 1.4 MB each) for `Idle`, `Talking`, `Hyped`, `Sarcastic`, and `Alert`.

---

## 5. Connecting Twitch, YouTube, TikTok & Discord

- **Left Sidebar (`Platform Accounts`):**
  - Click **Link Twitch** or **Link YouTube** for full OAuth two-way chat. Tokens are stored in SQLite, refreshed automatically in the background, and stay linked across restarts and app updates.
  - Or enter any Twitch channel name for instant **Read-Only** listening with zero OAuth setup.
  - Click **Pull Twitch** / **Push to Twitch** in **Live Studio** to sync or update your live Twitch stream title and game/category directly.
- **Multistream Chat Relay (`Safety & Tools → Shoutouts, Relay & Discord`):**
  - Enable **Twitch ↔ YouTube Relay** to mirror chat messages between platforms with `[Twitch]` / `[YouTube]` prefixes.
  - Enable **Broadcast Bot to All Chats** so bot replies appear on every connected stream chat simultaneously.
- **Discord Webhook Announcements (`Safety & Tools → Shoutouts, Relay & Discord`):**
  - Paste a Discord Channel Webhook URL (stored locally in SQLite) to auto-post **Go-Live alerts**, **New Clips**, and **Post-Stream Recaps**, and verify with **Send Test Ping**.

---

## 6. OBS Studio & Streamlabs Integration

Open **OBS & Overlays** (3 clean sub-tabs):

### 1. 16:9 Stage Editor & URLs
- **Drag-and-Drop Canvas (`1080p` / `1440p` 1:1 Match):** Reposition and scale all 7 overlay widgets (`Avatar`, `Subtitles`, `Alerts`, `Poll / Bets`, `Counters`, `Goals`, `Now Playing`), switch between **`1080p` (`1920×1080`)** and **`1440p` (`2560×1440`)** targets with exact pixel coordinate/width readouts, toggle visibility, pick accent colors, and save unlimited named layouts (`Gaming`, `Just Chatting`, `BRB`, or custom).
- **1-Click OBS Scene Pack:** Pick `1080p` or `1440p` and click **OBS Scene Pack** to download `Bruiser-AI-OBS-Scene-Collection.json` and import it via **OBS → Scene Collection → Import**.
- **Individual or Combined URLs:** Add `http://localhost:3000/?overlay=all` as a single `1920×1080` or `2560×1440` Browser Source, or add individual widget URLs (`?overlay=avatar`, `?overlay=counters`, `?overlay=goals`, `?overlay=nowplaying`, etc.).
- **OBS Custom Browser Dock:** In OBS, open **Docks → Custom Browser Docks**, name it `Bruiser AI`, and paste `http://localhost:3000/?dock=chat`.

### 2. OBS / Streamlabs Bridge
- In OBS Studio, enable **Tools → WebSocket Server Settings** (default port `4455`), then connect in Bruiser AI (Streamlabs Remote Control defaults to port `59650`).
- **1-Click Add Overlay to Current Scene:** Automatically inserts a `1920×1080` or `2560×1440` Bruiser AI Browser Source (matching your selected Stage Editor target) into your active OBS scene.
- **Live Controls:** Switch scenes, toggle recording, save the OBS Replay Buffer, toggle individual scene source visibility (including **5s Pop** for meme overlays), toggle source/camera filters, and create **Auto-Scene Rules** (e.g., switch layout & mute AI automatically when changing to `BRB`).

### 3. Goals, Automations & Hotkeys
- Manage live **OBS Stream Goal Bars**, build **Visual Automations**, and copy **Stream Deck / Touch Portal** webhook URLs.

---

## 7. Complete Chat Command & Mini-Game Reference

*(Default prefix is `!`, customizable in **Safety & Tools**. All mini-games, betting, counters, quotes, and AutoMod commands use **zero AI quota**!)*

### AI Co-Host & Info
| Command | Who Can Use | What It Does |
| :--- | :--- | :--- |
| `!<botname> <msg>` / `!bot <msg>` / `@<botname>` | Everyone | Ask your AI co-host anything |
| `!commands` / `!help` | Everyone | Lists active commands & games |
| `!about` / `!ping` | Everyone | Bot info & latency check |
| `!forgetme` | Everyone | Clears a viewer's saved AI memory notes |

### Free-Tier Mini-Games, Betting & Giveaways (0 AI Quota)
| Command | Who Can Use | What It Does |
| :--- | :--- | :--- |
| `!trivia` / `!answer <guess>` | Mod (start) / Everyone | Start a trivia round and answer for points |
| `!scramble` / `!endscramble` | Everyone / Mod (end) | Start, solve, or end a Word Scramble puzzle |
| `!boss [name] [hp]` / `!attack` / `!endboss` | Mod (start/end) / Everyone | Co-op chat Boss Raid |
| `!poll <q> \| <opt1> \| <opt2>` / `!vote <n>` | Mod (start) / Everyone | Live chat poll synced to OBS |
| `!predict <q> \| <opt1> \| <opt2>` / `!bet <1\|2> <amt>` | Mod (start) / Everyone | Parimutuel point betting synced to OBS |
| `!raffle <title>` / `!enter` | Mod (start) / Everyone | Open a giveaway with optional sub-luck multiplier |
| `!slots <amount>` | Everyone | 3-reel slot machine (up to 5× jackpot) |
| `!roulette <amount>` | Everyone | 50/50 double-or-nothing gamble |
| `!heist <amount>` / `!endheist` | Everyone / Mod (cancel) | 20-second co-op bank heist (cancelling refunds wagers) |
| `!done` / `!endchallenge` | Mod / Broadcaster | Complete an active challenge or cancel/refund a redeemed reward challenge |
| `!duel @user <amount>` / `!accept` | Everyone | Head-to-head viewer point duel |
| `!8ball <question>` | Everyone | Magic 8-ball oracle |

### Community, Economy, Quotes, Counters & Songs
| Command | Who Can Use | What It Does |
| :--- | :--- | :--- |
| `!points` / `!leaderboard` / `!redeem <title>` | Everyone | Check currency, top viewers, or redeem rewards |
| `!rank` / `!watchtime` | Everyone | Check watch time & loyalty rank (`Rookie` → `Mythic`) |
| `!quote [id]` / `!addquote <text>` / `!delquote <id>` | Everyone / Mod | Recall, save, or delete stream quotes |
| `!deaths`, `!wins`, `!deaths+`, `!wins+`, `!counter <name> <+1\|-1\|set N>` | Everyone / Mod | Live counters synced to OBS |
| `!sr <song>` / `!song` / `!queue` / `!skip` | Everyone / Mod | Song request queue synced to OBS Now Playing bar |

### Streamer & Moderator Tools
| Command | Who Can Use | What It Does |
| :--- | :--- | :--- |
| `!clip` (or say `"clip that"`) | Configurable | Create a 30-second Twitch clip |
| `!so @streamer` | Mod / Broadcaster | Shoutout a streamer (Helix lookup + OBS card) |
| `!title <new title>` / `!game <new game>` | Mod / Broadcaster | Update live Twitch title or game/category |
| `!permit @user` | Mod / Broadcaster | Allow a viewer to post a link for 60 seconds |
| `!shield [on\|off]` | Mod / Broadcaster | Toggle Anti-Raid Shield Mode (syncs Twitch Shield Mode) |
| `!addcmd <name> <response>` / `!delcmd <name>` | Mod / Broadcaster | Create or remove custom chat commands |

---

## 8. AutoMod, Anti-Raid Shield Mode & Pacing Protection

Under **Safety & Tools → Safety, AutoMod & Pacing**:
- **AutoMod Filters:** Toggle **Block Unpermitted Links** (`!permit @user`), **Block Excessive ALL-CAPS**, and **Block Symbol/Repeat Spam**.
- **1-Click Anti-Raid Shield Mode:** Available in both the **Live Studio** toolbar and **Safety & Tools** (or `!shield`). Instantly locks down chat filters and triggers Twitch Helix Shield Mode when linked.
- **Stream-Safe Content Profiles:** Pick `Chill Community`, `Family-Friendly PG`, or `No Spoilers Mode`, plus optional **Mod Approval Queue** to inspect/edit spontaneous AI replies before airing.
- **Smart Pacing & Quota Protection:** Automatically syncs cooldowns with your OBS overlay display time, enforces Gemini/Gemma model rate limits, caps replies per minute/hour, and applies a 60-second backoff if Google returns HTTP `429`.

---

## 9. Counters, Quotes, Song Requests & Stream Goal Bars

- **Counters & Quotes (`Community & Games → Counters & Quotes`):** Click `-1`, `+1`, or Reset on `deaths`, `wins`, or any custom counter — updates reflect immediately on your OBS Counter widget. Save or remove memorable quotes with game context.
- **Song Queue & Clips (`Community & Games → Song Queue & Clips`):** Toggle song requests open/paused, skip tracks, clear the queue, and browse/copy/repost every Twitch clip you've created.
- **OBS Stream Goal Bars (`OBS & Overlays → Goals, Automations & Hotkeys`):** Create Follower, Subscriber, Bits, or Custom goals. Follower/Sub/Bits goals auto-increment on Twitch EventSub alerts and play a Victory Fanfare SFX at 100%!

---

## 10. Visual Automation Builder & Stream Deck Hotkeys

Under **OBS & Overlays → Goals, Automations & Hotkeys**:
- **Visual "When X Happens → Do Y" Builder:** Combine any trigger (`Chat Keyword`, `Twitch Follow`, `Twitch Sub`, `Twitch Raid`, `Twitch Cheer`, `OBS Scene Changed`, `Voice Phrase`) with any action (`Play SFX`, `Switch OBS Scene`, `Pop-up OBS Source 5s`, `Switch Overlay Layout`, `Send Chat Message`, `Increment Counter`, `Create Clip`) and test with 1 click (**Test**).
- **Stream Deck & Touch Portal Hotkeys:** Copy any token-authenticated local URL (`/api/hotkey/clip?token=...`, `/toggle-mute`, `/replay`, `/vision`, `/trivia`, `/sfx?target=airhorn`) into Elgato Stream Deck's **Website (GET in background)** action.
- **Dashboard Keyboard Shortcuts:** `Alt+Shift+C` (Clip), `Alt+Shift+M` (Toggle AI Mute), `Alt+Shift+T` (Start Trivia), `Alt+Shift+V` (Look at OBS Scene).

---

## 11. Updates, Automatic Backups & System Check

Click **System** at the bottom of the left sidebar:
- **Updates & Patch Notes:** Checks GitHub Releases automatically and lets you apply prebuilt updates (`bruiser-ai-prebuilt.zip`) in one click. Before updating, Bruiser AI creates a SQLite backup and preserves `.env`, `data/`, `logs/`, and `runtime/`.
- **System Check & Backups:** Displays plain-English green/amber/red health checks for your AI engine, Twitch, YouTube, OBS Bridge, Discord Webhook, and SQLite database, plus a **Create Backup Now** button.

---

## 12. Troubleshooting & FAQ

- **Bot says no AI key is configured:** Open **Bruiser AI Setup Helper** (`BruiserSetup.exe` or `Configure-Bruiser-AI.bat`), paste your free `GEMINI_API_KEY`, save, and restart Bruiser AI — or switch to local **Ollama** in **Personality & Voice**.
- **OBS overlay shows blank or doesn't play sound:** Make sure Bruiser AI is running (`http://localhost:3000`), verify the Browser Source matches your canvas resolution (`1920×1080` or `2560×1440`), and check **Audio Output Target** in **Personality & Voice → Voice, TTS & Mic** (set to `OBS Overlay Only` or `Both`).
- **Twitch `!title`, `!game`, `!clip`, or `!shield` says missing permissions:** Unlink and re-link Twitch once in the left sidebar so Twitch grants the v0.6.0 scopes (`clips:edit`, `channel:manage:broadcast`, `moderator:manage:shield_mode`, `moderator:manage:shoutouts`).
- **Stream ended reminder:** When your connected Twitch or YouTube stream goes offline, Bruiser AI pops a Windows taskbar notification and a dashboard banner with **View Recap**, **Pause AI**, and **Stop Server** buttons.
