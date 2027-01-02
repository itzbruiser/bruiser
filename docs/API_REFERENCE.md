# Bruiser AI — API & WebSocket Reference (v0.6.1)

Bruiser AI serves its React studio, transparent OBS Browser Sources, OBS Custom Dock, REST API, and real-time WebSocket stream on **`http://localhost:3000`** (configurable via `PORT`).

> All mutating `/api/*` endpoints enforce a same-origin `Origin` guard. Hotkey endpoints under `/api/hotkey/*` are restricted to loopback/private LAN + timing-safe webhook token.

---

## Core Studio & Settings

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/bootstrap` | Full initial snapshot: settings, accounts, chat logs, commands, viewers, rewards, timers, clips, quotes, counters, goals, songs, automations, active games/challenges/polls/predictions/giveaways/heist, layouts, OBS status/rules, SFX, Discord status, pacing, usage |
| `GET` / `PUT` | `/api/settings` | Read or update `BruiserSettings` (including `botName`, personality, AI provider/model, speech read filter `ttsReadMode`/`ttsReadCategories`/`ttsCooldownSec`, AutoMod, pacing, greetings, relay, Discord toggles) |
| `GET` | `/api/providers/status` | Read-only configuration status for Gemini, OpenAI, and detected local Ollama models |
| `GET` | `/api/pacing` | Live co-host pacing readout (effective cooldown, replies/min, replies/hr, backoff status) |
| `GET` | `/api/diagnostics` | Plain-English system health checks, Node version, SQLite DB size, and backup summary |
| `POST` | `/api/diagnostics/backup` | Create an immediate SQLite snapshot in `data/backups/` |
| `GET` | `/api/export/bundle` | Download full JSON configuration backup |
| `POST` | `/api/import/bundle` | Restore sanitized settings, commands, rewards, and timers from JSON backup |
| `POST` | `/api/system/shutdown` | Loopback-only graceful server shutdown (`X-Requested-With: bruiser-shutdown`) |

## Chat, Co-Host & Vision

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/chat/send` | Process a simulated or dashboard chat message through AutoMod, commands, games, and AI |
| `POST` | `/api/chat/say` | Speak directly as your co-host (`text`, `expression`, `broadcastToChat`) |
| `DELETE` | `/api/chat` | Clear chat history |
| `POST` | `/api/tts/test` | Synthesize a test phrase with current voice/style (returns Gemini audio or browser fallback flag) |
| `POST` | `/api/vision/analyze` | Free-tier Gemini Vision reaction to an OBS scene screenshot (`useObs: true`) or uploaded base64 frame |
| `POST` | `/api/modqueue/:id/approve` | Approve (and optionally edit) a queued AI reply when Mod Approval Mode is active |
| `POST` | `/api/modqueue/:id/discard` | Discard a queued AI reply |

## Games, Polls, Predictions & Giveaways

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/games/trivia` | Start a new trivia round |
| `POST` | `/api/games/trivia/hint` | Reveal a spoiler-safe trivia hint |
| `POST` | `/api/games/trivia/end` | End the active trivia round |
| `POST` | `/api/games/event` | Start an interactive chat challenge with exact expected response and automatic point payout |
| `POST` | `/api/games/challenge/complete` | Mark the active chat or reward challenge completed |
| `POST` | `/api/games/challenge/cancel` | End the active challenge (and refund redeemed viewer points for reward challenges) |
| `POST` | `/api/games/scramble` / `/api/games/scramble/end` | Start or end a Word Scramble round (reveals answer when ended) |
| `POST` | `/api/games/boss` / `/api/games/boss/end` | Start or end a Co-Op Boss Raid (`bossName`, `maxHp`) |
| `POST` | `/api/games/heist/end` | Cancel a recruiting Heist and refund wagered points |
| `POST` | `/api/polls` / `/api/polls/end` | Start or close a live chat poll |
| `POST` | `/api/predictions/start` | Start a 2-option point-betting prediction (`question`, `option1`, `option2`) |
| `POST` | `/api/predictions/lock` | Lock open prediction bets |
| `POST` | `/api/predictions/resolve` | Pay winners proportionally (`{ winnerOptionId: 1 \| 2 }`, also accepts `winner`) |
| `POST` | `/api/predictions/cancel` | Cancel active prediction and refund all wagers |
| `POST` | `/api/giveaways/start` | Open a chat raffle (`title`, `keyword`, `subLuckMultiplier`) |
| `POST` | `/api/giveaways/draw` | Draw (or re-roll) a weighted giveaway winner |
| `POST` | `/api/giveaways/end` | Close the active giveaway |

## Community Data: Quotes, Counters, Songs, Goals & Automations

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` / `POST` / `DELETE` | `/api/quotes`, `/api/quotes/:id` | List, add, or delete stream quotes |
| `GET` / `POST` / `DELETE` | `/api/counters`, `/api/counters/:name` | List, increment/set (`delta` or `value`), or delete live stream counters |
| `GET` / `POST` / `DELETE` | `/api/songs`, `/api/songs/skip`, `/api/songs/clear` | List, queue, skip, or clear Song Requests |
| `GET` / `POST` / `DELETE` | `/api/goals`, `/api/goals/:id` | Manage draggable OBS Stream Goal Bars |
| `GET` / `POST` / `DELETE` | `/api/automations`, `/api/automations/:id`, `/api/automations/:id/test` | CRUD and 1-click Test Fire for Visual Automation Rules |
| `GET` / `PATCH` | `/api/viewers`, `/api/viewers/:platform/:userId` | List viewers (including loyalty `rank` and `watchMinutes`) or edit points/memory notes |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/rewards`, `/api/rewards/:id` | Manage custom `!redeem` channel rewards |
| `GET` / `POST` / `DELETE` | `/api/commands`, `/api/commands/:name` | Manage custom chat commands |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/timers`, `/api/timers/:id` | Manage scheduled chat timers |
| `GET` / `POST` / `DELETE` | `/api/sfx`, `/api/sfx/play`, `/api/sfx/:id` | Play built-in or uploaded custom sound effects |

