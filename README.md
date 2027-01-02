# Bruiser AI

**Bruiser AI** is a local-first AI streaming co-host, full-featured chat bot, and OBS / Streamlabs browser-source studio built to run cleanly on the **Google Gemini / Gemma 4 free tier** (or 100% locally via **Ollama** with zero API keys).

> **Bruiser AI** is the desktop studio program — you can name your on-screen co-host bot **anything you want** (e.g., *Nova*, *Vex*, *Milo*, or *Bruiser*). Chatters automatically trigger it via `!<botname>`, `@<botname>`, or `!bot`.

![Bruiser AI Live Studio Dashboard](docs/images/studio-dashboard.png)

---

## Why Streamers Use Bruiser AI

- **1-Click Windows `.exe` Installer (Zero PowerShell):** Download `Bruiser-AI-Setup-v0.6.0.exe` from [GitHub Releases](https://github.com/itzbruiser/bruiser/releases). It bundles a portable Node.js 22 runtime, creates your Desktop shortcut, includes a point-and-click **Setup Helper** for your free API key, and supports **1-click in-app auto-updates**.
- **Animated Co-Host Avatars & 5-Slot PNGTuber:** Choose between the audio-reactive 2D **Bruiser Live** avatar, three animated high-res studio co-hosts (**Vanguard**, **Strategist**, **Phantom**) with mouth movement and expression reactions, or upload your own 5-slot PNGTuber art.
- **Deep OBS Studio & Streamlabs Integration:** Drag-and-drop **16:9 Visual Overlay Editor** with saved layouts, **1-click "Add Overlay to OBS"**, downloadable **OBS Scene Pack (`.json`)**, **OBS Custom Browser Dock (`/?dock=chat`)**, live scene/source/filter toggles, Replay Buffer saves, and free-tier **AI Screen Vision ("Look at Screen")**.
- **Complete Stream Bot (Zero Extra AI Quota):** Includes AutoMod (links + `!permit`, caps, spam), **1-Click Anti-Raid Shield Mode**, Twitch EventSub alerts, Channel Points mapper, **Predictions** (`!bet`), **Giveaways** (`!raffle`), **Slots / Roulette / Heist / Duels / Scramble / Boss Raids / Polls / Trivia**, **Live Counters** (`!deaths`, `!wins`), **Stream Quotes**, **Song Requests**, **Watch-Time Loyalty Ranks**, **Raid Shoutouts (`!so`)**, **Discord Webhooks**, and **Twitch ↔ YouTube Multistream Relay**.
- **Free-Tier Safe & Privacy-First:** Defaults to `gemma-4-26b-a4b-it` with overlay-synced cooldowns, per-minute/hour caps, and automatic `429` backoff so your co-host adds hype without taking over chat or burning quota. All data stays locally in SQLite (`data/bruiser.db`) and `.env`.

---

## Studio Screenshots

| Animated Co-Host Avatars & Personality | 16:9 Drag-and-Drop OBS Overlay Editor |
| :---: | :---: |
| ![Animated Co-Host Avatars](docs/images/animated-avatars.png) | ![16:9 Overlay Editor & OBS Bridge](docs/images/overlay-editor-obs.png) |

![Community Games, Predictions & Counters](docs/images/games-community.png)

---

## Quick Start (2 Minutes)

### Option A — Windows Single-Click Installer (Recommended for Everyone)
1. Download **`Bruiser-AI-Setup-v0.6.0.exe`** from the latest [GitHub Release](https://github.com/itzbruiser/bruiser/releases).
2. Double-click the installer — no Node.js or PowerShell knowledge needed.
3. On the final screen, open **Bruiser AI Setup Helper** to paste your free [Google AI Studio API Key](https://aistudio.google.com/apikey) (or skip it to run 100% offline with [Ollama](https://ollama.com)).
4. Double-click the **Bruiser AI** icon on your Desktop. Follow the built-in **5-Step Beginner Setup Guide** to name your bot, link Twitch/YouTube, and add the overlay to OBS in one click.

### Option B — macOS, Linux, or Running from Source
- **macOS:** Download the repo/release and double-click `Install-Bruiser-AI-macOS.command`.
- **Linux:** Run `chmod +x scripts/install-linux.sh && ./scripts/install-linux.sh`.
- **Developers (Node.js 22+):**
  ```bash
  git clone https://github.com/itzbruiser/bruiser.git
  cd bruiser
  cp .env.example .env   # Add GEMINI_API_KEY (or use local Ollama)
  npm install
  npm run dev
  ```
  Open `http://localhost:3000`.

---

## Documentation

Everything is documented in focused guides so this page stays clean:

- **[Complete User Guide (`docs/COMPLETE_USER_GUIDE.md`)](docs/COMPLETE_USER_GUIDE.md)** — Full step-by-step walkthrough from double-click install to getting API keys, renaming your bot, OBS/Streamlabs setup, every chat command & mini-game, AutoMod, automations, Discord webhooks, Stream Deck hotkeys, and troubleshooting.
- **[OBS & Streamlabs Overlays (`docs/OBS_OVERLAYS.md`)](docs/OBS_OVERLAYS.md)** — Browser-source URLs, 16:9 layout editor, Custom Browser Dock, Scene Pack import, and OBS WebSocket v5 setup.
- **[OAuth & Platform Linking (`docs/OAUTH_AND_PLATFORMS.md`)](docs/OAUTH_AND_PLATFORMS.md)** — Step-by-step Twitch, YouTube Live, TikTok, and Discord Webhook setup.
- **[API & Webhook Reference (`docs/API_REFERENCE.md`)](docs/API_REFERENCE.md)** — All REST endpoints, WebSocket events, and Stream Deck local hotkey URLs.
- **[Architecture Overview (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md)** — Backend modules, SQLite schema, updater protection, and security model.
- **[Patch Notes (`PATCH_NOTES.md`)](PATCH_NOTES.md)** & **[Changelog (`CHANGELOG.md`)](CHANGELOG.md)** — Full release history and maintainer release instructions.

---

## License

Released under the [MIT License](LICENSE).
