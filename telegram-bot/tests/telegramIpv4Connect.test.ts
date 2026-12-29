import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { TELEGRAM_AUTOSELECT_ATTEMPT_TIMEOUT_MS } from '../src/api.js';

const apiSrc = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/api.ts'),
  'utf8'
);
const watchdogSrc = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/bot-poll-watchdog.sh'),
  'utf8'
);

describe('Telegram IPv4 / Happy Eyeballs connect', () => {
  it('raises Node autoSelectFamily attempt timeout above Telegram RTT', () => {
    assert.ok(TELEGRAM_AUTOSELECT_ATTEMPT_TIMEOUT_MS >= 1000);
    if (typeof net.getDefaultAutoSelectFamilyAttemptTimeout === 'function') {
      assert.ok(
        net.getDefaultAutoSelectFamilyAttemptTimeout() >= TELEGRAM_AUTOSELECT_ATTEMPT_TIMEOUT_MS
      );
    }
    assert.match(apiSrc, /setDefaultAutoSelectFamilyAttemptTimeout/);
    assert.match(apiSrc, /family:\s*4/);
  });

  it('systemd watchdog restarts textile-bots when PM2 is absent and heartbeat is stale', () => {
    assert.match(watchdogSrc, /systemctl restart textile-bots/);
    assert.match(watchdogSrc, /poll heartbeat stale/);
    assert.doesNotMatch(
      watchdogSrc,
      /if \[\[ ! -x "\$PM2" \]\]; then\n  log "ERROR: pm2 missing/
    );
  });

  it('systemd watchdog gives a just-restarted unit time to write a new heartbeat', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'watchdog-'));
    try {
      for (const dir of ['scripts/lib', 'bin', 'telegram-bot/data']) {
        fs.mkdirSync(path.join(root, dir), { recursive: true });
      }
      const script = path.join(root, 'scripts', 'bot-poll-watchdog.sh');
      fs.writeFileSync(script, watchdogSrc);
      fs.copyFileSync(
        path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/lib/textile-systemd.sh'),
        path.join(root, 'scripts/lib/textile-systemd.sh')
      );
      const old = new Date(Date.now() - 3_600_000).toISOString();
      fs.writeFileSync(
        path.join(root, 'telegram-bot/data/poll-heartbeat.json'),
        JSON.stringify({ updatedAt: old, main: { at: old }, control: { at: old } })
      );
      const calls = path.join(root, 'calls');
      fs.writeFileSync(
        path.join(root, 'bin/systemctl'),
        `#!/usr/bin/env bash\nif [[ "$1" == show ]]; then echo "$STARTED_US"; fi\nif [[ "$1" == restart ]]; then echo restart >> "${calls}"; fi\nexit 0\n`,
        { mode: 0o755 }
      );
      fs.writeFileSync(path.join(root, 'bin/curl'), '#!/usr/bin/env bash\nprintf 000\n', {
        mode: 0o755,
      });
      const run = (upSec: number) => {
        const nowUs = Math.round(Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]) * 1e6);
        execFileSync('bash', [script], {
          env: {
            ...process.env,
            PATH: `${path.join(root, 'bin')}:${process.env.PATH}`,
            BOT_POLL_STALE_SEC: '5',
            STARTED_US: String(Math.max(1, nowUs - upSec * 1e6)),
          },
        });
        return fs.existsSync(calls);
      };
      assert.equal(run(1), false);
      assert.equal(run(8), true);
      // After one restart the grace period doubles, so a failing boot backs off.
      fs.rmSync(calls);
      assert.equal(run(8), false);
      assert.equal(run(14), true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('repairs the public camera URL when the Telegram WebView page is down', () => {
    const supervisorSrc = fs.readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../deploy/vultr/textile-bots-supervisor.sh'),
      'utf8'
    );
    const ensureSrc = fs.readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/ensure-camera-https.sh'),
      'utf8'
    );
    assert.match(watchdogSrc, /iPhone; CPU iPhone OS 15_7/);
    assert.match(watchdogSrc, /ensure-camera-https\.sh/);
    assert.match(supervisorSrc, /camera public URL not usable in Telegram WebView/);
    assert.match(supervisorSrc, /textile_start_camera_repair/);
    assert.match(ensureSrc, /textile_detached textile-camera-tunnel/);
    for (const src of [watchdogSrc, supervisorSrc, ensureSrc]) {
      // printf | grep -q under pipefail intermittently reports a healthy page as broken.
      assert.doesNotMatch(src, /printf '%s' "\$body" \| grep -q/);
    }
    assert.match(ensureSrc, /--no-autoupdate/);
    assert.match(ensureSrc, /tee -a "\$LOG_FILE" >&2/);
    assert.match(ensureSrc, /refusing to write a non-https CAMERA_WEBAPP_URL/);
    assert.match(ensureSrc, /9>&-/);
    assert.match(supervisorSrc, /https:\/\/\[\^\\s/);
    assert.match(watchdogSrc, /https:\/\/\[\^\\s/);
    assert.match(watchdogSrc, /error code: 1033/);
    assert.match(watchdogSrc, /repair_public_camera/);
    assert.ok(watchdogSrc.indexOf("camera_public_url()") < watchdogSrc.indexOf("repair_public_camera\n  exit 0") || watchdogSrc.indexOf("camera_public_url() {") < watchdogSrc.indexOf("repair_public_camera()"));
    assert.match(watchdogSrc, /public camera still unusable after repair/);
    assert.doesNotMatch(
      watchdogSrc,
      /textile-bots systemd unit inactive"\n  fi\n  exit 0/
    );
    assert.match(supervisorSrc, /error code: 1033/);
    assert.match(ensureSrc, /error code: 1033/);
    assert.match(ensureSrc, /camera_url_usable_for_webview "\$url"/);
    assert.match(ensureSrc, /still not usable in Telegram WebView/);
  });
});
