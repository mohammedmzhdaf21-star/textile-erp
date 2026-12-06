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
      script: path.join(root, 'telegram-bot/scripts/run-bot.sh'),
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
      // Self-heal camera Mini App HTTPS (named domain or quick tunnel).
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
  ],
};
