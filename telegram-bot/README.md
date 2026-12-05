# Standalone Telegram bots (لقەکان + ئەرکەکان)

Independent of Textile ERP.

## Hierarchy

```text
لق (branch)
 └── ئەرک (specific work)
```

No جۆر level. Every work is stored directly under a branch.

## Flow

1. **Info bot** — add branches and works. Each new work is assigned to the point bot (`open`).
2. **Point bot** — users take an open work, then:
   1. Upload **before** photo
   2. Tap **پشکنینی تەواو** (check done) — must be before the after photo
   3. Upload **after** photo (finishing proof) → completed

## Bots

1. **Point bot** — take / complete works with photos
2. **Info bot** — add/remove branches and works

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

## Info bot

1. **لقەکان** → زیادکردنی لق  
2. **ئەرکەکان** → زیادکردنی ئەرک (choose branch, then work title)  
   New works appear on the point bot automatically.

## Point bot

- **ئەرکەکان** — open works as buttons → take
- **ئەرکەکانی من** — continue your active work
- **لقەکان** — browse by branch

Data: `telegram-bot/data/erakekan.json`  
Photos: `telegram-bot/data/photos/`  
Sessions: `telegram-bot/data/control-sessions.json`, `point-sessions.json`
