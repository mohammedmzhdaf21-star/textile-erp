#!/usr/bin/env bash
# PM2 entrypoint: stable ngrok HTTPS → local camera Mini App (:3099).
# Reads NGROK_AUTHTOKEN + NGROK_DOMAIN from root .env. Never logs the token.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT/scripts/lib/ngrok-env.sh"

BIN="$ROOT/deploy/bin/ngrok"
BOT_ENV="$ROOT/telegram-bot/.env"
CAMERA_PORT="${CAMERA_PORT:-3099}"
LOG_FILE="$ROOT/deploy/ngrok-camera.log"

mkdir -p "$ROOT/deploy"

log() {
  # Never include secrets in messages passed here.
  printf '%s %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$*" >>"$LOG_FILE"
}

if [[ ! -x "$BIN" ]]; then
  bash "$ROOT/scripts/install-ngrok.sh" >>"$LOG_FILE" 2>&1 || true
fi
if [[ ! -x "$BIN" ]]; then
  log "run-ngrok-camera: ERROR ngrok binary missing"
  exit 1
fi

if [[ -f "$BOT_ENV" ]] && grep -qE '^\s*CAMERA_PORT\s*=' "$BOT_ENV"; then
  CAMERA_PORT="$(sed -n 's/^\s*CAMERA_PORT\s*=\s*//p' "$BOT_ENV" | head -1 | tr -d '"' | tr -d "'")"
fi

AUTHTOKEN="$(ngrok_read_env_key "$ROOT/.env" NGROK_AUTHTOKEN)"
DOMAIN_RAW="$(ngrok_read_env_key "$ROOT/.env" NGROK_DOMAIN)"
DOMAIN="$(ngrok_normalize_domain "$DOMAIN_RAW")"

if [[ -z "$AUTHTOKEN" ]]; then
  log "run-ngrok-camera: ERROR NGROK_AUTHTOKEN missing in root .env"
  exit 1
fi
if [[ -z "$DOMAIN" ]]; then
  log "run-ngrok-camera: ERROR NGROK_DOMAIN missing in root .env"
  exit 1
fi

# Prefer authtoken already stored in the local ngrok config (set by setup:ngrok).
# Avoid exporting the token into the PM2 process environment when possible.
NGROK_CONFIG="${NGROK_CONFIG:-$HOME/.config/ngrok/ngrok.yml}"
if [[ -f "$NGROK_CONFIG" ]] && grep -qE '^[[:space:]]*authtoken:' "$NGROK_CONFIG"; then
  AUTHTOKEN=""
  unset AUTHTOKEN
else
  # Fallback: ngrok accepts NGROK_AUTHTOKEN from the environment (not logged by us).
  export NGROK_AUTHTOKEN="$AUTHTOKEN"
  AUTHTOKEN=""
  unset AUTHTOKEN
fi
URL="https://${DOMAIN}"

log "run-ngrok-camera: starting ngrok http ${CAMERA_PORT} --url=${URL}"
# Log to file only (not PM2 stdout). Never dump env.
exec "$BIN" http "$CAMERA_PORT" \
  --url="$URL" \
  --log="$LOG_FILE" \
  --log-format=logfmt \
  --log-level=info
