#!/usr/bin/env bash
# No-sudo boot helper: bring PM2 dump back after Cloud Agent / VPS reboot.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PM2="${ROOT}/node_modules/.bin/pm2"
LOG="${ROOT}/deploy/pm2-resurrect-on-boot.log"
mkdir -p "$(dirname "$LOG")"
{
  echo "$(date -u +'%Y-%m-%dT%H:%M:%SZ') resurrect start"
  if [[ -x "$PM2" ]]; then
    "$PM2" resurrect || "$PM2" start "${ROOT}/ecosystem.config.cjs" --only textile-telegram-bot,textile-ngrok-camera,textile-camera-https-guard || true
    "$PM2" save || true
  else
    echo "pm2 missing"
  fi
  echo "$(date -u +'%Y-%m-%dT%H:%M:%SZ') resurrect done"
} >>"$LOG" 2>&1
