# OAuth, Platform Linking & Discord Setup (v0.6.0)

Bruiser AI keeps all linked accounts saved in your local SQLite database (`data/bruiser.db`) and automatically refreshes OAuth tokens in the background so your connections persist across restarts and app updates.

> **Easy Windows Setup:** Double-click **Bruiser AI Setup Helper** (`BruiserSetup.exe` or `Configure-Bruiser-AI.bat`) to paste your credentials safely into `.env` without using a terminal.

---

## 1. Twitch (Read-Only or Full Two-Way Bot)

### Instant Read-Only Mode (Zero Keys Required)
Type any Twitch channel name in the left sidebar under **Platform Accounts** and click **Join Read-Only**. Your co-host immediately reads live Twitch chat, reacts on OBS overlays, and speaks via TTS.

### Full Two-Way OAuth Mode (Recommended)
Enables sending bot replies to Twitch chat, EventSub live alerts, Channel Points sync, Twitch Clips (`!clip` / `"clip that"`), Live Title & Game updates (`!title` / `!game` / **Push to Twitch**), `!so` Raid Shoutouts, and Twitch Shield Mode (`!shield`).

1. Open [Twitch Developer Console](https://dev.twitch.tv/console/apps) → **Register Your Application**.
2. Set **OAuth Redirect URL** to:
   ```text
   http://localhost:3000/api/auth/twitch/callback
   ```
3. Set Category to **Chat Bot**, save, and copy **Client ID** + **Client Secret** into **Bruiser AI Setup Helper** (or `.env` as `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`).
4. Restart Bruiser AI and click **Link Twitch** in the left sidebar.

**Requested Twitch Scopes (v0.6.0):**
`chat:read`, `chat:edit`, `user:read:email`, `moderator:read:followers`, `channel:read:subscriptions`, `bits:read`, `channel:read:redemptions`, `clips:edit`, `channel:manage:broadcast`, `moderator:manage:shield_mode`, `moderator:manage:shoutouts`

*(Upgrading from v0.5.x? Click **Disconnect / Sign Out** on Twitch and **Link Twitch** once to approve the new broadcast, shoutout, and shield scopes.)*

---

## 2. YouTube Live

1. Open [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials) and enable **YouTube Data API v3**.
2. Create an **OAuth 2.0 Client ID** (Web application) with Authorized Redirect URI:
   ```text
   http://localhost:3000/api/auth/youtube/callback
   ```
3. Paste `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` into **Bruiser AI Setup Helper** (or `.env`), restart, and click **Link YouTube**.
4. You can also enable **Twitch ↔ YouTube Multistream Relay** under **Safety & Tools → Shoutouts, Relay & Discord**.

---

## 3. TikTok

- Supports instant `@handle` linking directly in the left sidebar, or TikTok Login Kit v2 OAuth (PKCE `S256`) using `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET` with callback `http://localhost:3000/api/auth/tiktok/callback`.

---

## 4. Discord Webhook Announcements

1. In your Discord server, open **Channel Settings → Integrations → Webhooks → New Webhook** and click **Copy Webhook URL**.
2. In Bruiser AI, open **Safety & Tools → Shoutouts, Relay & Discord → Discord Webhook Announcements**.
3. Paste the Webhook URL and click **Save Webhook** (stored locally in SQLite `local_secrets`).
4. Toggle **Announce Go-Live**, **Post New Clips**, and **Post Stream Recap**, then click **Send Test Ping** to verify delivery.
