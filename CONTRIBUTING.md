# Contributing to Bruiser AI

Thank you for helping improve Bruiser AI! Whether you are adding a new livestream platform adapter, refining AI co-host behavior, or improving OBS overlay visuals, this guide covers our setup and conventions.

## Development Environment

### Requirements

- **Node.js `>= 22.0.0`** (required for the built-in `node:sqlite` `DatabaseSync` module)
- **npm**
- A Gemini API key (`GEMINI_API_KEY`) for testing live AI generation and TTS

### Setup

```bash
npm install
cp .env.example .env
# Add GEMINI_API_KEY and APP_URL to .env
npm run dev
```

## Coding Conventions

- **TypeScript Everywhere:** Keep strict typing across `server/`, `server.ts`, and `src/`. Shared domain types live in `src/types/bruiser.ts`.
- **Server-Side AI & Secrets:** Never import `@google/genai` or read secret keys in `src/`. All Gemini calls (`ai.interactions.create` and TTS) and OAuth token exchanges must run inside `server/`.
- **Gemini SDK Pattern:** Use `ai.interactions.create(...)` in `server/ai.ts`. Avoid legacy `generateContent` calls and keep `store: false` on interactive co-host turns.
- **Platform Adapters:** Implement `PlatformAdapter` and emit `NormalizedChatMessage` events into `orchestrator.processIncomingMessage(...)`. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
- **UI & Styling:** Use Tailwind CSS utility classes in `src/components/`. Keep overlays (`ObsOverlayView.tsx`) completely transparent (`obs-transparent`) and lightweight (`pointer-events-none`).

## Verification Before Opening a Pull Request

Run both checks and ensure zero errors before committing:

```bash
npm run lint
npm run build
```

If you modified `server.ts` or `server/*`, also verify that:

1. `npm run dev` boots cleanly on port `3000`.
2. `GET /api/bootstrap` and `POST /api/chat/send` (e.g., `!ping`) respond as expected.
3. No `.env` files, API keys, or SQLite database files (`data/bruiser.db`) are staged in git.

## Adding Common Extensions

- **New Platform Adapter (e.g., Kick or TikTok Live):**
  1. Create `server/platforms/<platform>.ts` implementing `PlatformAdapter`.
  2. Wire status fields in `src/types/bruiser.ts` and `server.ts`.
  3. Add connection controls to `src/components/PlatformAccountsPanel.tsx`.
- **New Built-in Command:**
  - Add command routing inside `BruiserOrchestrator.handleCommand` in `server/orchestrator.ts` and document it in `README.md`.
- **New Studio Avatar:**
  - Place the portrait asset in `src/assets/images/` and register it in `AVATAR_OPTIONS` in `src/types/bruiser.ts`.

## Pull Request Process

1. Fork the repository and create a descriptive feature branch (`feat/kick-adapter`, `fix/youtube-polling`).
2. Keep pull requests focused on a single feature or fix.
3. Fill out the PR template checklist and link any related issue.
