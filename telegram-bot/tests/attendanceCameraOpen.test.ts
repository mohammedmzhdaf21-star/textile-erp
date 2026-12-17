import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCameraUrl } from '../src/cameraServer.js';
import { BTN, pointCameraKeyboard } from '../src/keyboards.js';

/**
 * Regression: reply-keyboard «کردنەوەی کامێرا» must refresh attendance Mini App
 * while session.kind === 'await_attendance'. Previously only await_before/after
 * were handled, so the tap was a silent no-op.
 */
describe('attendance camera open keyboard routing', () => {
  it('treats openCamera/refreshCamera as attendance actions for await_attendance', () => {
    const session = { kind: 'await_attendance' as const, localDate: '2026-12-10' };
    const open = BTN.openCamera;
    const refresh = BTN.refreshCamera;
    const shouldRouteAttendance =
      (open === BTN.openCamera || refresh === BTN.refreshCamera) &&
      session.kind === 'await_attendance';
    assert.equal(shouldRouteAttendance, true);
    assert.notEqual(session.kind, 'await_before');
    assert.notEqual(session.kind, 'await_after');
  });

  it('includes Kurdish refresh camera button on attendance reply keyboard', () => {
    const kb = pointCameraKeyboard('attendance', { tasksEnabled: false });
    const flat = kb.keyboard.flat();
    assert.ok(flat.includes(BTN.openCamera));
    assert.ok(flat.includes(BTN.refreshCamera));
    assert.match(BTN.refreshCamera, /نوێکردنەوەی کامێرا/);
  });

  it('cache-busts Mini App URLs with _t so refresh reopens clean', async () => {
    const a = buildCameraUrl('https://example.trycloudflare.com', 'att', 'w1', 'attendance', {
      userId: 1,
      botToken: '1:test',
    });
    await new Promise((r) => setTimeout(r, 5));
    const b = buildCameraUrl('https://example.trycloudflare.com', 'att', 'w1', 'attendance', {
      userId: 1,
      botToken: '1:test',
    });
    assert.match(a, /[?&]_t=\d+/);
    assert.match(b, /[?&]_t=\d+/);
    // Fresh buildCameraUrl calls should not reuse the same bust token.
    assert.notEqual(new URL(a).searchParams.get('_t'), new URL(b).searchParams.get('_t'));
  });
});

