import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

async function withCleanStore(run: (mod: typeof import('../src/erakekan.js')) => void) {
  const mod = await import('../src/erakekan.js');
  const storePath = mod.getErakekanPath();
  const backup = fs.existsSync(storePath) ? fs.readFileSync(storePath, 'utf8') : null;
  try {
    if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
    run(mod);
  } finally {
    if (backup == null) {
      if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
    } else {
      fs.writeFileSync(storePath, backup);
    }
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
      fs.mkdirSync(storePath.replace(/erakekan\.json$/, ''), { recursive: true });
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

      const all = erakekan.assignAllListedInBranch('C');
      assert.equal(all.assigned.length, 1);
      // previous untaken open a+b are recalled to listed; only the snapped listed id is sent
      assert.equal(all.recalled.length, 2);
      assert.equal(erakekan.listListedWorks('C').length, 2);
      assert.equal(erakekan.listOpenWorks().length, 1);
    });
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
      fs.mkdirSync(storePath.replace(/erakekan\.json$/, ''), { recursive: true });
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
