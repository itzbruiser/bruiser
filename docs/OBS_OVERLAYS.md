# OBS Studio & Streamlabs Overlays Guide (v0.6.1)

Bruiser AI provides a real-time WebSocket-synchronized overlay system that works identically in **OBS Studio** and **Streamlabs Desktop** — with **1-click installation**, a downloadable **OBS Scene Pack**, and a **16:9 drag-and-drop Stage Editor**.

---

## Fastest Setup (2 Options)

### Option 1 — 1-Click Auto-Add via OBS WebSocket
1. In OBS Studio, open **Tools → WebSocket Server Settings**, enable the WebSocket server (default port `4455`), and note your password (if set).
2. In Bruiser AI, open **OBS & Overlays → OBS / Streamlabs Bridge**, enter your port/password, and click **Connect**.
3. Click **Add Overlay to Current Scene** — Bruiser AI automatically inserts a `1920×1080` or `2560×1440` Browser Source named **`Bruiser AI Stage`** into your active OBS scene (matching the `1080p` / `1440p` selector in the Stage Editor).

### Option 2 — Import the Ready-Made OBS Scene Pack
1. In Bruiser AI, open **OBS & Overlays → 16:9 Stage Editor & URLs** (or Step 4 of the Setup Guide), pick **`1080p`** or **`1440p`**, and click **OBS Scene Pack**.
2. In OBS Studio, open **Scene Collection → Import**, pick `Bruiser-AI-OBS-Scene-Collection.json`, and switch to the imported collection.

---

## Browser-Source URLs

Every URL supports optional overrides:
- `?layout=<layout-id>` — lock a source to a specific saved layout (e.g., `?overlay=all&layout=just-chatting`)
- `?audio=1` or `?audio=0` — force audio playback on/off for that specific source

| URL | Recommended Size | Description |
| :--- | :--- | :--- |
| `http://localhost:3000/?overlay=all` | `1920×1080` or `2560×1440` | Full Co-Host Stage: all enabled widgets scaled uniformly from a canonical `1920×1080` canvas to match the Stage Editor 1:1 |
| `http://localhost:3000/?overlay=avatar` | `400×400` | Animated Co-Host Avatar only (mouth animation + expression glow) |
| `http://localhost:3000/?overlay=subtitles` | `900×300` | Broadcast AI subtitle cards only |
| `http://localhost:3000/?overlay=events` | `600×360` | EventSub alerts, Trivia/Giveaway banners & `!so` Shoutout cards |
| `http://localhost:3000/?overlay=poll` | `520×380` | Live Chat Poll & Point-Betting Prediction bars |
| `http://localhost:3000/?overlay=counters` | `420×220` | Real-time Death, Win & custom stream counters |
| `http://localhost:3000/?overlay=goals` | `480×260` | Follower, Sub, Bits & custom Stream Goal progress bars |
| `http://localhost:3000/?overlay=nowplaying` | `480×140` | Active viewer Song Request & queue counter |
| `http://localhost:3000/?dock=chat` | Custom Dock | Vertical OBS / Streamlabs control dock (Chat, Scenes, Clip, Vision, SFX) |

---

## Avoiding Double-Audio Echo

In **Personality & Voice → Voice, TTS & Mic**, choose your **Audio Output Target**:
- **Studio Only:** Voice and SFX play only inside your browser dashboard.
- **OBS Overlay Only (Recommended when streaming):** Dashboard stays silent while OBS Browser Source outputs clean voice + SFX audio to your stream mixer.
- **Both Studio & OBS:** Monitor in both places (mute the OBS source in your headphones if you hear echo).

---

## OBS Bridge Controls & Automations

When connected to OBS WebSocket v5 (`ws://127.0.0.1:4455`) or Streamlabs Desktop Remote Control (`ws://127.0.0.1:59650/api/websocket`), Bruiser AI can:
- Switch active scenes and toggle recording or save the **OBS Replay Buffer**
- Toggle visibility of individual sources in the current scene (including **5s Pop** for meme overlays)
- Toggle source/camera filters on and off
- Capture an active scene screenshot for free-tier **AI Screen Vision ("Look at Screen")**
- Run **Auto-Scene Rules** (auto-switch overlay layouts, mute/unmute AI, play SFX, or post chat announcements on scene change)
- Fire actions from the visual **"When X Happens → Do Y" Automation Builder**
