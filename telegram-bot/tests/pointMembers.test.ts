import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withStores(
  run: (mods: {
    members: typeof import('../src/pointMembers.js');
    attendance: typeof import('../src/attendance.js');
  }) => void | Promise<void>
) {
  const members = await import('../src/pointMembers.js');
  const attendance = await import('../src/attendance.js');
  const tmpMembers = path.join(
    os.tmpdir(),
    `point-members-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
  const tmpAtt = path.join(
    os.tmpdir(),
    `attendance-pm-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
  members.setPointMembersStorePathForTests(tmpMembers);
  attendance.setAttendanceStorePathForTests(tmpAtt);
  try {
    await run({ members, attendance });
  } finally {
    members.setPointMembersStorePathForTests(null);
    attendance.setAttendanceStorePathForTests(null);
    for (const p of [tmpMembers, tmpAtt]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
}

describe('point members approval', () => {
  it('grandfathers existing attendance employees as approved', async () => {
    await withStores(async ({ members, attendance }) => {
      attendance.registerEmployee({ userId: 8122970338, name: 'Mohammed Mzhda' });
      attendance.registerEmployee({ userId: 42, name: 'Ali' });
      const result = members.ensurePointMembersGrandfathered(
        new Date('2026-12-08T12:00:00.000Z')
      );
      assert.equal(result.added >= 2, true);
      assert.equal(members.isApprovedPointMember(8122970338), true);
      assert.equal(members.isApprovedPointMember(42), true);
      // Second call is idempotent.
      const again = members.ensurePointMembersGrandfathered();
      assert.equal(again.added, 0);
    });
  });

  it('queues pending access and accepts/rejects with cooldown', async () => {
    await withStores(async ({ members }) => {
      members.ensurePointMembersGrandfathered(new Date('2026-12-08T12:00:00.000Z'));
      const now = new Date('2026-12-08T12:05:00.000Z');
      const req = members.upsertPendingAccessRequest({
        userId: 99,
        username: 'newhire',
        firstName: 'New',
        lastName: 'Hire',
        now,
      });
      assert.equal(req.created, true);
      assert.equal(req.member.status, 'pending');
      assert.equal(req.member.firstName, 'New');
      assert.equal(req.member.lastName, 'Hire');
      assert.equal(req.member.name, 'New Hire');
      assert.equal(req.shouldNotifyOwner, true);
      assert.equal(members.isApprovedPointMember(99), false);

      const dots = members.upsertPendingAccessRequest({
        userId: 55,
        firstName: '.',
        lastName: '.',
        now,
      });
      assert.equal(dots.member.name, 'بێ ناو · 55');
      assert.match(members.pointMemberDisplayLabel(dots.member), /بێ ناو/);

      const accepted = members.acceptPointMember(99, 1, now);
      assert.equal(accepted?.status, 'approved');
      assert.equal(members.isApprovedPointMember(99), true);

      members.removePointMember(99, 1, now);
      assert.equal(members.isApprovedPointMember(99), false);
      assert.equal(members.canReRequestAccess(99, now), true);

      const rejected = members.rejectPointMember(99, 1, now);
      assert.equal(rejected?.status, 'rejected');
      assert.equal(members.canReRequestAccess(99, now), false);
      const afterCooldown = new Date(now.getTime() + members.REJECT_COOLDOWN_MS + 1000);
      assert.equal(members.canReRequestAccess(99, afterCooldown), true);

      const reapproved = members.reapprovePointMember(99, 1, afterCooldown);
      assert.equal(reapproved?.status, 'approved');
      assert.equal(members.isApprovedPointMember(99), true);
    });
  });

  it('parses owner-assigned names and applies them over Telegram placeholders', async () => {
    await withStores(async ({ members, attendance }) => {
      members.ensurePointMembersGrandfathered(new Date('2026-12-08T12:00:00.000Z'));
      const pending = members.upsertPendingAccessRequest({
        userId: 31986356,
        firstName: '.',
        lastName: '.',
        now: new Date('2026-12-08T12:10:00.000Z'),
      });
      assert.equal(pending.member.name, 'بێ ناو · 31986356');

      assert.equal(members.parseOwnerAssignedName('').ok, false);
      assert.equal(members.parseOwnerAssignedName('   ').ok, false);
      assert.equal(members.parseOwnerAssignedName('.').ok, false);
      assert.equal(members.parseOwnerAssignedName('a'.repeat(65)).ok, false);
      const ok = members.parseOwnerAssignedName('  سۆران  عەلی  ');
      assert.equal(ok.ok, true);
      if (ok.ok) assert.equal(ok.name, 'سۆران عەلی');

      const named = members.applyOwnerAssignedDisplayName(31986356, 'سۆران عەلی');
      assert.equal(named?.name, 'سۆران عەلی');
      assert.equal(members.getPointMember(31986356)?.name, 'سۆران عەلی');

      members.acceptPointMember(31986356, 1);
      assert.equal(members.isApprovedPointMember(31986356), true);
      assert.equal(members.getPointMember(31986356)?.name, 'سۆران عەلی');
      assert.equal(attendance.getEmployee(31986356)?.name, 'سۆران عەلی');
    });
  });
});
