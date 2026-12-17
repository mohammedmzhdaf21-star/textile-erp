#!/usr/bin/env bash
# Self-healing camera Mini App HTTPS watchdog (PM2-supervised).
# Prefers stable ngrok domain; falls back via ensure-camera-https.sh.
# Alerts the report group when the tunnel is down or the URL is replaced.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT/scripts/lib/ngrok-env.sh"

INTERVAL="${CAMERA_HTTPS_GUARD_INTERVAL_SEC:-60}"
STATE_FILE="$ROOT/deploy/camera-webapp-url.state"
LOG_FILE="$ROOT/deploy/camera-https-guard.log"
BOT_ENV="$ROOT/telegram-bot/.env"
FAILS=0

mkdir -p "$ROOT/deploy"
chmod +x "$ROOT/scripts/ensure-camera-https.sh" "$ROOT/scripts/alert-camera-tunnel.sh" 2>/dev/null || true

log() {
  printf '%s %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$*" | tee -a "$LOG_FILE"
}

pm2_cmd() {
  command -v pm2 >/dev/null 2>&1 && pm2 "$@" || npx pm2 "$@"
}

read_camera_url() {
  if [[ -f "$BOT_ENV" ]] && grep -qE '^\s*CAMERA_WEBAPP_URL\s*=' "$BOT_ENV"; then
    sed -n 's/^\s*CAMERA_WEBAPP_URL\s*=\s*//p' "$BOT_ENV" | head -1 | tr -d '"' | tr -d "'"
  fi
}

http_code() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 12 "$1" 2>/dev/null || echo 000
}

IPHONE_SAFARI_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'

# True only if Telegram iOS WebView would receive the real Mini App (not ngrok interstitial).
camera_url_usable_for_webview() {
  local url="$1"
  local tmp code body
  tmp="$(mktemp)"
  code="$(curl -s -A "$IPHONE_SAFARI_UA" -o "$tmp" -w '%{http_code}' --max-time 15 "${url%/}/" 2>/dev/null || echo 000)"
  body="$(head -c 800 "$tmp" 2>/dev/null || true)"
  rm -f "$tmp"
  [[ "$code" == "200" ]] || return 1
  if printf '%s' "$body" | grep -qiE 'assets\.ngrok\.com|Visit Site|You are about to visit'; then
    return 1
  fi
  printf '%s' "$body" | grep -qE 'getUserMedia|وێنەی کامێرا|telegram-web-app\.js'
}

write_state() {
  printf '%s\n' "$1" >"$STATE_FILE"
}

PREV="$(cat "$STATE_FILE" 2>/dev/null || true)"
if ngrok_vars_configured "$ROOT"; then
  MODE="ngrok"
else
  MODE="fallback"
fi
log "camera-https-guard started (interval=${INTERVAL}s mode=$MODE) prev=${PREV:-none}"

while true; do
  if CAMERA_HTTPS_SKIP_BOT_RESTART=1 bash "$ROOT/scripts/ensure-camera-https.sh" >>"$LOG_FILE" 2>&1; then
    NEW="$(read_camera_url || true)"
    if [[ -z "$NEW" ]]; then
      FAILS=$((FAILS + 1))
      log "camera-https-guard: WARN ensure ok but CAMERA_WEBAPP_URL empty (fails=$FAILS)"
      if [[ "$FAILS" -eq 1 || $((FAILS % 5)) -eq 0 ]]; then
        bash "$ROOT/scripts/alert-camera-tunnel.sh" \
          "⚠️ Camera HTTPS ensure ran but CAMERA_WEBAPP_URL is empty. Set NGROK_AUTHTOKEN + NGROK_DOMAIN in root .env (server only), then: npm run setup:ngrok" \
          >>"$LOG_FILE" 2>&1 || true
      fi
    else
      CODE="$(http_code "${NEW%/}/")"
      if [[ "$CODE" != "200" ]] || ! camera_url_usable_for_webview "$NEW"; then
        FAILS=$((FAILS + 1))
        log "camera-https-guard: WARN public URL not WebView-usable HTTP $CODE ($NEW) fails=$FAILS"
        if ngrok_vars_configured "$ROOT"; then
          log "camera-https-guard: ngrok interstitial or down — ensure-camera-https will prefer quick tunnel"
        fi
        if [[ "$FAILS" -eq 1 || $((FAILS % 5)) -eq 0 ]]; then
          bash "$ROOT/scripts/alert-camera-tunnel.sh" \
            "⚠️ Camera Mini App URL not usable in Telegram iPhone WebView (HTTP $CODE / ngrok interstitial?): $NEW — repairing (Cloudflare quick-tunnel)." \
            >>"$LOG_FILE" 2>&1 || true
        fi
        # Force repair path even when bare curl HTTP is 200 (ngrok interstitial case).
        CAMERA_HTTPS_SKIP_BOT_RESTART=0 bash "$ROOT/scripts/ensure-camera-https.sh" >>"$LOG_FILE" 2>&1 || true
      else
        if [[ "$NEW" != "$PREV" ]]; then
          log "camera-https-guard: URL changed ${PREV:-<none>} → $NEW — restarting bot + alerting"
          bash "$ROOT/scripts/alert-camera-tunnel.sh" \
            "✅ Camera HTTPS URL replaced.
Old: ${PREV:-<none>}
New: $NEW

Tap «📷 کردنەوەی کامێرا» for a fresh open." \
            >>"$LOG_FILE" 2>&1 || true
          pm2_cmd restart textile-telegram-bot --update-env >>"$LOG_FILE" 2>&1 || true
          PREV="$NEW"
          write_state "$NEW"
        else
          if [[ "$FAILS" -gt 0 ]]; then
            bash "$ROOT/scripts/alert-camera-tunnel.sh" \
              "✅ Camera Mini App HTTPS recovered: $NEW" \
              >>"$LOG_FILE" 2>&1 || true
          fi
          FAILS=0
          write_state "$NEW"
          PREV="$NEW"
        fi
      fi
    fi
  else
    FAILS=$((FAILS + 1))
    log "camera-https-guard: ERROR ensure-camera-https failed (fails=$FAILS)"
    if [[ "$FAILS" -eq 1 || $((FAILS % 5)) -eq 0 ]]; then
      bash "$ROOT/scripts/alert-camera-tunnel.sh" \
        "🚨 Camera HTTPS ensure failed (${FAILS}x). Prefer NGROK_AUTHTOKEN + NGROK_DOMAIN in root .env (never paste in chat), then npm run setup:ngrok." \
        >>"$LOG_FILE" 2>&1 || true
    fi
  fi
  sleep "$INTERVAL"
done
