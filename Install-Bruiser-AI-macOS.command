#!/bin/bash
set -euo pipefail

# Bruiser AI — One-Click macOS Installer & Desktop Launcher Creator
APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

echo "=========================================="
echo "   Bruiser AI — macOS Setup & Launcher    "
echo "=========================================="

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22+ is required. Opening https://nodejs.org ..."
  open "https://nodejs.org/"
  exit 1
fi

echo "[1/3] Installing dependencies..."
bash "$APP_DIR/scripts/setup.sh"

echo "[2/3] Creating Desktop launcher..."
DESKTOP_LAUNCHER="$HOME/Desktop/Launch Bruiser AI.command"
cat > "$DESKTOP_LAUNCHER" <<EOF
#!/bin/bash
cd "$APP_DIR"
bash "$APP_DIR/scripts/macos-companion.sh"
EOF
chmod +x "$DESKTOP_LAUNCHER" "$APP_DIR/scripts/macos-companion.sh" "$APP_DIR/Install-Bruiser-AI-macOS.command"

echo "[3/3] Starting Bruiser AI..."
bash "$APP_DIR/scripts/macos-companion.sh"
