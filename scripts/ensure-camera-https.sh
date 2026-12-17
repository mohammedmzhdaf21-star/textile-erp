#!/usr/bin/env bash
# Keep a public HTTPS URL for the before/after-photo Mini App.
# Priority: ngrok static domain → named ERP domain → Cloudflare quick tunnel.
# Never prints NGROK_AUTHTOKEN / CLOUDFLARE_TUNNEL_TOKEN.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT/scripts/lib/ngrok-env.sh"

BOT_ENV="$ROOT/telegram-bot/.env"
LOG_FILE="$ROOT/deploy/ensure-camera-https.log"
STATE_FILE="$ROOT/deploy/camera-webapp-url.state"
CF_BIN="$ROOT/deploy/bin/cloudflared"
QUICK_LOG="/tmp/cf-quick-tunnel.log"
SESSION="cf-camera-tunnel"
CAMERA_PORT="${CAMERA_PORT:-3099}"
LOCAL_ORIGIN="http://127.0.0.1:${CAMERA_PORT}"
SKIP_BOT_RESTART="${CAMERA_HTTPS_SKIP_BOT_RESTART:-0}"

# Load non-secret ERP URL hints without echoing secrets.
if [[ -f "$ROOT/.env" ]]; then
  ERP_PUBLIC_URL="$(ngrok_read_env_key "$ROOT/.env" ERP_PUBLIC_URL)"
fi
if [[ -f "$BOT_ENV" ]] && grep -qE '^\s*CAMERA_PORT\s*=' "$BOT_ENV"; then
  CAMERA_PORT="$(sed -n 's/^\s*CAMERA_PORT\s*=\s*//p' "$BOT_ENV" | head -1 | tr -d '"' | tr -d "'")"
  LOCAL_ORIGIN="http://127.0.0.1:${CAMERA_PORT}"
fi
NAMED_BASE="${ERP_PUBLIC_URL:-https://erp.kutalimzhda.com}"

mkdir -p "$ROOT/deploy" "$ROOT/deploy/bin"

# One repair at a time. The supervisor and poll watchdog may both notice a dead URL.
LOCK_FILE="/tmp/textile-camera-https.lock"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  printf '%s ensure-camera-https: already running\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" | tee -a "$LOG_FILE"
  exit 0
fi

log() {
  # stdout is reserved for the tunnel URL. Callers capture start_quick_tunnel.
  printf '%s %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$*" | tee -a "$LOG_FILE" >&2
}

pm2_cmd() {
  command -v pm2 >/dev/null 2>&1 && pm2 "$@" || npx pm2 "$@"
}

http_code() {
  local url="$1"
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 12 "$url" 2>/dev/null || true)"
  if [[ "$code" =~ ^[0-9]{3}$ ]]; then
    echo "$code"
  else
    echo 000
  fi
}

# Telegram iOS Mini App uses a Safari-like UA. ngrok-free serves an interstitial to those
# UAs (Visit Site page) while curl/default UA gets the real Mini App — health must match WebView.
IPHONE_SAFARI_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'

camera_url_usable_for_webview() {
  local url="$1"
  local tmp code body
  tmp="$(mktemp)"
  code="$(curl -s -A "$IPHONE_SAFARI_UA" -o "$tmp" -w '%{http_code}' --max-time 15 "${url%/}/" 2>/dev/null || true)"
  body="$(head -c 800 "$tmp" 2>/dev/null || true)"
  rm -f "$tmp"
  if [[ "$code" != "200" ]]; then
    return 1
  fi
  # Cloudflare Tunnel error pages, including 1033, must never stay as the Mini App URL.
  if printf '%s' "$body" | grep -qiE 'error code: 1033|Error 1033|Cloudflare Tunnel error'; then
    return 1
  fi
  # ngrok free browser warning / interstitial
  if printf '%s' "$body" | grep -qiE 'assets\.ngrok\.com|ngrok-free|Visit Site|browser-warning|ERR_NGROK'; then
    # Our real page also may mention ngrok in comments rarely — require strong markers.
    if printf '%s' "$body" | grep -qiE 'assets\.ngrok\.com|Visit Site|You are about to visit|ngrok-free\.dev interstitial|browser warning'; then
      return 1
    fi
  fi
  # Real Mini App always has our Kurdish camera title / getUserMedia bootstrapping.
  if printf '%s' "$body" | grep -qE 'getUserMedia|وێنەی کامێرا|سێڵفی ئامادەبوون|telegram-web-app\.js'; then
    return 0
  fi
  return 1
}

