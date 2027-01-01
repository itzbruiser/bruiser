# OAuth & Livestream Platform Setup Guide

Bruiser AI supports **instant no-key linking** for quick testing as well as **full OAuth 2.0 authentication** for two-way live chat.

---

## 1. Twitch Setup

### Option A — Instant Read-Only Chat (No Developer App Required)
1. Open the **Account Panel** in the dashboard and select **Twitch**.
2. Enter any Twitch channel name and click **Listen to Chat**.
3. Bruiser connects anonymously via Twitch `justinfan` IRC (`wss://irc-ws.chat.twitch.tv:443`) to read live messages, award points, run AI responses in the dashboard, and trigger TTS/OBS overlays. Outgoing authenticated `PRIVMSG` replies strip control/invisible characters and leading `[/.]+` prefixes at the transport layer.

### Option B — Full Two-Way Twitch Chat (OAuth 2.0)
1. Open the [Twitch Developer Console](https://dev.twitch.tv/console/apps) and click **Register Your Application**.
2. Set **OAuth Redirect URLs** to:
   - Local development: `http://localhost:3000/auth/callback`
   - Hosted deployment (`APP_URL`): `<YOUR_APP_URL>/auth/callback`
3. Set Category to **Chat Bot** (or Application Integration) and Client Type to **Confidential**.
4. Copy your **Client ID** and generate a **Client Secret**.
5. Set environment variables in your `.env` file (or host environment secrets):
   - `TWITCH_CLIENT_ID`
   - `TWITCH_CLIENT_SECRET`
6. Requested scopes: `chat:read chat:edit user:read:email`.

---

## 2. YouTube Live Setup

### Option A — Instant Stream Link (No Developer App Required)
Paste a YouTube stream URL or video ID in the **YouTube** tab and click **Link Stream**. Bruiser validates the URL against official YouTube hosts (`youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`) over `http:`/`https:` and fetches the stream title and creator via YouTube `oembed` with a 5-second timeout.

### Option B — Full Two-Way YouTube Live Chat (Google OAuth 2.0)
1. Open [Google Cloud Console > APIs & Services](https://console.cloud.google.com/apis/library) and enable **YouTube Data API v3**.
2. Configure the **OAuth consent screen** (add your YouTube account as a **Test User** while the app is in Testing mode).
3. Go to **Credentials > Create Credentials > OAuth client ID** (Application type: **Web application**).
4. Under **Authorized redirect URIs**, add:
   - Local development: `http://localhost:3000/auth/callback/youtube`
   - Hosted deployment (`APP_URL`): `<YOUR_APP_URL>/auth/callback/youtube`
5. Set environment variables:
   - `YOUTUBE_CLIENT_ID`
   - `YOUTUBE_CLIENT_SECRET`
6. Requested scopes:
   - `https://www.googleapis.com/auth/youtube.force-ssl`
   - `https://www.googleapis.com/auth/userinfo.profile`
7. **Note on Live Chat Behavior:**
   - Polling automatically skips historical backlog messages on the first batch (`isInitialPage`) so Bruiser never replies to old chat messages.
   - Outgoing YouTube replies are capped at `195` characters to stay safely within YouTube's `200`-character live chat limit.

---

## 3. TikTok Setup

### Option A — Instant Handle Link
Enter your `@handle` in the **TikTok** tab and click **Link Handle**.

### Option B — TikTok Login Kit v2 (OAuth 2.0 + PKCE)
1. Open the [TikTok Developer Portal](https://developers.tiktok.com/apps) and create an app with the **Login Kit** product enabled.
2. Under **Redirect URI**, add:
   - Local development: `http://localhost:3000/auth/callback/tiktok`
   - Hosted deployment (`APP_URL`): `<YOUR_APP_URL>/auth/callback/tiktok`
3. Set environment variables:
   - `TIKTOK_CLIENT_KEY`
   - `TIKTOK_CLIENT_SECRET`
4. Requested scope: `user.info.basic` (with `S256` PKCE verification).

> **Note:** Public TikTok Live chat reading/posting requires TikTok Live partner API approval; Login Kit links your creator profile and identity.

---

## Troubleshooting OAuth in Iframes / Reverse Proxies

- Always ensure `APP_URL` matches the exact browser origin (with `https://` in production and **no trailing slash**).
- `server.ts` enables `app.set('trust proxy', 1)` and configures `oauth_state_nonce` cookies with `SameSite=None; Secure; HttpOnly` and `path: '/auth/callback'` so popup callbacks succeed inside embedded studio iframes.
- If a popup fails with `Invalid or expired OAuth state`, verify that third-party cookies are not blocked for the hosted origin and that the redirect URI in the developer portal matches `APP_URL` character-for-character.
