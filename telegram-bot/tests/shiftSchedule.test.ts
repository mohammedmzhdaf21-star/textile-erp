import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withShiftAndAttendance(
  run: (mods: {
    shift: typeof import('../src/shiftSchedule.js');
    att: typeof import('../src/attendance.js');
  }) => void | Promise<void>
) {
  const shift = await import('../src/shiftSchedule.js');
  const att = await import('../src/attendance.js');
  const tmpShift = path.join(
    os.tmpdir(),
    `shift-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
  const tmpAtt = path.join(
    os.tmpdir(),
    `att-shift-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
  shift.setShiftScheduleStorePathForTests(tmpShift);
  att.setAttendanceStorePathForTests(tmpAtt);
  try {
    await run({ shift, att });
  } finally {
    shift.setShiftScheduleStorePathForTests(null);
    att.setAttendanceStorePathForTests(null);
    for (const p of [tmpShift, tmpAtt]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
}

describe('afternoon shift schedule', () => {
  it('persists days-per-week and weekdays; rejects count mismatch', async () => {
    await withShiftAndAttendance(async ({ shift }) => {
      assert.throws(
        () => shift.setShiftSchedule({ userId: 7, daysPerWeek: 3, weekdays: [1, 2] }),
        /3 ڕۆژ/
      );
      const entry = shift.setShiftSchedule({
        userId: 7,
        daysPerWeek: 2,
        weekdays: [1, 3],
      });
      assert.equal(entry.daysPerWeek, 2);
      assert.deepEqual(entry.weekdays, [1, 3]);
      assert.equal(shift.getShiftSchedule(7)?.daysPerWeek, 2);
      assert.equal(shift.clearShiftSchedule(7), true);
      assert.equal(shift.getShiftSchedule(7), null);
    });
  });

  it('routes reminder + late + title to 15:55/16:00 on configured weekdays only', async () => {
    await withShiftAndAttendance(async ({ shift, att }) => {
      // 2026-12-09 is Wednesday (weekday 3)
      shift.setShiftSchedule({ userId: 42, daysPerWeek: 1, weekdays: [3] });

      const wedAfternoonReminder = new Date('2026-12-09T12:55:00.000Z'); // 15:55 Baghdad
      const wedAfternoonDeadline = new Date('2026-12-09T13:00:00.000Z'); // 16:00
      const wedMorningReminder = new Date('2026-12-09T05:55:00.000Z'); // 08:55
      const thuAfternoon = new Date('2026-12-10T12:55:00.000Z'); // Thursday 15:55

      assert.equal(shift.isAfternoonShiftDay(42, wedAfternoonReminder, 'Asia/Baghdad'), true);
      assert.equal(shift.isAfternoonShiftDay(42, thuAfternoon, 'Asia/Baghdad'), false);

      assert.equal(
        att.todayAttendanceTitle(wedAfternoonReminder, 'Asia/Baghdad', 42),
        shift.ATTENDANCE_TITLE_AFTERNOON
      );
      assert.equal(
        att.todayAttendanceTitle(thuAfternoon, 'Asia/Baghdad', 42),
        att.ATTENDANCE_TITLE_WEEKDAY
      );

      assert.deepEqual(att.reminderSlotParts(wedAfternoonReminder, 'Asia/Baghdad', 42), {
        hour: 15,
        minute: 55,
      });
      assert.deepEqual(att.attendanceDeadlineParts(wedAfternoonReminder, 'Asia/Baghdad', 42), {
        hour: 16,
        minute: 0,
      });

      assert.equal(att.isReminderDueForEmployee(42, wedAfternoonReminder, 'Asia/Baghdad'), true);
      assert.equal(att.isReminderDueForEmployee(42, wedMorningReminder, 'Asia/Baghdad'), false);
      assert.equal(att.isReminderDueForEmployee(42, thuAfternoon, 'Asia/Baghdad'), false);

      // Other employees still get morning on Wednesday.
      assert.equal(att.isReminderDueForEmployee(99, wedMorningReminder, 'Asia/Baghdad'), true);
      assert.equal(att.isReminderDueForEmployee(99, wedAfternoonReminder, 'Asia/Baghdad'), false);

      const onTime = new Date('2026-12-09T12:59:00.000Z'); // 15:59
      const late = new Date('2026-12-09T13:01:00.000Z'); // 16:01
      assert.equal(att.isLateForAttendance(onTime, 'Asia/Baghdad', 42), false);
      assert.equal(att.isLateForAttendance(late, 'Asia/Baghdad', 42), true);
      // Same clock for a morning employee is late for morning deadline.
      assert.equal(att.isLateForAttendance(onTime, 'Asia/Baghdad', 99), true);

      assert.equal(att.isReminderDue(wedAfternoonReminder, 'Asia/Baghdad'), true);
      assert.equal(att.isReminderDue(wedMorningReminder, 'Asia/Baghdad'), true);
    });
  });

  it('records afternoon selfie with afternoon title and late after 16:00', async () => {
    await withShiftAndAttendance(async ({ shift, att }) => {
      shift.setShiftSchedule({ userId: 7, daysPerWeek: 1, weekdays: [3] });
      att.registerEmployee({ userId: 7, name: 'Afternoon Emp' });
      const lateAt = new Date('2026-12-09T13:05:00.000Z'); // 16:05 Baghdad Wed
      const recorded = att.recordAttendanceSelfie({
        userId: 7,
        name: 'Afternoon Emp',
        photoPath: '/tmp/a.jpg',
        clientUploadId: 'u_pm',
        at: lateAt,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(recorded.created, true);
      assert.equal(recorded.completion.late, true);
      assert.equal(recorded.completion.title, shift.ATTENDANCE_TITLE_AFTERNOON);
      assert.equal(recorded.completion.localTime, '16:05:00');
    });
  });

  it('skips morning reminder send for afternoon-shift employee (not_due)', async () => {
    await withShiftAndAttendance(async ({ shift, att }) => {
      const members = await import('../src/pointMembers.js');
      const sched = await import('../src/attendanceScheduler.js');
      const tmpMem = path.join(os.tmpdir(), `mem-shift-${process.pid}-${Date.now()}.json`);
      members.setPointMembersStorePathForTests(tmpMem);
      try {
        att.registerEmployee({ userId: 7, name: 'PM Emp' });
        members.ensurePointMembersGrandfathered(new Date('2026-12-09T05:00:00.000Z'));
        shift.setShiftSchedule({ userId: 7, daysPerWeek: 1, weekdays: [3] });

        const sent: string[] = [];
        const api = {
          sendMessage: async (_chatId: number | string, text: string) => {
            sent.push(text);
            return { message_id: 1 };
          },
        } as any;

        const morning = new Date('2026-12-09T05:55:00.000Z'); // Wed 08:55
        const skip = await sched.sendAttendanceReminderToUser(
          { api, botToken: 'x', resolvePublicCameraUrl: () => null },
          7,
          { force: false, markSent: true, now: morning }
        );
        assert.equal(skip.sent, false);
        assert.equal(skip.reason, 'not_due');
        assert.equal(sent.length, 0);

        const afternoon = new Date('2026-12-09T12:55:00.000Z'); // Wed 15:55
        const ok = await sched.sendAttendanceReminderToUser(
          { api, botToken: 'x', resolvePublicCameraUrl: () => null },
          7,
          { force: false, markSent: true, now: afternoon }
        );
        assert.equal(ok.sent, true);
        assert.match(sent[0]!, /بیرخستنەوەی ئامادەبوون/);
        assert.match(sent[0]!, /4:00/);

        // Thursday morning must also stay quiet (afternoon-only schedule).
        const thuMorning = new Date('2026-12-10T05:55:00.000Z');
        const thu = await sched.sendAttendanceReminderToUser(
          { api, botToken: 'x', resolvePublicCameraUrl: () => null },
          7,
          { force: false, markSent: true, now: thuMorning }
        );
        assert.equal(thu.sent, false);
        assert.equal(thu.reason, 'not_due');
        assert.equal(
          att.isReminderDueForEmployee(7, thuMorning, 'Asia/Baghdad'),
          false
        );
      } finally {
        members.setPointMembersStorePathForTests(null);
        if (fs.existsSync(tmpMem)) fs.unlinkSync(tmpMem);
      }
    });
  });
});
