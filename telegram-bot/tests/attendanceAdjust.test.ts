import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withStores(
  run: (mods: {
    att: typeof import('../src/attendance.js');
    shift: typeof import('../src/shiftSchedule.js');
    adj: typeof import('../src/attendanceAdjust.js');
  }) => void | Promise<void>
) {
  const att = await import('../src/attendance.js');
  const shift = await import('../src/shiftSchedule.js');
  const adj = await import('../src/attendanceAdjust.js');
  const tmpAtt = path.join(os.tmpdir(), `att-adj-${process.pid}-${Date.now()}.json`);
  const tmpShift = path.join(os.tmpdir(), `shift-adj-${process.pid}-${Date.now()}.json`);
  const tmpAudit = path.join(os.tmpdir(), `audit-adj-${process.pid}-${Date.now()}.json`);
  att.setAttendanceStorePathForTests(tmpAtt);
  shift.setShiftScheduleStorePathForTests(tmpShift);
  adj.setAttendanceAdjustAuditPathForTests(tmpAudit);
  try {
    await run({ att, shift, adj });
  } finally {
    att.setAttendanceStorePathForTests(null);
    shift.setShiftScheduleStorePathForTests(null);
    adj.setAttendanceAdjustAuditPathForTests(null);
    for (const p of [tmpAtt, tmpShift, tmpAudit]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
}

describe('owner adjust attendance time', () => {
  it('parses HH:MM and maps Baghdad wall clock to UTC', async () => {
    await withStores(async ({ adj, att }) => {
      assert.deepEqual(adj.parseHhMm('8:55'), { hour: 8, minute: 55 });
      assert.equal(adj.parseHhMm('25:00'), null);
      const utc = adj.zonedLocalDateTimeToUtc('2026-12-09', 9, 0, 0, 'Asia/Baghdad');
      const parts = att.getZonedParts(utc, 'Asia/Baghdad');
      assert.equal(parts.localDate, '2026-12-09');
      assert.equal(parts.hour, 9);
      assert.equal(parts.minute, 0);
    });
  });

  it('adjusts existing selfie time and recomputes late vs morning deadline', async () => {
    await withStores(async ({ att, adj }) => {
      att.registerEmployee({ userId: 7, name: 'Ali' });
      att.recordAttendanceSelfie({
        userId: 7,
        name: 'Ali',
        photoPath: '/tmp/a.jpg',
        clientUploadId: 'u1',
        at: new Date('2026-12-09T06:20:00.000Z'), // 09:20 late
        timeZone: 'Asia/Baghdad',
      });
      const before = att.getCompletionForDate(7, '2026-12-09')!;
      assert.equal(before.late, true);

      const result = adj.adjustAttendanceCheckIn({
        targetUserId: 7,
        localDate: '2026-12-09',
        hour: 8,
        minute: 50,
        ownerUserId: 1,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(result.created, false);
      assert.equal(result.completion.late, false);
      assert.equal(result.completion.localTime, '08:50:00');
      assert.equal(result.completion.adjustedFromLocalTime, before.localTime);
      assert.ok(result.completion.adjustedAt);
      assert.match(att.formatAttendanceCaption(result.completion), /ڕێکخرا/);
      assert.equal(result.audit.oldLate, true);
      assert.equal(result.audit.newLate, false);
      assert.equal(adj.listAttendanceAdjustments(5)[0]!.targetUserId, 7);
    });
  });

  it('creates a missing day record with branch and afternoon deadline', async () => {
    await withStores(async ({ att, shift, adj }) => {
      // Wednesday afternoon shift
      shift.setShiftSchedule({ userId: 9, daysPerWeek: 1, weekdays: [3] });
      const result = adj.adjustAttendanceCheckIn({
        targetUserId: 9,
        localDate: '2026-12-09',
        hour: 15,
        minute: 58,
        ownerUserId: 1,
        branchId: 'b1',
        branchName: 'C',
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(result.created, true);
      assert.equal(result.completion.late, false);
      assert.equal(result.completion.workBranchName, 'C');
      assert.equal(result.completion.title, shift.ATTENDANCE_TITLE_AFTERNOON);

      const lateResult = adj.adjustAttendanceCheckIn({
        targetUserId: 9,
        localDate: '2026-12-09',
        hour: 16,
        minute: 5,
        ownerUserId: 1,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(lateResult.completion.late, true);
      assert.equal(att.getCompletionForDate(9, '2026-12-09')!.late, true);
    });
  });
});
