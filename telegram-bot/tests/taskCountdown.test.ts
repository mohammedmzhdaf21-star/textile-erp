import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatCountdownClock,
  formatTaskCountdownMessage,
  remainingCountdownSeconds,
} from '../src/taskCountdown.js';
import { parsePointCallback, pointBeforeProgressKeyboard } from '../src/keyboards.js';
import type { WorkItem } from '../src/erakekan.js';

function work(partial: Partial<WorkItem>): WorkItem {
  return {
    id: 'w1',
    title: 'کار',
    note: '',
    createdAt: '2026-12-16T00:00:00.000Z',
    status: 'before',
    taskType: 'optional',
    assignedAt: null,
    takenBy: { userId: 1, username: null, name: 'A' },
    takenAt: null,
    beforePhotos: [],
    doneCheckedAt: null,
    afterPhotos: [],
    completedAt: null,
    groupAlbumPostedAt: null,
    revokedAt: null,
    durationSeconds: 600,
    activatedAt: '2026-12-16T10:00:00.000Z',
    countdownChatId: 1,
    countdownMessageId: 2,
    ...partial,
  };
}

describe('task countdown', () => {
  it('counts down from activatedAt using stored duration', () => {
    const item = work({});
    const now = new Date('2026-12-16T10:00:18.000Z');
    assert.equal(remainingCountdownSeconds(item, now), 582);
    assert.equal(formatCountdownClock(582), '09:42');
    assert.equal(formatCountdownClock(5400), '1:30:00');
    const text = formatTaskCountdownMessage(item, now);
    assert.match(text, /ماوەی ماوە: 09:42/);
    assert.match(text, /ماوە: 10 خولەک/);
  });

  it('stops at 00:00 after the stored duration elapses', () => {
    const item = work({ durationSeconds: 90 });
    const now = new Date('2026-12-16T10:01:40.000Z');
    assert.equal(remainingCountdownSeconds(item, now), 0);
    assert.match(formatTaskCountdownMessage(item, now), /ماوەی ماوە: 00:00/);
  });

  it('parses the activate callback', () => {
    assert.deepEqual(parsePointCallback('p:act:b1:w9'), {
      kind: 'activate',
      branchId: 'b1',
      workId: 'w9',
    });
  });

  it('shows activate until the countdown starts, then finish', () => {
    const photos = [1, 2, 3].map((n) => ({
      fileId: `b${n}`,
      localPath: `/tmp/b${n}.jpg`,
      uploadedAt: '2026-12-16T10:00:00.000Z',
    }));
    const waiting = work({ activatedAt: null, countdownChatId: null, countdownMessageId: null, beforePhotos: photos });
    const waitingLabels = pointBeforeProgressKeyboard(waiting, 'b1').inline_keyboard.flat().map((b) => b.text);
    assert.equal(waitingLabels.some((text) => text.includes('چالاککردن')), true);
    assert.equal(waitingLabels.some((text) => text.includes('تەواوبوونی ئەرک')), false);

    const running = work({ beforePhotos: photos });
    const runningLabels = pointBeforeProgressKeyboard(running, 'b1').inline_keyboard.flat().map((b) => b.text);
    assert.equal(runningLabels.some((text) => text.includes('تەواوبوونی ئەرک')), true);
    assert.equal(runningLabels.some((text) => text.includes('چالاککردن')), false);
  });
});

