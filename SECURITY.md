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
- `GEMINI_API_KEY`, `TWITCH_CLIENT_SECRET`, `YOUTUBE_CLIENT_SECRET`, and `TIKTOK_CLIENT_SECRET` are read **only** on the Node.js backend (`process.env`).
- There are no browser inputs for secrets and no secrets are serialized into `/api/bootstrap` or `/api/export/bundle`.
- `.gitignore` excludes `.env*` while keeping `.env.example` tracked.

### 2. OAuth 2.0 CSRF, Origin & PKCE Controls (`server/oauth.ts`)
- Every OAuth authorization URL generates a 256-bit cryptographic `state` paired with an `HttpOnly`, `Secure`, `SameSite=None` browser-bound nonce cookie (`oauth_state_nonce`).
- States are single-use, expire after 10 minutes, and are verified with `crypto.timingSafeEqual`.
- TikTok Login Kit v2 enforces PKCE (`S256`).
- Destructive logout actions (`POST /api/auth/logout`) validate the request `Origin` against `APP_URL`.
- OAuth popup callbacks post messages strictly to `window.location.origin` and escape serialized JSON payloads (`<` -> `\u003c`).

### 3. Livestream Chat & Moderation Protections (`server/orchestrator.ts`)
- **Command-Injection Prevention:** All outgoing bot messages strip leading `/` and `.` characters so chatters cannot trick the bot into executing platform slash/dot moderation commands (e.g., `/ban`, `/timeout`, `/mod`).
- **Content Filtering:** Incoming prompts and outgoing replies are checked against configurable `blockedWords` and `restrictedTopics`.
- **Anti-Flood & Rate Limits:** Non-privileged chatters are subject to sliding-window flood limits, duplicate-message suppression, per-user cooldowns, and global reply cooldowns.
- **Emergency Shutdown:** Streamers and moderators can silence the AI immediately via the top-bar emergency mute button or `!bruiser stop` / `!bruiser kill`.
