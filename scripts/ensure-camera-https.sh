#!/usr/bin/env bash
# Keep a public HTTPS URL for the before/after-photo Mini App.
# Prefers the named ERP domain; falls back to a quick tunnel to the local camera port.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BOT_ENV="$ROOT/telegram-bot/.env"
LOG_FILE="$ROOT/deploy/ensure-camera-https.log"
STATE_FILE="$ROOT/deploy/camera-webapp-url.state"
BIN="$ROOT/deploy/bin/cloudflared"
QUICK_LOG="/tmp/cf-quick-tunnel.log"
SESSION="cf-camera-tunnel"
CAMERA_PORT="${CAMERA_PORT:-3099}"
LOCAL_ORIGIN="http://127.0.0.1:${CAMERA_PORT}"
# When called from the minute guard, skip nested PM2 restart (guard handles it).
SKIP_BOT_RESTART="${CAMERA_HTTPS_SKIP_BOT_RESTART:-0}"

if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
# Prefer bot .env CAMERA_PORT when set
if [[ -f "$BOT_ENV" ]] && grep -qE '^\s*CAMERA_PORT\s*=' "$BOT_ENV"; then
  CAMERA_PORT="$(sed -n 's/^\s*CAMERA_PORT\s*=\s*//p' "$BOT_ENV" | head -1 | tr -d '"' | tr -d "'")"
  LOCAL_ORIGIN="http://127.0.0.1:${CAMERA_PORT}"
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
  if grep -qE '^\s*CAMERA_PORT\s*=' "$BOT_ENV"; then
    sed -i "s|^\s*CAMERA_PORT\s*=.*|CAMERA_PORT=${CAMERA_PORT}|" "$BOT_ENV"
  else
    printf 'CAMERA_PORT=%s\n' "$CAMERA_PORT" >>"$BOT_ENV"
  fi
  printf '%s\n' "$url" >"$STATE_FILE"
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

stop_quick_tunnel() {
  if command -v tmux >/dev/null 2>&1 && [[ -f /exec-daemon/tmux.portal.conf ]]; then
    tmux -f /exec-daemon/tmux.portal.conf kill-session -t "=$SESSION" 2>/dev/null || true
    # Legacy session name from older script
    tmux -f /exec-daemon/tmux.portal.conf kill-session -t "=cf-quick-tunnel" 2>/dev/null || true
  fi
  # Kill orphaned quick tunnels pointing at this machine's camera/ERP ports
  pkill -f "cloudflared tunnel --url http://127.0.0.1:(3000|${CAMERA_PORT})" 2>/dev/null || true
  sleep 1
}

# Start one quick-tunnel attempt. Echoes public origin on success.
# Returns 2 when Cloudflare rate-limits (429) so caller can back off.
_start_quick_tunnel_once() {
  ensure_cloudflared_bin
  stop_quick_tunnel
  : >"$QUICK_LOG"

  # Tunnel straight to the camera Mini App port (serves HTML at /).
  if command -v tmux >/dev/null 2>&1 && [[ -f /exec-daemon/tmux.portal.conf ]]; then
    tmux -f /exec-daemon/tmux.portal.conf new-session -d -s "$SESSION" -c "$ROOT" -- \
      bash -lc "\"$BIN\" tunnel --url ${LOCAL_ORIGIN} --protocol http2 2>&1 | tee \"$QUICK_LOG\""
  else
    nohup "$BIN" tunnel --url "$LOCAL_ORIGIN" --protocol http2 >"$QUICK_LOG" 2>&1 &
  fi

  local url=""
  local saw_429=0
  # Quick tunnels often print a URL before edge routing is ready (curl 000 for ~30–60s).
  for _ in $(seq 1 90); do
    if grep -qE '429 Too Many Requests|Try again in [0-9]+ seconds|failed to request quick Tunnel' "$QUICK_LOG" 2>/dev/null; then
      saw_429=1
      break
    fi
    if grep -qE 'Unauthorized: Tunnel not found' "$QUICK_LOG" 2>/dev/null && \
       ! grep -qE 'trycloudflare\.com' "$QUICK_LOG" 2>/dev/null; then
      # Dead session leftover — treat as failure for this attempt
      sleep 1
      continue
    fi
    url="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$QUICK_LOG" 2>/dev/null | tail -1 || true)"
    if [[ -n "$url" ]]; then
      if [[ "$(http_code "${url}/")" == "200" ]]; then
        echo "$url"
        return 0
      fi
    fi
    sleep 1
  done

  if [[ "$saw_429" -eq 1 ]]; then
    return 2
  fi
  return 1
}

start_quick_tunnel() {
  local attempt=1
  local max_attempts=4
  local backoff=30
  local url=""
  local rc=0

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
    log "ensure-camera-https: quick tunnel attempt ${attempt} failed"
    attempt=$((attempt + 1))
    sleep 5
  done
  return 1
}

pm2_restart_bot() {
  if [[ "$SKIP_BOT_RESTART" == "1" ]]; then
    log "ensure-camera-https: skip bot restart (CAMERA_HTTPS_SKIP_BOT_RESTART=1)"
    return 0
  fi
  if command -v pm2 >/dev/null 2>&1 || command -v npx >/dev/null 2>&1; then
    (command -v pm2 >/dev/null 2>&1 && pm2 restart textile-telegram-bot --update-env || npx pm2 restart textile-telegram-bot --update-env) \
      >>"$LOG_FILE" 2>&1 || true
  fi
}

LOCAL_CODE="$(http_code "${LOCAL_ORIGIN}/")"
if [[ "$LOCAL_CODE" != "200" ]]; then
  log "ensure-camera-https: ERROR local camera not healthy on ${LOCAL_ORIGIN}/ (HTTP $LOCAL_CODE) — start textile-telegram-bot first"
  exit 1
fi

# Prefer named domain when healthy (stable URL — never changes across restarts).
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
    printf '%s\n' "$TARGET" >"$STATE_FILE"
  fi
  exit 0
fi

log "ensure-camera-https: named domain unhealthy (HTTP $NAMED_CODE) — using quick tunnel to ${LOCAL_ORIGIN}"
log "ensure-camera-https: tip — set CLOUDFLARE_TUNNEL_TOKEN in root .env on the server (never paste in chat), then: npm run rebuild:tunnel"

CURRENT="$(read_camera_url || true)"
if [[ -n "$CURRENT" ]]; then
  CUR_CODE="$(http_code "${CURRENT%/}/")"
  if [[ "$CUR_CODE" == "200" ]]; then
    log "ensure-camera-https: current CAMERA_WEBAPP_URL still healthy ($CURRENT)"
    printf '%s\n' "$CURRENT" >"$STATE_FILE"
    exit 0
  fi
  log "ensure-camera-https: current CAMERA_WEBAPP_URL unhealthy (HTTP $CUR_CODE) — recreating tunnel"
fi

PUBLIC="$(start_quick_tunnel)" || {
  log "ensure-camera-https: ERROR failed to start quick tunnel"
  exit 1
}
# Camera server serves at / — do NOT append /telegram-camera on a direct :3099 tunnel.
TARGET="${PUBLIC%/}"
write_camera_url "$TARGET"
log "ensure-camera-https: CAMERA_WEBAPP_URL=$TARGET"
for _ in $(seq 1 20); do
  [[ "$(http_code "${TARGET}/")" == "200" ]] && break
  sleep 1
done
pm2_restart_bot
log "ensure-camera-https: done"
