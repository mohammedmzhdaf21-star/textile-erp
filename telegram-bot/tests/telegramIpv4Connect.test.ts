import assert from 'node:assert/strict';
import fs from 'node:fs';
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
    assert.match(supervisorSrc, /ensure-camera-https\.sh/);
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
