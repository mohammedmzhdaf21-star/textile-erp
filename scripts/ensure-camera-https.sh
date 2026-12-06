#!/usr/bin/env bash
# Keep a public HTTPS URL for the before-photo Mini App.
# Prefers the named ERP domain; falls back to a quick tunnel when Error 1033 / tunnel is down.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BOT_ENV="$ROOT/telegram-bot/.env"
LOG_FILE="$ROOT/deploy/ensure-camera-https.log"
BIN="$ROOT/deploy/bin/cloudflared"
QUICK_LOG="/tmp/cf-quick-tunnel.log"
SESSION="cf-quick-tunnel"

if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
NAMED_BASE="${ERP_PUBLIC_URL:-https://erp.kutalimzhda.com}"

mkdir -p "$ROOT/deploy" "$ROOT/deploy/bin"

log() {
  printf '%s %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$*" | tee -a "$LOG_FILE"
}

http_code() {
  local url="$1"
  curl -s -o /dev/null -w '%{http_code}' --max-time 12 "$url" 2>/dev/null || echo 000
}

read_camera_url() {
  if [[ -f "$BOT_ENV" ]] && grep -qE '^\s*CAMERA_WEBAPP_URL\s*=' "$BOT_ENV"; then
    sed -n 's/^\s*CAMERA_WEBAPP_URL\s*=\s*//p' "$BOT_ENV" | head -1 | tr -d '"' | tr -d "'"
  fi
}

write_camera_url() {
  local url="$1"
  touch "$BOT_ENV"
  if grep -qE '^\s*CAMERA_WEBAPP_URL\s*=' "$BOT_ENV"; then
    sed -i "s|^\s*CAMERA_WEBAPP_URL\s*=.*|CAMERA_WEBAPP_URL=\"${url}\"|" "$BOT_ENV"
  else
    printf '\nCAMERA_WEBAPP_URL="%s"\n' "$url" >>"$BOT_ENV"
  fi
  if ! grep -qE '^\s*CAMERA_PORT\s*=' "$BOT_ENV"; then
    printf 'CAMERA_PORT=3099\n' >>"$BOT_ENV"
  fi
}

ensure_cloudflared_bin() {
  if [[ -x "$BIN" ]]; then
    return 0
  fi
  log "ensure-camera-https: downloading cloudflared"
  curl -fsSL -o "$BIN" \
    https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
  chmod +x "$BIN"
}

start_quick_tunnel() {
  ensure_cloudflared_bin
  if tmux -f /exec-daemon/tmux.portal.conf has-session -t "=$SESSION" 2>/dev/null; then
    # Already running — reuse URL from log if present
    :
  else
    # Fall back without tmux if unavailable
    if command -v tmux >/dev/null 2>&1 && [[ -f /exec-daemon/tmux.portal.conf ]]; then
      : >"$QUICK_LOG"
      tmux -f /exec-daemon/tmux.portal.conf new-session -d -s "$SESSION" -c "$ROOT" -- \
        bash -lc "\"$BIN\" tunnel --url http://127.0.0.1:3000 --protocol http2 2>&1 | tee \"$QUICK_LOG\""
    else
      : >"$QUICK_LOG"
      nohup "$BIN" tunnel --url http://127.0.0.1:3000 --protocol http2 >"$QUICK_LOG" 2>&1 &
    fi
  fi

  local url=""
  for _ in $(seq 1 45); do
    url="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$QUICK_LOG" 2>/dev/null | head -1 || true)"
    if [[ -n "$url" ]]; then
      echo "$url"
      return 0
    fi
    sleep 1
  done
  return 1
}

pm2_restart_bot() {
  if command -v pm2 >/dev/null 2>&1 || command -v npx >/dev/null 2>&1; then
    (command -v pm2 >/dev/null 2>&1 && pm2 restart textile-telegram-bot --update-env || npx pm2 restart textile-telegram-bot --update-env) \
      >>"$LOG_FILE" 2>&1 || true
  fi
}

# Prefer named domain when healthy.
NAMED_CAM="${NAMED_BASE%/}/telegram-camera/"
NAMED_CODE="$(http_code "$NAMED_CAM")"
if [[ "$NAMED_CODE" == "200" ]]; then
  TARGET="${NAMED_BASE%/}/telegram-camera"
  CURRENT="$(read_camera_url || true)"
  if [[ "$CURRENT" != "$TARGET" ]]; then
    log "ensure-camera-https: named tunnel OK — setting CAMERA_WEBAPP_URL=$TARGET"
    write_camera_url "$TARGET"
    pm2_restart_bot
  else
    log "ensure-camera-https: named tunnel OK (already configured)"
  fi
  exit 0
fi

log "ensure-camera-https: named domain unhealthy (HTTP $NAMED_CODE) — using quick tunnel fallback"

CURRENT="$(read_camera_url || true)"
if [[ -n "$CURRENT" ]]; then
  CUR_CODE="$(http_code "${CURRENT%/}/")"
  if [[ "$CUR_CODE" == "200" ]]; then
    log "ensure-camera-https: current CAMERA_WEBAPP_URL still healthy"
    exit 0
  fi
fi

PUBLIC="$(start_quick_tunnel)" || {
  log "ensure-camera-https: ERROR failed to start quick tunnel"
  exit 1
}
TARGET="${PUBLIC%/}/telegram-camera"
write_camera_url "$TARGET"
log "ensure-camera-https: CAMERA_WEBAPP_URL=$TARGET"
# Wait until public path is ready
for _ in $(seq 1 20); do
  [[ "$(http_code "${TARGET}/")" == "200" ]] && break
  sleep 1
done
pm2_restart_bot
log "ensure-camera-https: done"
