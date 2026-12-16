import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatCountdownClock,
  formatOvertimeClock,
  formatTaskCountdownMessage,
  formatTaskElapsedLines,
  formatTaskPauseLines,
  remainingCountdownSeconds,
  taskElapsedSeconds,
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
    countdownUsesCaption: false,
    pausedAt: null,
    pausedSeconds: 0,
    countdownPauses: [],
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

  it('shows 00:00 at the exact end, then keeps a negative overtime clock', () => {
    const item = work({ durationSeconds: 90 });
    const atZero = new Date('2026-12-16T10:01:30.000Z');
    assert.equal(remainingCountdownSeconds(item, atZero), 0);
    assert.match(formatTaskCountdownMessage(item, atZero), /ماوەی ماوە: 00:00/);

    const overtime = new Date('2026-12-16T10:01:40.000Z');
    assert.equal(remainingCountdownSeconds(item, overtime), -10);
    assert.equal(formatOvertimeClock(-10), '-00:10');
    assert.equal(formatOvertimeClock(-5400), '-1:30:00');
    const text = formatTaskCountdownMessage(item, overtime);
    assert.match(text, /🔴 کاتی زیادە: -00:10/);
    assert.match(text, /ژمێریار بە نەرێنی بەردەوامە/);
    assert.doesNotMatch(text, /ماوەی ماوە: 00:00/);
  });

  it('measures elapsed time from activatedAt to doneCheckedAt', () => {
    const item = work({
      doneCheckedAt: '2026-12-16T10:08:12.400Z',
      completedAt: '2026-12-16T10:20:00.000Z',
    });
    assert.equal(taskElapsedSeconds(item), 492);
    assert.deepEqual(formatTaskElapsedLines(item), [
      'کاتی کارکردن: 08:12',
      'ماوەی دیاریکراو: 10:00',
    ]);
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
    assert.equal(runningLabels.some((text) => text.includes('وەستاندنی ژمێریار')), true);
    assert.equal(runningLabels.some((text) => text.includes('دەستپێکردنەوەی ژمێریار')), false);

    const paused = work({ beforePhotos: photos, pausedAt: '2026-12-16T10:00:20.000Z' });
    const pausedLabels = pointBeforeProgressKeyboard(paused, 'b1').inline_keyboard.flat().map((b) => b.text);
    assert.equal(pausedLabels.some((text) => text.includes('دەستپێکردنەوەی ژمێریار')), true);
    assert.equal(pausedLabels.some((text) => text.includes('وەستاندنی ژمێریار')), false);
    assert.equal(pausedLabels.some((text) => text.includes('تەواوبوونی ئەرک')), true);
  });

  it('freezes remaining time while paused and excludes paused seconds after resume', () => {
    const paused = work({
      durationSeconds: 600,
      activatedAt: '2026-12-16T10:00:00.000Z',
      pausedAt: '2026-12-16T10:01:00.000Z',
    });
    const duringPause = new Date('2026-12-16T10:03:00.000Z');
    assert.equal(remainingCountdownSeconds(paused, duringPause), 540);
    assert.match(formatTaskCountdownMessage(paused, duringPause), /ژمێریار وەستاوە/);
    assert.match(formatTaskCountdownMessage(paused, duringPause), /ماوەی ماوە: 09:00/);

    const resumed = work({
      durationSeconds: 600,
      activatedAt: '2026-12-16T10:00:00.000Z',
      pausedAt: null,
      pausedSeconds: 120,
    });
    const afterResume = new Date('2026-12-16T10:04:00.000Z');
    assert.equal(remainingCountdownSeconds(resumed, afterResume), 480);
  });

  it('does not count paused time toward elapsed time or overtime', () => {
    const item = work({
      durationSeconds: 600,
      activatedAt: '2026-12-16T10:00:00.000Z',
      pausedAt: null,
      pausedSeconds: 180,
      doneCheckedAt: '2026-12-16T10:14:00.000Z',
    });
    assert.equal(taskElapsedSeconds(item), 660);
    assert.deepEqual(formatTaskElapsedLines(item), [
      'کاتی کارکردن: 11:00',
      'ماوەی دیاریکراو: 10:00',
      '🔴 کاتی زیادە: 01:00',
    ]);

    const finishedWhilePaused = work({
      durationSeconds: 600,
      activatedAt: '2026-12-16T10:00:00.000Z',
      pausedAt: '2026-12-16T10:05:00.000Z',
      pausedSeconds: 60,
      doneCheckedAt: '2026-12-16T10:12:00.000Z',
    });
    // Wall time is 12:00. Closed pause 01:00 plus open pause 07:00 leaves 04:00 of work.
    assert.equal(taskElapsedSeconds(finishedWhilePaused), 240);
    assert.equal(
      remainingCountdownSeconds(finishedWhilePaused, new Date('2026-12-16T10:12:00.000Z')),
      360
    );
  });

  it('lists each pause and resume on the group caption', () => {
    const item = work({
      doneCheckedAt: '2026-12-16T10:20:00.000Z',
      countdownPauses: [
        { pausedAt: '2026-12-16T10:04:12.000Z', resumedAt: '2026-12-16T10:06:40.000Z' },
        { pausedAt: '2026-12-16T10:10:01.000Z', resumedAt: '2026-12-16T10:11:15.000Z' },
      ],
    });
    assert.deepEqual(formatTaskPauseLines(item), [
      'ژمارەی وەستان: 2 جار',
      '1) وەستا: 13:04:12 — دەستی پێکردەوە: 13:06:40',
      '2) وەستا: 13:10:01 — دەستی پێکردەوە: 13:11:15',
    ]);

    const one = work({
      doneCheckedAt: '2026-12-16T10:20:00.000Z',
      countdownPauses: [{ pausedAt: '2026-12-16T10:04:12.000Z', resumedAt: null }],
    });
    assert.deepEqual(formatTaskPauseLines(one), [
      'ژمارەی وەستان: 1 جار',
      '1) وەستا: 13:04:12 — تا تەواوبوونی ئەرک نەگەڕایەوە',
    ]);
    assert.deepEqual(formatTaskPauseLines(work({})), []);
  });

  it('parses pause and resume callbacks', () => {
    assert.deepEqual(parsePointCallback('p:pz:b1:w9'), {
      kind: 'pause',
      branchId: 'b1',
      workId: 'w9',
    });
    assert.deepEqual(parsePointCallback('p:rs:b1:w9'), {
      kind: 'resume',
      branchId: 'b1',
      workId: 'w9',
    });
  });
});

