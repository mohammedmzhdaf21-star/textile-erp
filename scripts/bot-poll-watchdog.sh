#!/usr/bin/env bash
# Restart textile-telegram-bot (+ ngrok if needed) when poll heartbeats go stale.
# Run once from cron, or loop via scripts/bot-poll-watchdog-loop.sh under PM2.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PM2="${ROOT}/node_modules/.bin/pm2"
LOG="${ROOT}/deploy/bot-poll-watchdog.log"
HEARTBEAT="${ROOT}/telegram-bot/data/poll-heartbeat.json"
STALE_SEC="${BOT_POLL_STALE_SEC:-180}"

mkdir -p "$(dirname "$LOG")"
ts() { date -u +'%Y-%m-%dT%H:%M:%SZ'; }
log() { echo "$(ts) $*" >>"$LOG"; }

heartbeat_age() {
  python3 -c '
import json, time
from datetime import datetime
from pathlib import Path
p = Path("'"$HEARTBEAT"'")
try:
  d = json.loads(p.read_text())
  stamps = []
  for k in ("main", "control"):
    at = (d.get(k) or {}).get("at")
    if at:
      stamps.append(at)
  if d.get("updatedAt"):
    stamps.append(d["updatedAt"])
  if not stamps:
    print(999999)
    raise SystemExit
  # Use the oldest bot stamp so a live Point poller cannot hide a dead Info poller.
  oldest = min(stamps)
  t = datetime.fromisoformat(oldest.replace("Z", "+00:00")).timestamp()
  print(int(time.time() - t))
except Exception:
  print(999999)
'
}

systemd_unit_active() {
  systemctl is-active --quiet textile-bots 2>/dev/null
}

restart_systemd_bots() {
  log "restart textile-bots via systemd ($1)"
  systemctl restart textile-bots >>"$LOG" 2>&1 || true
}

# Vultr production runs systemd (no PM2). Restart the unit when polls go stale.
if [[ ! -x "$PM2" ]]; then
  if systemd_unit_active && [[ -f "$HEARTBEAT" ]]; then
    age="$(heartbeat_age)"
    if [[ "$age" =~ ^[0-9]+$ ]] && (( age > STALE_SEC )); then
      restart_systemd_bots "poll heartbeat stale age=${age}s"
    fi
  elif systemd_unit_active; then
    log "systemd textile-bots active but no heartbeat yet"
  else
    log "ERROR: pm2 missing at $PM2 and textile-bots systemd unit inactive"
  fi
  exit 0
fi

ensure_pm2() {
  if ! "$PM2" ping >/dev/null 2>&1; then
    log "pm2 daemon down — resurrect"
    "$PM2" resurrect >>"$LOG" 2>&1 || \
      "$PM2" start "${ROOT}/ecosystem.config.cjs" --only textile-telegram-bot,textile-ngrok-camera,textile-camera-https-guard >>"$LOG" 2>&1 || true
  fi
}

bot_status() {
  "$PM2" jlist 2>/dev/null | python3 -c '
import json,sys
try:
  apps=json.load(sys.stdin)
except Exception:
  print("down"); raise SystemExit
bot=next((a for a in apps if a.get("name")=="textile-telegram-bot"), None)
print("online" if bot and bot.get("pm2_env",{}).get("status")=="online" else "down")
' 2>/dev/null || echo down
}

bot_uptime_sec() {
  "$PM2" jlist 2>/dev/null | python3 -c '
import json,sys,time
try:
  apps=json.load(sys.stdin)
except Exception:
  print(0); raise SystemExit
bot=next((a for a in apps if a.get("name")=="textile-telegram-bot"), None)
if not bot:
  print(0); raise SystemExit
created=bot.get("pm2_env",{}).get("pm_uptime") or 0
try:
  print(int(time.time()-(int(created)/1000)))
except Exception:
  print(0)
' 2>/dev/null || echo 0
}

camera_public_url() {
  python3 -c '
from pathlib import Path
root = Path("'"$ROOT"'")
for p in [root / "telegram-bot" / ".env", root / ".env"]:
  if not p.exists():
    continue
  for line in p.read_text().splitlines():
    if line.startswith("CAMERA_WEBAPP_URL="):
      print(line.split("=",1)[1].strip().strip("\"").strip("'\''"))
      raise SystemExit
'
}

ensure_pm2

if [[ "$(bot_status)" != "online" ]]; then
  log "textile-telegram-bot not online — restart"
  "$PM2" restart textile-telegram-bot --update-env >>"$LOG" 2>&1 || \
    "$PM2" start "${ROOT}/ecosystem.config.cjs" --only textile-telegram-bot >>"$LOG" 2>&1 || true
fi

if [[ -f "$HEARTBEAT" ]]; then
  age="$(heartbeat_age)"
  if [[ "$age" =~ ^[0-9]+$ ]] && (( age > STALE_SEC )); then
    log "poll heartbeat stale age=${age}s (limit=${STALE_SEC}s) — restart textile-telegram-bot"
    "$PM2" restart textile-telegram-bot --update-env >>"$LOG" 2>&1 || true
  fi
else
  up_sec="$(bot_uptime_sec)"
  if [[ "$up_sec" =~ ^[0-9]+$ ]] && (( up_sec > STALE_SEC )); then
    log "no poll heartbeat after ${up_sec}s uptime — restart textile-telegram-bot"
    "$PM2" restart textile-telegram-bot --update-env >>"$LOG" 2>&1 || true
  fi
fi

local_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:3099/ 2>/dev/null || echo 000)"
if [[ "$local_code" == "200" ]]; then
  public_url="$(camera_public_url || true)"
  if [[ -n "${public_url:-}" ]]; then
    pub_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 -H 'ngrok-skip-browser-warning: 1' "$public_url" 2>/dev/null || echo 000)"
    if [[ "$pub_code" != "200" ]]; then
      log "public camera HTTP ${pub_code} (local ok) — restart textile-ngrok-camera"
      "$PM2" restart textile-ngrok-camera --update-env >>"$LOG" 2>&1 || true
    fi
  fi
else
  log "local camera HTTP ${local_code} — restart textile-telegram-bot"
  "$PM2" restart textile-telegram-bot --update-env >>"$LOG" 2>&1 || true
fi

exit 0
