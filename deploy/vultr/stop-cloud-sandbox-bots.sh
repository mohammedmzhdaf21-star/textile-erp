#!/usr/bin/env bash
# Stop polling on the Cursor Cloud Agent sandbox AFTER the Vultr VPS bots are verified.
# Run this ONLY when /opt/textile-erp on the VPS is healthy — otherwise Telegram goes silent.
# Do NOT run automatically from install.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PM2="${ROOT}/node_modules/.bin/pm2"

echo "This stops Cloud Agent pollers so only the Vultr VPS owns getUpdates."
echo "Confirm VPS first: sudo systemctl status textile-bots && journalctl -u textile-bots -n 30"
read -r -p "Type STOP-CLOUD to continue: " confirm
if [[ "$confirm" != "STOP-CLOUD" ]]; then
  echo "Aborted."
  exit 1
fi

if [[ -x "$PM2" ]]; then
  "$PM2" stop textile-telegram-bot textile-ngrok-camera textile-camera-https-guard textile-bot-watchdog 2>/dev/null || true
  "$PM2" delete textile-telegram-bot textile-ngrok-camera textile-camera-https-guard textile-bot-watchdog 2>/dev/null || true
  "$PM2" save 2>/dev/null || true
  echo "PM2 bot/tunnel/watchdog apps stopped (if they were running)."
else
  echo "pm2 not found — killing known processes if any"
fi

pkill -f 'tsx src/index.ts' 2>/dev/null || true
pkill -f 'ngrok http 3099' 2>/dev/null || true
pkill -f 'bot-poll-watchdog-loop.sh' 2>/dev/null || true
echo "Done. Only the VPS should poll Telegram now."
