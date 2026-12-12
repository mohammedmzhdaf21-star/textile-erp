# Host Textile Telegram bots on a Vultr VPS (Charanas-style)

Always-on Ubuntu VPS under `/opt/textile-erp`, **systemd** unit `textile-bots`, bash **supervisor** with crash loops, **long polling**, camera Mini App on `:3099`, public HTTPS via **ngrok** (fixed domain).

Same idea as the Charanas study bots — not a Cloud Agent sandbox (those sleep) and not a free PaaS that sleeps.

## What runs

| Piece | How |
| --- | --- |
| Point + info/control bots + attendance reminders + camera HTTP | `textile-bots-supervisor.sh` → `telegram-bot/scripts/run-bot.sh` |
| Public HTTPS for Mini App | `scripts/run-ngrok-camera.sh` (`ngrok http 3099`) |
| Poll heartbeat watchdog | `scripts/bot-poll-watchdog-loop.sh` |
| Survive reboot | `systemctl enable --now textile-bots` |

Data lives in `telegram-bot/data/` (persisted on disk).

## 1. SSH into the VPS

Use the SSH access you already have for your Vultr box (same class of host as Charanas). Do **not** paste SSH keys or bot tokens into chat.

```bash
ssh root@YOUR_VPS_IP
```

## 2. Run the one-command installer

As root on the VPS:

```bash
curl -fsSL https://raw.githubusercontent.com/mohammedmzhdaf21-star/textile-erp/cursor/fix-assign-task-mixing-a2c6/deploy/vultr/install.sh | bash
```

Or, after cloning once:

```bash
sudo bash /opt/textile-erp/deploy/vultr/install.sh
```

The script is **idempotent**: re-run to update code / refresh env / re-enable the unit.

Optional overrides:

```bash
TEXTILE_GIT_REF=main TEXTILE_ROOT=/opt/textile-erp sudo -E bash deploy/vultr/install.sh
```

## 3. Paste tokens when prompted

The installer asks on the terminal only (values are written to files with mode `600`, never printed):

| Prompt | File |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | `/opt/textile-erp/telegram-bot/.env` |
| `TELEGRAM_CONTROL_BOT_TOKEN` | same |
| `TELEGRAM_CONTROL_OWNER_ID` (optional) | same |
| `NGROK_AUTHTOKEN` | `/opt/textile-erp/.env` |
| `NGROK_DOMAIN` (hostname only) | same → also sets `CAMERA_WEBAPP_URL` |

Never commit those files. Never paste them into Slack/Telegram/Cursor chat.

## 4. Migrate current data (erakekan, attendance, photos)

If the VPS is new, copy live store from the Cloud Agent (or old host) **before** you rely on the VPS alone.

From a machine that can reach both hosts:

```bash
rsync -avz SOURCE/telegram-bot/data/ root@YOUR_VPS_IP:/opt/textile-erp/telegram-bot/data/
```

Minimum files:

- `erakekan.json`
- `attendance.json`
- `attendance-group.json`
- `linked-group.json`
- `control-owner.json`
- `photos/` (directory)

Then:

```bash
ssh root@YOUR_VPS_IP 'systemctl restart textile-bots'
```

On-disk guide after install: `/opt/textile-erp/telegram-bot/data/DATA-BACKUP.md`.

## 5. Verify

On the VPS:

```bash
systemctl status textile-bots
journalctl -u textile-bots -n 50 --no-pager
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3099/
# Public Mini App (your fixed ngrok domain):
curl -fsS -o /dev/null -w '%{http_code}\n' -H 'ngrok-skip-browser-warning: 1' "https://YOUR_NGROK_DOMAIN/"
```

In Telegram: `/start` on point + info bots; open the camera Mini App once; confirm attendance posts still reach «هاتن بۆ دەوام».

## 6. Stop Cloud sandbox bots (only after VPS works)

**Only one** `getUpdates` poller may run. Two pollers → Telegram `409 Conflict` and silent bots.

When the VPS is healthy, on the **Cloud Agent** machine:

```bash
bash deploy/vultr/stop-cloud-sandbox-bots.sh
```

Type `STOP-CLOUD` when asked. Equivalent manual command:

```bash
pm2 stop textile-telegram-bot textile-ngrok-camera textile-camera-https-guard textile-bot-watchdog
pm2 delete textile-telegram-bot textile-ngrok-camera textile-camera-https-guard textile-bot-watchdog
pm2 save
```

Do **not** stop the Cloud bots until you have confirmed the VPS.

## Logs & ops

```bash
journalctl -u textile-bots -f
tail -f /opt/textile-erp/deploy/vultr/logs/supervisor.log
tail -f /opt/textile-erp/deploy/vultr/logs/bot.out.log
tail -f /opt/textile-erp/deploy/ngrok-camera.log
systemctl restart textile-bots
systemctl stop textile-bots
```

## Update code later

```bash
cd /opt/textile-erp
git fetch origin
git checkout cursor/fix-assign-task-mixing-a2c6   # or main after merge
git pull --ff-only
cd telegram-bot && npm ci && cd ..
systemctl restart textile-bots
```

Or just re-run `sudo bash /opt/textile-erp/deploy/vultr/install.sh` (keeps existing env if you press Enter at prompts).
