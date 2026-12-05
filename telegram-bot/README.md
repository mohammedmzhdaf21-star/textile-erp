# Standalone Telegram bots (لقەکان + ئەرکەکان)

Independent of Textile ERP.

## Hierarchy

```text
لق (branch)
 └── ئەرک (specific work)
```

No جۆر level. Every work is stored directly under a branch.

## Bots

1. **Point bot** — view **لقەکان** and **ئەرکەکان**
2. **Info bot** — add/remove branches, then add works under a branch

## Setup (tokens)

```bash
cd telegram-bot
cp .env.example .env
# TELEGRAM_BOT_TOKEN + TELEGRAM_CONTROL_BOT_TOKEN
npm install
```

## Run 24/7 (recommended)

Uses the same PM2 dump / cron / reboot path as Textile ERP (`textile-telegram-bot`).

```bash
# From repo root (requires telegram-bot/.env)
npm run ensure:telegram-bot

# Or with the full production stack
npm run ensure:24-7
```

PM2 app name: `textile-telegram-bot`  
Entrypoint: `telegram-bot/scripts/run-bot.sh`  
Cron: `*/5 * * * *` via `scripts/ensure-24-7.sh` (restarts if down)  
Boot: `scripts/pm2-boot.sh` + `pm2 save` / resurrect

Useful commands:

```bash
npx pm2 status textile-telegram-bot
npx pm2 logs textile-telegram-bot --lines 50
npx pm2 restart textile-telegram-bot
```

Only one poller must run. Do not keep `npm start` in a terminal while PM2 is managing the bot.

## Dev (foreground)

```bash
cd telegram-bot
npm start
```

## Info bot flow

1. **لقەکان** → زیادکردنی لق  
2. **ئەرکەکان** → زیادکردنی ئەرک (choose branch, then work title)

## Point bot

Branches and works open as **inline buttons** (not a plain text list):

- **لقەکان** — tap a branch button
- **ئەرکەکان** — tap a work button (one branch → works directly)
- `/erakekan A` — works for branch A as buttons

Data: `telegram-bot/data/erakekan.json`  
Sessions: `telegram-bot/data/control-sessions.json` (persisted across restarts)
