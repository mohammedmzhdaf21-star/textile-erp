#!/usr/bin/env bash
# One-shot: validate NGROK_* in root .env, install agent, start tunnel, set CAMERA_WEBAPP_URL, restart bot.
# Never prints or logs NGROK_AUTHTOKEN.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT/scripts/lib/ngrok-env.sh"

BOT_ENV="$ROOT/telegram-bot/.env"
LOG_FILE="$ROOT/deploy/setup-ngrok.log"
STATE_FILE="$ROOT/deploy/camera-webapp-url.state"
CAMERA_PORT="${CAMERA_PORT:-3099}"

mkdir -p "$ROOT/deploy"
chmod +x \
  "$ROOT/scripts/install-ngrok.sh" \
  "$ROOT/scripts/run-ngrok-camera.sh" \
  "$ROOT/scripts/ensure-camera-https.sh" \
  "$ROOT/scripts/alert-camera-tunnel.sh" 2>/dev/null || true

log() {
  printf '%s %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$*" | tee -a "$LOG_FILE"
}

pm2_cmd() {
  command -v pm2 >/dev/null 2>&1 && pm2 "$@" || npx pm2 "$@"
}

http_code() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$1" 2>/dev/null || echo 000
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

AUTHTOKEN="$(ngrok_read_env_key "$ROOT/.env" NGROK_AUTHTOKEN)"
DOMAIN="$(ngrok_normalize_domain "$(ngrok_read_env_key "$ROOT/.env" NGROK_DOMAIN)")"

if [[ -z "$AUTHTOKEN" ]]; then
  log "setup-ngrok: ERROR NGROK_AUTHTOKEN is missing in $ROOT/.env"
  log "setup-ngrok: Add it on the server (never paste in chat). See deploy/ngrok/README.md"
  exit 1
fi
if [[ -z "$DOMAIN" ]]; then
  log "setup-ngrok: ERROR NGROK_DOMAIN is missing in $ROOT/.env"
  log "setup-ngrok: Example: NGROK_DOMAIN=\"your-name.ngrok-free.app\""
  exit 1
fi

PUBLIC_URL="$(ngrok_public_url "$DOMAIN")"
log "setup-ngrok: domain configured (authtoken present, value not shown)"
log "setup-ngrok: target public URL=$PUBLIC_URL → local :${CAMERA_PORT}"

# Camera server must be up for the health check to return 200.
LOCAL_CODE="$(http_code "http://127.0.0.1:${CAMERA_PORT}/")"
if [[ "$LOCAL_CODE" != "200" ]]; then
  log "setup-ngrok: local camera not ready (HTTP $LOCAL_CODE) — starting textile-telegram-bot"
  if pm2_cmd describe textile-telegram-bot >/dev/null 2>&1; then
    pm2_cmd restart textile-telegram-bot --update-env >>"$LOG_FILE" 2>&1 || true
  else
    pm2_cmd start "$ROOT/ecosystem.config.cjs" --only textile-telegram-bot --update-env >>"$LOG_FILE" 2>&1 || true
  fi
  for _ in $(seq 1 30); do
    [[ "$(http_code "http://127.0.0.1:${CAMERA_PORT}/")" == "200" ]] && break
    sleep 1
  done
  LOCAL_CODE="$(http_code "http://127.0.0.1:${CAMERA_PORT}/")"
  if [[ "$LOCAL_CODE" != "200" ]]; then
    log "setup-ngrok: ERROR local camera still unhealthy on :${CAMERA_PORT}"
    exit 1
  fi
fi

bash "$ROOT/scripts/install-ngrok.sh" | tee -a "$LOG_FILE"

# Start / restart supervised ngrok process.
if pm2_cmd describe textile-ngrok-camera >/dev/null 2>&1; then
  log "setup-ngrok: restarting textile-ngrok-camera"
  pm2_cmd restart textile-ngrok-camera --update-env >>"$LOG_FILE" 2>&1
else
  log "setup-ngrok: starting textile-ngrok-camera via ecosystem"
  pm2_cmd start "$ROOT/ecosystem.config.cjs" --only textile-ngrok-camera --update-env >>"$LOG_FILE" 2>&1
fi

log "setup-ngrok: waiting for public HTTPS 200 at $PUBLIC_URL/"
OK=0
for i in $(seq 1 60); do
  CODE="$(http_code "${PUBLIC_URL}/")"
  if [[ "$CODE" == "200" ]]; then
    OK=1
    log "setup-ngrok: public URL healthy (HTTP 200) after ${i}s"
    break
  fi
  sleep 1
done

if [[ "$OK" -ne 1 ]]; then
  log "setup-ngrok: ERROR public URL not healthy after 60s (last HTTP ${CODE:-000})"
  log "setup-ngrok: Check: npx pm2 logs textile-ngrok-camera --lines 40"
  log "setup-ngrok: Confirm the free static domain is claimed for this authtoken in the ngrok dashboard."
  bash "$ROOT/scripts/alert-camera-tunnel.sh" \
    "🚨 ngrok setup failed — $PUBLIC_URL not HTTP 200. Check NGROK_DOMAIN claim + PM2 textile-ngrok-camera." \
    >>"$LOG_FILE" 2>&1 || true
  exit 1
fi

PREV="$(ngrok_read_env_key "$BOT_ENV" CAMERA_WEBAPP_URL || true)"
write_camera_url "$PUBLIC_URL"
log "setup-ngrok: CAMERA_WEBAPP_URL=$PUBLIC_URL"

# Ensure camera HTTPS guard is running (ngrok-primary monitor).
if ! pm2_cmd describe textile-camera-https-guard >/dev/null 2>&1; then
  pm2_cmd start "$ROOT/ecosystem.config.cjs" --only textile-camera-https-guard --update-env >>"$LOG_FILE" 2>&1 || true
fi

log "setup-ngrok: restarting textile-telegram-bot"
pm2_cmd restart textile-telegram-bot --update-env >>"$LOG_FILE" 2>&1 || \
  pm2_cmd start "$ROOT/ecosystem.config.cjs" --only textile-telegram-bot --update-env >>"$LOG_FILE" 2>&1

pm2_cmd save >>"$LOG_FILE" 2>&1 || true

if [[ "$PREV" != "$PUBLIC_URL" ]]; then
  bash "$ROOT/scripts/alert-camera-tunnel.sh" \
    "✅ Camera Mini App now on stable ngrok URL: $PUBLIC_URL
Users: tap «📷 کردنەوەی کامێرا» for a fresh open." \
    >>"$LOG_FILE" 2>&1 || true
fi

log "setup-ngrok: done"
echo ""
echo "OK — Mini App HTTPS: $PUBLIC_URL"
echo "PM2: textile-ngrok-camera + textile-telegram-bot + textile-camera-https-guard"
echo "Users: tap «📷 کردنەوەی کامێرا» in the point bot."
