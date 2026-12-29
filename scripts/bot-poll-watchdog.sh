#!/usr/bin/env bash
# Restart textile-telegram-bot (+ ngrok if needed) when poll heartbeats go stale.
# Run once from cron, or loop via scripts/bot-poll-watchdog-loop.sh under PM2.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PM2="${ROOT}/node_modules/.bin/pm2"
LOG="${ROOT}/deploy/bot-poll-watchdog.log"
HEARTBEAT="${ROOT}/telegram-bot/data/poll-heartbeat.json"
# A Telegram 502 followed by one 90s long-poll abort can exceed 180s on a healthy process.
STALE_SEC="${BOT_POLL_STALE_SEC:-300}"

RESTART_STATE="${ROOT}/deploy/bot-watchdog-restarts.state"
# shellcheck disable=SC1091
source "${ROOT}/scripts/lib/textile-systemd.sh"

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

# Seconds since textile-bots last became active. The heartbeat file outlives the
# process, so a freshly started unit still shows the previous process's stamp.
systemd_unit_uptime() {
  local started_us now_us
  started_us="$(systemctl show textile-bots -p ActiveEnterTimestampMonotonic --value 2>/dev/null || true)"
  if [[ ! "$started_us" =~ ^[0-9]+$ ]] || (( started_us == 0 )); then
    local pid up=""
    pid="$(systemctl show textile-bots -p MainPID --value 2>/dev/null || true)"
    if [[ "$pid" =~ ^[1-9][0-9]*$ ]]; then
      up="$(ps -o etimes= -p "$pid" 2>/dev/null | tr -d ' ' || true)"
    fi
    [[ "$up" =~ ^[0-9]+$ ]] && echo "$up" || echo 0
    return 0
  fi
  now_us="$(awk '{printf "%.0f", $1 * 1000000}' /proc/uptime)"
  echo $(( (now_us - started_us) / 1000000 ))
}

# Consecutive watchdog restarts without a healthy poll in between.
restart_streak() {
  local n=0 at=0
  if [[ -f "$RESTART_STATE" ]]; then
    read -r n at <"$RESTART_STATE" || true
  fi
  [[ "$n" =~ ^[0-9]+$ && "$at" =~ ^[0-9]+$ ]] || n=0
  if (( $(date +%s) - at > 3600 )); then n=0; fi
  echo "$n"
}

# Each failed recovery doubles the wait before the next restart, up to 4x.
restart_grace() {
  local n grace
  n="$(restart_streak)"
  (( n > 2 )) && n=2
  grace=$(( STALE_SEC << n ))
  echo "$grace"
}

restart_systemd_bots() {
  local n
  n="$(restart_streak)"
  echo "$((n + 1)) $(date +%s)" >"$RESTART_STATE"
  log "restart textile-bots via systemd ($1 streak=$((n + 1)))"
  systemctl restart textile-bots >>"$LOG" 2>&1 || true
}

camera_public_url() {
  python3 - "$ROOT/telegram-bot/.env" "$ROOT/.env" <<'PY'
from pathlib import Path
import re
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
    found = re.search(r"https://[^\s\"']+", block)
    if found:
        print(found.group(0).rstrip("/"))
        raise SystemExit
PY
}

camera_response_unusable() {
  local code="$1"
  local body="$2"
  if [[ "$code" != "200" ]]; then
    return 0
  fi
  if grep -qiE 'error code: 1033|Error 1033|Cloudflare Tunnel error|Visit Site|You are about to visit|ERR_NGROK' <<<"$body"; then
    return 0
  fi
  if ! grep -qE 'getUserMedia|وێنەی کامێرا|telegram-web-app\.js' <<<"$body"; then
    return 0
  fi
  return 1
}

probe_public_camera() {
  local cam_tmp
  cam_tmp="$(mktemp)"
  pub_code="000"
  cam_body=""
  if [[ -n "${public_url:-}" ]]; then
    pub_code="$(curl -sS -A 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1' -o "$cam_tmp" -w '%{http_code}' --max-time 12 "${public_url%/}/" 2>/dev/null || true)"
    cam_body="$(head -c 1200 "$cam_tmp" 2>/dev/null || true)"
  fi
  rm -f "$cam_tmp"
}

