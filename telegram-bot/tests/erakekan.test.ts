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
  it('nests work types and works under a branch', async () => {
    await withCleanStore((erakekan) => {
      const branch = erakekan.addBranch('A');
      assert.equal(branch.name, 'A');

      const typed = erakekan.addWorkType('A', 'بڕین');
      assert.equal(typed.branch.name, 'A');
      assert.equal(typed.type.name, 'بڕین');

      const added = erakekan.addWork('A', 'بڕین', 'بڕینی قوماش A');
      assert.equal(added.work.title, 'بڕینی قوماش A');

      const all = erakekan.formatErakekanSection();
      assert.match(all, /لق: A/);
      assert.match(all, /بڕین/);
      assert.match(all, /بڕینی قوماش A/);

      const filtered = erakekan.formatErakekanSection(undefined, 'A');
      assert.match(filtered, /لق: A/);

      const stats = erakekan.countStats();
      assert.equal(stats.branches, 1);
      assert.equal(stats.types, 1);
      assert.equal(stats.works, 1);

      erakekan.removeWork('A', 'بڕین', 'بڕینی قوماش A');
      erakekan.removeWorkType('A', 'بڕین');
      erakekan.removeBranch('A');
      assert.equal(erakekan.listBranches().length, 0);
    });
  });

  it('migrates legacy top-level types into branch گشتی', async () => {
    await withCleanStore((erakekan) => {
      const storePath = erakekan.getErakekanPath();
      fs.mkdirSync(storePath.replace(/erakekan\.json$/, ''), { recursive: true });
      fs.writeFileSync(
        storePath,
        JSON.stringify({
          types: [{ id: '1', name: 'فرۆشتن', works: [], createdAt: new Date().toISOString() }],
        })
      );

      const branches = erakekan.listBranches();
      assert.equal(branches.length, 1);
      assert.equal(branches[0]?.name, 'گشتی');
      assert.equal(branches[0]?.types[0]?.name, 'فرۆشتن');
    });
  });
});
