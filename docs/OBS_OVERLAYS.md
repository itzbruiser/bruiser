# OBS Studio & Streamlabs Desktop Overlay Guide

Bruiser AI renders dedicated, WebSocket-synchronized browser overlays with a completely transparent background (`obs-transparent`) for **OBS Studio** and **Streamlabs Desktop**.

---

## Available Browser-Source URLs

Replace `<HOST>` with your running server URL (e.g., `http://localhost:3000` or your hosted `APP_URL`):

| Source Mode | URL | Use Case |
| --- | --- | --- |
| **Full Co-Host Stage** | `<HOST>/?overlay=all` | Single full-screen `1920×1080` layer containing Avatar, Subtitles, and Event Alerts. |
| **Animated AI Avatar** | `<HOST>/?overlay=avatar` | Bottom-left animated co-host portrait that reacts to `idle`, `thinking`, `speaking`, `hyped`, `sarcastic`, and `alert`. |
| **Live AI Subtitles** | `<HOST>/?overlay=subtitles` | Lower-third broadcast caption card synced with Gemini responses and TTS speech. |
| **Viewer Event Alerts** | `<HOST>/?overlay=events` | Top-right slide-in notifications for Trivia winners, Reward redemptions, and Live Challenges. |

---

## Step-by-Step Setup in OBS Studio

1. In OBS, open your **Sources** dock and click **+ → Browser**.
2. Name the source (e.g., `Bruiser AI Overlay`).
3. Set **URL** to one of the URLs above (or copy it directly from the **OBS Overlays** tab inside the Bruiser AI dashboard).
4. Recommended dimensions:
   - **Width:** `1920`
   - **Height:** `1080`
5. Optional Audio Routing:
   - Enable **Control audio via OBS** if you want Bruiser's Gemini TTS voice to play through an OBS Browser Source audio track (mute the dashboard browser tab to avoid double audio).
6. Click **OK**.
7. In the Bruiser AI dashboard under **OBS Overlays**, click **Test Overlay Alert** to confirm live WebSocket delivery immediately.

---

## Exporting Your Studio Configuration

In the **OBS Overlays** tab, click **Export Config Bundle** (or request `GET /api/export/bundle`) to download `bruiser-ai-config.json`. This bundle saves your current bot settings, custom commands, viewer rewards, OAuth callback URLs, and overlay URLs without exposing any secret keys or tokens.
