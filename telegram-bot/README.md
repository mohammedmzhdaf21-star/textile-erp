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

## Setup

```bash
cd telegram-bot
cp .env.example .env
# TELEGRAM_BOT_TOKEN + TELEGRAM_CONTROL_BOT_TOKEN
npm install
npm start
```

## Info bot flow

1. **لقەکان** → زیادکردنی لق  
2. **ئەرکەکان** → زیادکردنی ئەرک (choose branch, then work title)

## Point bot

- **لقەکان** — list branches
- **ئەرکەکان** — works grouped by branch
- `/erakekan A` — only branch A

Data: `telegram-bot/data/erakekan.json`
