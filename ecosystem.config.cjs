const path = require('path');

const root = path.resolve(__dirname);

// Production: app via PM2 + Cloudflare tunnel via official system service.
// Run: bash scripts/install-cloudflared-service.sh (once) for the tunnel.
module.exports = {
  apps: [
    {
      name: 'textile-erp',
      script: path.join(root, 'scripts/run-server.sh'),
      interpreter: 'bash',
      cwd: root,
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
      },
      autorestart: true,
      max_restarts: 100,
      restart_delay: 5000,
      min_uptime: '30s',
    },
    {
      name: 'textile-tunnel-guard',
      script: path.join(root, 'scripts/tunnel-guard-loop.sh'),
      interpreter: 'bash',
      cwd: root,
      autorestart: true,
      max_restarts: 100,
      restart_delay: 5000,
      min_uptime: '10s',
    },
    {
      name: 'textile-telegram-bot',
      script: path.join(root, 'telegram-bot/scripts/ensure-single-bot.sh'),
      interpreter: 'bash',
      cwd: path.join(root, 'telegram-bot'),
      autorestart: true,
      max_restarts: 200,
      restart_delay: 5000,
      min_uptime: '10s',
      kill_timeout: 10000,
      // Prevent accidental duplicate pollers (Telegram getUpdates conflicts).
      instances: 1,
      exec_mode: 'fork',
    },
    {
      // Stable camera Mini App HTTPS via ngrok free static domain (NGROK_* in root .env).
      name: 'textile-ngrok-camera',
      script: path.join(root, 'scripts/run-ngrok-camera.sh'),
      interpreter: 'bash',
      cwd: root,
      autorestart: true,
      max_restarts: 200,
      restart_delay: 5000,
      min_uptime: '10s',
      // Do not start until NGROK_AUTHTOKEN + NGROK_DOMAIN exist — use: npm run setup:ngrok
      // Guard will start it when vars are present.
    },
    {
      // Self-heal camera Mini App HTTPS (ngrok primary → named CF → quick tunnel).
      name: 'textile-camera-https-guard',
      script: path.join(root, 'scripts/camera-https-guard-loop.sh'),
      interpreter: 'bash',
      cwd: root,
      autorestart: true,
      max_restarts: 200,
      restart_delay: 5000,
      min_uptime: '10s',
      env: {
        CAMERA_HTTPS_GUARD_INTERVAL_SEC: '60',
      },
    },
    {
      // No-sudo self-heal for Cloud Agent suspend: stale poll heartbeat → restart bots/ngrok.
      name: 'textile-bot-watchdog',
      script: path.join(root, 'scripts/bot-poll-watchdog-loop.sh'),
      interpreter: 'bash',
      cwd: root,
      autorestart: true,
      max_restarts: 200,
      restart_delay: 5000,
      min_uptime: '10s',
      env: {
        BOT_POLL_STALE_SEC: '180',
        BOT_POLL_WATCHDOG_INTERVAL_SEC: '60',
      },
    },
  ],
};
