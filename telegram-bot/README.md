# Standalone Telegram bots

Independent of Textile ERP. This folder is a separate Node app: it does **not** call the ERP API, does **not** write ERP settings, and does **not** send ERP notifications.

There are two BotFather bots:

1. **Main bot** — joins / links one Telegram group.
2. **Control bot** — private chat used as an input panel to add/remove features and set information for the main bot.

## 1. Create the bots with BotFather

### Main bot
1. Message [@BotFather](https://t.me/BotFather) → `/newbot`
2. Copy the token into `TELEGRAM_BOT_TOKEN`
3. Optional: `/setjoingroups` so it can be added to groups

### Control bot
1. Create a **second** bot with BotFather (`/newbot`)
2. Copy that token into `TELEGRAM_CONTROL_BOT_TOKEN`
3. Open a private chat with the control bot (do not add it to the group)

## 2. Configure and run

```bash
cd telegram-bot
cp .env.example .env
# set TELEGRAM_BOT_TOKEN and TELEGRAM_CONTROL_BOT_TOKEN
npm install
npm start
```

## 3. Link a group to the main bot

Startup prints:

```text
https://t.me/<MainBot>?startgroup=link
```

Open it, create or pick a group, and add the main bot.

### Main bot commands

| Command | Effect |
| --- | --- |
| `/help` | Link instructions |
| `/status` | Linked group + enabled feature count |
| `/features` | Show enabled features and their info |
| `/link` | Link the current group |
| `/unlink` | Clear the saved linked group |

## 4. Manage features with the control bot

In a **private chat** with the control bot:

| Command | Effect |
| --- | --- |
| `/list` | Show all features |
| `/add <name>` | Add a feature |
| `/remove <name>` | Remove a feature |
| `/enable <name>` | Turn a feature on |
| `/disable <name>` | Turn a feature off |
| `/info <name> <text>` | Set input information for a feature |
| `/get <name>` | Show one feature |
| `/status` | Main bot link + feature counts |

Example:

```text
/add welcome
/info welcome Welcome to the shop group
/disable welcome
/remove welcome
```

Feature data is stored in `telegram-bot/data/features.json`.
The first private user who talks to the control bot becomes its owner (or set `TELEGRAM_CONTROL_OWNER_ID`).

## Notes

- Long-polling only (no public webhook required).
- Linked group + features are local JSON on disk, not the ERP database.
- Keep BotFather tokens private; never commit `.env`.
