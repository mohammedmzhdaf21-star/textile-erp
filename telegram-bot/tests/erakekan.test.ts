import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withCleanStore(run: (mod: typeof import('../src/erakekan.js')) => void) {
  const mod = await import('../src/erakekan.js');
  const tmpPath = path.join(
    os.tmpdir(),
    `erakekan-test-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
  // Never unlink or rewrite the live bot store — isolate every test in a temp file.
  mod.setErakekanStorePathForTests(tmpPath);
  try {
    run(mod);
  } finally {
    mod.setErakekanStorePathForTests(null);
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  }
}


function photo(tag: string, uploadId?: string) {
  return {
    fileId: tag,
    localPath: `/tmp/${tag}.jpg`,
    uploadedAt: new Date().toISOString(),
    ...(uploadId ? { clientUploadId: uploadId } : {}),
  };
}

function addBefore(
  erakekan: typeof import('../src/erakekan.js'),
  branch: string,
  workId: string,
  userId: number,
  count: number,
  prefix = 'b'
) {
  for (let i = 0; i < count; i += 1) {
    erakekan.setBeforePhoto(branch, workId, userId, photo(`${prefix}${i}`, `${prefix}-${workId}-${i}`));
  }
}

function addAfter(
  erakekan: typeof import('../src/erakekan.js'),
  branch: string,
  workId: string,
  userId: number,
  count: number,
  prefix = 'a'
) {
  for (let i = 0; i < count; i += 1) {
    erakekan.setAfterPhoto(branch, workId, userId, photo(`${prefix}${i}`, `${prefix}-${workId}-${i}`));
  }
}


describe('ئەرکەکان + لقەکان store', () => {
  it('stores works directly under a branch without types', async () => {
    await withCleanStore((erakekan) => {
      const branch = erakekan.addBranch('A');
      assert.equal(branch.name, 'A');

      const added = erakekan.addWork('A', 'بڕینی قوماش A', '', 'optional', 10 * 60);
      assert.equal(added.work.title, 'بڕینی قوماش A');
      assert.equal(added.work.status, 'listed');
      assert.equal(added.work.taskType, 'optional');
      assert.equal(added.work.durationSeconds, 600);
      assert.equal(added.branch.works.length, 1);

      const all = erakekan.formatErakekanSection();
      assert.match(all, /لق: A/);
      assert.match(all, /بڕینی قوماش A/);
      assert.match(all, /ئارەزوومەندانە/);
      assert.match(all, /ماوە: 10 خولەک/);

      const updated = erakekan.setWorkDuration('A', added.work.id, 2 * 3600 + 30 * 60);
      assert.equal(updated.work.durationSeconds, 9000);
      assert.match(erakekan.formatErakekanSection(), /ماوە: 2:30:00/);

      const stats = erakekan.countStats();
      assert.equal(stats.branches, 1);
      assert.equal(stats.works, 1);
      assert.equal(stats.listed, 1);
      assert.equal(stats.open, 0);

      erakekan.removeWork('A', 'بڕینی قوماش A');
      erakekan.removeBranch('A');
      assert.equal(erakekan.listBranches().length, 0);
    });
  });

  it('demotes legacy open works without assignedAt into listed selectable tasks', async () => {
    await withCleanStore((erakekan) => {
      const storePath = erakekan.getErakekanPath();
      fs.mkdirSync(path.dirname(storePath), { recursive: true });
      fs.writeFileSync(
        storePath,
        JSON.stringify({
          branches: [
            {
              id: 'b1',
              name: 'C',
              createdAt: new Date().toISOString(),
              works: [
                {
                  id: 'w1',
                  title: 'کار کۆن',
                  note: '',
                  createdAt: new Date().toISOString(),
                },
              ],
            },
          ],
        })
      );

      assert.equal(erakekan.listListedWorks().length, 1);
      assert.equal(erakekan.listOpenWorks().length, 0);
      assert.equal(erakekan.findBranch('C')?.works[0]?.status, 'listed');
    });
  });

  it('assigns multiple listed works for a branch to the point bot', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('C');
      const a = erakekan.addWork('C', 'ئەرک ١');
      const b = erakekan.addWork('C', 'ئەرک ٢');
      erakekan.addWork('C', 'ئەرک ٣');
      assert.equal(erakekan.listListedWorks('C').length, 3);
      assert.equal(erakekan.listOpenWorks().length, 0);

      const assigned = erakekan.assignWorksToPoint('C', [a.work.id, b.work.id]);
      assert.equal(assigned.assigned.length, 2);
      assert.equal(assigned.recalled.length, 0);
      assert.equal(erakekan.listOpenWorks().length, 2);
      assert.equal(erakekan.listListedWorks('C').length, 1);
      // Master list still has all 3 works
      assert.equal(erakekan.findBranch('C')?.works.length, 3);
      assert.equal(erakekan.listAssignableWorks('C').length, 3);

      const all = erakekan.assignAllListedInBranch('C');
      // assignable includes already-open a/b plus listed c — resend without dropping the master list
      assert.equal(all.assigned.length, 3);
      assert.equal(all.recalled.length, 0);
      assert.equal(erakekan.listListedWorks('C').length, 0);
      assert.equal(erakekan.listOpenWorks().length, 3);
      assert.equal(erakekan.findBranch('C')?.works.length, 3);
    });
  });

  it('keeps master list and allows resending completed and in-progress tasks', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('Resend');
      const titles = Array.from({ length: 5 }, (_, i) => `کار ${i + 1}`);
      const created = titles.map((title) => erakekan.addWork('Resend', title));
      assert.equal(erakekan.findBranch('Resend')?.works.length, 5);

      erakekan.assignWorksToPoint(
        'Resend',
        created.slice(0, 3).map((row) => row.work.id)
      );
      assert.equal(erakekan.listOpenWorks('Resend').length, 3);
      assert.equal(erakekan.findBranch('Resend')?.works.length, 5);

      const first = created[0]!.work;
      erakekan.takeWork('Resend', first.id, {
        userId: 7,
        username: null,
        name: 'W',
      });
      addBefore(erakekan, 'Resend', first.id, 7, 3);
      erakekan.setWorkDuration('Resend', first.id, 600);
      erakekan.activateWork('Resend', first.id, 7);
      erakekan.checkWorkDone('Resend', first.id, 7);
      addAfter(erakekan, 'Resend', first.id, 7, 3);
      erakekan.confirmAfterPhotos('Resend', first.id, 7);
      assert.equal(erakekan.findWork('Resend', first.id)?.work.status, 'completed');

      // New send of the other two open leftovers + two listed: first stays completed until selected
      const secondSend = erakekan.assignWorksToPoint('Resend', [
        created[3]!.work.id,
        created[4]!.work.id,
      ]);
      assert.equal(secondSend.assigned.length, 2);
      assert.equal(secondSend.recalled.length, 2); // previous untaken opens recalled
      assert.equal(erakekan.listOpenWorks('Resend').length, 2);
      assert.equal(erakekan.findBranch('Resend')?.works.length, 5);

      // Resend the completed task for a new cycle
      const again = erakekan.assignWorksToPoint('Resend', [first.id]);
      assert.equal(again.assigned.length, 1);
      assert.equal(again.recalled.length, 2);
      assert.equal(erakekan.findWork('Resend', first.id)?.work.status, 'open');
      assert.equal(erakekan.findWork('Resend', first.id)?.work.takenBy, null);
      assert.equal(erakekan.listOpenWorks('Resend').length, 1);
      assert.equal(erakekan.findBranch('Resend')?.works.length, 5);

      // In-progress can also be resent (fresh cycle) — master list never shrinks
      const other = created[3]!.work;
      erakekan.assignWorksToPoint('Resend', [other.id]);
      erakekan.takeWork('Resend', other.id, {
        userId: 8,
        username: null,
        name: 'X',
      });
      assert.equal(erakekan.findWork('Resend', other.id)?.work.status, 'taken');
      const forced = erakekan.assignWorksToPoint('Resend', [other.id]);
      assert.equal(forced.assigned.length, 1);
      assert.equal(erakekan.findWork('Resend', other.id)?.work.status, 'open');
      assert.equal(erakekan.findWork('Resend', other.id)?.work.takenBy, null);
      assert.equal(erakekan.findBranch('Resend')?.works.length, 5);
    });
  });

  it('18 mixed-status tasks all stay assignable and assign/resend never deletes them', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('C');
      const created = Array.from({ length: 18 }, (_, i) =>
        erakekan.addWork('C', `ئەرکی تێست ${i + 1}`)
      );
      assert.equal(erakekan.findBranch('C')?.works.length, 18);
      assert.equal(erakekan.listAssignableWorks('C').length, 18);

      // Put works into every status: listed(3) open(3) taken(3) before(3) done_checked(3) completed(3)
      const ids = created.map((row) => row.work.id);
      erakekan.assignWorksToPoint('C', ids.slice(3)); // leave 0..2 listed; open the rest
      assert.equal(erakekan.findBranch('C')?.works.length, 18);

      const taker = (n: number) => ({ userId: 100 + n, username: null, name: `U${n}` });
      // uses module-level photo()

      // taken: 3,4,5
      for (let i = 3; i <= 5; i += 1) {
        erakekan.takeWork('C', ids[i]!, taker(i));
      }
      // before: 6,7,8 (1 photo each — still before, not finishable)
      for (let i = 6; i <= 8; i += 1) {
        erakekan.takeWork('C', ids[i]!, taker(i));
        erakekan.setBeforePhoto('C', ids[i]!, 100 + i, photo(`b${i}`, `u-b-${i}`));
      }
      // done_checked: 9,10,11
      for (let i = 9; i <= 11; i += 1) {
        erakekan.takeWork('C', ids[i]!, taker(i));
        addBefore(erakekan, 'C', ids[i]!, 100 + i, 3, `db${i}`);
        erakekan.setWorkDuration('C', ids[i]!, 600);
        erakekan.activateWork('C', ids[i]!, 100 + i);
        erakekan.checkWorkDone('C', ids[i]!, 100 + i);
      }
      // completed: 12,13,14
      for (let i = 12; i <= 14; i += 1) {
        erakekan.takeWork('C', ids[i]!, taker(i));
        addBefore(erakekan, 'C', ids[i]!, 100 + i, 3, `cb${i}`);
        erakekan.setWorkDuration('C', ids[i]!, 600);
        erakekan.activateWork('C', ids[i]!, 100 + i);
        erakekan.checkWorkDone('C', ids[i]!, 100 + i);
        addAfter(erakekan, 'C', ids[i]!, 100 + i, 3, `ca${i}`);
        erakekan.confirmAfterPhotos('C', ids[i]!, 100 + i);
      }
      // 15,16,17 remain open

      const byStatus = Object.fromEntries(
        ['listed', 'open', 'taken', 'before', 'done_checked', 'completed'].map((status) => [
          status,
          erakekan.findBranch('C')!.works.filter((work) => work.status === status).length,
        ])
      ) as Record<string, number>;
      assert.deepEqual(byStatus, {
        listed: 3,
        open: 3,
        taken: 3,
        before: 3,
        done_checked: 3,
        completed: 3,
      });

      // Every status is assignable — picker must show all 18
      assert.equal(erakekan.listAssignableWorks('C').length, 18);
      assert.ok(erakekan.findBranch('C')!.works.every((work) => erakekan.isAssignableWork(work)));

      // Assign all 18 (including completed + in-progress) — none deleted, all open
      const beforeTitles = erakekan.findBranch('C')!.works.map((work) => work.title).sort();
      const all = erakekan.assignAllListedInBranch('C');
      assert.equal(all.assigned.length, 18);
      assert.equal(erakekan.findBranch('C')?.works.length, 18);
      assert.equal(erakekan.listOpenWorks('C').length, 18);
      assert.deepEqual(
        erakekan.findBranch('C')!.works.map((work) => work.title).sort(),
        beforeTitles
      );

      // Second resend still keeps master list size
      erakekan.assignWorksToPoint('C', ids.slice(0, 8));
      assert.equal(erakekan.findBranch('C')?.works.length, 18);
      assert.equal(erakekan.listOpenWorks('C').length, 8);
      assert.equal(erakekan.listAssignableWorks('C').length, 18);
    });
  });

  it('does not touch the live store path while tests run', async () => {
    const livePath = path.resolve(
      path.dirname(new URL(import.meta.url).pathname),
      '../data/erakekan.json'
    );
    const before = fs.existsSync(livePath) ? fs.readFileSync(livePath, 'utf8') : null;
    await withCleanStore((erakekan) => {
      assert.notEqual(erakekan.getErakekanPath(), livePath);
      erakekan.addBranch('TempOnly');
      erakekan.addWork('TempOnly', 'نابێت لە لایڤدا دەربکەوێت');
      assert.equal(erakekan.findBranch('TempOnly')?.works.length, 1);
    });
    const after = fs.existsSync(livePath) ? fs.readFileSync(livePath, 'utf8') : null;
    assert.equal(after, before);
  });

  it('blocks taking a second task until the first is completed', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('One');
      const first = erakekan.addWork('One', 'ئەرکی یەکەم');
      const second = erakekan.addWork('One', 'ئەرکی دووەم');
      erakekan.assignWorksToPoint('One', [first.work.id, second.work.id]);

      const taker = { userId: 99, username: 'emp', name: 'Emp' };
      erakekan.takeWork('One', first.work.id, taker);
      assert.equal(erakekan.getUserActiveWork(99)?.work.title, 'ئەرکی یەکەم');

      assert.throws(
        () => erakekan.takeWork('One', second.work.id, taker),
        /ئەرکی چالاک: ئەرکی یەکەم/
      );

      addBefore(erakekan, 'One', first.work.id, 99, 3);
      assert.throws(
        () => erakekan.takeWork('One', second.work.id, taker),
        /ئەرکی چالاک: ئەرکی یەکەم/
      );

      erakekan.setWorkDuration('One', first.work.id, 600);
      erakekan.activateWork('One', first.work.id, 99);
      erakekan.checkWorkDone('One', first.work.id, 99);
      assert.throws(
        () => erakekan.takeWork('One', second.work.id, taker),
        /ناتوانیت ئەرکێکی تر وەربگریت/
      );

      addAfter(erakekan, 'One', first.work.id, 99, 3);
      erakekan.confirmAfterPhotos('One', first.work.id, 99);
      assert.equal(erakekan.getUserActiveWork(99), null);

      const taken2 = erakekan.takeWork('One', second.work.id, taker);
      assert.equal(taken2.work.status, 'taken');
      assert.equal(taken2.work.title, 'ئەرکی دووەم');
    });
  });

  it('new assign replaces previous untaken open works on the branch', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('Mix');
      const a = erakekan.addWork('Mix', 'کۆن ١');
      const b = erakekan.addWork('Mix', 'کۆن ٢');
      const c = erakekan.addWork('Mix', 'نوێ ١');
      const d = erakekan.addWork('Mix', 'نوێ ٢');
      const e = erakekan.addWork('Mix', 'نوێ ٣');

      erakekan.assignWorksToPoint('Mix', [a.work.id, b.work.id]);
      assert.equal(erakekan.listOpenWorks('Mix').length, 2);

      const next = erakekan.assignWorksToPoint('Mix', [c.work.id, d.work.id, e.work.id]);
      assert.equal(next.assigned.length, 3);
      assert.equal(next.recalled.length, 2);
      assert.equal(erakekan.listOpenWorks('Mix').length, 3);
      assert.deepEqual(
        erakekan.listOpenWorks('Mix').map((row) => row.work.title).sort(),
        ['نوێ ١', 'نوێ ٢', 'نوێ ٣']
      );
      assert.equal(erakekan.findWork('Mix', a.work.id)?.work.status, 'listed');
      assert.equal(erakekan.findWork('Mix', b.work.id)?.work.status, 'listed');
      // Recalled ≠ deleted
      assert.equal(erakekan.findBranch('Mix')?.works.length, 5);
    });
  });

  it('take → 3 before photos → check done → 3 after photos → confirm', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('C');
      const created = erakekan.addWork('C', 'کارێکی تاقیکردنەوە');
      erakekan.assignWorksToPoint('C', [created.work.id]);
      assert.equal(erakekan.listOpenWorks().length, 1);

      const taken = erakekan.takeWork('C', created.work.id, {
        userId: 42,
        username: 'worker',
        name: 'Worker',
      });
      assert.equal(taken.work.status, 'taken');
      assert.equal(erakekan.listOpenWorks().length, 0);
      assert.equal(erakekan.listUserActiveWorks(42).length, 1);

      assert.throws(() => erakekan.checkWorkDone('C', created.work.id, 42));

      erakekan.setBeforePhoto('C', created.work.id, 42, photo('before-1', 'up-b1'));
      assert.equal(erakekan.findWork('C', created.work.id)?.work.status, 'before');
      assert.throws(() => erakekan.checkWorkDone('C', created.work.id, 42), /بەس نییە/);

      addBefore(erakekan, 'C', created.work.id, 42, 2, 'before-more');
      assert.equal(erakekan.findWork('C', created.work.id)?.work.beforePhotos.length, 3);
      assert.throws(() => erakekan.activateWork('C', created.work.id, 42), /ماوە/);
      erakekan.setWorkDuration('C', created.work.id, 600);
      const activated = erakekan.activateWork('C', created.work.id, 42);
      assert.ok(activated.work.activatedAt);
      assert.throws(() => erakekan.checkWorkDone('C', created.work.id, 99));

      const done = erakekan.checkWorkDone('C', created.work.id, 42);
      assert.equal(done.work.status, 'done_checked');
      assert.ok(done.work.doneCheckedAt);

      assert.throws(() =>
        erakekan.setAfterPhoto('C', created.work.id, 99, photo('x', 'up-x'))
      );

      erakekan.setAfterPhoto('C', created.work.id, 42, photo('after-1', 'up-a1'));
      assert.equal(erakekan.findWork('C', created.work.id)?.work.status, 'done_checked');
      assert.throws(() => erakekan.confirmAfterPhotos('C', created.work.id, 42), /بەس نییە/);

      addAfter(erakekan, 'C', created.work.id, 42, 2, 'after-more');
      const completed = erakekan.confirmAfterPhotos('C', created.work.id, 42);
      assert.equal(completed.work.status, 'completed');
      assert.equal(completed.work.afterPhotos.length, 3);
      assert.equal(erakekan.listUserActiveWorks(42).length, 0);
      assert.equal(erakekan.countStats().completed, 1);

      assert.throws(() =>
        erakekan.setBeforePhoto('C', created.work.id, 42, photo('nope', 'up-nope'))
      );
    });
  });

  it('pauses the countdown, resumes it, and closes an open pause at finish', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('C');
      const created = erakekan.addWork('C', 'وەستان', '', 'optional', 600);
      erakekan.assignWorksToPoint('C', [created.work.id]);
      erakekan.takeWork('C', created.work.id, { userId: 42, username: null, name: 'Worker' });
      for (let i = 0; i < 3; i += 1) {
        erakekan.setBeforePhoto('C', created.work.id, 42, photo(`pause-${i}`, `up-p${i}`));
      }
      erakekan.activateWork('C', created.work.id, 42);
      assert.throws(() => erakekan.pauseWork('C', created.work.id, 99), /وەرگر/);

      const paused = erakekan.pauseWork(
        'C',
        created.work.id,
        42,
        new Date('2026-12-16T10:01:00.000Z')
      );
      assert.equal(paused.work.pausedAt, '2026-12-16T10:01:00.000Z');
      assert.equal(paused.work.pausedSeconds, 0);

      const again = erakekan.pauseWork(
        'C',
        created.work.id,
        42,
        new Date('2026-12-16T10:02:00.000Z')
      );
      assert.equal(again.work.pausedAt, '2026-12-16T10:01:00.000Z');

      const resumed = erakekan.resumeWork(
        'C',
        created.work.id,
        42,
        new Date('2026-12-16T10:03:00.000Z')
      );
      assert.equal(resumed.work.pausedAt, null);
      assert.equal(resumed.work.pausedSeconds, 120);
      assert.deepEqual(resumed.work.countdownPauses, [
        { pausedAt: '2026-12-16T10:01:00.000Z', resumedAt: '2026-12-16T10:03:00.000Z' },
      ]);

      erakekan.pauseWork('C', created.work.id, 42, new Date('2026-12-16T10:04:00.000Z'));
      const done = erakekan.checkWorkDone('C', created.work.id, 42);
      assert.equal(done.work.status, 'done_checked');
      assert.equal(done.work.pausedAt, null);
      assert.ok((done.work.pausedSeconds || 0) >= 120);
      assert.equal(done.work.countdownPauses.length, 2);
      assert.equal(done.work.countdownPauses[1]?.pausedAt, '2026-12-16T10:04:00.000Z');
      assert.equal(done.work.countdownPauses[1]?.resumedAt, null);
      assert.throws(() => erakekan.resumeWork('C', created.work.id, 42), /چالاکە/);
    });
  });

  it('keeps camera retries idempotent via clientUploadId and caps at 5', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('R');
      const created = erakekan.addWork('R', 'دووبارە ناردن');
      erakekan.assignWorksToPoint('R', [created.work.id]);
      erakekan.takeWork('R', created.work.id, {
        userId: 7,
        username: null,
        name: 'R',
      });

      erakekan.setBeforePhoto('R', created.work.id, 7, photo('b1', 'same-before'));
      const retry = erakekan.setBeforePhoto('R', created.work.id, 7, photo('b1-retry', 'same-before'));
      assert.equal(retry.work.status, 'before');
      assert.equal(retry.work.beforePhotos.length, 1);
      assert.equal(retry.work.beforePhotos[0]?.fileId, 'b1-retry');

      addBefore(erakekan, 'R', created.work.id, 7, 4, 'bx');
      assert.equal(erakekan.findWork('R', created.work.id)?.work.beforePhotos.length, 5);
      assert.throws(
        () => erakekan.setBeforePhoto('R', created.work.id, 7, photo('b6', 'new-before')),
        /زۆرترین/
      );

      erakekan.setWorkDuration('R', created.work.id, 600);
      erakekan.activateWork('R', created.work.id, 7);
      erakekan.checkWorkDone('R', created.work.id, 7);
      erakekan.setAfterPhoto('R', created.work.id, 7, photo('a1', 'same-after'));
      const afterRetry = erakekan.setAfterPhoto('R', created.work.id, 7, photo('a1-retry', 'same-after'));
      assert.equal(afterRetry.work.afterPhotos.length, 1);
      assert.equal(afterRetry.work.afterPhotos[0]?.fileId, 'a1-retry');

      // 4 more → hits max 5 and auto-completes
      addAfter(erakekan, 'R', created.work.id, 7, 4, 'ax');
      assert.equal(erakekan.findWork('R', created.work.id)?.work.status, 'completed');
      assert.equal(erakekan.findWork('R', created.work.id)?.work.afterPhotos.length, 5);
    });
  });

  it('migrates legacy single beforePhoto/afterPhoto fields into arrays', async () => {
    await withCleanStore((erakekan) => {
      const storePath = erakekan.getErakekanPath();
      fs.mkdirSync(path.dirname(storePath), { recursive: true });
      fs.writeFileSync(
        storePath,
        JSON.stringify({
          branches: [
            {
              id: 'b1',
              name: 'Legacy',
              createdAt: new Date().toISOString(),
              works: [
                {
                  id: 'w1',
                  title: 'کار کۆن',
                  note: '',
                  createdAt: new Date().toISOString(),
                  status: 'completed',
                  beforePhoto: {
                    fileId: 'old-b',
                    localPath: '/tmp/old-b.jpg',
                    uploadedAt: new Date().toISOString(),
                  },
                  afterPhoto: {
                    fileId: 'old-a',
                    localPath: '/tmp/old-a.jpg',
                    uploadedAt: new Date().toISOString(),
                  },
                },
              ],
            },
          ],
        })
      );

      const work = erakekan.findWork('Legacy', 'w1')?.work;
      assert.ok(work);
      assert.equal(work!.beforePhotos.length, 1);
      assert.equal(work!.beforePhotos[0]?.fileId, 'old-b');
      assert.equal(work!.afterPhotos.length, 1);
      assert.equal(work!.afterPhotos[0]?.fileId, 'old-a');
      assert.equal(erakekan.needsGroupAlbumPost(work!), true);
    });
  });

  it('flattens legacy types into branch works', async () => {
    await withCleanStore((erakekan) => {
      const storePath = erakekan.getErakekanPath();
      fs.mkdirSync(path.dirname(storePath), { recursive: true });
      fs.writeFileSync(
        storePath,
        JSON.stringify({
          branches: [
            {
              id: 'b1',
              name: 'B',
              createdAt: new Date().toISOString(),
              types: [
                {
                  id: 't1',
                  name: 'بڕین',
                  createdAt: new Date().toISOString(),
                  works: [
                    {
                      id: 'w1',
                      title: 'کار ١',
                      note: '',
                      createdAt: new Date().toISOString(),
                    },
                  ],
                },
              ],
            },
          ],
        })
      );

      const branch = erakekan.findBranch('B');
      assert.ok(branch);
      assert.equal(branch?.works.length, 1);
      assert.equal(branch?.works[0]?.title, 'کار ١');
      assert.equal(branch?.works[0]?.taskType, 'optional');
    });
  });

  it('splits ئەرکەکان listing under Telegram message length limit', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('C');
      erakekan.addBranch('E');
      erakekan.addBranch('F');
      // Enough long titles to exceed a single 4096-char Telegram message.
      for (const branch of ['C', 'E', 'F']) {
        for (let i = 1; i <= 20; i += 1) {
          erakekan.addWork(
            branch,
            `ئەرکی درێژ ${branch} ${i} — ${'گۆڕینی دیواری دەستە ڕاست ناوەڕاستی '.repeat(3)}${i}`,
            '',
            i % 2 === 0 ? 'mandatory' : 'optional'
          );
        }
      }
      const footer = 'ئەرک زیاد بکە، پاشان «ناردن بۆ پۆینت» بۆ ناردن بۆ پۆینت.';
      const joined = `${erakekan.formatErakekanSection()}\n\n${footer}`;
      assert.ok(joined.length > erakekan.TELEGRAM_MAX_MESSAGE_LENGTH);

      const messages = erakekan.formatErakekanMessages(undefined, undefined, { footer });
      assert.ok(messages.length >= 2);
      for (const msg of messages) {
        assert.ok(
          msg.length <= erakekan.TELEGRAM_MAX_MESSAGE_LENGTH,
          `chunk too long: ${msg.length}`
        );
      }
      assert.match(messages[messages.length - 1]!, /ئەرک زیاد بکە/);
      assert.equal(messages.slice(0, -1).every((msg) => !msg.includes('ئەرک زیاد بکە')), true);
      // All branches still represented across chunks.
      const all = messages.join('\n');
      assert.match(all, /لق: C/);
      assert.match(all, /لق: E/);
      assert.match(all, /لق: F/);
    });
  });

  it('defaults missing taskType to optional and sorts mandatory first for point', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('C');
      const optional = erakekan.addWork('C', 'ئارەزوو ١', '', 'optional');
      const mandatory = erakekan.addWork('C', 'پێویست ١', '', 'mandatory');
      assert.equal(optional.work.taskType, 'optional');
      assert.equal(mandatory.work.taskType, 'mandatory');

      erakekan.assignWorksToPoint('C', [optional.work.id, mandatory.work.id]);
      const open = erakekan.listOpenWorks('C');
      assert.equal(open.length, 2);
      assert.equal(open[0]!.work.taskType, 'mandatory');
      assert.equal(open[0]!.work.title, 'پێویست ١');
      assert.equal(open[1]!.work.taskType, 'optional');

      const formatted = erakekan.formatErakekanSection(undefined, 'C');
      assert.match(formatted, /\[پێویست\].*پێویست ١/);
      assert.match(formatted, /\[ئارەزوومەندانە\].*ئارەزوو ١/);

      const changed = erakekan.setWorkTaskType('C', optional.work.id, 'mandatory');
      assert.equal(changed.work.taskType, 'mandatory');
      const openAfter = erakekan.listOpenWorks('C');
      assert.equal(openAfter.every((row) => row.work.taskType === 'mandatory'), true);
    });
  });

  it('revokes a mistaken point send — drops from open/active totals and releases taker', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('A');
      const added = erakekan.addWork('A', 'ئەرکی هەڵە', '', 'optional');
      erakekan.assignWorksToPoint('A', [added.work.id]);
      assert.equal(erakekan.listOpenWorks('A').length, 1);

      const taken = erakekan.takeWork('A', added.work.id, {
        userId: 42,
        username: 'worker',
        name: 'Nali',
      });
      assert.equal(taken.work.status, 'taken');
      assert.equal(erakekan.getUserActiveWork(42)?.work.id, added.work.id);

      const revocable = erakekan.listRevocableWorks('A');
      assert.equal(revocable.length, 1);
      assert.equal(revocable[0]!.work.id, added.work.id);

      const revoked = erakekan.revokeWork('A', added.work.id);
      assert.equal(revoked.previousStatus, 'taken');
      assert.equal(revoked.work.status, 'revoked');
      assert.ok(revoked.work.revokedAt);
      assert.equal(revoked.work.takenBy, null);
      assert.equal(revoked.releasedTaker?.userId, 42);
      assert.equal(erakekan.listOpenWorks('A').length, 0);
      assert.equal(erakekan.getUserActiveWork(42), null);
      assert.equal(erakekan.isAssignableWork(revoked.work), false);

      const stats = erakekan.countStats();
      assert.equal(stats.works, 0);
      assert.equal(stats.open, 0);
      assert.equal(stats.active, 0);
      assert.equal(stats.revoked, 1);

      assert.throws(() => erakekan.revokeWork('A', added.work.id), /پێشتر هەڵوەشێنراوە/);
    });
  });

  it('lists recent assigned works for revoke and skips listed/attendance titles', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('B');
      const listed = erakekan.addWork('B', 'تەنها لە زانیاری', '', 'optional');
      const open = erakekan.addWork('B', 'نێردراو ١', '', 'mandatory');
      const attendance = erakekan.addWork(
        'B',
        'کاتژمێر 9:00 ی بەیانی لە دەوام بیت',
        '',
        'optional'
      );
      erakekan.assignWorksToPoint('B', [open.work.id, attendance.work.id]);

      const rows = erakekan.listRevocableWorks('B');
      assert.equal(rows.some((row) => row.work.id === listed.work.id), false);
      assert.equal(rows.some((row) => row.work.id === open.work.id), true);
      assert.equal(rows.some((row) => row.work.id === attendance.work.id), false);

      assert.throws(() => erakekan.revokeWork('B', listed.work.id), /نەنێردراوە/);
    });
  });

  it('migrates legacy store rows without taskType to optional (never deletes)', async () => {
    await withCleanStore((erakekan) => {
      const storePath = erakekan.getErakekanPath();
      fs.writeFileSync(
        storePath,
        JSON.stringify({
          branches: [
            {
              id: 'bbae',
              name: 'C',
              createdAt: new Date().toISOString(),
              works: [
                {
                  id: 'legacy1',
                  title: 'ئەرکی کۆن',
                  note: '',
                  createdAt: new Date().toISOString(),
                  status: 'listed',
                },
              ],
            },
          ],
        }),
        'utf8'
      );

      const branch = erakekan.findBranch('C');
      assert.ok(branch);
      assert.equal(branch!.works.length, 1);
      assert.equal(branch!.works[0]!.title, 'ئەرکی کۆن');
      assert.equal(branch!.works[0]!.taskType, 'optional');

      // Persist wrote taskType back without dropping the row.
      const raw = JSON.parse(fs.readFileSync(storePath, 'utf8')) as {
        branches: Array<{ works: Array<{ taskType?: string; title: string }> }>;
      };
      assert.equal(raw.branches[0]!.works[0]!.taskType, 'optional');
      assert.equal(raw.branches[0]!.works[0]!.title, 'ئەرکی کۆن');
    });
  });

  it('recalls non-attendance point queue to listed without deleting defs', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('C');
      const real = erakekan.addWork('C', 'گسکدان').work;
      const att = erakekan.addWork('C', 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت').work;
      erakekan.assignWorksToPoint('C', [real.id, att.id]);

      const taken = erakekan.takeWork('C', real.id, {
        userId: 99,
        username: 'x',
        name: 'Emp',
      });
      assert.equal(taken.work.status, 'taken');

      const { recalled } = erakekan.recallNonAttendancePointQueueToListed();
      assert.equal(recalled.length, 1);
      assert.equal(recalled[0]!.title, 'گسکدان');
      assert.equal(recalled[0]!.previousStatus, 'taken');

      const afterReal = erakekan.findWork('C', real.id)!;
      assert.equal(afterReal.work.status, 'listed');
      assert.equal(afterReal.work.takenBy, null);
      assert.equal(afterReal.work.assignedAt, null);

      const afterAtt = erakekan.findWork('C', att.id)!;
      assert.equal(afterAtt.work.status, 'open');
      assert.equal(erakekan.listOpenWorks('C').length, 1);
    });
  });
});
