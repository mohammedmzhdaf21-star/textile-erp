#!/usr/bin/env bash
# Keep textile Telegram bots + ngrok camera tunnel alive (Charanas-style crash loop).
# Managed by systemd unit textile-bots.service. Only ONE poller anywhere (avoid 409).
set -uo pipefail

ROOT="${TEXTILE_ROOT:-/opt/textile-erp}"
BOT_DIR="$ROOT/telegram-bot"
LOG_DIR="$ROOT/deploy/vultr/logs"
INTERVAL="${TEXTILE_SUPERVISOR_INTERVAL_SEC:-20}"
CAMERA_PORT="${CAMERA_PORT:-3099}"

mkdir -p "$LOG_DIR" "$BOT_DIR/data"
LOG="$LOG_DIR/supervisor.log"

ts() { date -u +'%Y-%m-%dT%H:%M:%SZ'; }
log() {
  local msg
  msg="$(ts) $*"
  echo "$msg" >>"$LOG"
  echo "$msg"
}

bot_pids() {
  # Match the node process only — never bash/ssh lines that merely mention the path
  # (broad `pgrep -f tsx src/index.ts` false-positives skip start_bot after deploys).
  local pids
  pids="$(pgrep -f "node ${BOT_DIR}/node_modules/.bin/tsx src/index.ts" 2>/dev/null || true)"
  if [[ -z "$pids" ]]; then
    pids="$(pgrep -f "node .*/tsx.*src/index.ts" 2>/dev/null || true)"
  fi
  echo "$pids"
}

ngrok_pids() {
  pgrep -f "ngrok http ${CAMERA_PORT}" 2>/dev/null || true
}

watchdog_pids() {
  pgrep -f "${ROOT}/scripts/bot-poll-watchdog-loop.sh" 2>/dev/null || true
}

start_bot() {
  log "starting textile-telegram-bot"
  cd "$BOT_DIR" || return 1
  nohup bash "$BOT_DIR/scripts/run-bot.sh" >>"$LOG_DIR/bot.out.log" 2>&1 &
  echo $! >"$LOG_DIR/bot.pid"
}

start_ngrok() {
  log "starting ngrok camera tunnel → :${CAMERA_PORT}"
  cd "$ROOT" || return 1
  nohup bash "$ROOT/scripts/run-ngrok-camera.sh" >>"$LOG_DIR/ngrok.out.log" 2>&1 &
  echo $! >"$LOG_DIR/ngrok.pid"
}

start_watchdog() {
  if [[ -x "$ROOT/scripts/bot-poll-watchdog-loop.sh" ]]; then
    log "starting bot-poll-watchdog-loop"
    cd "$ROOT" || return 1
    nohup bash "$ROOT/scripts/bot-poll-watchdog-loop.sh" >>"$LOG_DIR/watchdog.out.log" 2>&1 &
    echo $! >"$LOG_DIR/watchdog.pid"
  fi
}

has_ngrok_config() {
  [[ -f "$ROOT/.env" ]] && grep -qE '^[[:space:]]*NGROK_DOMAIN=' "$ROOT/.env"
}

ensure_once() {
  if [[ ! -f "$BOT_DIR/.env" ]]; then
    log "ERROR missing $BOT_DIR/.env — run deploy/vultr/install.sh"
    return 1
  fi

  if [[ -z "$(bot_pids)" ]]; then
    start_bot
    sleep 2
  fi

  if has_ngrok_config; then
    if [[ -z "$(ngrok_pids)" ]]; then
      start_ngrok
      sleep 2
    fi
  else
    log "WARN NGROK_DOMAIN not set — Mini App public HTTPS not started"
  fi

  if [[ -z "$(watchdog_pids)" ]]; then
    start_watchdog
  fi
}

log "supervisor start root=$ROOT interval=${INTERVAL}s"
while true; do
  ensure_once || true
  sleep "$INTERVAL"
done
