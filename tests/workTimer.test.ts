import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allowedSecondsFromMinutes,
  elapsedSeconds,
  fallbackPausedSeconds,
  formatClock,
  parseTimerMarks,
  pauseTimer,
  pausedSecondsFromMarks,
  playTimer,
  remainingSeconds,
} from '../src/lib/workTimer';

const start = '2026-12-17T10:00:00.000Z';
const startMs = Date.parse(start);

describe('task countdown', () => {
  it('counts down while playing and goes negative after zero', () => {
    const playing = playTimer(
      { allowedSeconds: 90, accumulatedSeconds: 0, runningSince: null },
      start
    );
    assert.equal(remainingSeconds(playing, startMs + 30_000), 60);
    assert.equal(formatClock(60), '01:00');
    assert.equal(remainingSeconds(playing, startMs + 90_000), 0);
    assert.equal(remainingSeconds(playing, startMs + 95_000), -5);
    assert.equal(formatClock(-5), '-00:05');
  });

  it('pauses the clock and resumes without losing the used time', () => {
    const playing = { allowedSeconds: 120, accumulatedSeconds: 0, runningSince: start };
    const paused = pauseTimer(playing, startMs + 40_000);
    assert.equal(paused.runningSince, null);
    assert.equal(paused.accumulatedSeconds, 40);
    assert.equal(remainingSeconds(paused, startMs + 90_000), 80);

    const again = playTimer(paused, '2026-12-17T10:02:00.000Z');
    assert.equal(elapsedSeconds(again, Date.parse('2026-12-17T10:02:10.000Z')), 50);
    assert.equal(remainingSeconds(again, Date.parse('2026-12-17T10:02:10.000Z')), 70);
  });

  it('adds up the paused gaps between play and pause', () => {
    const marks = parseTimerMarks([
      { action: 'play', at: '2026-12-17T10:00:00.000Z', elapsedSeconds: 0 },
      { action: 'pause', at: '2026-12-17T10:01:00.000Z', elapsedSeconds: 60 },
      { action: 'play', at: '2026-12-17T10:04:00.000Z', elapsedSeconds: 60 },
      { action: 'pause', at: '2026-12-17T10:06:00.000Z', elapsedSeconds: 180 },
    ]);
    assert.equal(pausedSecondsFromMarks(marks, '2026-12-17T10:06:00.000Z'), 180);
    assert.equal(
      fallbackPausedSeconds({
        playedSeconds: 180,
        startedAt: '2026-12-17T10:00:00.000Z',
        finishedAt: '2026-12-17T10:06:00.000Z',
      }),
      180
    );
  });

  it('rejects a time limit outside 1 minute to 12 hours', () => {
    assert.equal(allowedSecondsFromMinutes(30), 1800);
    assert.throws(() => allowedSecondsFromMinutes(0), /MINUTES_INVALID/);
    assert.throws(() => allowedSecondsFromMinutes(12 * 60 + 1), /MINUTES_INVALID/);
  });
});
