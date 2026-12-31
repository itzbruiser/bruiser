#!/usr/bin/env bash
set -euo pipefail

# Bruiser AI — First-Run Prerequisite & Setup Script (macOS / Linux)
# Installs/verifies Node.js >= 22, installs npm dependencies, initializes .env,
# verifies SQLite support, and runs initial typecheck + build verification.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

REQUIRED_NODE_MAJOR=22

log()  { printf "\033[1;36m[Bruiser Setup]\033[0m %s\n" "$*"; }
ok()   { printf "\033[1;32m[OK]\033[0m %s\n" "$*"; }
warn() { printf "\033[1;33m[WARN]\033[0m %s\n" "$*"; }
err()  { printf "\033[1;31m[ERROR]\033[0m %s\n" "$*" >&2; }

get_node_major() {
  if command -v node >/dev/null 2>&1; then
    node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo "0"
  else
    echo "0"
  fi
}

install_node_22() {
  local os
  os="$(uname -s)"

  if [[ -s "${HOME}/.nvm/nvm.sh" ]]; then
    log "Found nvm — installing Node.js ${REQUIRED_NODE_MAJOR}..."
    # shellcheck source=/dev/null
    source "${HOME}/.nvm/nvm.sh"
    nvm install "${REQUIRED_NODE_MAJOR}"
    nvm use "${REQUIRED_NODE_MAJOR}"
    return 0
  fi

  if [[ "$os" == "Darwin" ]]; then
    if command -v brew >/dev/null 2>&1; then
      log "Installing Node.js 22 via Homebrew..."
      brew install node@22
      brew link --overwrite --force node@22 || true
      return 0
    else
      warn "Homebrew not found. Installing nvm and Node.js ${REQUIRED_NODE_MAJOR}..."
      curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
      # shellcheck source=/dev/null
      source "${HOME}/.nvm/nvm.sh"
      nvm install "${REQUIRED_NODE_MAJOR}"
      nvm use "${REQUIRED_NODE_MAJOR}"
      return 0
    fi
  elif [[ "$os" == "Linux" ]]; then
    if command -v apt-get >/dev/null 2>&1 && command -v sudo >/dev/null 2>&1; then
      log "Installing Node.js 22 LTS via NodeSource (apt)..."
      curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
      sudo apt-get install -y nodejs
      return 0
    elif command -v dnf >/dev/null 2>&1 && command -v sudo >/dev/null 2>&1; then
      log "Installing Node.js 22 LTS via NodeSource (dnf)..."
      curl -fsSL https://rpm.nodesource.com/setup_22.x | sudo bash -
      sudo dnf install -y nodejs
      return 0
    else
      log "Installing nvm + Node.js ${REQUIRED_NODE_MAJOR}..."
      curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
      # shellcheck source=/dev/null
      source "${HOME}/.nvm/nvm.sh"
      nvm install "${REQUIRED_NODE_MAJOR}"
      nvm use "${REQUIRED_NODE_MAJOR}"
      return 0
    fi
  fi

  return 1
}

log "Checking Node.js prerequisite (requires Node.js >= ${REQUIRED_NODE_MAJOR})..."
NODE_MAJOR="$(get_node_major)"

if (( NODE_MAJOR < REQUIRED_NODE_MAJOR )); then
  warn "Detected Node.js major version: ${NODE_MAJOR} (need >= ${REQUIRED_NODE_MAJOR} for built-in node:sqlite)."
  if ! install_node_22; then
    err "Automatic Node.js ${REQUIRED_NODE_MAJOR} installation failed. Please install Node.js 22+ from https://nodejs.org/ and re-run this script."
    exit 1
  fi
  NODE_MAJOR="$(get_node_major)"
  if (( NODE_MAJOR < REQUIRED_NODE_MAJOR )); then
    err "Node.js version is still below ${REQUIRED_NODE_MAJOR}. Open a new terminal or add Node 22 to PATH and re-run."
    exit 1
  fi
fi
ok "Node.js $(node -v) & npm $(npm -v) detected."

log "Verifying built-in SQLite (node:sqlite)..."
if ! node -e "import('node:sqlite').then(() => process.exit(0)).catch(() => process.exit(1))" 2>/dev/null; then
  err "Your Node.js build does not expose node:sqlite. Please upgrade to Node.js 22.13+ (or 24+)."
  exit 1
fi
ok "node:sqlite verified."

log "Installing npm dependencies..."
if [[ -f "package-lock.json" ]]; then
  npm ci
else
  npm install
fi
ok "Dependencies installed."

mkdir -p data

if [[ ! -f ".env" ]]; then
  if [[ -f ".env.example" ]]; then
    cp .env.example .env
    ok "Created .env from .env.example."
  else
    err ".env.example not found."
    exit 1
  fi

  if [[ -t 0 ]]; then
    echo ""
    read -r -p "Enter your GEMINI_API_KEY (or press Enter to configure later in .env): " INPUT_GEMINI_KEY
    if [[ -n "${INPUT_GEMINI_KEY}" ]]; then
      if grep -q '^GEMINI_API_KEY=' .env; then
        sed -i.bak "s|^GEMINI_API_KEY=.*|GEMINI_API_KEY=\"${INPUT_GEMINI_KEY}\"|" .env && rm -f .env.bak
      else
        printf '\nGEMINI_API_KEY="%s"\n' "${INPUT_GEMINI_KEY}" >> .env
      fi
      ok "Saved GEMINI_API_KEY to .env."
    else
      warn "Skipped GEMINI_API_KEY — remember to set it in .env before using AI replies or TTS."
    fi

    read -r -p "Enter APP_URL [http://localhost:3000]: " INPUT_APP_URL
    INPUT_APP_URL="${INPUT_APP_URL:-http://localhost:3000}"
    sed -i.bak "s|^APP_URL=.*|APP_URL=\"${INPUT_APP_URL}\"|" .env && rm -f .env.bak
    ok "Set APP_URL=${INPUT_APP_URL} in .env."
  else
    warn "Non-interactive shell detected. Update GEMINI_API_KEY and APP_URL inside .env before starting."
  fi
else
  ok ".env already exists — keeping your existing configuration."
fi

log "Running TypeScript typecheck (npm run lint)..."
npm run lint
ok "TypeScript check passed."

log "Building frontend bundle (npm run build)..."
npm run build
ok "Production build succeeded."

echo ""
ok "Bruiser AI is ready for first run!"
echo "  Start development server : npm run dev"
echo "  Start production server  : npm start"
echo "  Dashboard URL            : http://localhost:3000"
echo "  OBS Browser Overlay URL  : http://localhost:3000/?overlay=all"
echo ""
