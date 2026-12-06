#!/usr/bin/env bash
# Long-running entrypoint for PM2 / 24-7.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -f .env ]]; then
  echo "Missing telegram-bot/.env — copy .env.example and set TELEGRAM_BOT_TOKEN (+ TELEGRAM_CONTROL_BOT_TOKEN)."
  exit 1
fi

if [[ ! -d node_modules ]]; then
  npm install
fi

# Prefer local tsx binary.
if [[ -x "$ROOT/node_modules/.bin/tsx" ]]; then
  exec "$ROOT/node_modules/.bin/tsx" src/index.ts
fi

exec npx tsx src/index.ts
