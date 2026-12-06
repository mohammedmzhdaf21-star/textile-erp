import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  buildCompletionAlbumCaption,
  postCompletionAlbumToLinkedGroup,
} from '../src/groupNotify.js';

async function withCleanStore(run: (mod: typeof import('../src/erakekan.js')) => Promise<void> | void) {
  const mod = await import('../src/erakekan.js');
  const tmpPath = path.join(
    os.tmpdir(),
    `erakekan-group-test-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  );
  mod.setErakekanStorePathForTests(tmpPath);
  try {
    await run(mod);
  } finally {
    mod.setErakekanStorePathForTests(null);
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  }
}

describe('linked group completion album', () => {
  it('builds a caption with task, employee, and branch', () => {
    const caption = buildCompletionAlbumCaption(
      {
        id: 'w1',
        title: 'گۆڕینی دیوار',
        note: '',
        createdAt: new Date().toISOString(),
        status: 'completed',
        assignedAt: null,
        takenBy: { userId: 1, username: 'worker', name: 'Ali' },
        takenAt: null,
        beforePhoto: null,
        doneCheckedAt: null,
        afterPhoto: null,
        completedAt: null,
        groupAlbumPostedAt: null,
      },
      {
        id: 'b1',
        name: 'خاڵی سەرەکی',
        works: [],
        createdAt: new Date().toISOString(),
      },
      'Team Group'
    );
    assert.match(caption, /گۆڕینی دیوار/);
    assert.match(caption, /@worker/);
    assert.match(caption, /خاڵی سەرەکی/);
    assert.match(caption, /Team Group/);
  });

  it('marks album posted once and skips retries', async () => {
    await withCleanStore(async (erakekan) => {
      erakekan.addBranch('G');
      const created = erakekan.addWork('G', 'ئەرکی گرووپ');
      erakekan.assignWorksToPoint('G', [created.work.id]);
      erakekan.takeWork('G', created.work.id, {
        userId: 5,
        username: 'emp',
        name: 'Emp',
      });
      const beforePath = '/tmp/group-before-test.jpg';
      const afterPath = '/tmp/group-after-test.jpg';
      fs.writeFileSync(beforePath, Buffer.alloc(1200, 1));
      fs.writeFileSync(afterPath, Buffer.alloc(1200, 2));
      erakekan.setBeforePhoto('G', created.work.id, 5, {
        fileId: 'b',
        localPath: beforePath,
        uploadedAt: new Date().toISOString(),
      });
      erakekan.checkWorkDone('G', created.work.id, 5);
      erakekan.setAfterPhoto('G', created.work.id, 5, {
        fileId: 'a',
        localPath: afterPath,
        uploadedAt: new Date().toISOString(),
      });

      const completed = erakekan.findWork('G', created.work.id)!;
      assert.equal(erakekan.needsGroupAlbumPost(completed.work), true);

      const first = erakekan.markGroupAlbumPosted('G', created.work.id);
      assert.equal(first.newlyMarked, true);
      assert.ok(first.work.groupAlbumPostedAt);
      assert.equal(erakekan.needsGroupAlbumPost(first.work), false);

      const second = erakekan.markGroupAlbumPosted('G', created.work.id);
      assert.equal(second.newlyMarked, false);

      let sendCount = 0;
      const fakeApi = {
        async sendMediaGroup() {
          sendCount += 1;
          return [];
        },
      };

      const skipped = await postCompletionAlbumToLinkedGroup(
        fakeApi as any,
        first.branch,
        first.work
      );
      assert.equal(skipped, 'skipped');
      assert.equal(sendCount, 0);
    });
  });

  it('does not throw when group post fails', async () => {
    await withCleanStore(async (erakekan) => {
      erakekan.addBranch('F');
      const created = erakekan.addWork('F', 'شکستی ناردن');
      erakekan.assignWorksToPoint('F', [created.work.id]);
      erakekan.takeWork('F', created.work.id, {
        userId: 9,
        username: null,
        name: 'N',
      });
      const beforePath = '/tmp/group-fail-before.jpg';
      const afterPath = '/tmp/group-fail-after.jpg';
      fs.writeFileSync(beforePath, Buffer.alloc(1200, 3));
      fs.writeFileSync(afterPath, Buffer.alloc(1200, 4));
      erakekan.setBeforePhoto('F', created.work.id, 9, {
        fileId: 'b',
        localPath: beforePath,
        uploadedAt: new Date().toISOString(),
      });
      erakekan.checkWorkDone('F', created.work.id, 9);
      const after = erakekan.setAfterPhoto('F', created.work.id, 9, {
        fileId: 'a',
        localPath: afterPath,
        uploadedAt: new Date().toISOString(),
      });

      // Force a linked group via temporary store rewrite through module path
      const storeMod = await import('../src/store.js');
      const prev = storeMod.readLinkedGroup();
      storeMod.writeLinkedGroup({
        chatId: '-100123',
        title: 'Test Group',
        type: 'supergroup',
        linkedAt: new Date().toISOString(),
      });
      try {
        const fakeApi = {
          async sendMediaGroup() {
            throw new Error('network down');
          },
        };
        const result = await postCompletionAlbumToLinkedGroup(
          fakeApi as any,
          after.branch,
          after.work
        );
        assert.equal(result, 'failed');
        assert.equal(
          erakekan.findWork('F', created.work.id)?.work.groupAlbumPostedAt,
          null
        );
      } finally {
        if (prev) storeMod.writeLinkedGroup(prev);
        else storeMod.clearLinkedGroup();
      }
    });
  });
});
