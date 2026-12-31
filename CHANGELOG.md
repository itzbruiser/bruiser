# Changelog

All notable changes to **Bruiser AI** are documented in this file.

## [Unreleased]

### Added
- **Multi-Platform Integration**
  - Twitch IRC WebSocket adapter (`wss://irc-ws.chat.twitch.tv:443`) supporting both instant read-only (`justinfan`) channel listening and full 2-way OAuth 2.0 chat.
  - YouTube Live Chat adapter with Google OAuth 2.0, token refresh, active broadcast discovery, live chat polling, reply truncation (`195` chars), and instant URL/channel `oembed` linking.
  - TikTok Login Kit v2 OAuth 2.0 (PKCE `S256`) and instant `@handle` linking.
- **AI Co-Host & Voice**
  - Gemini Interactions API co-host engine (`gemini-4-hydrogen`, `gemini-helium`, `gemini-3.5-flash-lite`) with 7 personality presets + custom prompt, `[SKIP]` quiet detection, expression tags, and reply deduplication.
  - Gemini TTS (`gemini-3.8-flash-lite-tts`) with 5 studio voices (`Fenrir`, `Puck`, `Kore`, `Charon`, `Zephyr`) and customizable delivery style.
  - 3 studio avatar portraits (`Vanguard`, `Strategist`, `Phantom`) with reactive animation states.
- **Viewer Loyalty, Games & Moderation**
  - SQLite (`node:sqlite`) persistence for settings, OAuth connections, viewer profiles, memory notes, custom commands, rewards, chat logs, and AI usage telemetry.
  - Built-in `!ask`, `!trivia`, `!answer`, `!8ball`, `!points`, `!leaderboard`, `!redeem`, `!commands`, `!bruiser`, `!addcmd`, and `!delcmd`.
  - Anti-flood, global/per-user cooldowns, blocked words, restricted topics, `/` & `.` prefix sanitization, and emergency mute.
- **OBS Studio & Streamlabs Overlays**
  - Transparent WebSocket-synced browser sources at `/?overlay=all`, `/?overlay=avatar`, `/?overlay=subtitles`, and `/?overlay=events`.
  - JSON configuration export via `/api/export/bundle`.
