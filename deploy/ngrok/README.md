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

## Free-plan browser warning (Telegram iPhone / iPad)

ngrok’s **free** tier shows an interstitial (`ERR_NGROK_6024` / “You are about to visit…”) for HTML requests that look like a browser. Telegram’s iOS WebView counts as a browser, and it **cannot** send the `ngrok-skip-browser-warning` header on the first page load.

What works:

1. Open the Mini App → if the warning appears, tap **Visit** once (cookie lasts ~7 days in that WebView).
2. After the camera page loads, uploads send `ngrok-skip-browser-warning: 1` so POST `/upload` is not replaced by warning HTML.
3. To remove the warning for everyone: upgrade to a **paid** ngrok plan.

`curl` and non-browser clients do not see the interstitial (so `npm run setup:ngrok` can still get HTTP 200).

## Security

- Never commit `.env` or paste `NGROK_AUTHTOKEN` into Telegram/Slack/chat.
- The agent authtoken is stored in the local ngrok config (`ngrok config add-authtoken`); scripts do not print it or leave it in PM2 env dumps.
