import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

describe('attendance reminder force + markSent', () => {
  it('force-sends without marking when markSent=false', async () => {
    const att = await import('../src/attendance.js');
    const members = await import('../src/pointMembers.js');
    const sched = await import('../src/attendanceScheduler.js');

    const tmpAtt = path.join(
      os.tmpdir(),
      `att-rem-${process.pid}-${Date.now()}.json`
    );
    const tmpMem = path.join(
      os.tmpdir(),
      `mem-rem-${process.pid}-${Date.now()}.json`
    );
    att.setAttendanceStorePathForTests(tmpAtt);
    members.setPointMembersStorePathForTests(tmpMem);
    try {
      att.registerEmployee({ userId: 7, name: 'Test Emp' });
      members.ensurePointMembersGrandfathered(new Date('2026-12-08T05:00:00.000Z'));
      assert.equal(members.isApprovedPointMember(7), true);

      const sent: Array<{ chatId: number | string; text: string }> = [];
      const api = {
        sendMessage: async (chatId: number | string, text: string) => {
          sent.push({ chatId, text });
          return { message_id: 1 };
        },
      } as any;

      const now = new Date('2026-12-08T12:00:00.000Z'); // not reminder minute
      const result = await sched.sendAttendanceReminderToUser(
        {
          api,
          botToken: 'x',
          resolvePublicCameraUrl: () => null,
        },
        7,
        { force: true, markSent: false, now }
      );
      assert.equal(result.sent, true);
      // Reminder + follow-up home keyboard (replaces sticky task reply keyboards).
      assert.equal(sent.length, 2);
      assert.match(sent[0]!.text, /بیرخستنەوەی ئامادەبوون/);
      assert.match(sent[1]!.text, /مێنووی سەرەکی/);
      assert.equal(att.wasReminderSentToday(7, now), false);

      const marked = await sched.sendAttendanceReminderToUser(
        {
          api,
          botToken: 'x',
          resolvePublicCameraUrl: () => null,
        },
        7,
        { force: true, markSent: true, now }
      );
      assert.equal(marked.sent, true);
      assert.equal(att.wasReminderSentToday(7, now), true);
    } finally {
      att.setAttendanceStorePathForTests(null);
      members.setPointMembersStorePathForTests(null);
      for (const p of [tmpAtt, tmpMem]) {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
  });
});
