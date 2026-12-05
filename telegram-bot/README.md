# Standalone Telegram bots (ئەرکەکان)

Independent of Textile ERP.

## Bots

1. **Point bot** (`TELEGRAM_BOT_TOKEN`) — group bot with an **ئەرکەکان** section.
2. **Info bot** (`TELEGRAM_CONTROL_BOT_TOKEN`) — private chat to add work **types** and **specific works**.

## Setup

```bash
cd telegram-bot
cp .env.example .env
# set TELEGRAM_BOT_TOKEN and TELEGRAM_CONTROL_BOT_TOKEN
npm install
npm start
```

## Point bot

- Button / command: **ئەرکەکان** (`/erakekan`)
- Shows every work type and its specific works
- Group link URL is printed on startup: `https://t.me/<point-bot>?startgroup=link`

## Info bot (private chat)

Open the info bot and use:

| Button | Action |
| --- | --- |
| ئەرکەکان | Open the tasks section |
| زیادکردنی جۆر | Add a work type (e.g. بڕین، فرۆشتن) |
| زیادکردنی ئەرک | Add a specific work under a type |
| لیستی ئەرکەکان | Show all types + works |
| سڕینەوەی جۆر / سڕینەوەی ئەرک | Remove |

Data file: `telegram-bot/data/erakekan.json`

## Notes

- Not connected to Textile ERP API/UI/database.
- Tokens stay in gitignored `.env`.
