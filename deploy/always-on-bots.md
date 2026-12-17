# Always-on host for Telegram bots + camera Mini App

## Why this is needed

Cursor Cloud Agent VMs are **dev sandboxes**, not production hosts. They can be recycled when a run ends, and network to `api.telegram.org` can blip. For `@Kutalimzhdapoint_bot`, `@Kutalimzhdainputinfo_bot`, and the camera Mini App to stay responsive 24/7, run them on a small always-on VPS.

Do **not** use free PaaS tiers that sleep (many Fly/Railway/Render free plans). Sleeping bots miss Telegram updates.

## Cheapest reliable option (recommended)

**One small VPS** (~$4–6/month): Hetzner CX22, DigitalOcean Basic, Linode Nanode, or similar Ubuntu 22.04/24.04 droplet.

| Piece | Process | Port |
| --- | --- | --- |
| Point + Info bots + camera HTTP | `textile-telegram-bot` (PM2) | `3099` (camera) |
| Public HTTPS for Mini App | `textile-ngrok-camera` (or Cloudflare Tunnel) | — |
| Optional self-heal | `textile-camera-https-guard` | — |

ERP API/Postgres is **not** required for these standalone bots.

## Env vars (never commit values)

Put secrets in the server’s `/opt/textile-erp/.env` and `/opt/textile-erp/telegram-bot/.env` (or one shared file — the bot loader reads both).

**Required**

| Name | Where | Purpose |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | `telegram-bot/.env` | Point bot |
| `TELEGRAM_CONTROL_BOT_TOKEN` | `telegram-bot/.env` | Info bot |
| `CAMERA_WEBAPP_URL` | either | Public HTTPS Mini App URL |
| `CAMERA_PORT` | either | Default `3099` |

**Strongly recommended**

| Name | Purpose |
| --- | --- |
| `NGROK_AUTHTOKEN` | ngrok agent auth (root `.env`) |
| `NGROK_DOMAIN` | Free static domain, e.g. `….ngrok-free.dev` |
| `TELEGRAM_CONTROL_OWNER_ID` | Lock info bot to your Telegram user id |
| `TELEGRAM_REPORT_GROUP_CHAT_ID` | Fallback report group if `/link` file is missing |

**Optional**

| Name | Purpose |
| --- | --- |
| `TELEGRAM_REPORT_GROUP_TITLE` / `TYPE` | Labels for status text |

Copy `telegram-bot/.env.example` and fill values on the server only.

## Recommended: Vultr + systemd (Charanas-style)

One-command installer under `deploy/vultr/` — clone to `/opt/textile-erp`, interactive `.env` prompts, ngrok Mini App tunnel, `textile-bots.service` with supervisor crash loops.

See **[deploy/vultr/README.md](./vultr/README.md)**.

## Alternative: Ubuntu VPS + PM2

1. Create the droplet; SSH in as root or a sudo user.
2. Install Node 22+, git, and PM2:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs git
   sudo npm i -g pm2
   ```
3. Clone and install:
   ```bash
   sudo mkdir -p /opt && sudo git clone https://github.com/mohammedmzhdaf21-star/textile-erp.git /opt/textile-erp
   cd /opt/textile-erp
   git checkout main   # or the merged bot branch
   cd telegram-bot && npm ci && cd ..
   ```
4. Create env files (paste tokens; do not echo them into chat/logs):
   ```bash
   nano /opt/textile-erp/telegram-bot/.env
   nano /opt/textile-erp/.env   # NGROK_* + CAMERA_WEBAPP_URL
   ```
5. Install ngrok agent v3 (see `deploy/ngrok/README.md`), then:
   ```bash
   npm run setup:ngrok   # if present; else set CAMERA_WEBAPP_URL manually
   ```
6. Start only the bot stack:
   ```bash
   cd /opt/textile-erp
   pm2 start ecosystem.config.cjs --only textile-telegram-bot,textile-ngrok-camera,textile-camera-https-guard
   pm2 save
   pm2 startup systemd -u $USER --hp $HOME
   ```
7. Verify:
   ```bash
   pm2 status
   curl -fsS -o /dev/null -w '%{http_code}\n' -H 'ngrok-skip-browser-warning: 1' "$CAMERA_WEBAPP_URL"
   # In Telegram: /start on both bots; /status@point_bot in the report group
   ```
8. Persist data: back up `telegram-bot/data/` (tasks, linked group, sessions, photos).

## Alternative: Dockerfile + Compose (same VPS)

Minimal shape if you prefer containers:

```dockerfile
# deploy/Dockerfile.telegram-bot
FROM node:22-bookworm-slim
WORKDIR /app
COPY telegram-bot/package*.json ./telegram-bot/
RUN cd telegram-bot && npm ci --omit=dev
COPY telegram-bot ./telegram-bot
COPY deploy ./deploy
COPY scripts ./scripts
COPY ecosystem.config.cjs ./
ENV NODE_ENV=production
WORKDIR /app/telegram-bot
CMD ["npx", "tsx", "src/index.ts"]
```

Run the bot container with a volume on `telegram-bot/data`, publish `3099`, and run ngrok/cloudflared beside it (host network or a second service). Keep **one** bot replica only — duplicate pollers cause Telegram `409 Conflict`.

## Alternatives that usually cost more or sleep

| Option | Notes |
| --- | --- |
| Fly.io / Railway / Render free | Often sleep when idle → bot goes silent. Paid always-on is fine but usually ≥ VPS price. |
| systemd unit only | Fine instead of PM2; still need ngrok/cloudflared as a second unit. |
| Home PC / Raspberry Pi | Works if power + uplink are stable; use a static Mini App tunnel. |

## After cutover

1. Stop bots on the Cloud Agent VM (`pm2 stop textile-telegram-bot textile-ngrok-camera textile-camera-https-guard`) so only the VPS polls.
2. Confirm `CAMERA_WEBAPP_URL` matches the live tunnel domain.
3. Re-`/link` the report group on the Point bot if `data/linked-group.json` was not copied.
