# Security Policy

## Supported Versions

Security fixes are applied to the latest `main` branch of Bruiser AI.

## Reporting a Vulnerability

If you discover a security issue (for example: OAuth state bypass, token leakage, XSS in chat logs/overlays, or command injection), please **do not** open a public GitHub issue.

Instead, report it privately to the repository maintainer with:

1. A clear description of the vulnerability and affected files.
2. Steps to reproduce or a minimal proof of concept.
3. Any suggested remediation if known.

We will acknowledge receipt and work on a fix as quickly as possible.

## Security Architecture & Built-In Safeguards

Bruiser AI enforces the following security boundaries by design:

### 1. Secrets & API Key Isolation
- `GEMINI_API_KEY`, `OPENAI_API_KEY`, `TWITCH_CLIENT_SECRET`, `YOUTUBE_CLIENT_SECRET`, and `TIKTOK_CLIENT_SECRET` are read **only** on the Node.js backend (`process.env`).
- There are no browser inputs for secrets and no secrets are serialized into `/api/bootstrap`, `/api/providers/status`, or `/api/export/bundle`.
- `.gitignore` excludes `.env*` (keeping `.env.example` tracked), `data/`, and `logs/`.

### 2. OAuth 2.0 CSRF, Origin & PKCE Controls (`server/oauth.ts`)
- Every OAuth authorization URL generates a 256-bit cryptographic `state` paired with an `HttpOnly`, `Secure`, `SameSite=None` browser-bound nonce cookie (`oauth_state_nonce`).
- States are single-use, expire after 10 minutes, and are verified with `crypto.timingSafeEqual`.
- TikTok Login Kit v2 enforces PKCE (`S256`).
- Destructive logout actions (`POST /api/auth/logout`) validate the request `Origin` against `APP_URL`.
- OAuth popup callbacks post messages strictly to `window.location.origin` and escape serialized JSON payloads (`<` -> `\u003c`).

### 3. Livestream Chat, Prompt-Injection & Code-Safety Protections
- **Untrusted Input Isolation (`server/ai.ts`):** Incoming chat history, viewer memory notes, and current viewer messages are stripped of control, zero-width, bidirectional, and `<`/`>` characters via `neutralizeUntrustedText()` and wrapped inside explicit `<chat_history>`, `<viewer_memory>`, and `<viewer_message>` data blocks with strict system instructions restricting the bot to casual livestream chat.
- **Pre-Flight Injection Filtering (`server/orchestrator.ts`):** `isMaliciousOrInjectionPrompt()` checks incoming messages for prompt-override/role-hijack attempts, secret/env/database disclosure requests, code/HTML/SQL/shell injection payloads, and platform moderation commands (`/ban`, `.timeout`, etc.). Direct triggers return a brief refusal; ambient spam is silently dropped.
- **Hardened Outgoing Sanitization (`server/orchestrator.ts`):** Every outgoing message passes through `sanitizeOutgoing()`, which strips markdown code fences, invisible/control characters, leading `/` and `.` command prefixes, `<script`/`iframe`/event-handler markup, sensitive key/env patterns (`AIza...`, `sk-...`, `ghp_...`, `GEMINI_API_KEY`, `process.env`, etc.), and AI-generated URLs.
- **Platform Transport Validation (`server/platforms/twitchIrc.ts`, `server.ts`):**
  - Twitch `sendChatMessage()` strips control/invisible characters and leading `[/.]+` characters right before emitting `PRIVMSG`.
  - `POST /api/youtube/link` restricts `oembed` metadata fetches strictly to official YouTube hostnames (`youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`) with `http:`/`https:` scheme verification and a 5-second timeout.
- **Content Filtering, Rate Limits & Concurrency Guards:** Configurable `blockedWords` and `restrictedTopics`, sliding-window flood limits, 20s duplicate suppression, per-user/global cooldowns, `aiTurnInFlight` single-flight concurrency lock, and `25s` AI / `20s` TTS request timeouts protect both chat quality and server stability.
- **Emergency Shutdown:** Streamers and moderators can silence the AI immediately via the top-bar emergency mute button or `!bruiser stop` / `!bruiser kill`.
