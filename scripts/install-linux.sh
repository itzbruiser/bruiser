#!/bin/bash
set -euo pipefail

# Bruiser AI — Linux One-Command Installer, Desktop Entry & Stream-End Notifier
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

echo "=========================================="
echo "   Bruiser AI — Linux Setup & Launcher    "
echo "=========================================="

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22+ is required. Install Node.js 22 LTS and re-run this script."
  exit 1
fi

bash "$APP_DIR/scripts/setup.sh"

LAUNCHER_SCRIPT="$APP_DIR/scripts/linux-companion.sh"
cat > "$LAUNCHER_SCRIPT" <<'EOF'
#!/bin/bash
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"
PORT="${PORT:-3000}"
URL="http://localhost:${PORT}"
mkdir -p "$APP_DIR/data"

notify() {
  if command -v notify-send >/dev/null 2>&1; then
    notify-send "$1" "$2" || true
  fi
}

open_url() {
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 &
  fi
}

if curl -sf "${URL}/api/stream/status" >/dev/null 2>&1; then
  notify "Bruiser AI" "Already running at ${URL}"
  open_url
  exit 0
fi

nohup node scripts/run-with-logs.mjs > "$APP_DIR/data/bruiser-console.log" 2>&1 &
SERVER_PID=$!
echo "$SERVER_PID" > "$APP_DIR/data/bruiser.pid"

for _ in $(seq 1 30); do
  if curl -sf "${URL}/api/stream/status" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

notify "Bruiser AI Running" "Studio ready at ${URL}"
open_url

(
  NOTIFIED_END=0
  while kill -0 "$SERVER_PID" 2>/dev/null; do
    STATUS_JSON="$(curl -sf "${URL}/api/stream/status" 2>/dev/null || true)"
    if echo "$STATUS_JSON" | grep -q '"justEnded":true'; then
      if [ "$NOTIFIED_END" -eq 0 ]; then
        notify "Bruiser AI — Stream Ended" "Your stream went offline. View your recap or stop Bruiser AI."
        NOTIFIED_END=1
      fi
    else
      NOTIFIED_END=0
    fi
    sleep 20
  done
) >/dev/null 2>&1 &
EOF
chmod +x "$LAUNCHER_SCRIPT"

APPS_DIR="$HOME/.local/share/applications"
mkdir -p "$APPS_DIR"
DESKTOP_FILE="$APPS_DIR/bruiser-ai.desktop"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Bruiser AI
Comment=Virtual Streaming Co-Host & OBS Overlay Studio
Exec=bash "$LAUNCHER_SCRIPT"
Path=$APP_DIR
Terminal=false
Categories=AudioVideo;Utility;
EOF

if [ -d "$HOME/Desktop" ]; then
  cp "$DESKTOP_FILE" "$HOME/Desktop/Bruiser-AI.desktop"
  chmod +x "$HOME/Desktop/Bruiser-AI.desktop"
fi

echo "Installed Bruiser AI desktop launcher at $DESKTOP_FILE"
bash "$LAUNCHER_SCRIPT"