https_camera_url() {
  python3 -c '
import re, sys
text = sys.stdin.read()
match = re.search(r"https://[^\s\"'\''\\]+", text)
print(match.group(0).rstrip("/") if match else "")
'
}

read_camera_url() {
  if [[ -f "$BOT_ENV" ]]; then
    BOT_ENV_PATH="$BOT_ENV" python3 - <<'PY'
import os, re
from pathlib import Path
text = Path(os.environ["BOT_ENV_PATH"]).read_text() if Path(os.environ["BOT_ENV_PATH"]).exists() else ""
start = re.search(r"^\s*CAMERA_WEBAPP_URL\s*=", text, re.M)
if not start:
    raise SystemExit
rest = text[start.start():]
nxt = re.search(r"\n\s*[A-Z][A-Z0-9_]*\s*=", rest[1:])
block = rest[: nxt.start() + 1] if nxt else rest
found = re.search(r"https://[^\s\"']+", block)
if found:
    print(found.group(0).rstrip("/"))
PY
  fi
}

write_camera_url() {
  local url="$1"
  url="$(printf '%s' "$url" | https_camera_url)"
  if [[ ! "$url" =~ ^https:// ]]; then
    log "ensure-camera-https: refusing to write a non-https CAMERA_WEBAPP_URL"
    return 1
  fi
  touch "$BOT_ENV"
  # Prefer Python over sed — URLs can contain characters that break sed delimiters.
  CAMERA_PORT_VALUE="$CAMERA_PORT" CAMERA_URL_VALUE="$url" BOT_ENV_PATH="$BOT_ENV" python3 - <<'PY'
import os, re
from pathlib import Path
path = Path(os.environ["BOT_ENV_PATH"])
url = os.environ["CAMERA_URL_VALUE"]
port = os.environ["CAMERA_PORT_VALUE"]
text = path.read_text() if path.exists() else ""
if re.search(r"^\s*CAMERA_WEBAPP_URL\s*=", text, re.M):
    text = re.sub(
        r"^\s*CAMERA_WEBAPP_URL\s*=.*?(?=^\s*[A-Z][A-Z0-9_]*\s*=|\Z)",
        f'CAMERA_WEBAPP_URL="{url}"\n',
        text,
        count=1,
        flags=re.M | re.S,
    )
else:
    text = text.rstrip() + f'\nCAMERA_WEBAPP_URL="{url}"\n'
if re.search(r"^\s*CAMERA_PORT\s*=", text, re.M):
    text = re.sub(r"^\s*CAMERA_PORT\s*=.*$", f"CAMERA_PORT={port}", text, count=1, flags=re.M)
else:
    text = text.rstrip() + f"\nCAMERA_PORT={port}\n"
path.write_text(text)
PY
  printf '%s\n' "$url" >"$STATE_FILE"
}

pm2_restart_bot() {
  if [[ "$SKIP_BOT_RESTART" == "1" ]]; then
    log "ensure-camera-https: skip bot restart (CAMERA_HTTPS_SKIP_BOT_RESTART=1)"
    return 0
  fi
  pm2_cmd restart textile-telegram-bot --update-env >>"$LOG_FILE" 2>&1 || true
}

ensure_ngrok_pm2() {
  chmod +x "$ROOT/scripts/install-ngrok.sh" "$ROOT/scripts/run-ngrok-camera.sh" 2>/dev/null || true
  bash "$ROOT/scripts/install-ngrok.sh" >>"$LOG_FILE" 2>&1 || true
  if pm2_cmd describe textile-ngrok-camera >/dev/null 2>&1; then
    local status
    status="$(pm2_cmd jlist 2>/dev/null | python3 -c 'import json,sys
apps=json.load(sys.stdin)
app=next((a for a in apps if a.get("name")=="textile-ngrok-camera"), None)
print((app or {}).get("pm2_env",{}).get("status","missing"))' 2>/dev/null || echo unknown)"
    case "$status" in
      online|launching) ;;
      *)
        log "ensure-camera-https: textile-ngrok-camera status=$status — restarting"
        pm2_cmd restart textile-ngrok-camera --update-env >>"$LOG_FILE" 2>&1 || true
        ;;
    esac
  else
    log "ensure-camera-https: starting textile-ngrok-camera"
    pm2_cmd start "$ROOT/ecosystem.config.cjs" --only textile-ngrok-camera --update-env >>"$LOG_FILE" 2>&1 || true
  fi
}

