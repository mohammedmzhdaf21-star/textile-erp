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
      assert.equal(added.branch.works.length, 1);

      const all = erakekan.formatErakekanSection();
      assert.match(all, /لق: A/);
      assert.match(all, /بڕینی قوماش A/);
      assert.doesNotMatch(all, /جۆر/);

      const stats = erakekan.countStats();
      assert.equal(stats.branches, 1);
      assert.equal(stats.works, 1);

      erakekan.removeWork('A', 'بڕینی قوماش A');
      erakekan.removeBranch('A');
      assert.equal(erakekan.listBranches().length, 0);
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
