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
LOG_MAX_BYTES="${TEXTILE_LOG_MAX_BYTES:-52428800}"
# shellcheck disable=SC1091
source "$ROOT/scripts/lib/textile-systemd.sh"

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
  local pids pid
  # The process this supervisor started counts even while it is still booting.
  pid="$(cat "$LOG_DIR/bot.pid" 2>/dev/null || true)"
  if [[ "$pid" =~ ^[0-9]+$ ]] && [[ -r "/proc/$pid/cmdline" ]] &&
    tr '\0' ' ' <"/proc/$pid/cmdline" | grep -E 'run-bot\.sh|src/index\.ts' >/dev/null; then
    echo "$pid"
    return 0
  fi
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
  if textile_systemd_host "$ROOT" && command -v systemd-run >/dev/null 2>&1 &&
    textile_detached textile-ngrok-camera "$LOG_DIR/ngrok.out.log" /bin/bash "$ROOT/scripts/run-ngrok-camera.sh"; then
    return 0
  fi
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

camera_public_url() {
  python3 - "$BOT_DIR/.env" "$ROOT/.env" <<'PY'
from pathlib import Path
import sys
for raw in sys.argv[1:]:
    path = Path(raw)
    if not path.exists():
        continue
    text = path.read_text()
    start = None
    for i, line in enumerate(text.splitlines()):
        if line.startswith("CAMERA_WEBAPP_URL="):
            start = i
            break
    if start is None:
        continue
    block = "\n".join(text.splitlines()[start:])
    import re
    found = re.search(r"https://[^\s\"']+", block)
    if found:
        print(found.group(0).rstrip("/"))
        raise SystemExit
PY
}

camera_url_webview_ok() {
  local url="$1"
  local tmp code body
  tmp="$(mktemp)"
  code="$(curl -sS -A 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1' -o "$tmp" -w '%{http_code}' --max-time 15 "${url%/}/" 2>/dev/null || echo 000)"
  body="$(head -c 1200 "$tmp" 2>/dev/null || true)"
  rm -f "$tmp"
  [[ "$code" == "200" ]] || return 1
  if grep -qiE 'error code: 1033|Error 1033|Cloudflare Tunnel error|Visit Site|You are about to visit|ERR_NGROK' <<<"$body"; then
    return 1
  fi
  grep -qE 'getUserMedia|وێنەی کامێرا|telegram-web-app\.js' <<<"$body"
}

repair_camera_https() {
  local local_code url
  local_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:${CAMERA_PORT}/" 2>/dev/null || echo 000)"
  [[ "$local_code" == "200" ]] || return 0
  url="$(camera_public_url || true)"
  if [[ -n "${url:-}" ]] && camera_url_webview_ok "$url"; then
    return 0
  fi
  if pgrep -f "${ROOT}/scripts/ensure-camera-https.sh" >/dev/null 2>&1; then
    return 0
  fi
  # Confirm a second failure before repairing, so one blip cannot rotate the URL.
  sleep 5
  if [[ -n "${url:-}" ]] && camera_url_webview_ok "$url"; then
    return 0
  fi
  log "camera public URL not usable in Telegram WebView (${url:-missing}) — repairing HTTPS tunnel"
  textile_start_camera_repair "$ROOT"
}

# Keep one previous copy of oversized logs so they cannot fill the disk.
rotate_logs() {
  local f size
  for f in "$LOG_DIR"/*.log "$ROOT"/deploy/*.log; do
    [[ -f "$f" ]] || continue
    size="$(stat -c %s "$f" 2>/dev/null || echo 0)"
    if (( size > LOG_MAX_BYTES )); then
      cp "$f" "$f.1" && : >"$f"
    fi
  done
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

  repair_camera_https || true
  rotate_logs || true

  if [[ -z "$(watchdog_pids)" ]]; then
    start_watchdog
  fi
}

log "supervisor start root=$ROOT interval=${INTERVAL}s"
while true; do
  ensure_once || true
  sleep "$INTERVAL"
done