# --- Cloudflare quick-tunnel fallback helpers ---
ensure_cloudflared_bin() {
  if [[ -x "$CF_BIN" ]]; then
    return 0
  fi
  log "ensure-camera-https: downloading cloudflared"
  curl -fsSL -o "$CF_BIN" \
    https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
  chmod +x "$CF_BIN"
}

stop_quick_tunnel() {
  if command -v tmux >/dev/null 2>&1 && [[ -f /exec-daemon/tmux.portal.conf ]]; then
    tmux -f /exec-daemon/tmux.portal.conf kill-session -t "=$SESSION" 2>/dev/null || true
    tmux -f /exec-daemon/tmux.portal.conf kill-session -t "=cf-quick-tunnel" 2>/dev/null || true
  fi
  pkill -f "cloudflared tunnel --url http://127.0.0.1:(3000|${CAMERA_PORT})" 2>/dev/null || true
  sleep 1
}

_start_quick_tunnel_once() {
  ensure_cloudflared_bin
  stop_quick_tunnel
  : >"$QUICK_LOG"
  if command -v tmux >/dev/null 2>&1 && [[ -f /exec-daemon/tmux.portal.conf ]]; then
    tmux -f /exec-daemon/tmux.portal.conf new-session -d -s "$SESSION" -c "$ROOT" -- \
      bash -lc "\"$CF_BIN\" tunnel --url ${LOCAL_ORIGIN} --protocol http2 --no-autoupdate 2>&1 | tee \"$QUICK_LOG\""
  else
    # Auto-update exits the quick tunnel and leaves CAMERA_WEBAPP_URL pointing at a dead host.
    # Close the repair lock fd so cloudflared cannot hold it after this script exits.
    nohup "$CF_BIN" tunnel --url "$LOCAL_ORIGIN" --protocol http2 --no-autoupdate >"$QUICK_LOG" 2>&1 9>&- &
  fi

  local url="" saw_429=0
  for _ in $(seq 1 90); do
    if grep -qE '429 Too Many Requests|Try again in [0-9]+ seconds|failed to request quick Tunnel' "$QUICK_LOG" 2>/dev/null; then
      saw_429=1
      break
    fi
    url="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$QUICK_LOG" 2>/dev/null | tail -1 || true)"
    if [[ -n "$url" ]] && camera_url_usable_for_webview "$url"; then
      echo "$url"
      return 0
    fi
    sleep 1
  done
  [[ "$saw_429" -eq 1 ]] && return 2
  return 1
}

start_quick_tunnel() {
  local attempt=1 max_attempts=4 backoff=30 url="" rc=0
  while [[ "$attempt" -le "$max_attempts" ]]; do
    log "ensure-camera-https: quick tunnel attempt ${attempt}/${max_attempts}"
    set +e
    url="$(_start_quick_tunnel_once)"
    rc=$?
    set -e
    if [[ "$rc" -eq 0 && -n "$url" ]]; then
      echo "$url"
      return 0
    fi
    if [[ "$rc" -eq 2 ]]; then
      log "ensure-camera-https: Cloudflare quick-tunnel rate limited (429) — waiting ${backoff}s"
      stop_quick_tunnel
      sleep "$backoff"
      backoff=$((backoff * 2))
      attempt=$((attempt + 1))
      continue
    fi
    attempt=$((attempt + 1))
    sleep 5
  done
  return 1
}

# --- main ---
LOCAL_CODE="$(http_code "${LOCAL_ORIGIN}/")"
if [[ "$LOCAL_CODE" != "200" ]]; then
  log "ensure-camera-https: ERROR local camera not healthy on ${LOCAL_ORIGIN}/ (HTTP $LOCAL_CODE) — start textile-telegram-bot first"
  exit 1
fi

# 1) Prefer stable ngrok free static domain when configured.
NGROK_DOMAIN="$(ngrok_normalize_domain "$(ngrok_read_env_key "$ROOT/.env" NGROK_DOMAIN)")"
NGROK_AUTH_SET=0
[[ -n "$(ngrok_read_env_key "$ROOT/.env" NGROK_AUTHTOKEN)" ]] && NGROK_AUTH_SET=1

