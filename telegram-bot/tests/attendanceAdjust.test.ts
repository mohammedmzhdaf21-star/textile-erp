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
  it('parses HH:MM:SS and HH:MM (Baghdad wall clock → UTC)', async () => {
    await withStores(async ({ adj, att }) => {
      assert.deepEqual(adj.parseHhMmSs('9:16:11'), {
        hour: 9,
        minute: 16,
        second: 11,
      });
      assert.deepEqual(adj.parseHhMmSs('08:55'), {
        hour: 8,
        minute: 55,
        second: 0,
      });
      assert.equal(adj.parseHhMmSs('25:00:00'), null);
      assert.equal(adj.parseHhMmSs('09:16:99'), null);
      const utc = adj.zonedLocalDateTimeToUtc('2026-12-09', 9, 16, 11, 'Asia/Baghdad');
      const parts = att.getZonedParts(utc, 'Asia/Baghdad');
      assert.equal(parts.localDate, '2026-12-09');
      assert.equal(parts.hour, 9);
      assert.equal(parts.minute, 16);
      assert.equal(parts.second, 11);
    });
  });

  it('corrects existing late selfie earlier than photo time; keeps photo + originalAt', async () => {
    await withStores(async ({ att, adj }) => {
      att.registerEmployee({ userId: 7, name: 'Ali' });
      // Photo taken 11:30:33 Baghdad (= 08:30:33Z)
      const photoAt = new Date('2026-12-09T08:30:33.000Z');
      att.recordAttendanceSelfie({
        userId: 7,
        name: 'Ali',
        photoPath: '/tmp/selfie-ali.jpg',
        clientUploadId: 'u1',
        at: photoAt,
        timeZone: 'Asia/Baghdad',
      });
      const before = att.getCompletionForDate(7, '2026-12-09')!;
      assert.equal(before.late, true);
      assert.equal(before.localTime, '11:30:33');
      before.workBranchId = 'b1';
      before.workBranchName = 'C';
      before.groupMessageId = 4242;
      att.upsertAttendanceCompletion(before);

      // Actually attended 09:16:11 — earlier than the photo
      const result = adj.adjustAttendanceCheckIn({
        targetUserId: 7,
        localDate: '2026-12-09',
        hour: 9,
        minute: 16,
        second: 11,
        ownerUserId: 1,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(result.created, false);
      assert.equal(result.completion.late, true); // still after 09:00
      assert.equal(result.completion.localTime, '09:16:11');
      assert.equal(result.completion.originalLocalTime, '11:30:33');
      assert.equal(result.completion.originalAt, photoAt.toISOString());
      assert.equal(result.completion.photoPath, '/tmp/selfie-ali.jpg');
      assert.equal(result.completion.workBranchName, 'C');
      assert.equal(result.completion.groupMessageId, 4242);
      assert.ok(
        new Date(result.completion.at).getTime() <
          new Date(result.completion.originalAt!).getTime()
      );
      assert.equal(result.audit.originalLocalTime, '11:30:33');
      assert.equal(result.audit.originalAt, photoAt.toISOString());
      const caption = att.formatAttendanceCaption(result.completion);
      assert.match(caption, /09:16:11/);
      assert.match(caption, /وێنە گیراوە لە: 11:30:33/);
      assert.match(caption, /ڕێکخرا/);

      // Second adjust keeps the same original photo time
      const again = adj.adjustAttendanceCheckIn({
        targetUserId: 7,
        localDate: '2026-12-09',
        hour: 8,
        minute: 55,
        second: 0,
        ownerUserId: 1,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(again.completion.late, false);
      assert.equal(again.completion.localTime, '08:55:00');
      assert.equal(again.completion.originalLocalTime, '11:30:33');
      assert.equal(again.completion.originalAt, photoAt.toISOString());
      assert.equal(again.completion.photoPath, '/tmp/selfie-ali.jpg');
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
        second: 30,
        ownerUserId: 1,
        branchId: 'b1',
        branchName: 'C',
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(result.created, true);
      assert.equal(result.completion.late, false);
      assert.equal(result.completion.localTime, '15:58:30');
      assert.equal(result.completion.originalAt, null);
      assert.equal(result.completion.workBranchName, 'C');
      assert.equal(result.completion.title, shift.ATTENDANCE_TITLE_AFTERNOON);

      const lateResult = adj.adjustAttendanceCheckIn({
        targetUserId: 9,
        localDate: '2026-12-09',
        hour: 16,
        minute: 5,
        second: 1,
        ownerUserId: 1,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(lateResult.completion.late, true);
      assert.equal(att.getCompletionForDate(9, '2026-12-09')!.late, true);
    });
  });
});
