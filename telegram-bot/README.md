# Standalone Telegram bots (لقەکان + ئەرکەکان)

Independent of Textile ERP.

## Hierarchy

```text
لق (branch)
 └── جۆر (work type)
      └── ئەرکی تایبەت (specific work)
```

Every ئەرکەکان entry is stored under a specific branch.

## Bots

1. **Point bot** — view **لقەکان** and **ئەرکەکان**
2. **Info bot** — add/remove branches, then add types/works under a branch

## Setup

```bash
cd telegram-bot
cp .env.example .env
# TELEGRAM_BOT_TOKEN + TELEGRAM_CONTROL_BOT_TOKEN
npm install
npm start
```

## Info bot flow

1. Open **لقەکان** → زیادکردنی لق  
2. Open **ئەرکەکان** → زیادکردنی جۆر (choose branch first)  
3. زیادکردنی ئەرک (choose branch → type → work title)

## Point bot

- **لقەکان** — list branches
- **ئەرکەکان** — tasks grouped by branch
- `/erakekan A` — only branch A

Data: `telegram-bot/data/erakekan.json`
