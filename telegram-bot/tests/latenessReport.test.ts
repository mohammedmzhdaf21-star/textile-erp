import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withStores(
  run: (mods: {
    att: typeof import('../src/attendance.js');
    shift: typeof import('../src/shiftSchedule.js');
    report: typeof import('../src/latenessReport.js');
  }) => void | Promise<void>
) {
  const att = await import('../src/attendance.js');
  const shift = await import('../src/shiftSchedule.js');
  const report = await import('../src/latenessReport.js');
  const tmpAtt = path.join(os.tmpdir(), `att-late-${process.pid}-${Date.now()}.json`);
  const tmpShift = path.join(os.tmpdir(), `shift-late-${process.pid}-${Date.now()}.json`);
  att.setAttendanceStorePathForTests(tmpAtt);
  shift.setShiftScheduleStorePathForTests(tmpShift);
  try {
    await run({ att, shift, report });
  } finally {
    att.setAttendanceStorePathForTests(null);
    shift.setShiftScheduleStorePathForTests(null);
    for (const p of [tmpAtt, tmpShift]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
}

describe('weekly lateness report', () => {
  it('uses Saturday–Friday week bounds', async () => {
    await withStores(async ({ report }) => {
      const week = report.weekRangeContaining('2026-12-09', 'Asia/Baghdad');
      assert.equal(week.startDate, '2026-12-05');
      assert.equal(week.endDate, '2026-12-11');
      assert.equal(week.dates[0], '2026-12-05');
      assert.equal(week.dates[6], '2026-12-11');
      const prev = report.shiftWeek(week, -1);
      assert.equal(prev.startDate, '2026-11-28');
      assert.equal(prev.endDate, '2026-12-04');
    });
  });

  it('computes minutes late vs morning, Friday, and afternoon deadlines', async () => {
    await withStores(async ({ att, shift, report }) => {
      const wed = {
        userId: 1,
        name: 'A',
        username: null,
        title: att.ATTENDANCE_TITLE_WEEKDAY,
        at: '2026-12-09T06:11:20.000Z',
        localDate: '2026-12-09',
        localTime: '09:11:20',
        late: true,
        photoPath: null,
        clientUploadId: null,
      };
      assert.equal(report.minutesLateForCompletion(wed as any, 'Asia/Baghdad'), 11);

      const fri = {
        ...wed,
        at: '2026-12-11T06:32:00.000Z',
        localDate: '2026-12-11',
        localTime: '09:32:00',
        title: att.ATTENDANCE_TITLE_FRIDAY,
      };
      assert.equal(report.minutesLateForCompletion(fri as any, 'Asia/Baghdad'), 2);

      shift.setShiftSchedule({ userId: 2, daysPerWeek: 1, weekdays: [3] });
      const pm = {
        userId: 2,
        name: 'B',
        username: null,
        title: shift.ATTENDANCE_TITLE_AFTERNOON,
        at: '2026-12-09T13:20:00.000Z',
        localDate: '2026-12-09',
        localTime: '16:20:00',
        late: true,
        photoPath: null,
        clientUploadId: null,
      };
      assert.equal(report.minutesLateForCompletion(pm as any, 'Asia/Baghdad'), 20);
    });
  });

  it('ranks by avg lateness and excludes owner test entry', async () => {
    await withStores(async ({ att, report }) => {
      att.registerEmployee({ userId: 10, name: 'Most Late' });
      att.registerEmployee({ userId: 11, name: 'On Time' });
      att.registerEmployee({ userId: 8122970338, name: 'Owner Test' });

      att.recordAttendanceSelfie({
        userId: 10,
        name: 'Most Late',
        photoPath: '/tmp/a.jpg',
        clientUploadId: 'a1',
        at: new Date('2026-12-09T06:20:00.000Z'), // Wed 09:20 → 20m
        timeZone: 'Asia/Baghdad',
      });
      att.recordAttendanceSelfie({
        userId: 10,
        name: 'Most Late',
        photoPath: '/tmp/a2.jpg',
        clientUploadId: 'a2',
        at: new Date('2026-12-08T06:10:00.000Z'), // Mon 09:10 → 10m
        timeZone: 'Asia/Baghdad',
      });
      att.recordAttendanceSelfie({
        userId: 11,
        name: 'On Time',
        photoPath: '/tmp/b.jpg',
        clientUploadId: 'b1',
        at: new Date('2026-12-08T05:50:00.000Z'), // 08:50 on time
        timeZone: 'Asia/Baghdad',
      });
      att.recordAttendanceSelfie({
        userId: 8122970338,
        name: 'Owner Test',
        photoPath: '/tmp/o.jpg',
        clientUploadId: 'o1',
        at: new Date('2026-12-09T07:00:00.000Z'),
        timeZone: 'Asia/Baghdad',
      });

      const week = report.weekRangeContaining('2026-12-09', 'Asia/Baghdad');
      const built = report.buildWeeklyLatenessReport({
        week,
        timeZone: 'Asia/Baghdad',
        excludeUserIds: [8122970338],
      });
      assert.equal(built.excluded.length, 1);
      assert.equal(built.excluded[0]!.userId, 8122970338);
      assert.equal(built.rows[0]!.userId, 10);
      assert.equal(built.rows[0]!.lateDays, 2);
      assert.equal(built.rows[0]!.attendanceDays, 2);
      assert.equal(built.rows[0]!.avgMinutesLate, 15);
      assert.equal(built.rows[0]!.maxMinutesLate, 20);
      assert.equal(built.rows[0]!.minMinutesLate, 10);
      const onTime = built.rows.find((r) => r.userId === 11)!;
      assert.equal(onTime.lateDays, 0);
      assert.equal(onTime.avgMinutesLate, 0);
      assert.ok(built.rows.every((r) => r.userId !== 8122970338));

      const text = report.formatWeeklyLatenessText(built);
      assert.match(text, /Most Late/);
      assert.match(text, /لابراو/);
      assert.match(text, /Owner Test/);
    });
  });
});
