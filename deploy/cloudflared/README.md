# Cloudflare Tunnel Setup

**Type:** Dashboard-managed (token from Zero Trust, not `config.yml`)

## Why the Telegram Mini App keeps breaking

Quick tunnels (`*.trycloudflare.com`) get a **new URL every restart** and expire when the process dies. Telegram freezes the Mini App URL inside old buttons, so users hit a dead link until they open a fresh button. The durable fix is the **named** hostname `https://erp.kutalimzhda.com` (ERP proxies `/telegram-camera` → bot `:3099`).

Right now `CLOUDFLARE_TUNNEL_TOKEN` in the **repo-root** `.env` is empty, so the named tunnel cannot run and the bot falls back to temporary quick tunnels.

### Permanent fix (do this on the server — never paste the token in chat)

1. Open [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → **Networks** → **Tunnels**.
2. Open your tunnel (or **Create a tunnel** → Cloudflared).
3. **Configure** → **Install connector** → copy the connector **token** (long string starting like `eyJ...`).
4. **Public Hostname** → ensure:
   - Hostname: `erp.kutalimzhda.com`
   - Service: `http://localhost:3000` (ERP; it already proxies `/telegram-camera`)
5. On the **server**, edit repo-root `.env` (not chat):
   ```bash
   CLOUDFLARE_TUNNEL_TOKEN="…token from dashboard…"
   ERP_PUBLIC_URL="https://erp.kutalimzhda.com"
   ```
6. Install/restart the connector:
   ```bash
   npm run rebuild:tunnel
   # or: npm run install:tunnel
   curl -I https://erp.kutalimzhda.com/telegram-camera/
   ```
7. Point the bot at the stable path (guard will prefer this when healthy):
   ```bash
   # in telegram-bot/.env
   CAMERA_WEBAPP_URL="https://erp.kutalimzhda.com/telegram-camera"
   npx pm2 restart textile-telegram-bot --update-env
   ```

Until the token is set, `textile-camera-https-guard` self-heals with quick tunnels every minute and alerts the report group — but the public URL can still change after repairs.

## Quick commands

```bash
npm run diagnose:tunnel   # Check ports 443/7844 + public URL
npm run install:tunnel    # Install official system service
npm run rebuild:tunnel    # Wipe + fresh install (use after 1033)
npm run ensure:camera-https
```

## If Error 1033 persists — create a NEW tunnel

1. **Zero Trust** → Networks → Tunnels → **Delete** old tunnel
2. **Create a tunnel** → copy the new connector token
3. **Public Hostname** tab → Add:
   - Hostname: `erp.kutalimzhda.com`
   - Service: `http://localhost:3000`
4. On the **server only**, put the token in root `.env`:
   ```
   CLOUDFLARE_TUNNEL_TOKEN="…from dashboard…"
   ```
   Do **not** paste the token into Telegram/Slack/chat.
5. On the server:
   ```bash
   npm run rebuild:tunnel
   ```

## Network requirements (outbound)

| Port | Purpose |
|------|---------|
| **443** | HTTPS to Cloudflare |
| **7844** | Tunnel protocol |

Run `npm run diagnose:tunnel` to verify.

## Architecture

| Component | Manager |
|-----------|---------|
| ERP app (port 3000) | PM2 `textile-erp` |
| Cloudflare tunnel | System service `cloudflared` |

**Do not** run a second tunnel via PM2 — duplicate connectors cause 1033.

## Verify

- Dashboard: Zero Trust → Tunnels → **HEALTHY** (green)
- Terminal: `curl https://erp.kutalimzhda.com/health`
