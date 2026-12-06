# Standalone Telegram bots (لقەکان + ئەرکەکان)

Independent of Textile ERP.

## Hierarchy

```text
لق (branch)
 └── ئەرک (specific work)
```

No جۆر level. Every work is stored directly under a branch.

## Flow

1. **Info bot** — add branches and works (`listed`, not on point yet).
2. **Info bot → ناردن بۆ پۆینت** — pick a branch, select multiple works (or assign all) → they become `open` on the point bot.
3. **Point bot** — users take an open work, then:
   1. **Before photo** — live camera only via Mini App (gallery/files rejected)
   2. Tap **تەواوبوونی ئەرک** (finished) — must be before the after photo
   3. **After photo** — same live-camera Mini App flow (gallery/files rejected) → completed

### Before-photo camera (required)

Set in `telegram-bot/.env`:

```bash
CAMERA_WEBAPP_URL="https://erp.kutalimzhda.com/telegram-camera"
CAMERA_PORT=3099
```

The bot serves the camera app on `:3099`; the ERP proxies `/telegram-camera` to it over HTTPS.
The Mini App uses `getUserMedia` only (no gallery file picker). Chat photo/document uploads are rejected for the before step.

**Why outages recur:** temporary `*.trycloudflare.com` URLs die/change on restart. Telegram freezes Mini App URLs inside messages, so old buttons go dead.

**Permanent (user action on the server):** put `CLOUDFLARE_TUNNEL_TOKEN` in **repo-root** `.env` (from Cloudflare Zero Trust → Tunnels → Install connector). Never paste the token in chat. Then `npm run rebuild:tunnel`. Full steps: [`deploy/cloudflared/README.md`](../deploy/cloudflared/README.md).

**Automatic until then:**

- PM2 `textile-camera-https-guard` checks the public camera URL every minute, recreates a quick tunnel if needed, rewrites `CAMERA_WEBAPP_URL`, restarts the bot, and alerts the linked report group / control owner.
- Camera reply keyboard no longer embeds a URL — users tap **📷 کردنەوەی کامێرا** and the bot issues a **fresh** Mini App link at click time (also **🔄 نوێکردنەوەی کامێرا**).

Manual repair:

```bash
npm run ensure:camera-https
# or: npm run ensure:telegram-bot
```

## Bots

1. **Point bot** — take / complete works with photos; posts completion albums to the linked report group
2. **Info bot** — add/remove branches and works

## Report group (completion albums)

Before+after albums go to one linked Telegram group (point bot only).

Bots **cannot** join via invite links such as `https://t.me/+…`. A human must add the bot.

1. Open the target group.
2. Add **`@Kutalimzhdapoint_bot`** (point bot) as a member.
3. In that group, send **`/link`** (or just adding the bot auto-binds on `my_chat_member`).
4. Confirm with **`/status`** — it should show the group title and chat id.
5. Complete any task with before+after photos; the album posts there.

Permissions:

- Privacy mode can stay **ON** (`/link` still works).
- Admin is **not** required unless the group only allows admins to send media — then grant the bot permission to post photos/messages.

Optional env fallback (if you already know the numeric chat id): `TELEGRAM_REPORT_GROUP_CHAT_ID` in `.env` (see `.env.example`). `/link` still preferred.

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
3. **ناردن بۆ پۆینت** → choose branch → tap works to multi-select → ناردنی هەڵبژێردراوەکان (or ناردنی هەموو ئەم لقە)

## Point bot

- **ئەرکەکان** — open works as buttons → take
- **ئەرکەکانی من** — continue your active work
- **لقەکان** — browse by branch

Data: `telegram-bot/data/erakekan.json`  
Photos: `telegram-bot/data/photos/`  
Sessions: `telegram-bot/data/control-sessions.json`, `point-sessions.json`
