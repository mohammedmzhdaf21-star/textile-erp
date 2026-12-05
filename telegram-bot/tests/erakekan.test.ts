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

describe('ئەرکەکان store', () => {
  it('adds work types and specific works, then formats the section', async () => {
    await withCleanStore((erakekan) => {
      const type = erakekan.addWorkType('بڕین');
      assert.equal(type.name, 'بڕین');

      const added = erakekan.addWork('بڕین', 'بڕینی قوماش A', 'تێبینی کورتی');
      assert.equal(added.work.title, 'بڕینی قوماش A');
      assert.equal(added.type.works.length, 1);

      const text = erakekan.formatErakekanSection();
      assert.match(text, /ئەرکەکان/);
      assert.match(text, /بڕین/);
      assert.match(text, /بڕینی قوماش A/);

      erakekan.removeWork('بڕین', 'بڕینی قوماش A');
      erakekan.removeWorkType('بڕین');
      assert.equal(erakekan.listWorkTypes().length, 0);
    });
  });
});
