#!/usr/bin/env bash
# Prevent duplicate textile-telegram-bot pollers (409 getUpdates conflicts).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOCK_DIR="${TMPDIR:-/tmp}/textile-telegram-bot.lock"
mkdir -p "$(dirname "$LOCK_DIR")"

if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_DIR"
  if ! flock -n 9; then
    echo "Another textile-telegram-bot instance holds $LOCK_DIR — refusing duplicate poller."
    exit 1
  fi
fi

exec bash "$ROOT/scripts/run-bot.sh"
