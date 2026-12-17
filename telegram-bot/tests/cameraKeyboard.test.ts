import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveCameraPublicUrl } from '../src/cameraServer.js';
import { httpsUrlFromEnvValue } from '../src/env.js';
import {
  BTN,
  pointAfterCameraKeyboard,
  pointBeforeCameraKeyboard,
  pointCameraKeyboard,
  pointCameraWebAppInline,
} from '../src/keyboards.js';

function keyboardHasWebApp(markup: Record<string, unknown>): boolean {
  const rows = (markup.keyboard || markup.inline_keyboard) as
    | Array<Array<Record<string, unknown>>>
    | undefined;
  if (!rows) return false;
  return rows.some((row) => row.some((btn) => Boolean(btn.web_app)));
}

describe('camera keyboard + live URL', () => {
  it('reply camera keyboard never embeds web_app (click-time open only)', () => {
    const kb = pointCameraKeyboard('before');
    assert.equal(keyboardHasWebApp(kb), false);
    const flat = kb.keyboard.flat().map((cell) => (typeof cell === 'string' ? cell : cell.text));
    assert.ok(flat.includes(BTN.openCamera));
    assert.ok(flat.includes(BTN.refreshCamera));
  });

  it('before/after reply helpers also omit web_app even if a URL arg is passed', () => {
    assert.equal(keyboardHasWebApp(pointBeforeCameraKeyboard('https://dead.example/cam')), false);
    assert.equal(keyboardHasWebApp(pointAfterCameraKeyboard('https://dead.example/cam')), false);
  });

  it('inline web_app button carries the fresh URL for this message only', () => {
    const url = 'https://erp.example.com/telegram-camera/?branchId=b1&workId=w1&kind=before';
    const inline = pointCameraWebAppInline(url, 'before');
    assert.equal(keyboardHasWebApp(inline), true);
    const btn = inline.inline_keyboard[0]![0] as { web_app?: { url?: string } };
    assert.equal(btn.web_app?.url, url);
  });

  it('resolveCameraPublicUrl prefers CAMERA_WEBAPP_URL and strips trailing slash', () => {
    const url = resolveCameraPublicUrl((key) =>
      key === 'CAMERA_WEBAPP_URL' ? 'https://erp.example.com/telegram-camera/' : null
    );
    assert.equal(url, 'https://erp.example.com/telegram-camera');
  });

  it('resolveCameraPublicUrl falls back to ERP_PUBLIC_URL + /telegram-camera', () => {
    const url = resolveCameraPublicUrl((key) =>
      key === 'ERP_PUBLIC_URL' ? 'https://erp.kutalimzhda.com' : null
    );
    assert.equal(url, 'https://erp.kutalimzhda.com/telegram-camera');
  });
});

describe('ngrok-style CAMERA_WEBAPP_URL shape', () => {
  it('uses https origin without path for direct camera tunnel', () => {
    const url = resolveCameraPublicUrl((key) =>
      key === 'CAMERA_WEBAPP_URL' ? 'https://demo.ngrok-free.app' : null
    );
    assert.equal(url, 'https://demo.ngrok-free.app');
  });

  it('ignores repair log text and keeps the https camera URL', () => {
    const polluted =
      '2026-12-17T08:09:42Z ensure-camera-https: quick tunnel attempt 1/4\nhttps://rays-breaks-whale-planned.trycloudflare.com';
    assert.equal(
      httpsUrlFromEnvValue(polluted),
      'https://rays-breaks-whale-planned.trycloudflare.com'
    );
    assert.equal(
      resolveCameraPublicUrl((key) => (key === 'CAMERA_WEBAPP_URL' ? polluted : null)),
      'https://rays-breaks-whale-planned.trycloudflare.com'
    );
    assert.equal(
      resolveCameraPublicUrl((key) =>
        key === 'CAMERA_WEBAPP_URL' ? '2026-12-17T08:09:42Z ensure-camera-https: quick tunnel attempt 1/4' : null
      ),
      null
    );
  });
});
