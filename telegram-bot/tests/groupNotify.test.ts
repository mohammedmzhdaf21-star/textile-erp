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
        taskType: 'optional',
        assignedAt: null,
        takenBy: { userId: 1, username: 'worker', name: 'Ali' },
        takenAt: null,
        beforePhotos: [],
        doneCheckedAt: null,
        afterPhotos: [],
        completedAt: null,
        groupAlbumPostedAt: null,
        revokedAt: null,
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
    assert.match(caption, /ئارەزوومەندانە/);
    assert.doesNotMatch(caption, /کاتی کارکردن/);
  });

  it('shows elapsed time from activate to finish, and overtime when late', () => {
    const base = {
      id: 'w1',
      title: 'تەکاندن',
      note: '',
      createdAt: '2026-12-16T10:00:00.000Z',
      status: 'completed' as const,
      taskType: 'optional' as const,
      assignedAt: null,
      takenBy: { userId: 1, username: 'worker', name: 'Ali' },
      takenAt: null,
      beforePhotos: [],
      afterPhotos: [],
      completedAt: '2026-12-16T10:20:00.000Z',
      groupAlbumPostedAt: null,
      revokedAt: null,
      durationSeconds: 600,
      activatedAt: '2026-12-16T10:00:00.000Z',
      countdownChatId: null,
      countdownMessageId: null,
      countdownUsesCaption: false,
      pausedAt: null,
      pausedSeconds: 0,
      countdownPauses: [],
    };
    const branch = {
      id: 'b1',
      name: 'C',
      works: [],
      createdAt: '2026-12-16T10:00:00.000Z',
    };
    const onTime = buildCompletionAlbumCaption(
      { ...base, doneCheckedAt: '2026-12-16T10:08:12.000Z' },
      branch,
      'Team Group'
    );
    assert.match(onTime, /کاتی کارکردن: 08:12/);
    assert.match(onTime, /ماوەی دیاریکراو: 10:00/);
    assert.doesNotMatch(onTime, /کاتی زیادە/);

    const late = buildCompletionAlbumCaption(
      { ...base, durationSeconds: 900, doneCheckedAt: '2026-12-16T10:17:04.000Z' },
      branch,
      'Team Group'
    );
    assert.match(late, /کاتی کارکردن: 17:04/);
    assert.match(late, /ماوەی دیاریکراو: 15:00/);
    assert.match(late, /🔴 کاتی زیادە: 02:04/);

    const pausedOut = buildCompletionAlbumCaption(
      {
        ...base,
        durationSeconds: 600,
        doneCheckedAt: '2026-12-16T10:14:00.000Z',
        pausedSeconds: 180,
      },
      branch,
      'Team Group'
    );
    assert.match(pausedOut, /کاتی کارکردن: 11:00/);
    assert.match(pausedOut, /🔴 کاتی زیادە: 01:00/);
    assert.match(pausedOut, /ژمارەی وەستان: تۆمار نەکراوە/);

    const withPauses = buildCompletionAlbumCaption(
      {
        ...base,
        durationSeconds: 600,
        doneCheckedAt: '2026-12-16T10:14:00.000Z',
        pausedSeconds: 180,
        countdownPauses: [
          { pausedAt: '2026-12-16T10:02:00.000Z', resumedAt: '2026-12-16T10:03:00.000Z' },
          { pausedAt: '2026-12-16T10:08:00.000Z', resumedAt: '2026-12-16T10:10:00.000Z' },
        ],
      },
      branch,
      'Team Group'
    );
    assert.match(withPauses, /ژمارەی وەستان: 2 جار/);
    assert.match(withPauses, /1\) وەستا: 13:02:00 — دەستی پێکردەوە: 13:03:00/);
    assert.match(withPauses, /2\) وەستا: 13:08:00 — دەستی پێکردەوە: 13:10:00/);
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
      for (let i = 0; i < 3; i += 1) {
        const beforePath = `/tmp/group-before-test-${i}.jpg`;
        fs.writeFileSync(beforePath, Buffer.alloc(1200, 1));
        erakekan.setBeforePhoto('G', created.work.id, 5, {
          fileId: `b${i}`,
          localPath: beforePath,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `gb-${i}`,
        });
      }
      erakekan.setWorkDuration('G', created.work.id, 600);
      erakekan.activateWork('G', created.work.id, 5);
      erakekan.checkWorkDone('G', created.work.id, 5);
      for (let i = 0; i < 3; i += 1) {
        const afterPath = `/tmp/group-after-test-${i}.jpg`;
        fs.writeFileSync(afterPath, Buffer.alloc(1200, 2));
        erakekan.setAfterPhoto('G', created.work.id, 5, {
          fileId: `a${i}`,
          localPath: afterPath,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `ga-${i}`,
        });
      }
      erakekan.confirmAfterPhotos('G', created.work.id, 5);

      const completed = erakekan.findWork('G', created.work.id)!;
      assert.equal(completed.work.beforePhotos.length, 3);
      assert.equal(completed.work.afterPhotos.length, 3);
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
        async sendPhoto() {
          sendCount += 1;
          return {};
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

  it('posts before and after albums separately with captions', async () => {
    await withCleanStore(async (erakekan) => {
      erakekan.addBranch('A');
      const created = erakekan.addWork('A', 'ئەلبوم');
      erakekan.assignWorksToPoint('A', [created.work.id]);
      erakekan.takeWork('A', created.work.id, {
        userId: 3,
        username: null,
        name: 'Ali',
      });
      for (let i = 0; i < 3; i += 1) {
        const p = `/tmp/album-b-${i}.jpg`;
        fs.writeFileSync(p, Buffer.alloc(1200, 5));
        erakekan.setBeforePhoto('A', created.work.id, 3, {
          fileId: `b${i}`,
          localPath: p,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `ab-${i}`,
        });
      }
      erakekan.setWorkDuration('A', created.work.id, 600);
      erakekan.activateWork('A', created.work.id, 3);
      erakekan.checkWorkDone('A', created.work.id, 3);
      for (let i = 0; i < 4; i += 1) {
        const p = `/tmp/album-a-${i}.jpg`;
        fs.writeFileSync(p, Buffer.alloc(1200, 6));
        erakekan.setAfterPhoto('A', created.work.id, 3, {
          fileId: `a${i}`,
          localPath: p,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `aa-${i}`,
        });
      }
      erakekan.confirmAfterPhotos('A', created.work.id, 3);
      const completed = erakekan.findWork('A', created.work.id)!;

      const storeMod = await import('../src/store.js');
      const prev = storeMod.readLinkedGroup();
      storeMod.writeLinkedGroup({
        chatId: '-100999',
        title: 'Report',
        type: 'supergroup',
        linkedAt: new Date().toISOString(),
      });
      const calls: Array<{ kind: string; count: number; caption?: string }> = [];
      try {
        const fakeApi = {
          async sendMediaGroup(_chatId: string, photos: Array<{ caption?: string }>) {
            calls.push({
              kind: 'album',
              count: photos.length,
              caption: photos[0]?.caption,
            });
            return [];
          },
          async sendPhoto() {
            calls.push({ kind: 'photo', count: 1 });
            return {};
          },
        };
        const result = await postCompletionAlbumToLinkedGroup(
          fakeApi as any,
          completed.branch,
          completed.work
        );
        assert.equal(result, 'posted');
        assert.equal(calls.length, 2);
        assert.equal(calls[0]!.count, 3);
        assert.equal(calls[1]!.count, 4);
        assert.match(String(calls[0]!.caption), /وێنەی پێش/);
        assert.match(String(calls[1]!.caption), /وێنەی دوای/);
        assert.match(String(calls[0]!.caption), /ئەلبوم/);
        assert.ok(erakekan.findWork('A', created.work.id)?.work.groupAlbumPostedAt);
      } finally {
        if (prev) storeMod.writeLinkedGroup(prev);
        else storeMod.clearLinkedGroup();
      }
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
      for (let i = 0; i < 3; i += 1) {
        const beforePath = `/tmp/group-fail-before-${i}.jpg`;
        fs.writeFileSync(beforePath, Buffer.alloc(1200, 3));
        erakekan.setBeforePhoto('F', created.work.id, 9, {
          fileId: `b${i}`,
          localPath: beforePath,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `fb-${i}`,
        });
      }
      erakekan.setWorkDuration('F', created.work.id, 600);
      erakekan.activateWork('F', created.work.id, 9);
      erakekan.checkWorkDone('F', created.work.id, 9);
      for (let i = 0; i < 3; i += 1) {
        const afterPath = `/tmp/group-fail-after-${i}.jpg`;
        fs.writeFileSync(afterPath, Buffer.alloc(1200, 4));
        erakekan.setAfterPhoto('F', created.work.id, 9, {
          fileId: `a${i}`,
          localPath: afterPath,
          uploadedAt: new Date().toISOString(),
          clientUploadId: `fa-${i}`,
        });
      }
      const after = erakekan.confirmAfterPhotos('F', created.work.id, 9);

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
          async sendPhoto() {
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
