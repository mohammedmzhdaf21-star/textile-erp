import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withStores(
  run: (mods: {
    att: typeof import('../src/attendance.js');
    shift: typeof import('../src/shiftSchedule.js');
    members: typeof import('../src/pointMembers.js');
    absent: typeof import('../src/attendanceAbsent.js');
    adj: typeof import('../src/attendanceAdjust.js');
    report: typeof import('../src/latenessReport.js');
  }) => void | Promise<void>
) {
  const att = await import('../src/attendance.js');
  const shift = await import('../src/shiftSchedule.js');
  const members = await import('../src/pointMembers.js');
  const absent = await import('../src/attendanceAbsent.js');
  const adj = await import('../src/attendanceAdjust.js');
  const report = await import('../src/latenessReport.js');
  const stamp = `${process.pid}-${Date.now()}`;
  const tmpAtt = path.join(os.tmpdir(), `att-abs-${stamp}.json`);
  const tmpShift = path.join(os.tmpdir(), `shift-abs-${stamp}.json`);
  const tmpMem = path.join(os.tmpdir(), `mem-abs-${stamp}.json`);
  const tmpAudit = path.join(os.tmpdir(), `audit-abs-${stamp}.json`);
  att.setAttendanceStorePathForTests(tmpAtt);
  shift.setShiftScheduleStorePathForTests(tmpShift);
  members.setPointMembersStorePathForTests(tmpMem);
  adj.setAttendanceAdjustAuditPathForTests(tmpAudit);
  const prevOwner = process.env.TELEGRAM_CONTROL_OWNER_ID;
  process.env.TELEGRAM_CONTROL_OWNER_ID = '1';
  try {
    await run({ att, shift, members, absent, adj, report });
  } finally {
    if (prevOwner == null) delete process.env.TELEGRAM_CONTROL_OWNER_ID;
    else process.env.TELEGRAM_CONTROL_OWNER_ID = prevOwner;
    att.setAttendanceStorePathForTests(null);
    shift.setShiftScheduleStorePathForTests(null);
    members.setPointMembersStorePathForTests(null);
    adj.setAttendanceAdjustAuditPathForTests(null);
    for (const p of [tmpAtt, tmpShift, tmpMem, tmpAudit]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
}

describe('23:30 attendance absent + day close', () => {
  it('marks expected morning employees absent after 23:30; idempotent catch-up', async () => {
    await withStores(async ({ att, members, absent }) => {
      att.registerEmployee({ userId: 1, name: 'Owner' });
      att.registerEmployee({ userId: 20, name: 'Present' });
      att.registerEmployee({ userId: 21, name: 'Missing' });
      members.ensurePointMembersGrandfathered(new Date('2026-12-09T05:00:00.000Z'));

      att.recordAttendanceSelfie({
        userId: 20,
        name: 'Present',
        photoPath: '/tmp/p.jpg',
        clientUploadId: 'p1',
        at: new Date('2026-12-09T05:50:00.000Z'),
        timeZone: 'Asia/Baghdad',
      });

      const tooEarly = absent.settleDailyAbsences({
        now: new Date('2026-12-09T20:00:00.000Z'), // 23:00 Baghdad — before 23:30
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(tooEarly.tooEarly, true);
      assert.equal(tooEarly.ran, false);

      const first = absent.settleDailyAbsences({
        now: new Date('2026-12-09T20:35:00.000Z'), // 23:35 Baghdad
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(first.ran, true);
      assert.equal(first.marked.length, 1);
      assert.equal(first.marked[0]!.userId, 21);
      assert.equal(first.marked[0]!.absent, true);
      assert.equal(first.marked[0]!.late, false);
      assert.equal(first.skippedPresent, 1);

      const again = absent.settleDailyAbsences({
        now: new Date('2026-12-09T20:45:00.000Z'), // still 23:45 Baghdad on same local day
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(again.alreadySettled, true);
      assert.equal(again.ran, false);
      assert.equal(att.getCompletionForDate(21, '2026-12-09')!.absent, true);
      assert.equal(att.getCompletionForDate(1, '2026-12-09'), null); // owner excluded
    });
  });

  it('afternoon-scheduled employees only expected on shift weekdays', async () => {
    await withStores(async ({ att, shift, members, absent }) => {
      att.registerEmployee({ userId: 30, name: 'PM Worker' });
      members.ensurePointMembersGrandfathered(new Date('2026-12-09T05:00:00.000Z'));
      // Wed only
      shift.setShiftSchedule({ userId: 30, daysPerWeek: 1, weekdays: [3] });

      assert.equal(
        absent.isEmployeeExpectedOnDate(30, '2026-12-09', 'Asia/Baghdad'),
        true
      );
      assert.equal(
        absent.isEmployeeExpectedOnDate(30, '2026-12-08', 'Asia/Baghdad'),
        false
      );

      const tue = absent.settleDailyAbsences({
        forceDate: '2026-12-08',
        force: true,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(tue.marked.length, 0);

      const wed = absent.settleDailyAbsences({
        forceDate: '2026-12-09',
        force: true,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(wed.marked.some((m) => m.userId === 30), true);
    });
  });

  it('closes selfie submissions after 23:30 and refuses Mini App path', async () => {
    await withStores(async ({ att }) => {
      att.registerEmployee({ userId: 40, name: 'Late Submit' });
      assert.equal(
        att.isAttendanceDayClosed(
          '2026-12-09',
          new Date('2026-12-09T20:35:00.000Z'),
          'Asia/Baghdad'
        ),
        true
      );
      assert.throws(
        () =>
          att.recordAttendanceSelfie({
            userId: 40,
            name: 'Late Submit',
            photoPath: '/tmp/x.jpg',
            clientUploadId: 'x1',
            at: new Date('2026-12-09T20:40:00.000Z'),
            timeZone: 'Asia/Baghdad',
          }),
        /داخراوە/
      );
    });
  });

  it('absent is not late minutes; owner adjust converts absent → attended', async () => {
    await withStores(async ({ att, members, absent, adj, report }) => {
      att.registerEmployee({ userId: 50, name: 'Was Absent' });
      members.ensurePointMembersGrandfathered(new Date('2026-12-09T05:00:00.000Z'));
      absent.settleDailyAbsences({
        forceDate: '2026-12-09',
        force: true,
        timeZone: 'Asia/Baghdad',
      });
      const absRec = att.getCompletionForDate(50, '2026-12-09')!;
      assert.equal(absRec.absent, true);
      assert.equal(report.minutesLateForCompletion(absRec, 'Asia/Baghdad'), 0);

      const result = adj.adjustAttendanceCheckIn({
        targetUserId: 50,
        localDate: '2026-12-09',
        hour: 8,
        minute: 55,
        second: 0,
        ownerUserId: 1,
        branchId: 'b1',
        branchName: 'C',
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(result.created, true);
      assert.equal(result.completion.absent, false);
      assert.equal(result.completion.late, false);
      assert.equal(result.completion.localTime, '08:55:00');
      assert.equal(result.completion.workBranchName, 'C');
      assert.match(result.completion.adjustedNote || '', /غایب/);

      const week = report.weekRangeContaining('2026-12-09', 'Asia/Baghdad');
      // Seed another absent-only employee for chart split (must be on/after tracking start)
      att.registerEmployee({ userId: 51, name: 'Still Absent' });
      members.ensurePointMembersGrandfathered(new Date('2026-12-09T05:00:00.000Z'));
      att.upsertAttendanceCompletion(
        absent.buildAbsentCompletion({
          userId: 51,
          localDate: '2026-12-09',
          timeZone: 'Asia/Baghdad',
        })
      );
      const built = report.buildWeeklyLatenessReport({
        week,
        timeZone: 'Asia/Baghdad',
        excludeUserIds: [1],
      });
      const converted = built.rows.find((r) => r.userId === 50)!;
      assert.equal(converted.attendanceDays, 1);
      assert.equal(converted.absentDays, 0);
      assert.equal(converted.lateDays, 0);
      const still = built.rows.find((r) => r.userId === 51)!;
      assert.equal(still.attendanceDays, 0);
      assert.equal(still.absentDays, 1);
      assert.equal(still.avgMinutesLate, 0);
      const text = report.formatWeeklyLatenessText(built);
      assert.match(text, /Still Absent/);
      assert.match(text, /غایب: 1 ڕۆژ/);
      assert.match(text, /کۆی غایب/);
    });
  });

  it('after midnight catch-up settles yesterday (Ayoub-style missed day)', async () => {
    await withStores(async ({ att, shift, members, absent, report }) => {
      // Ayoub: approved, afternoon Wed only, no selfie Wed → must appear after Thu catch-up
      att.registerEmployee({ userId: 6636377890, name: 'Ayoub Mahmood' });
      att.registerEmployee({ userId: 31986356, name: 'Ali Mzhda' });
      members.ensurePointMembersGrandfathered(new Date('2026-12-09T05:00:00.000Z'));
      shift.setShiftSchedule({ userId: 6636377890, daysPerWeek: 1, weekdays: [3] });

      // Thursday 00:40 Baghdad (= Wed already closed)
      const thuMorning = new Date('2026-12-09T21:40:00.000Z');
      const results = absent.settleRecentAbsenceDays({
        now: thuMorning,
        timeZone: 'Asia/Baghdad',
        lookbackDays: 2,
      });
      const wed = results.find((r) => r.localDate === '2026-12-09');
      assert.ok(wed);
      assert.equal(wed!.ran, true);
      assert.ok(wed!.marked.some((m) => m.userId === 6636377890));
      assert.ok(wed!.marked.some((m) => m.userId === 31986356));
      assert.equal(att.getCompletionForDate(6636377890, '2026-12-09')!.absent, true);

      const week = report.weekRangeContaining('2026-12-09', 'Asia/Baghdad');
      const built = report.buildWeeklyLatenessReport({
        week,
        timeZone: 'Asia/Baghdad',
        excludeUserIds: [1],
      });
      const ayoub = built.rows.find((r) => r.userId === 6636377890);
      assert.ok(ayoub, 'absent-only Ayoub must appear in weekly table');
      assert.equal(ayoub!.name, 'Ayoub Mahmood');
      assert.equal(ayoub!.attendanceDays, 0);
      assert.equal(ayoub!.absentDays, 1);
      assert.equal(ayoub!.lateDays, 0);
      assert.match(report.formatWeeklyLatenessText(built), /Ayoub Mahmood/);
      assert.match(report.formatLatenessCaption(built), /غایب 1/);
    });
  });

  it('never settles or charts absences before ABSENT_TRACKING_START', async () => {
    await withStores(async ({ att, members, absent, report }) => {
      att.registerEmployee({ userId: 70, name: 'Too Early' });
      members.ensurePointMembersGrandfathered(new Date('2026-12-08T05:00:00.000Z'));

      const before = absent.settleDailyAbsences({
        forceDate: '2026-12-08',
        force: true,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(before.ran, false);
      assert.equal(before.marked.length, 0);
      assert.equal(att.getCompletionForDate(70, '2026-12-08'), null);

      // Even if a stale absent row exists, chart must ignore it.
      att.upsertAttendanceCompletion(
        absent.buildAbsentCompletion({
          userId: 70,
          localDate: '2026-12-08',
          timeZone: 'Asia/Baghdad',
        })
      );
      att.upsertAttendanceCompletion(
        absent.buildAbsentCompletion({
          userId: 70,
          localDate: '2026-12-09',
          timeZone: 'Asia/Baghdad',
        })
      );

      const catchUp = absent.settleRecentAbsenceDays({
        now: new Date('2026-12-09T21:40:00.000Z'),
        timeZone: 'Asia/Baghdad',
        lookbackDays: 7,
      });
      assert.ok(catchUp.every((r) => r.localDate >= absent.ABSENT_TRACKING_START));
      assert.equal(
        catchUp.some((r) => r.localDate === '2026-12-08'),
        false
      );

      const week = report.weekRangeContaining('2026-12-09', 'Asia/Baghdad');
      const built = report.buildWeeklyLatenessReport({
        week,
        timeZone: 'Asia/Baghdad',
        excludeUserIds: [1],
      });
      const row = built.rows.find((r) => r.userId === 70)!;
      assert.equal(row.absentDays, 1);

      const dry = absent.purgeAbsentRecordsBefore({ dryRun: true });
      assert.equal(dry.removed.length, 1);
      assert.equal(dry.removed[0]!.localDate, '2026-12-08');
      assert.ok(att.getCompletionForDate(70, '2026-12-08')?.absent);

      const purged = absent.purgeAbsentRecordsBefore({ dryRun: false });
      assert.equal(purged.removed.length, 1);
      assert.equal(att.getCompletionForDate(70, '2026-12-08'), null);
      assert.equal(att.getCompletionForDate(70, '2026-12-09')!.absent, true);
    });
  });
});
