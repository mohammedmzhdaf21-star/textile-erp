#!/usr/bin/env bash
# Keep the standalone Telegram bots running under PM2 (24/7).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BOT_DIR="$ROOT/telegram-bot"
LOG_FILE="$ROOT/deploy/ensure-telegram-bot.log"

mkdir -p "$ROOT/deploy"

log() {
  printf '%s %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$*" | tee -a "$LOG_FILE"
}

pm2_cmd() {
  command -v pm2 >/dev/null 2>&1 && pm2 "$@" || npx pm2 "$@"
}

if [[ ! -f "$BOT_DIR/package.json" ]]; then
  log "ensure-telegram-bot: telegram-bot package missing — skip"
  exit 0
fi

if [[ ! -f "$BOT_DIR/.env" ]]; then
  log "ensure-telegram-bot: ERROR missing $BOT_DIR/.env (set TELEGRAM_BOT_TOKEN)"
  exit 1
fi

if ! grep -qE '^\s*TELEGRAM_BOT_TOKEN\s*=\s*.+' "$BOT_DIR/.env"; then
  log "ensure-telegram-bot: ERROR TELEGRAM_BOT_TOKEN is empty"
  exit 1
fi

chmod +x "$BOT_DIR/scripts/run-bot.sh"
chmod +x "$ROOT/scripts/ensure-camera-https.sh" 2>/dev/null || true

# Before-photo Mini App needs public HTTPS (named tunnel or quick-tunnel fallback).
if bash "$ROOT/scripts/ensure-camera-https.sh" >>"$LOG_FILE" 2>&1; then
  log "ensure-telegram-bot: camera HTTPS ready"
else
  log "ensure-telegram-bot: WARN camera HTTPS ensure failed (camera button may show Error 1033)"
fi

if [[ ! -d "$BOT_DIR/node_modules" ]]; then
  log "ensure-telegram-bot: npm install"
  (cd "$BOT_DIR" && npm install) >>"$LOG_FILE" 2>&1
fi

RESTART=false
for arg in "$@"; do
  [[ "$arg" == "--restart" ]] && RESTART=true
done

# Stop one-off foreground bots only (never kill the PM2-managed PID tree).
stop_ad_hoc_bot() {
  local pm2_pid=""
  pm2_pid="$(pm2_cmd jlist 2>/dev/null | python3 -c 'import json,sys
apps=json.load(sys.stdin)
bot=next((a for a in apps if a.get("name")=="textile-telegram-bot"), None)
print((bot or {}).get("pid") or "")' 2>/dev/null || true)"

  local pids
  pids="$(
    ps -eo pid=,ppid=,args= | BOT_DIR="$BOT_DIR" PM2_BOT_PID="$pm2_pid" python3 -c '
import os, sys
bot = os.environ["BOT_DIR"]
pm2_pid = os.environ.get("PM2_BOT_PID", "").strip()
keep = set()
if pm2_pid.isdigit():
    keep.add(int(pm2_pid))
rows = []
for line in sys.stdin:
    parts = line.strip().split(None, 2)
    if len(parts) < 3:
        continue
    pid, ppid, args = int(parts[0]), int(parts[1]), parts[2]
    rows.append((pid, ppid, args))
changed = True
while changed:
    changed = False
    for pid, ppid, _ in rows:
        if ppid in keep and pid not in keep:
            keep.add(pid)
            changed = True
for pid, ppid, args in rows:
    if pid in keep or ppid in keep:
        continue
    if (bot + "/node_modules/.bin/tsx src/index.ts") in args or (bot + "/scripts/run-bot.sh") in args:
        print(pid)
'
  )" || true
  if [[ -n "${pids:-}" ]]; then
    log "ensure-telegram-bot: stopping ad-hoc PIDs: $pids"
    # shellcheck disable=SC2086
    kill $pids >/dev/null 2>&1 || true
    sleep 1
    # shellcheck disable=SC2086
    kill -9 $pids >/dev/null 2>&1 || true
  fi
}
stop_ad_hoc_bot

ensure_pm2_app() {
  local name="$1"
  if pm2_cmd describe "$name" >/dev/null 2>&1; then
    if [[ "$RESTART" == "true" ]]; then
      log "ensure-telegram-bot: restarting $name"
      pm2_cmd restart "$name" --update-env >>"$LOG_FILE" 2>&1
    else
      local status
      status="$(pm2_cmd jlist 2>/dev/null | NAME="$name" python3 -c 'import json,os,sys
apps=json.load(sys.stdin)
bot=next((a for a in apps if a.get("name")==os.environ["NAME"]), None)
print((bot or {}).get("pm2_env",{}).get("status","missing"))' 2>/dev/null || echo unknown)"
      case "$status" in
        online|launching)
          log "ensure-telegram-bot: $name already $status"
          ;;
        *)
          log "ensure-telegram-bot: $name status=$status — restarting"
          pm2_cmd restart "$name" --update-env >>"$LOG_FILE" 2>&1 || \
            pm2_cmd start "$ROOT/ecosystem.config.cjs" --only "$name" --update-env >>"$LOG_FILE" 2>&1
          ;;
      esac
    fi
  else
    log "ensure-telegram-bot: starting $name via ecosystem"
    pm2_cmd start "$ROOT/ecosystem.config.cjs" --only "$name" --update-env >>"$LOG_FILE" 2>&1
  fi
}

ensure_pm2_app textile-telegram-bot

# Stable ngrok camera tunnel when NGROK_* are set in root .env (never log the token).
# shellcheck disable=SC1091
source "$ROOT/scripts/lib/ngrok-env.sh"
chmod +x \
  "$ROOT/scripts/camera-https-guard-loop.sh" \
  "$ROOT/scripts/alert-camera-tunnel.sh" \
  "$ROOT/scripts/run-ngrok-camera.sh" \
  "$ROOT/scripts/install-ngrok.sh" 2>/dev/null || true
if ngrok_vars_configured "$ROOT"; then
  log "ensure-telegram-bot: NGROK_* present — ensuring textile-ngrok-camera"
  ensure_pm2_app textile-ngrok-camera
else
  log "ensure-telegram-bot: NGROK_* not set — skip textile-ngrok-camera (see deploy/ngrok/README.md)"
fi

# Minute watchdog: ngrok primary → named CF → quick tunnel; alert + restart bot.
ensure_pm2_app textile-camera-https-guard

pm2_cmd save >>"$LOG_FILE" 2>&1 || true
log "ensure-telegram-bot: done"
pm2_cmd describe textile-telegram-bot | sed -n '1,25p' | tee -a "$LOG_FILE" || true
pm2_cmd describe textile-ngrok-camera 2>/dev/null | sed -n '1,15p' | tee -a "$LOG_FILE" || true
pm2_cmd describe textile-camera-https-guard | sed -n '1,20p' | tee -a "$LOG_FILE" || true
