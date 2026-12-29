#!/usr/bin/env bash
# Long-running entrypoint for PM2 / 24-7.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$ROOT/.." && pwd)"
cd "$ROOT"

if [[ ! -f .env ]]; then
  echo "Missing telegram-bot/.env — copy .env.example and set TELEGRAM_BOT_TOKEN (+ TELEGRAM_CONTROL_BOT_TOKEN)."
  exit 1
fi

if [[ ! -d node_modules ]]; then
  npm install
fi
# tsx is the runtime launcher; install it locally so boot never depends on npx.
if [[ ! -x "$ROOT/node_modules/.bin/tsx" ]]; then
  npm install --omit=dev --no-audit --no-fund || true
fi

# Heal camera HTTPS before listen so we never boot with a stale dead URL when repairable.
# Best-effort: bot still starts if tunnel is temporarily rate-limited.
if [[ -x "$REPO_ROOT/scripts/ensure-camera-https.sh" ]]; then
  # Camera server is not up yet on cold start — only repair URL if local port already serves
  # (restart path). On first boot the guard loop finishes once :3099 is live.
  if curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:${CAMERA_PORT:-3099}/" 2>/dev/null | grep -q 200; then
    CAMERA_HTTPS_SKIP_BOT_RESTART=1 bash "$REPO_ROOT/scripts/ensure-camera-https.sh" \
      >>"$REPO_ROOT/deploy/ensure-camera-https.log" 2>&1 || true
  fi
fi

# Prefer IPv4 — this VPS has no working IPv6 route to Telegram.
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--dns-result-order=ipv4first"

# Prefer local tsx binary.
if [[ -x "$ROOT/node_modules/.bin/tsx" ]]; then
  exec "$ROOT/node_modules/.bin/tsx" src/index.ts
fi

exec npx tsx src/index.ts
