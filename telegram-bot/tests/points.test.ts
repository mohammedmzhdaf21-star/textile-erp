import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withCleanStores(
  run: (mods: {
    erakekan: typeof import('../src/erakekan.js');
    points: typeof import('../src/points.js');
    attendance: typeof import('../src/attendance.js');
    features: typeof import('../src/features.js');
  }) => void | Promise<void>
) {
  const erakekan = await import('../src/erakekan.js');
  const points = await import('../src/points.js');
  const attendance = await import('../src/attendance.js');
  const features = await import('../src/features.js');
  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const erakekanPath = path.join(os.tmpdir(), `points-erakekan-${stamp}.json`);
  const pointsPath = path.join(os.tmpdir(), `points-store-${stamp}.json`);
  const attendancePath = path.join(os.tmpdir(), `points-attendance-${stamp}.json`);
  const featuresPath = path.join(os.tmpdir(), `points-features-${stamp}.json`);
  erakekan.setErakekanStorePathForTests(erakekanPath);
  points.setPointsStorePathForTests(pointsPath);
  attendance.setAttendanceStorePathForTests(attendancePath);
  features.setFeaturesStorePathForTests(featuresPath);
  // Settlement tests need the global tasks flag ON (default production is OFF).
  features.ensureTasksFeature();
  features.setTasksEnabled(true);
  try {
    await run({ erakekan, points, attendance, features });
  } finally {
    erakekan.setErakekanStorePathForTests(null);
    points.setPointsStorePathForTests(null);
    attendance.setAttendanceStorePathForTests(null);
    features.setFeaturesStorePathForTests(null);
    for (const p of [erakekanPath, pointsPath, attendancePath, featuresPath]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
}

describe('points account', () => {
  it('sets/clears per-task rules and awards optional completion once', async () => {
    await withCleanStores(async ({ erakekan, points }) => {
      erakekan.addBranch('A');
      const added = erakekan.addWork('A', 'ئەرکی خاڵ', '', 'optional');
      points.setTaskPointsRule(added.branch.id, added.work.id, 16, 1);
      assert.equal(points.getTaskPointsRule(added.branch.id, added.work.id)?.points, 16);

      erakekan.assignWorksToPoint('A', [added.work.id]);
      erakekan.takeWork('A', added.work.id, {
        userId: 7,
        username: 'w',
        name: 'Worker',
      });
      // skip photo path — mutate to completed via confirm path helpers
      for (let i = 0; i < 3; i += 1) {
        erakekan.setBeforePhoto('A', added.work.id, 7, {
          fileId: `b${i}`,
          localPath: `/tmp/b${i}.jpg`,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `b-${i}`,
        });
      }
      erakekan.setWorkDuration('A', added.work.id, 600);
      erakekan.activateWork('A', added.work.id, 7);
      erakekan.checkWorkDone('A', added.work.id, 7);
      for (let i = 0; i < 3; i += 1) {
        erakekan.setAfterPhoto('A', added.work.id, 7, {
          fileId: `a${i}`,
          localPath: `/tmp/a${i}.jpg`,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `a-${i}`,
        });
      }
      const done = erakekan.confirmAfterPhotos('A', added.work.id, 7);
      const first = points.awardOptionalCompletion({
        branchId: done.branch.id,
        workId: done.work.id,
        userId: 7,
        work: done.work,
      });
      assert.ok(first);
      assert.equal(first!.delta, 16);
      assert.equal(points.getEmployeeBalance(7), 16);

      const second = points.awardOptionalCompletion({
        branchId: done.branch.id,
        workId: done.work.id,
        userId: 7,
        work: done.work,
      });
      assert.equal(second, null);
      assert.equal(points.getEmployeeBalance(7), 16);

      points.clearTaskPointsRule(added.branch.id, added.work.id);
      assert.equal(points.getTaskPointsRule(added.branch.id, added.work.id), null);
    });
  });

  it('deducts mandatory miss from taker after cutoff, skips revoked and completed', async () => {
    await withCleanStores(async ({ erakekan, points }) => {
      erakekan.addBranch('B');
      const miss = erakekan.addWork('B', 'پێویست ١', '', 'mandatory');
      const done = erakekan.addWork('B', 'پێویست ٢', '', 'mandatory');
      const revoked = erakekan.addWork('B', 'پێویست ٣', '', 'mandatory');
      points.setTaskPointsRule(miss.branch.id, miss.work.id, 5);
      points.setTaskPointsRule(done.branch.id, done.work.id, 5);
      points.setTaskPointsRule(revoked.branch.id, revoked.work.id, 5);

      erakekan.assignWorksToPoint('B', [miss.work.id, done.work.id, revoked.work.id]);
      erakekan.takeWork('B', miss.work.id, {
        userId: 11,
        username: null,
        name: 'Nali',
      });
      erakekan.takeWork('B', done.work.id, {
        userId: 12,
        username: null,
        name: 'Done',
      });
      // Force completed for one
      for (let i = 0; i < 3; i += 1) {
        erakekan.setBeforePhoto('B', done.work.id, 12, {
          fileId: `db${i}`,
          localPath: `/tmp/db${i}.jpg`,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `db-${i}`,
        });
      }
      erakekan.setWorkDuration('B', done.work.id, 600);
      erakekan.activateWork('B', done.work.id, 12);
      erakekan.checkWorkDone('B', done.work.id, 12);
      for (let i = 0; i < 3; i += 1) {
        erakekan.setAfterPhoto('B', done.work.id, 12, {
          fileId: `da${i}`,
          localPath: `/tmp/da${i}.jpg`,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `da-${i}`,
        });
      }
      erakekan.confirmAfterPhotos('B', done.work.id, 12);
      erakekan.revokeWork('B', revoked.work.id);

      // Baghdad evening after cutoff (UTC+3 → 23:00 local ≈ 20:00 UTC)
      const afterCutoff = new Date('2026-12-06T20:05:00.000Z');
      const result = points.settleMandatoryMisses({ now: afterCutoff });
      assert.equal(result.deducted >= 1, true);
      assert.equal(points.getEmployeeBalance(11), -5);
      assert.equal(points.getEmployeeBalance(12), 0);

      const again = points.settleMandatoryMisses({ now: afterCutoff });
      assert.equal(again.skippedAlreadySettled, true);
      assert.equal(points.getEmployeeBalance(11), -5);
    });
  });

  it('deducts attendance mandatory selfie misses per employee', async () => {
    await withCleanStores(async ({ erakekan, points, attendance }) => {
      erakekan.addBranch('Att');
      const title = 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت';
      const added = erakekan.addWork('Att', title, '', 'mandatory');
      points.setTaskPointsRule(added.branch.id, added.work.id, 3);
      erakekan.assignWorksToPoint('Att', [added.work.id]);

      attendance.registerEmployee({
        userId: 21,
        username: 'a',
        name: 'Ali',
      });
      attendance.registerEmployee({
        userId: 22,
        username: 'b',
        name: 'Bano',
      });

      // Weekday evening after cutoff in Baghdad (not Friday): 2026-12-06 is Sunday
      const day = new Date('2026-12-06T20:10:00.000Z');
      const parts = attendance.getZonedParts(day);
      attendance.recordAttendanceSelfie({
        userId: 21,
        name: 'Ali',
        username: 'a',
        photoPath: '/tmp/a.jpg',
        clientUploadId: 'x',
        at: day,
      });
      assert.equal(attendance.hasCompletedAttendanceToday(21, day), true);
      assert.equal(attendance.hasCompletedAttendanceToday(22, day), false);
      assert.equal(parts.weekday !== 5, true);

      const result = points.settleMandatoryMisses({ now: day });
      assert.ok(result.deducted >= 1);
      assert.equal(points.getEmployeeBalance(21), 0);
      assert.equal(points.getEmployeeBalance(22), -3);
    });
  });

  it('parses amounts and formats ledger', async () => {
    await withCleanStores(async ({ points }) => {
      assert.equal(points.parsePointsAmount('16'), 16);
      assert.equal(points.parsePointsAmount('٠'), 0);
      assert.equal(points.parsePointsAmount('abc'), null);
      assert.match(points.formatPointsRuleHint('optional', 16), /\+16/);
      assert.match(points.formatPointsRuleHint('mandatory', 5), /-5/);
    });
  });

  it('skips mandatory settlement entirely while tasks_enabled is OFF', async () => {
    await withCleanStores(async ({ erakekan, points, attendance, features }) => {
      features.setTasksEnabled(false);
      erakekan.addBranch('E');
      const added = erakekan.addWork(
        'E',
        'کاتژمێر 9:00 ی بەیانی لە دەوام بیت',
        '',
        'mandatory'
      );
      points.setTaskPointsRule(added.branch.id, added.work.id, 3);
      attendance.registerEmployee({ userId: 88, name: 'Skip' });
      const day = new Date('2026-12-03T20:10:00.000Z');
      const settled = points.settleMandatoryMisses({ now: day, forceDate: '2026-12-03' });
      assert.equal(settled.deducted, 0);
      assert.equal(points.getEmployeeBalance(88), 0);
    });
  });

  it('reverses attendance mandatory-miss points for a renewed day', async () => {
    await withCleanStores(async ({ erakekan, points, attendance }) => {
      erakekan.addBranch('E');
      const added = erakekan.addWork(
        'E',
        'کاتژمێر 9:00 ی بەیانی لە دەوام بیت',
        '',
        'mandatory'
      );
      points.setTaskPointsRule(added.branch.id, added.work.id, 3);
      attendance.registerEmployee({ userId: 55, name: 'Worker' });
      // Force settle for a fixed date after cutoff without requiring wall clock.
      const day = new Date('2026-12-03T20:10:00.000Z'); // 23:10 Baghdad
      const settled = points.settleMandatoryMisses({ now: day, forceDate: '2026-12-03' });
      assert.ok(settled.deducted >= 1);
      assert.equal(points.getEmployeeBalance(55), -3);

      const reversed = points.reverseAttendancePointsForDay(55, '2026-12-03');
      assert.equal(reversed.removed, 1);
      assert.equal(points.getEmployeeBalance(55), 0);
    });
  });

  it('lists all tasks per branch/type including revoked for points picker', async () => {
    await withCleanStores(async ({ erakekan, points }) => {
      erakekan.addBranch('C');
      erakekan.addBranch('E');
      const cOpt = [];
      for (let i = 1; i <= 5; i += 1) {
        cOpt.push(erakekan.addWork('C', `ئارەزوو ${i}`, '', 'optional'));
      }
      const eMand = [];
      for (let i = 1; i <= 3; i += 1) {
        eMand.push(erakekan.addWork('E', `پێویست ${i}`, '', 'mandatory'));
      }
      erakekan.assignWorksToPoint('C', [cOpt[0]!.work.id, cOpt[1]!.work.id]);
      erakekan.revokeWork('C', cOpt[0]!.work.id);
      erakekan.revokeWork('C', cOpt[1]!.work.id);
      erakekan.assignWorksToPoint('E', [eMand[0]!.work.id]);
      erakekan.revokeWork('E', eMand[0]!.work.id);

      const cBranches = points.listPointsBranchesForType('optional');
      assert.deepEqual(
        cBranches.map((row) => ({ name: row.branchName, count: row.count })),
        [{ name: 'C', count: 5 }]
      );
      const eBranches = points.listPointsBranchesForType('mandatory');
      assert.deepEqual(
        eBranches.map((row) => ({ name: row.branchName, count: row.count })),
        [{ name: 'E', count: 3 }]
      );

      const cWorks = points.listPointsWorksForBranch('C', 'optional');
      assert.equal(cWorks.length, 5);
      assert.equal(cWorks.filter((row) => row.work.status === 'revoked').length, 2);

      const eWorks = points.listPointsWorksForBranch('E', 'mandatory');
      assert.equal(eWorks.length, 3);
      assert.equal(eWorks.filter((row) => row.work.status === 'revoked').length, 1);

      // Points may still be set on revoked master-list tasks.
      points.setTaskPointsRule(eMand[0]!.branch.id, eMand[0]!.work.id, 9, 1);
      assert.equal(points.getTaskPointsRule(eMand[0]!.branch.id, eMand[0]!.work.id)?.points, 9);
      const refreshed = points.listPointsWorksForBranch('E', 'mandatory');
      assert.equal(
        refreshed.find((row) => row.work.id === eMand[0]!.work.id)?.points,
        9
      );
    });
  });
});