repair_public_camera() {
  local local_code public_url pub_code cam_body
  local_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:3099/ 2>/dev/null || true)"
  [[ "$local_code" == "200" ]] || return 0
  public_url="$(camera_public_url || true)"
  probe_public_camera
  if [[ -z "${public_url:-}" ]] || camera_response_unusable "${pub_code:-000}" "$cam_body"; then
    # One failed probe is often a network blip; confirm before touching the tunnel.
    sleep "${CAMERA_PROBE_RETRY_SEC:-5}"
    probe_public_camera
    if [[ -n "${public_url:-}" ]] && ! camera_response_unusable "${pub_code:-000}" "$cam_body"; then
      return 0
    fi
    log "public camera not usable in Telegram WebView (HTTP ${pub_code:-000}) — repair HTTPS tunnel"
    if textile_systemd_host "$ROOT"; then
      # Repair can take minutes; keep the watchdog free to watch the pollers.
      textile_start_camera_repair "$ROOT"
      return 0
    fi
    CAMERA_HTTPS_SKIP_BOT_RESTART=1 bash "$ROOT/scripts/ensure-camera-https.sh" >>"$LOG" 2>&1 || true
    public_url="$(camera_public_url || true)"
    probe_public_camera
    if [[ -z "${public_url:-}" ]] || camera_response_unusable "${pub_code:-000}" "$cam_body"; then
      log "public camera still unusable after repair (HTTP ${pub_code:-000}) url=${public_url:-missing}"
    else
      log "public camera restored ${public_url}"
    fi
  fi
}

# Vultr production runs systemd (no PM2). Restart the unit when polls go stale.
# Camera repair must still run here. An early exit used to leave a Cloudflare 1033 URL in place.
if [[ ! -x "$PM2" ]]; then
  if systemd_unit_active && [[ -f "$HEARTBEAT" ]]; then
    age="$(heartbeat_age)"
    if [[ "$age" =~ ^[0-9]+$ ]] && (( age > STALE_SEC )); then
      up_sec="$(systemd_unit_uptime)"
      # Give the new process time to write its own heartbeat; otherwise
      # every restart immediately triggers the next one.
      if (( up_sec > $(restart_grace) )); then
        restart_systemd_bots "poll heartbeat stale age=${age}s unit_up=${up_sec}s"
      fi
    elif [[ -f "$RESTART_STATE" ]] && (( $(systemd_unit_uptime) > STALE_SEC )); then
      rm -f "$RESTART_STATE"
    fi
  elif systemd_unit_active; then
    up_sec="$(systemd_unit_uptime)"
    if (( up_sec > $(restart_grace) )); then
      restart_systemd_bots "no poll heartbeat unit_up=${up_sec}s"
    else
      log "systemd textile-bots active but no heartbeat yet"
    fi
  else
    log "ERROR: pm2 missing at $PM2 and textile-bots systemd unit inactive"
  fi
  repair_public_camera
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

ensure_pm2

if [[ "$(bot_status)" != "online" ]]; then
  log "textile-telegram-bot not online — restart"
  "$PM2" restart textile-telegram-bot --update-env >>"$LOG" 2>&1 || \
    "$PM2" start "${ROOT}/ecosystem.config.cjs" --only textile-telegram-bot >>"$LOG" 2>&1 || true
fi

if [[ -f "$HEARTBEAT" ]]; then
  age="$(heartbeat_age)"
  if [[ "$age" =~ ^[0-9]+$ ]] && (( age > STALE_SEC )); then
    up_sec="$(bot_uptime_sec)"
    if [[ "$up_sec" =~ ^[0-9]+$ ]] && (( up_sec > STALE_SEC )); then
      log "poll heartbeat stale age=${age}s (limit=${STALE_SEC}s) — restart textile-telegram-bot"
      "$PM2" restart textile-telegram-bot --update-env >>"$LOG" 2>&1 || true
    fi
  fi
else
  up_sec="$(bot_uptime_sec)"
  if [[ "$up_sec" =~ ^[0-9]+$ ]] && (( up_sec > STALE_SEC )); then
    log "no poll heartbeat after ${up_sec}s uptime — restart textile-telegram-bot"
    "$PM2" restart textile-telegram-bot --update-env >>"$LOG" 2>&1 || true
  fi
fi

local_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:3099/ 2>/dev/null || true)"
if [[ "$local_code" == "200" ]]; then
  repair_public_camera
else
  log "local camera HTTP ${local_code:-000} — restart textile-telegram-bot"
  "$PM2" restart textile-telegram-bot --update-env >>"$LOG" 2>&1 || true
fi

exit 0
