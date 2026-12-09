import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  BTN,
  CONTROL_CB,
  parseControlCallback,
  pointCameraKeyboard,
  pointHomeKeyboard,
  previewPointHomeMenuLabels,
} from '../src/keyboards.js';

describe('tasks gate keyboards + control toggle', () => {
  it('point home keyboard hides tasks when disabled (non-tester)', async () => {
    const features = await import('../src/features.js');
    const tmp = path.join(
      os.tmpdir(),
      `kb-features-${process.pid}-${Date.now()}.json`
    );
    features.setFeaturesStorePathForTests(tmp);
    try {
      features.ensureTasksFeature();
      features.setTasksEnabled(false);
      features.setTasksTesters([8122970338]);

      const employeeKb = pointHomeKeyboard({ userId: 42 });
      const labels = employeeKb.keyboard.flat();
      assert.ok(labels.includes('📷 ئامادەبوون (سێڵفی)'));
      assert.ok(labels.includes('یارمەتی'));
      assert.equal(labels.includes('ئەرکەکان'), false);
      assert.equal(labels.includes('ئەرکەکانی من'), false);
      assert.equal(labels.includes('خاڵەکانم'), false);

      const testerKb = pointHomeKeyboard({ userId: 8122970338 });
      const testerLabels = testerKb.keyboard.flat();
      assert.ok(testerLabels.includes('ئەرکەکان'));
      assert.ok(testerLabels.includes('ئەرکەکانی من'));
    } finally {
      features.setFeaturesStorePathForTests(null);
      try {
        fs.unlinkSync(tmp);
      } catch {
        // ignore
      }
    }
  });

  it('parses Info bot tasks feature toggle callback', () => {
    assert.deepEqual(parseControlCallback(CONTROL_CB.tasksFeatureToggle), {
      kind: 'tasks_feature_toggle',
    });
  });

  it('camera reply keyboard hides myTasks when tasks off for any kind', async () => {
    const features = await import('../src/features.js');
    const tmp = path.join(os.tmpdir(), `cam-features-${process.pid}-${Date.now()}.json`);
    features.setFeaturesStorePathForTests(tmp);
    try {
      features.ensureTasksFeature();
      features.setTasksEnabled(false);
      features.setTasksTesters([8122970338]);

      for (const kind of ['before', 'after', 'attendance'] as const) {
        const emp = pointCameraKeyboard(kind, { userId: 42 }).keyboard.flat();
        assert.equal(emp.includes(BTN.myTasks), false, kind);
        const tester = pointCameraKeyboard(kind, { userId: 8122970338 }).keyboard.flat();
        if (kind === 'attendance') {
          assert.ok(tester.includes(BTN.myTasks));
        } else {
          assert.ok(tester.includes(BTN.myTasks));
        }
      }

      const preview = previewPointHomeMenuLabels(42);
      assert.equal(preview.canUseTasks, false);
      assert.deepEqual(preview.labels, [BTN.attendance, BTN.help]);
    } finally {
      features.setFeaturesStorePathForTests(null);
      try {
        fs.unlinkSync(tmp);
      } catch {
        // ignore
      }
    }
  });
});

describe('tasks gate does not block attendance group selfie post', () => {
  it('deliverAttendanceSelfie still posts named selfie while tasks_enabled is OFF', async () => {
    const features = await import('../src/features.js');
    const attendance = await import('../src/attendance.js');
    const notify = await import('../src/attendanceNotify.js');

    const stamp = `${process.pid}-${Date.now()}`;
    const featuresPath = path.join(os.tmpdir(), `tasks-gate-features-${stamp}.json`);
    const attendancePath = path.join(os.tmpdir(), `tasks-gate-att-${stamp}.json`);
    const photoPath = path.join(os.tmpdir(), `selfie-${stamp}.jpg`);

    features.setFeaturesStorePathForTests(featuresPath);
    attendance.setAttendanceStorePathForTests(attendancePath);

    const prevChat = process.env.ATTENDANCE_CHAT_ID;
    process.env.ATTENDANCE_CHAT_ID = '-100222333';

    try {
      features.ensureTasksFeature();
      features.setTasksEnabled(false);
      features.setTasksTesters([8122970338]);
      assert.equal(features.isTasksEnabled(), false);
      assert.equal(features.canUseTasks(4242), false);

      fs.writeFileSync(photoPath, Buffer.alloc(1200, 1));
      attendance.registerEmployee({ userId: 4242, name: 'کارمەندی تاقیکردنەوە', username: 'emp_test' });
      const recorded = attendance.recordAttendanceSelfie({
        userId: 4242,
        username: 'emp_test',
        name: 'کارمەندی تاقیکردنەوە',
        photoPath,
      });
      assert.equal(recorded.created, true);
      assert.equal(recorded.completion.name, 'کارمەندی تاقیکردنەوە');

      const calls: Array<{ method: string; args: unknown[] }> = [];
      const api = {
        sendPhoto: async (...args: unknown[]) => {
          calls.push({ method: 'sendPhoto', args });
          return { message_id: 77 };
        },
        sendMessage: async (...args: unknown[]) => {
          calls.push({ method: 'sendMessage', args });
          return { message_id: 78 };
        },
      };

      const result = await notify.deliverAttendanceSelfie(api as any, recorded.completion);
      assert.equal(result.delivered, true, 'group delivery must succeed with tasks OFF');
      assert.equal(result.queued, false);

      const photoCall = calls.find((c) => c.method === 'sendPhoto');
      assert.ok(photoCall, 'expected sendPhoto to attendance group');
      assert.ok(photoCall.args[0], 'attendance chat id present');
      assert.match(JSON.stringify(photoCall.args), /کارمەندی تاقیکردنەوە/);
    } finally {
      if (prevChat === undefined) delete process.env.ATTENDANCE_CHAT_ID;
      else process.env.ATTENDANCE_CHAT_ID = prevChat;
      features.setFeaturesStorePathForTests(null);
      attendance.setAttendanceStorePathForTests(null);
      for (const p of [featuresPath, attendancePath, photoPath]) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
    }
  });
});
