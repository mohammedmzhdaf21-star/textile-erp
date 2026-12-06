#!/usr/bin/env bash
# Notify the linked report group (and optional control owner) about camera HTTPS changes.
# Usage: alert-camera-tunnel.sh "message text"
# Never prints secrets. Tokens are read only from local .env files.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BOT_ENV="$ROOT/telegram-bot/.env"
LINKED="$ROOT/telegram-bot/data/linked-group.json"
LOG_FILE="$ROOT/deploy/camera-https-guard.log"
MSG="${1:-}"

mkdir -p "$ROOT/deploy"

log() {
  printf '%s %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$*" | tee -a "$LOG_FILE"
}

if [[ -z "$MSG" ]]; then
  log "alert-camera-tunnel: empty message — skip"
  exit 0
fi

read_env_key() {
  local file="$1" key="$2"
  [[ -f "$file" ]] || return 0
  sed -n "s/^[[:space:]]*${key}[[:space:]]*=[[:space:]]*//p" "$file" | head -1 | tr -d '"' | tr -d "'"
}

send_telegram() {
  local token="$1" chat_id="$2" text="$3"
  [[ -n "$token" && -n "$chat_id" ]] || return 1
  local payload
  payload="$(python3 -c 'import json,sys; print(json.dumps({"chat_id":sys.argv[1],"text":sys.argv[2],"disable_web_page_preview":True}))' "$chat_id" "$text")"
  curl -sS -o /tmp/tg-alert-camera.json -w '%{http_code}' --max-time 15 \
    -X POST "https://api.telegram.org/bot${token}/sendMessage" \
    -H 'Content-Type: application/json' \
    -d "$payload" || echo 000
}

MAIN_TOKEN="$(read_env_key "$BOT_ENV" TELEGRAM_BOT_TOKEN)"
CONTROL_TOKEN="$(read_env_key "$BOT_ENV" TELEGRAM_CONTROL_BOT_TOKEN)"
CONTROL_OWNER="$(read_env_key "$BOT_ENV" TELEGRAM_CONTROL_OWNER_ID)"
REPORT_FALLBACK="$(read_env_key "$BOT_ENV" TELEGRAM_REPORT_GROUP_CHAT_ID)"

CHAT_IDS=()
if [[ -f "$LINKED" ]]; then
  LINKED_ID="$(python3 -c 'import json,sys
try:
  print(json.load(open(sys.argv[1])).get("chatId") or "")
except Exception:
  print("")' "$LINKED" 2>/dev/null || true)"
  [[ -n "$LINKED_ID" ]] && CHAT_IDS+=("$LINKED_ID")
fi
[[ -n "$REPORT_FALLBACK" ]] && CHAT_IDS+=("$REPORT_FALLBACK")

UNIQUE_CHATS="$(printf '%s\n' "${CHAT_IDS[@]:-}" | awk 'NF && !seen[$0]++')"

PREFIX="🛠 Camera Mini App / تونێڵ"
FULL="${PREFIX}
${MSG}
$(date -u +"%Y-%m-%d %H:%M UTC")"

sent=0
if [[ -n "$MAIN_TOKEN" && -n "$UNIQUE_CHATS" ]]; then
  while IFS= read -r chat; do
    [[ -z "$chat" ]] && continue
    code="$(send_telegram "$MAIN_TOKEN" "$chat" "$FULL" || echo 000)"
    if [[ "$code" == "200" ]]; then
      sent=$((sent + 1))
      log "alert-camera-tunnel: sent to report chat $chat"
    else
      log "alert-camera-tunnel: WARN send to $chat HTTP ${code:-000}"
    fi
  done <<<"$UNIQUE_CHATS"
fi

if [[ -n "$CONTROL_TOKEN" && -n "$CONTROL_OWNER" ]]; then
  code="$(send_telegram "$CONTROL_TOKEN" "$CONTROL_OWNER" "$FULL" || echo 000)"
  if [[ "$code" == "200" ]]; then
    sent=$((sent + 1))
    log "alert-camera-tunnel: sent to control owner"
  else
    log "alert-camera-tunnel: WARN control owner HTTP ${code:-000}"
  fi
fi

if [[ "$sent" -eq 0 ]]; then
  log "alert-camera-tunnel: no destination (link a report group with /link, or set TELEGRAM_CONTROL_OWNER_ID)"
fi
