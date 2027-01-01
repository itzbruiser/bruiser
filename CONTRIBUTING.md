# Contributing to Bruiser AI

Thank you for helping improve Bruiser AI! Whether you are adding a new livestream platform adapter, refining AI co-host behavior, or improving OBS overlay visuals, this guide covers our setup and conventions.

## Development Environment

### Requirements

- **Node.js `>= 22.0.0`** (required for the built-in `node:sqlite` `DatabaseSync` module; compatible with Node 26)
- **npm**
- A Gemini API key (`GEMINI_API_KEY`, default `gemma-4-26b-a4b-it`), local **Ollama** (keyless), or an OpenAI-compatible API key (`OPENAI_API_KEY`)

### Setup

```bash
npm install
cp .env.example .env
# Add GEMINI_API_KEY (or leave unset to use local Ollama) and APP_URL to .env
npm run dev
```

You can also run the automated setup scripts (`./scripts/setup.sh` on macOS/Linux or `powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1` on Windows).

## Coding Conventions

- **TypeScript & Node 26 Compatibility:** Keep strict typing across `server/`, `server.ts`, and `src/`. Shared domain types live in `src/types/bruiser.ts`. Avoid TypeScript constructor parameter properties (`private readonly x` inside `constructor(...)`) in `server/` — use explicit class fields so `node server.ts` runs cleanly on Node 26.
- **Server-Side AI & Secrets:** Never import `@google/genai` or read secret keys in `src/`. All AI calls (Gemini/Gemma, Ollama, OpenAI, and TTS) and OAuth token exchanges must run inside `server/`.
- **Gemini & Gemma SDK Pattern:** Use `ai.interactions.create(...)` in `server/ai.ts` with `store: false` and `withTimeout(...)`. Guard Gemini-only parameters (`thinking_level` and strict JSON `response_format.schema`) behind `model.startsWith('gemini-')` so Gemma models (like default `gemma-4-26b-a4b-it`) do not fail with HTTP 400.
- **Input/Output Safety:** Always wrap untrusted viewer text using `neutralizeUntrustedText()` in `server/ai.ts` and route outgoing replies through `deliverBotMessage()` (`sanitizeOutgoing()`) in `server/orchestrator.ts`.
- **Windows Scripts:** Keep all `.ps1` and `.bat` files in pure 7-bit ASCII so Windows PowerShell 5.1 parses them cleanly.
- **Platform Adapters:** Implement `PlatformAdapter` and emit `NormalizedChatMessage` events into `orchestrator.processIncomingMessage(...)`. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
- **UI & Styling:** Use Tailwind CSS utility classes in `src/components/`. Keep overlays (`ObsOverlayView.tsx`) completely transparent (`obs-transparent`), non-interactive (`pointer-events-none`), and respectful of the reply/notification queue timers.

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
