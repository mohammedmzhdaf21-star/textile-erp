#!/usr/bin/env bash
# PM2-friendly loop (no cron/sudo required on Cloud Agent VMs).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
INTERVAL="${BOT_POLL_WATCHDOG_INTERVAL_SEC:-60}"
echo "$(date -u +'%Y-%m-%dT%H:%M:%SZ') bot-poll-watchdog-loop started interval=${INTERVAL}s"
# Also attempt resurrect once at start (covers agent wake with dead PM2 list).
bash "${ROOT}/scripts/pm2-resurrect-on-boot.sh" || true
while true; do
  bash "${ROOT}/scripts/bot-poll-watchdog.sh" || true
  sleep "$INTERVAL"
done
