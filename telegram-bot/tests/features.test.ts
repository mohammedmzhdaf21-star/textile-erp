import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

async function withTempFeatures(
  run: (mod: typeof import('../src/features.js')) => void | Promise<void>
) {
  const mod = await import('../src/features.js');
  const tmp = path.join(
    os.tmpdir(),
    `features-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
  mod.setFeaturesStorePathForTests(tmp);
  try {
    await run(mod);
  } finally {
    mod.setFeaturesStorePathForTests(null);
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}

describe('feature store', () => {
  it('adds, updates info, disables, and removes features', async () => {
    await withTempFeatures((features) => {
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

  it('defaults tasks_enabled off and includes Mohammed as tasks tester', async () => {
    await withTempFeatures((features) => {
      assert.equal(features.isTasksEnabled(), false);
      const ensured = features.ensureTasksFeature();
      assert.equal(ensured.enabled, false);
      assert.equal(features.isTasksEnabled(), false);

      const testers = features.ensureTasksTestersDefaults();
      assert.ok(testers.includes(8122970338));
      assert.equal(features.isTasksTester(8122970338), true);
      assert.equal(features.canUseTasks(8122970338), true);
      assert.equal(features.canUseTasks(999999), false);

      features.setTasksEnabled(true);
      assert.equal(features.isTasksEnabled(), true);
      assert.equal(features.canUseTasks(999999), true);

      features.setTasksEnabled(false);
      assert.equal(features.canUseTasks(8122970338), true);
      assert.equal(features.canUseTasks(111), false);
    });
  });

  it('preserves empty tasksTesters when explicitly set to []', async () => {
    await withTempFeatures((features) => {
      features.setTasksTesters([]);
      assert.deepEqual(features.listTasksTesters(), []);
      assert.equal(features.canUseTasks(8122970338), false);
    });
  });

  it('defaults attendance_chat_photo OFF and can toggle', async () => {
    await withTempFeatures((features) => {
      assert.equal(features.isAttendanceChatPhotoEnabled(), false);
      const ensured = features.ensureAttendanceChatPhotoFeature();
      assert.equal(ensured.enabled, false);
      assert.equal(features.isAttendanceChatPhotoEnabled(), false);
      assert.match(features.attendanceChatPhotoDisabledMessage(), /کامێرا/);
      features.setAttendanceChatPhotoEnabled(true);
      assert.equal(features.isAttendanceChatPhotoEnabled(), true);
      features.setAttendanceChatPhotoEnabled(false);
      assert.equal(features.isAttendanceChatPhotoEnabled(), false);
    });
  });
});

