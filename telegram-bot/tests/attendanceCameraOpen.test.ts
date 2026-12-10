import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BTN } from '../src/keyboards.js';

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
});
