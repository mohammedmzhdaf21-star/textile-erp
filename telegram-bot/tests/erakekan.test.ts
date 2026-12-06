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

describe('ئەرکەکان + لقەکان store', () => {
  it('stores works directly under a branch without types', async () => {
    await withCleanStore((erakekan) => {
      const branch = erakekan.addBranch('A');
      assert.equal(branch.name, 'A');

      const added = erakekan.addWork('A', 'بڕینی قوماش A');
      assert.equal(added.work.title, 'بڕینی قوماش A');
      assert.equal(added.work.status, 'listed');
      assert.equal(added.branch.works.length, 1);

      const all = erakekan.formatErakekanSection();
      assert.match(all, /لق: A/);
      assert.match(all, /بڕینی قوماش A/);
      assert.doesNotMatch(all, /جۆر/);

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
      erakekan.setBeforePhoto('Resend', first.id, 7, {
        fileId: 'b',
        localPath: '/tmp/b.jpg',
        uploadedAt: new Date().toISOString(),
      });
      erakekan.checkWorkDone('Resend', first.id, 7);
      erakekan.setAfterPhoto('Resend', first.id, 7, {
        fileId: 'a',
        localPath: '/tmp/a.jpg',
        uploadedAt: new Date().toISOString(),
      });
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
      const photo = (tag: string) => ({
        fileId: tag,
        localPath: `/tmp/${tag}.jpg`,
        uploadedAt: new Date().toISOString(),
      });

      // taken: 3,4,5
      for (let i = 3; i <= 5; i += 1) {
        erakekan.takeWork('C', ids[i]!, taker(i));
      }
      // before: 6,7,8
      for (let i = 6; i <= 8; i += 1) {
        erakekan.takeWork('C', ids[i]!, taker(i));
        erakekan.setBeforePhoto('C', ids[i]!, 100 + i, photo(`b${i}`));
      }
      // done_checked: 9,10,11
      for (let i = 9; i <= 11; i += 1) {
        erakekan.takeWork('C', ids[i]!, taker(i));
        erakekan.setBeforePhoto('C', ids[i]!, 100 + i, photo(`b${i}`));
        erakekan.checkWorkDone('C', ids[i]!, 100 + i);
      }
      // completed: 12,13,14
      for (let i = 12; i <= 14; i += 1) {
        erakekan.takeWork('C', ids[i]!, taker(i));
        erakekan.setBeforePhoto('C', ids[i]!, 100 + i, photo(`b${i}`));
        erakekan.checkWorkDone('C', ids[i]!, 100 + i);
        erakekan.setAfterPhoto('C', ids[i]!, 100 + i, photo(`a${i}`));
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

      erakekan.setBeforePhoto('One', first.work.id, 99, {
        fileId: 'b',
        localPath: '/tmp/b.jpg',
        uploadedAt: new Date().toISOString(),
      });
      assert.throws(
        () => erakekan.takeWork('One', second.work.id, taker),
        /ئەرکی چالاک: ئەرکی یەکەم/
      );

      erakekan.checkWorkDone('One', first.work.id, 99);
      assert.throws(
        () => erakekan.takeWork('One', second.work.id, taker),
        /ناتوانیت ئەرکێکی تر وەربگریت/
      );

      erakekan.setAfterPhoto('One', first.work.id, 99, {
        fileId: 'a',
        localPath: '/tmp/a.jpg',
        uploadedAt: new Date().toISOString(),
      });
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

  it('take → before photo → check done → after photo', async () => {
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

      assert.throws(() =>
        erakekan.checkWorkDone('C', created.work.id, 42)
      );

      const before = erakekan.setBeforePhoto('C', created.work.id, 42, {
        fileId: 'before-file',
        localPath: '/tmp/before.jpg',
        uploadedAt: new Date().toISOString(),
      });
      assert.equal(before.work.status, 'before');

      const done = erakekan.checkWorkDone('C', created.work.id, 42);
      assert.equal(done.work.status, 'done_checked');
      assert.ok(done.work.doneCheckedAt);

      assert.throws(() =>
        erakekan.setAfterPhoto('C', created.work.id, 99, {
          fileId: 'x',
          localPath: '/tmp/x.jpg',
          uploadedAt: new Date().toISOString(),
        })
      );

      const after = erakekan.setAfterPhoto('C', created.work.id, 42, {
        fileId: 'after-file',
        localPath: '/tmp/after.jpg',
        uploadedAt: new Date().toISOString(),
      });
      assert.equal(after.work.status, 'completed');
      assert.equal(erakekan.listUserActiveWorks(42).length, 0);
      assert.equal(erakekan.countStats().completed, 1);

      // completed work must not accept a fresh before photo
      assert.throws(() =>
        erakekan.setBeforePhoto('C', created.work.id, 42, {
          fileId: 'nope',
          localPath: '/tmp/nope.jpg',
          uploadedAt: new Date().toISOString(),
        })
      );
    });
  });

  it('allows retry of before/after photo when already saved', async () => {
    await withCleanStore((erakekan) => {
      erakekan.addBranch('R');
      const created = erakekan.addWork('R', 'دووبارە ناردن');
      erakekan.assignWorksToPoint('R', [created.work.id]);
      erakekan.takeWork('R', created.work.id, {
        userId: 7,
        username: null,
        name: 'R',
      });
      erakekan.setBeforePhoto('R', created.work.id, 7, {
        fileId: 'b1',
        localPath: '/tmp/b1.jpg',
        uploadedAt: new Date().toISOString(),
      });
      const retry = erakekan.setBeforePhoto('R', created.work.id, 7, {
        fileId: 'b2',
        localPath: '/tmp/b2.jpg',
        uploadedAt: new Date().toISOString(),
      });
      assert.equal(retry.work.status, 'before');
      assert.equal(retry.work.beforePhoto?.fileId, 'b2');

      erakekan.checkWorkDone('R', created.work.id, 7);
      erakekan.setAfterPhoto('R', created.work.id, 7, {
        fileId: 'a1',
        localPath: '/tmp/a1.jpg',
        uploadedAt: new Date().toISOString(),
      });
      const afterRetry = erakekan.setAfterPhoto('R', created.work.id, 7, {
        fileId: 'a2',
        localPath: '/tmp/a2.jpg',
        uploadedAt: new Date().toISOString(),
      });
      assert.equal(afterRetry.work.status, 'completed');
      assert.equal(afterRetry.work.afterPhoto?.fileId, 'a2');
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
    });
  });
});