if [[ "$NGROK_AUTH_SET" -eq 1 && -n "$NGROK_DOMAIN" ]]; then
  TARGET="$(ngrok_public_url "$NGROK_DOMAIN")"
  log "ensure-camera-https: ngrok configured — ensuring tunnel for $TARGET"
  ensure_ngrok_pm2
  CODE="$(http_code "${TARGET}/")"
  if [[ "$CODE" != "200" ]]; then
    log "ensure-camera-https: ngrok URL unhealthy (HTTP $CODE) — restarting textile-ngrok-camera"
    pm2_cmd restart textile-ngrok-camera --update-env >>"$LOG_FILE" 2>&1 || true
    for _ in $(seq 1 45); do
      CODE="$(http_code "${TARGET}/")"
      [[ "$CODE" == "200" ]] && break
      sleep 1
    done
  fi
  if [[ "$CODE" == "200" ]] && camera_url_usable_for_webview "$TARGET"; then
    CURRENT="$(read_camera_url || true)"
    if [[ "$CURRENT" != "$TARGET" ]]; then
      log "ensure-camera-https: setting CAMERA_WEBAPP_URL=$TARGET (was ${CURRENT:-empty})"
      write_camera_url "$TARGET"
      pm2_restart_bot
    else
      log "ensure-camera-https: ngrok OK for WebView (already configured)"
      printf '%s\n' "$TARGET" >"$STATE_FILE"
    fi
    exit 0
  fi
  if [[ "$CODE" == "200" ]]; then
    log "ensure-camera-https: WARN ngrok returns 200 to curl but serves browser interstitial to iPhone/Telegram WebView — falling back to Cloudflare quick tunnel"
  else
    log "ensure-camera-https: WARN ngrok still unhealthy after restart (HTTP ${CODE:-000}) — falling back"
  fi
fi

# 2) Named Cloudflare ERP domain when healthy.
NAMED_CAM="${NAMED_BASE%/}/telegram-camera/"
NAMED_CODE="$(http_code "$NAMED_CAM")"
if [[ "$NAMED_CODE" == "200" ]]; then
  TARGET="${NAMED_BASE%/}/telegram-camera"
  CURRENT="$(read_camera_url || true)"
  if [[ "$CURRENT" != "$TARGET" ]]; then
    log "ensure-camera-https: named Cloudflare domain OK — setting CAMERA_WEBAPP_URL=$TARGET"
    write_camera_url "$TARGET"
    pm2_restart_bot
  else
    log "ensure-camera-https: named Cloudflare domain OK (already configured)"
    printf '%s\n' "$TARGET" >"$STATE_FILE"
  fi
  exit 0
fi

# 3) Quick tunnel fallback only when ngrok vars are missing (or ngrok failed).
if [[ "$NGROK_AUTH_SET" -eq 1 && -n "$NGROK_DOMAIN" ]]; then
  log "ensure-camera-https: ngrok configured but down; trying to keep/repair current URL before quick tunnel"
fi

log "ensure-camera-https: stable endpoints unhealthy — quick-tunnel fallback to ${LOCAL_ORIGIN}"
if [[ "$NGROK_AUTH_SET" -eq 0 || -z "$NGROK_DOMAIN" ]]; then
  log "ensure-camera-https: tip — set NGROK_AUTHTOKEN + NGROK_DOMAIN in root .env, then: npm run setup:ngrok"
fi

CURRENT="$(read_camera_url || true)"
if [[ -n "$CURRENT" ]]; then
  CUR_CODE="$(http_code "${CURRENT%/}/")"
  if [[ "$CUR_CODE" == "200" ]] && camera_url_usable_for_webview "$CURRENT"; then
    log "ensure-camera-https: current CAMERA_WEBAPP_URL still WebView-healthy ($CURRENT)"
    printf '%s\n' "$CURRENT" >"$STATE_FILE"
    exit 0
  fi
  log "ensure-camera-https: current CAMERA_WEBAPP_URL not usable in Telegram WebView (HTTP $CUR_CODE) — recreating quick tunnel"
fi

PUBLIC="$(start_quick_tunnel)" || {
  log "ensure-camera-https: ERROR failed to start quick tunnel"
  exit 1
}
TARGET="${PUBLIC%/}"
if ! camera_url_usable_for_webview "$TARGET"; then
  log "ensure-camera-https: ERROR new tunnel URL is not the Mini App (${TARGET}) — not writing CAMERA_WEBAPP_URL"
  exit 1
fi
write_camera_url "$TARGET"
log "ensure-camera-https: CAMERA_WEBAPP_URL=$TARGET"
for _ in $(seq 1 20); do
  camera_url_usable_for_webview "$TARGET" && break
  sleep 1
done
if ! camera_url_usable_for_webview "$TARGET"; then
  log "ensure-camera-https: ERROR CAMERA_WEBAPP_URL still not usable in Telegram WebView ($TARGET)"
  exit 1
fi
pm2_restart_bot
log "ensure-camera-https: done"
