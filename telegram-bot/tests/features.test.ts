import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withTempFeaturesModule(run: (mod: typeof import('../src/features.js')) => void | Promise<void>) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-features-'));
  const originalCwd = process.cwd();
  // features.ts resolves data/ relative to the package root via import.meta.url,
  // so exercise the API against the real module and clean the store afterward.
  const mod = await import('../src/features.js');
  const storePath = mod.getFeaturesPath();
  const backup = fs.existsSync(storePath) ? fs.readFileSync(storePath, 'utf8') : null;
  try {
    if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
    await run(mod);
  } finally {
    if (backup == null) {
      if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
    } else {
      fs.writeFileSync(storePath, backup);
    }
    process.chdir(originalCwd);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

describe('feature store', () => {
  it('adds, updates info, disables, and removes features', async () => {
    await withTempFeaturesModule((features) => {
      const created = features.addFeature('Welcome Message');
      assert.equal(created.name, 'welcome_message');
      assert.equal(created.enabled, true);

      const updated = features.setFeatureInfo('welcome_message', 'Hello team');
      assert.equal(updated.info, 'Hello team');

      const disabled = features.setFeatureEnabled('welcome_message', false);
      assert.equal(disabled.enabled, false);

      const listed = features.listFeatures();
      assert.equal(listed.length, 1);
      assert.match(features.formatFeatures(listed), /welcome_message/);

      features.removeFeature('welcome_message');
      assert.equal(features.listFeatures().length, 0);
    });
  });
});
