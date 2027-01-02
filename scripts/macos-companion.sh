#!/bin/bash
set -euo pipefail

# Bruiser AI — macOS Background Companion with Stream-End Desktop Notifications
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

PORT="${PORT:-3000}"
URL="http://localhost:${PORT}"
PID_FILE="$APP_DIR/data/bruiser.pid"
mkdir -p "$APP_DIR/data"

notify() {
  local title="$1"
  local msg="$2"
  osascript -e "display notification \"${msg}\" with title \"${title}\"" >/dev/null 2>&1 || true
}

if curl -sf "${URL}/api/stream/status" >/dev/null 2>&1; then
  notify "Bruiser AI" "Already running at ${URL}. Opening studio..."
  open "$URL"
  exit 0
fi

echo "Starting Bruiser AI on ${URL}..."
nohup node scripts/run-with-logs.mjs > "$APP_DIR/data/bruiser-console.log" 2>&1 &
SERVER_PID=$!
echo "$SERVER_PID" > "$PID_FILE"

for _ in $(seq 1 30); do
  if curl -sf "${URL}/api/stream/status" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

notify "Bruiser AI Running" "Studio ready at ${URL}"
open "$URL"

# Lightweight background watcher for stream-end notifications
(
  NOTIFIED_END=0
  while kill -0 "$SERVER_PID" 2>/dev/null; do
    STATUS_JSON="$(curl -sf "${URL}/api/stream/status" 2>/dev/null || true)"
    if echo "$STATUS_JSON" | grep -q '"justEnded":true'; then
      if [ "$NOTIFIED_END" -eq 0 ]; then
        notify "Bruiser AI — Stream Ended" "Your stream went offline. View your recap or pause Bruiser AI."
        NOTIFIED_END=1
      fi
    else
      NOTIFIED_END=0
    fi
    sleep 20
  done
) >/dev/null 2>&1 &

echo "Bruiser AI is running (PID ${SERVER_PID})."
echo "To stop Bruiser AI later: curl -X POST -H 'X-Requested-With: bruiser-tray' ${URL}/api/system/shutdown"