## OBS Studio, Streamlabs & Overlay Layouts

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/layouts`, `/api/layouts/:id`, `/api/layouts/:id/activate` | Manage named 16:9 overlay layouts |
| `POST` | `/api/overlay/test` | Broadcast a preview expression/subtitle to connected OBS overlays |
| `POST` | `/api/obs/connect` / `/api/obs/disconnect` | Connect or disconnect OBS WebSocket v5 / Streamlabs Remote Control |
| `POST` | `/api/obs/scene` / `/api/obs/record-toggle` / `/api/obs/replay-buffer` | Switch scenes, toggle recording, or save Replay Buffer |
| `GET` | `/api/obs/scene-items` | List sources in the current OBS scene |
| `POST` | `/api/obs/source-visibility` | Show/hide an OBS scene item (supports optional `durationSec` timed pop-up) |
| `POST` | `/api/obs/filter-toggle` | Enable/disable a filter on an OBS source or camera |
| `POST` | `/api/obs/add-overlay-source` | 1-click insert `1920×1080` or `2560×1440` Bruiser AI Browser Source into current OBS scene (optional `{ width, height }`) |
| `GET` | `/api/obs/scene-collection` | Download ready-to-import `Bruiser-AI-OBS-Scene-Collection.json` (supports `?res=1440p` for `2560×1440`) |
| `POST` / `DELETE` | `/api/obs/rules`, `/api/obs/rules/:id` | Manage automatic OBS scene rules |

## Platforms, Moderation, Discord & Stream Deck Hotkeys

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/moderation/shield` | Toggle Anti-Raid Shield Mode (local AutoMod + Twitch Helix Shield Mode) |
| `POST` | `/api/shoutout` | Fire a `!so` shoutout with Twitch Helix lookup and OBS Shoutout card |
| `POST` | `/api/twitch/sync-channel` | Pull live Twitch stream title & game into AI context |
| `POST` | `/api/twitch/channel-info` | Push updated stream `title` and `game` live to Twitch |
| `POST` | `/api/twitch/clip` | Create a 30-second Twitch clip (`GET /api/clips` lists history) |
| `GET` / `POST` / `DELETE` | `/api/twitch/channel-points`, `/api/twitch/reward-mappings` | Sync Twitch Channel Points & map actions |
| `POST` | `/api/discord/webhook` / `/api/discord/test` | Save Discord Webhook URL to `local_secrets` or send test embed |
| `GET` | `/api/stream/status` / `/api/stream/recap` | Live stream status and post-stream recap metrics |
| `ALL` | `/api/hotkey/:action?token=<token>` | Local Stream Deck / Touch Portal trigger (`clip`, `toggle-mute`, `replay`, `record`, `scene`, `layout`, `sfx`, `trivia`, `scramble`, `boss`, `vision`, `say`) |
| `POST` | `/api/hotkey/rotate` | Rotate local hotkey webhook token |
| `GET` / `POST` | `/api/update/check` / `/api/update/apply` | Check GitHub Releases & apply prebuilt in-app update |

---

## WebSocket Events (`/ws`)

Every dashboard tab, OBS Browser Source, and OBS Custom Dock connects to `ws://localhost:3000/ws` and receives live JSON events:
- `state:sync`, `settings:updated`, `accounts:status`, `layout:updated`, `obs:status`, `stream:status`, `pacing:updated`
- `chat:message`, `avatar:state`, `tts:audio`, `tts:speak` (with `audience`, `category`, `privateStreamerOnly`), `sfx:play`, `overlay:event`, `shoutout:show`
- `trivia:updated`, `poll:updated`, `scramble:updated`, `boss:updated`, `prediction:updated`, `giveaway:updated`, `heist:updated`, `challenge:updated`
- `counters:updated`, `goals:updated`, `songs:updated`, `modqueue:updated`, `clip:created`, `usage:updated`, `ai:error`
