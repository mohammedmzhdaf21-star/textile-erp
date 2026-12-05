# Standalone Telegram bot

Independent of Textile ERP. This folder is a separate Node app: it does **not** call the ERP API, does **not** write ERP settings, and does **not** send ERP notifications.

It creates a BotFather bot workflow and links **one Telegram group chat** to this bot process.

## 1. Create the bot with BotFather

1. Open Telegram and message [@BotFather](https://t.me/BotFather).
2. Send `/newbot`.
3. Choose a display name and a username ending in `bot`.
4. Copy the HTTP API token.
5. Optional: send `/setjoingroups` and allow the bot to be added to groups.

## 2. Configure and run

```bash
cd telegram-bot
cp .env.example .env
# paste TELEGRAM_BOT_TOKEN=... into .env
npm install
npm start
```

On startup the bot prints a deep link like:

```text
https://t.me/<YourBot>?startgroup=link
```

## 3. Create / link a group chat

1. Open that `startgroup` link in Telegram.
2. Create a **new** group or choose an existing one.
3. Confirm adding the bot.
4. The bot replies in the group and saves the chat id under `telegram-bot/data/linked-group.json`.

You can also add the bot to a group manually and send `/link`.

### Commands

| Command | Where | Effect |
| --- | --- | --- |
| `/help` | anywhere | Show link instructions |
| `/status` | anywhere | Show the linked group |
| `/link` | inside a group | Link that group to this bot |
| `/unlink` | anywhere | Clear the saved linked group |

## Notes

- Long-polling only (no public webhook required).
- Linked group state is local JSON on disk, not the ERP database.
- Keep the BotFather token private; never commit `.env`.
