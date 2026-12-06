# ngrok (stable Mini App HTTPS)

Telegram Mini Apps need a **fixed HTTPS URL**. Free ngrok static domains give you one hostname that does not change across restarts (unlike Cloudflare `trycloudflare.com` quick tunnels).

## User setup (short)

Do this on your machine / dashboard, then put secrets **only in the server `.env`** — never paste tokens into chat.

1. Sign up: [https://dashboard.ngrok.com/signup](https://dashboard.ngrok.com/signup)
2. Copy your **authtoken**: [https://dashboard.ngrok.com/get-started/your-authtoken](https://dashboard.ngrok.com/get-started/your-authtoken)
3. Claim a **free static domain**: [https://dashboard.ngrok.com/domains](https://dashboard.ngrok.com/domains) → *New Domain* (e.g. `something.ngrok-free.app`)
4. On the **server**, edit repo-root `.env`:

```bash
NGROK_AUTHTOKEN="…from dashboard…"
NGROK_DOMAIN="something.ngrok-free.app"
```

5. Run:

```bash
npm run setup:ngrok
```

That installs the ngrok v3 agent into `deploy/bin/`, starts PM2 `textile-ngrok-camera`, waits for HTTP 200 on `https://<NGROK_DOMAIN>/`, sets `telegram-bot/.env` → `CAMERA_WEBAPP_URL=https://<NGROK_DOMAIN>`, restarts the bot, and keeps `textile-camera-https-guard` watching.

6. In Telegram, tap **📷 کردنەوەی کامێرا** (issues a fresh open against the stable URL).

## What runs under PM2

| Process | Role |
| --- | --- |
| `textile-ngrok-camera` | `ngrok http 3099 --url=https://<NGROK_DOMAIN>` |
| `textile-camera-https-guard` | Every minute: prefer ngrok → else named CF → else quick tunnel; alert report group if down |
| `textile-telegram-bot` | Camera server on `:3099` + bots |

## Priority

1. **ngrok** when `NGROK_AUTHTOKEN` + `NGROK_DOMAIN` are set (fixed URL)
2. Named Cloudflare `ERP_PUBLIC_URL` if healthy
3. Temporary Cloudflare quick tunnel (URL can change — last resort)

## Commands

```bash
npm run setup:ngrok          # validate vars, start tunnel, HTTP 200, update bot
npm run ensure:camera-https  # one-shot heal (same priority order)
npx pm2 logs textile-ngrok-camera --lines 40
npx pm2 logs textile-camera-https-guard --lines 40
```

## Security

- Never commit `.env` or paste `NGROK_AUTHTOKEN` into Telegram/Slack/chat.
- Scripts read the token from root `.env` and pass it via the `NGROK_AUTHTOKEN` environment variable to the agent — they do not print it.
