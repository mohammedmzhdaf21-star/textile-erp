import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { TelegramApiError } from '../src/api.js';

describe('task countdown scheduler', () => {
  it('edits a photo caption once, then keeps using the caption', async () => {
    const erakekan = await import('../src/erakekan.js');
    const scheduler = await import('../src/taskCountdownScheduler.js');
    const tmpPath = path.join(
      os.tmpdir(),
      `countdown-sched-${process.pid}-${Date.now()}.json`
    );
    erakekan.setErakekanStorePathForTests(tmpPath);
    scheduler.resetTaskCountdownSchedulerForTests();
    try {
      erakekan.addBranch('C');
      const created = erakekan.addWork('C', 'تەکاندن', '', 'optional', 900);
      erakekan.assignWorksToPoint('C', [created.work.id]);
      erakekan.takeWork('C', created.work.id, { userId: 7, username: null, name: 'T' });
      for (let i = 0; i < 3; i += 1) {
        erakekan.setBeforePhoto('C', created.work.id, 7, {
          fileId: `b${i}`,
          localPath: `/tmp/cd-b${i}.jpg`,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `cd-b-${i}`,
        });
      }
      erakekan.activateWork('C', created.work.id, 7);
      erakekan.bindTaskCountdownMessage(created.branch.id, created.work.id, 42, 1185, false);

      const calls: string[] = [];
      const api = {
        async editMessageText() {
          calls.push('text');
          throw new Error('Bad Request: there is no text in the message to edit');
        },
        async editMessageCaption() {
          calls.push('caption');
        },
        async sendMessage() {
          calls.push('send');
          return { message_id: 9999 };
        },
      };

      const first = await scheduler.refreshTaskCountdowns(api as never, new Date());
      assert.equal(first, 1);
      assert.deepEqual(calls, ['text', 'caption']);
      assert.equal(
        erakekan.findWork('C', created.work.id)?.work.countdownUsesCaption,
        true
      );

      calls.length = 0;
      const second = await scheduler.refreshTaskCountdowns(
        api as never,
        new Date(Date.now() + 2000)
      );
      assert.equal(second, 1);
      assert.deepEqual(calls, ['caption']);
    } finally {
      erakekan.setErakekanStorePathForTests(null);
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
  });

  it('does not send a new message when Telegram returns 429', async () => {
    const erakekan = await import('../src/erakekan.js');
    const scheduler = await import('../src/taskCountdownScheduler.js');
    const tmpPath = path.join(
      os.tmpdir(),
      `countdown-429-${process.pid}-${Date.now()}.json`
    );
    erakekan.setErakekanStorePathForTests(tmpPath);
    scheduler.resetTaskCountdownSchedulerForTests();
    try {
      erakekan.addBranch('C');
      const created = erakekan.addWork('C', 'تەکاندن', '', 'optional', 900);
      erakekan.assignWorksToPoint('C', [created.work.id]);
      erakekan.takeWork('C', created.work.id, { userId: 7, username: null, name: 'T' });
      for (let i = 0; i < 3; i += 1) {
        erakekan.setBeforePhoto('C', created.work.id, 7, {
          fileId: `b${i}`,
          localPath: `/tmp/cd429-b${i}.jpg`,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `cd429-b-${i}`,
        });
      }
      erakekan.activateWork('C', created.work.id, 7);
      erakekan.bindTaskCountdownMessage(created.branch.id, created.work.id, 42, 1185, true);

      let sends = 0;
      const api = {
        async editMessageCaption() {
          throw new TelegramApiError('editMessageCaption', 'Too Many Requests: retry after 30', {
            errorCode: 429,
            parameters: { retry_after: 30 },
          });
        },
        async sendMessage() {
          sends += 1;
          return { message_id: 1 };
        },
      };
      const edited = await scheduler.refreshTaskCountdowns(api as never, new Date());
      assert.equal(edited, 0);
      assert.equal(sends, 0);
      const again = await scheduler.refreshTaskCountdowns(api as never, new Date());
      assert.equal(again, 0);
      assert.equal(sends, 0);
    } finally {
      erakekan.setErakekanStorePathForTests(null);
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
  });
});
