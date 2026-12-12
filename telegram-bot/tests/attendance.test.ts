import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withAttendanceStore(run: (mod: typeof import('../src/attendance.js')) => void | Promise<void>) {
  const mod = await import('../src/attendance.js');
  const tmpPath = path.join(
    os.tmpdir(),
    `attendance-test-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
  mod.setAttendanceStorePathForTests(tmpPath);
  try {
    await run(mod);
  } finally {
    mod.setAttendanceStorePathForTests(null);
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  }
}

describe('attendance daily titles + reminders', () => {
  it('swaps Friday 9:30 vs weekday 9:00', async () => {
    await withAttendanceStore(async (att) => {
      // 2026-12-04 is Friday UTC; use noon Baghdad = 09:00 UTC
      const friday = new Date('2026-12-04T06:00:00.000Z'); // 09:00 Asia/Baghdad
      const thursday = new Date('2026-12-03T06:00:00.000Z');
      assert.equal(att.isFriday(friday, 'Asia/Baghdad'), true);
      assert.equal(att.todayAttendanceTitle(friday, 'Asia/Baghdad'), att.ATTENDANCE_TITLE_FRIDAY);
      assert.equal(att.todayAttendanceTitle(thursday, 'Asia/Baghdad'), att.ATTENDANCE_TITLE_WEEKDAY);
      assert.equal(att.isAttendanceTitleVisibleToday(att.ATTENDANCE_TITLE_FRIDAY, friday), true);
      assert.equal(att.isAttendanceTitleVisibleToday(att.ATTENDANCE_TITLE_WEEKDAY, friday), false);
      assert.equal(att.isAttendanceTitleVisibleToday(att.ATTENDANCE_TITLE_WEEKDAY, thursday), true);
      assert.equal(att.isAttendanceTitleVisibleToday(att.ATTENDANCE_TITLE_FRIDAY, thursday), false);
    });
  });

  it('marks late after deadline and keeps reminder idempotent', async () => {
    await withAttendanceStore(async (att) => {
      const lateThu = new Date('2026-12-03T06:05:00.000Z'); // 09:05 Baghdad
      assert.equal(att.isLateForAttendance(lateThu, 'Asia/Baghdad'), true);
      const onTime = new Date('2026-12-03T05:59:00.000Z'); // 08:59
      assert.equal(att.isLateForAttendance(onTime, 'Asia/Baghdad'), false);

      const friLate = new Date('2026-12-04T06:31:00.000Z'); // 09:31 Fri
      assert.equal(att.isLateForAttendance(friLate, 'Asia/Baghdad'), true);

      const reminderAt = new Date('2026-12-03T05:55:30.000Z'); // 08:55
      assert.equal(att.isReminderMinute(reminderAt, 'Asia/Baghdad'), true);
      assert.equal(att.wasReminderSentToday(42, reminderAt), false);
      att.markReminderSent(42, reminderAt);
      assert.equal(att.wasReminderSentToday(42, reminderAt), true);

      // Catch-up window: after slot through deadline (not after).
      const catchUp = new Date('2026-12-03T05:58:00.000Z'); // 08:58 Baghdad
      assert.equal(att.isReminderDue(catchUp, 'Asia/Baghdad'), true);
      assert.equal(att.isReminderMinute(catchUp, 'Asia/Baghdad'), false);
      const afterDeadline = new Date('2026-12-03T06:01:00.000Z'); // 09:01
      assert.equal(att.isReminderDue(afterDeadline, 'Asia/Baghdad'), false);
      const beforeSlot = new Date('2026-12-03T05:54:00.000Z'); // 08:54
      assert.equal(att.isReminderDue(beforeSlot, 'Asia/Baghdad'), false);
    });
  });

  it('records one selfie per day with clientUploadId idempotency', async () => {
    await withAttendanceStore(async (att) => {
      att.registerEmployee({ userId: 7, name: 'Ali' });
      const at = new Date('2026-12-03T05:50:00.000Z');
      const first = att.recordAttendanceSelfie({
        userId: 7,
        name: 'Ali',
        photoPath: '/tmp/a.jpg',
        clientUploadId: 'u_1',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(first.created, true);
      assert.equal(first.completion.late, false);

      const retry = att.recordAttendanceSelfie({
        userId: 7,
        name: 'Ali',
        photoPath: '/tmp/a2.jpg',
        clientUploadId: 'u_1',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(retry.replaced, true);
      assert.equal(retry.created, false);

      const secondShot = att.recordAttendanceSelfie({
        userId: 7,
        name: 'Ali',
        photoPath: '/tmp/b.jpg',
        clientUploadId: 'u_2',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(secondShot.created, false);
      assert.equal(secondShot.replaced, false);
      assert.equal(att.hasCompletedAttendanceToday(7, at), true);
    });
  });

  it('rejects selfie from non-registered user with a distinct message', async () => {
    await withAttendanceStore(async (att) => {
      assert.equal(att.isRegisteredEmployee(99), false);
      assert.throws(
        () =>
          att.recordAttendanceSelfie({
            userId: 99,
            name: 'Stranger',
            photoPath: '/tmp/x.jpg',
            clientUploadId: 'u_x',
            at: new Date('2026-12-03T05:50:00.000Z'),
            timeZone: 'Asia/Baghdad',
          }),
        /تۆمارکراو/
      );
    });
  });

  it('queues posts when no attendance chat is configured', async () => {
    await withAttendanceStore(async (att) => {
      delete process.env.ATTENDANCE_CHAT_ID;
      delete process.env.TELEGRAM_ATTENDANCE_CHAT_ID;
      att.registerEmployee({ userId: 9, name: 'Sara' });
      // Isolate from live attendance-group.json by not using linked file in resolve —
      // resolveAttendanceChatId reads data/attendance-group.json from package data dir.
      // For unit test, enqueue path is enough:
      const completion = att.recordAttendanceSelfie({
        userId: 9,
        name: 'Sara',
        photoPath: null,
        clientUploadId: 'u_q',
        at: new Date('2026-12-03T05:40:00.000Z'),
        timeZone: 'Asia/Baghdad',
      }).completion;
      const post = att.enqueueAttendancePost(completion);
      assert.ok(post.id);
      assert.equal(att.listPendingAttendancePosts().length, 1);
      att.removePendingAttendancePost(post.id);
      assert.equal(att.listPendingAttendancePosts().length, 0);
    });
  });

  it('clears today attendance so selfie can be renewed', async () => {
    await withAttendanceStore(async (att) => {
      att.registerEmployee({ userId: 8122970338, name: 'Mohammed Mzhda' });
      const at = new Date('2026-12-08T05:50:00.000Z');
      att.recordAttendanceSelfie({
        userId: 8122970338,
        name: 'Mohammed Mzhda',
        photoPath: '/tmp/m.jpg',
        clientUploadId: 'u_m1',
        at,
        timeZone: 'Asia/Baghdad',
      });
      att.setAttendanceWorkBranch({
        userId: 8122970338,
        branchId: 'b-c',
        branchName: 'C',
        expectedLocalDate: '2026-12-08',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(att.hasCompletedAttendanceToday(8122970338, at, 'Asia/Baghdad'), true);
      assert.ok(att.getTodayWorkBranch(8122970338, at, 'Asia/Baghdad'));

      const cleared = att.clearTodayAttendanceForUser(8122970338, at, 'Asia/Baghdad');
      assert.equal(cleared.localDate, '2026-12-08');
      assert.equal(cleared.clearedCompletion, true);
      assert.equal(att.hasCompletedAttendanceToday(8122970338, at, 'Asia/Baghdad'), false);
      assert.equal(att.getTodayWorkBranch(8122970338, at, 'Asia/Baghdad'), null);

      // Can record again the same day.
      const again = att.recordAttendanceSelfie({
        userId: 8122970338,
        name: 'Mohammed Mzhda',
        photoPath: '/tmp/m2.jpg',
        clientUploadId: 'u_m2',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(again.created, true);
    });
  });

  it('saves today work-branch after selfie, allows change, rejects stale day', async () => {
    await withAttendanceStore(async (att) => {
      att.registerEmployee({ userId: 11, name: 'Rebin' });
      const at = new Date('2026-12-03T05:50:00.000Z'); // Thu 08:50 Baghdad
      att.recordAttendanceSelfie({
        userId: 11,
        name: 'Rebin',
        photoPath: '/tmp/r.jpg',
        clientUploadId: 'u_r1',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(att.getTodayWorkBranch(11, at), null);

      const first = att.setAttendanceWorkBranch({
        userId: 11,
        branchId: 'b-c',
        branchName: 'C',
        expectedLocalDate: '2026-12-03',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(first.changed, true);
      assert.equal(first.stale, false);
      assert.equal(first.missingSelfie, false);
      assert.equal(first.completion.workBranchId, 'b-c');
      assert.equal(att.getTodayWorkBranch(11, at)?.branchName, 'C');
      assert.match(att.formatAttendanceCaption(first.completion), /لق: C/);

      const same = att.setAttendanceWorkBranch({
        userId: 11,
        branchId: 'b-c',
        branchName: 'C',
        expectedLocalDate: '2026-12-03',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(same.changed, false);

      const changed = att.setAttendanceWorkBranch({
        userId: 11,
        branchId: 'b-e',
        branchName: 'E',
        expectedLocalDate: '2026-12-03',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(changed.changed, true);
      assert.equal(att.getTodayWorkBranch(11, at)?.branchId, 'b-e');

      const stale = att.setAttendanceWorkBranch({
        userId: 11,
        branchId: 'b-f',
        branchName: 'F',
        expectedLocalDate: '2026-12-02',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(stale.stale, true);
      assert.equal(att.getTodayWorkBranch(11, at)?.branchId, 'b-e');

      const noSelfie = att.setAttendanceWorkBranch({
        userId: 99,
        branchId: 'b-c',
        branchName: 'C',
        expectedLocalDate: '2026-12-03',
        at,
        timeZone: 'Asia/Baghdad',
      });
      assert.equal(noSelfie.missingSelfie, true);
    });
  });
});

describe('erakekan attendance visibility in open list', () => {
  it('hides Friday title on weekdays and vice versa', async () => {
    const erakekan = await import('../src/erakekan.js');
    const tmpPath = path.join(
      os.tmpdir(),
      `erakekan-att-${process.pid}-${Date.now()}.json`
    );
    erakekan.setErakekanStorePathForTests(tmpPath);
    try {
      erakekan.addBranch('E');
      const a = erakekan.addWork('E', 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت', '', 'mandatory');
      const b = erakekan.addWork('E', 'کاتژمێر 9:30 ی بەیانی لە دەوام بیت', '', 'mandatory');
      erakekan.assignWorksToPoint('E', [a.work.id, b.work.id]);
      process.env.ATTENDANCE_TZ = 'Asia/Baghdad';
      // listOpenWorks uses Date.now — just assert helpers
      assert.equal(erakekan.isAttendanceWorkTitle(a.work.title), true);
      assert.equal(erakekan.isAttendanceWorkVisibleToday(a.work.title, new Date('2026-12-03T06:00:00Z')), true);
      assert.equal(erakekan.isAttendanceWorkVisibleToday(b.work.title, new Date('2026-12-03T06:00:00Z')), false);
      assert.equal(erakekan.isAttendanceWorkVisibleToday(b.work.title, new Date('2026-12-04T06:00:00Z')), true);
    } finally {
      erakekan.setErakekanStorePathForTests(null);
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
  });

  it('rejects takeWork for attendance titles and resets mid-cycle leftovers', async () => {
    const erakekan = await import('../src/erakekan.js');
    const tmpPath = path.join(
      os.tmpdir(),
      `erakekan-att-take-${process.pid}-${Date.now()}.json`
    );
    erakekan.setErakekanStorePathForTests(tmpPath);
    try {
      erakekan.addBranch('F');
      const added = erakekan.addWork('F', 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت', '', 'mandatory');
      erakekan.assignWorksToPoint('F', [added.work.id]);
      assert.throws(
        () =>
          erakekan.takeWork('F', added.work.id, {
            userId: 1,
            username: null,
            name: 't',
          }),
        /ئامادەبوون/
      );
      // Simulate stuck take cycle written raw then reset
      const store = JSON.parse(fs.readFileSync(tmpPath, 'utf8'));
      store.branches[0].works[0].status = 'taken';
      store.branches[0].works[0].takenBy = { userId: 1, username: null, name: 't' };
      store.branches[0].works[0].beforePhotos = [{ fileId: 'x', localPath: '/tmp/x.jpg', uploadedAt: new Date().toISOString() }];
      fs.writeFileSync(tmpPath, JSON.stringify(store));
      const n = erakekan.resetAttendanceWorksToOpen();
      assert.equal(n, 1);
      const open = erakekan.findWork('F', added.work.id)!;
      assert.equal(open.work.status, 'open');
      assert.equal(open.work.beforePhotos.length, 0);
      assert.equal(erakekan.listUserActiveWorks(1).length, 0);
    } finally {
      erakekan.setErakekanStorePathForTests(null);
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
  });
});
