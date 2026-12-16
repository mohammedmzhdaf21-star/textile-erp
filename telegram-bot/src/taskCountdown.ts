import type { WorkItem } from './erakekan.js';
import { formatTaskDurationLabel } from './taskDuration.js';

export const ACTIVATE_TASK_LABEL = 'چالاککردن';

function pausedSecondsUntil(work: WorkItem, until: Date): number {
  const closed = Math.max(0, Math.floor(work.pausedSeconds || 0));
  if (!work.pausedAt) return closed;
  const started = Date.parse(work.pausedAt);
  if (!Number.isFinite(started)) return closed;
  return closed + Math.max(0, Math.floor((until.getTime() - started) / 1000));
}

/** Working seconds since activate. Paused intervals are excluded. */
export function workingElapsedSeconds(work: WorkItem, now = new Date()): number | null {
  if (!work.activatedAt) return null;
  const started = Date.parse(work.activatedAt);
  if (!Number.isFinite(started)) return null;
  const wall = Math.max(0, Math.floor((now.getTime() - started) / 1000));
  return Math.max(0, wall - pausedSecondsUntil(work, now));
}

/** Signed remaining seconds. Negative means overtime. Frozen while paused. */
export function remainingCountdownSeconds(work: WorkItem, now = new Date()): number | null {
  if (!work.activatedAt || work.durationSeconds == null || work.durationSeconds <= 0) return null;
  const elapsed = workingElapsedSeconds(work, now);
  if (elapsed == null) return null;
  return work.durationSeconds - elapsed;
}

export function formatCountdownClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`;
  return `${pad(minutes)}:${pad(secs)}`;
}

/** Overtime clock, e.g. `-01:23` or `-1:30:00`. */
export function formatOvertimeClock(overtimeSeconds: number): string {
  return `-${formatCountdownClock(Math.abs(Math.floor(overtimeSeconds)))}`;
}

/**
 * Telegram chat messages cannot color text. HTML/Markdown support bold and
 * similar styles only. Overtime is marked with the red circle emoji plus a
 * leading minus, which every client can show.
 */
export const OVERTIME_COUNTDOWN_PREFIX = '🔴';

export function formatTaskCountdownMessage(work: WorkItem, now = new Date()): string {
  const remaining = remainingCountdownSeconds(work, now);
  const expected = formatTaskDurationLabel(work.durationSeconds) || 'ماوە: دانەنراوە';
  const overtime = remaining != null && remaining < 0;
  const clock =
    remaining == null
      ? '--:--'
      : overtime
        ? formatOvertimeClock(remaining)
        : formatCountdownClock(remaining);
  const timeLine = overtime
    ? `${OVERTIME_COUNTDOWN_PREFIX} کاتی زیادە: ${clock}`
    : remaining === 0
      ? 'ماوەی ماوە: 00:00'
      : `ماوەی ماوە: ${clock}`;
  const paused = Boolean(work.pausedAt);
  const statusLine = paused
    ? 'ژمێریار وەستاوە. کاتی وەستان ناژمێردرێت. بۆ بەردەوامبوون «دەستپێکردنەوەی ژمێریار» دابگرە.'
    : overtime
      ? 'کاتی دیاریکراو تێپەڕی. ژمێریار بە نەرێنی بەردەوامە.'
      : remaining === 0
        ? 'کاتی دیاریکراو تەواو بوو. دەتوانیت «تەواوبوونی ئەرک» دابگریت.'
        : 'ئەم پەیامە هەر چرکەیەک نوێ دەبێتەوە.';
  const lines = [
    '⏱ ژمێریاری ئەرک',
    `ئەرک: ${work.title}`,
    expected,
    timeLine,
    statusLine,
    '',
    'کاتێک کار تەواو بوو «تەواوبوونی ئەرک» دابگرە، پاشان وێنەی دوای بنێرە.',
  ];
  return lines.join('\n');
}

/** Working seconds from activate to finish. Finish is doneCheckedAt, else completedAt. Paused time is excluded. */
export function taskElapsedSeconds(work: WorkItem): number | null {
  if (!work.activatedAt) return null;
  const finishRaw = work.doneCheckedAt || work.completedAt;
  if (!finishRaw) return null;
  const finish = new Date(finishRaw);
  if (!Number.isFinite(finish.getTime())) return null;
  return workingElapsedSeconds(work, finish);
}

/** Lines for the group completion caption. Empty when activate/finish times are missing. */
export function formatTaskElapsedLines(work: WorkItem): string[] {
  const elapsed = taskElapsedSeconds(work);
  if (elapsed == null) return [];
  const lines = [`کاتی کارکردن: ${formatCountdownClock(elapsed)}`];
  if (work.durationSeconds != null && work.durationSeconds > 0) {
    lines.push(`ماوەی دیاریکراو: ${formatCountdownClock(work.durationSeconds)}`);
    const overtime = elapsed - work.durationSeconds;
    if (overtime > 0) {
      lines.push(`🔴 کاتی زیادە: ${formatCountdownClock(overtime)}`);
    }
  }
  return lines;
}

export function missingDurationActivateMessage(): string {
  return [
    'ناتوانرێت ئەرک چالاک بکرێت.',
    'ماوەی ئەم ئەرکە دانەنراوە.',
    'خاوەن دەبێت لە بۆتی زانیاری ماوە دابنێت، پاشان دووبارە «چالاککردن» دابگرە.',
  ].join('\n');
}
