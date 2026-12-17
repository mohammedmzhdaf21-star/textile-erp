/** Live task clock: counts down, then keeps going negative. Pause freezes it. */

export type WorkTimer = {
  allowedSeconds: number | null;
  accumulatedSeconds: number;
  runningSince: string | null;
};

export const WORK_TIMER_MIN_MINUTES = 1;
export const WORK_TIMER_MAX_MINUTES = 12 * 60;

export function allowedSecondsFromMinutes(minutes: number): number {
  if (!Number.isInteger(minutes) || minutes < WORK_TIMER_MIN_MINUTES || minutes > WORK_TIMER_MAX_MINUTES) {
    throw new Error('MINUTES_INVALID');
  }
  return minutes * 60;
}

export function elapsedSeconds(timer: WorkTimer, nowMs: number): number {
  const accumulated = Math.max(0, Math.floor(timer.accumulatedSeconds || 0));
  if (!timer.runningSince) return accumulated;
  const started = Date.parse(timer.runningSince);
  if (!Number.isFinite(started)) return accumulated;
  return accumulated + Math.max(0, Math.floor((nowMs - started) / 1000));
}

export function remainingSeconds(timer: WorkTimer, nowMs: number): number | null {
  if (timer.allowedSeconds == null) return null;
  return timer.allowedSeconds - elapsedSeconds(timer, nowMs);
}

export function playTimer(timer: WorkTimer, nowIso: string): WorkTimer {
  if (timer.runningSince) return timer;
  return { ...timer, runningSince: nowIso };
}

export function pauseTimer(timer: WorkTimer, nowMs: number): WorkTimer {
  return {
    allowedSeconds: timer.allowedSeconds,
    accumulatedSeconds: elapsedSeconds(timer, nowMs),
    runningSince: null,
  };
}

export type TimerMark = {
  action: 'play' | 'pause';
  at: string;
  elapsedSeconds: number;
};

export function parseTimerMarks(value: unknown): TimerMark[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const action = row.action === 'play' || row.action === 'pause' ? row.action : null;
    const at = typeof row.at === 'string' ? row.at : '';
    const elapsedSeconds = typeof row.elapsedSeconds === 'number' ? Math.max(0, Math.floor(row.elapsedSeconds)) : null;
    if (!action || !Number.isFinite(Date.parse(at)) || elapsedSeconds == null) return [];
    return [{ action, at, elapsedSeconds }];
  });
}

/** Seconds the clock stayed paused between a pause and the next play, or until the task was finished. */
export function pausedSecondsFromMarks(marks: TimerMark[], finishedAt?: string | null): number {
  const ordered = marks.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let paused = 0;
  for (let index = 0; index < ordered.length; index += 1) {
    const mark = ordered[index]!;
    if (mark.action !== 'pause') continue;
    const next = ordered[index + 1];
    const end = next ? Date.parse(next.at) : finishedAt ? Date.parse(finishedAt) : Number.NaN;
    const start = Date.parse(mark.at);
    if (Number.isFinite(end) && end > start) paused += Math.floor((end - start) / 1000);
  }
  return paused;
}

/** For a finished task that has no saved pause and play marks. */
export function fallbackPausedSeconds(input: {
  playedSeconds: number;
  startedAt?: string | null;
  finishedAt?: string | null;
}): number | null {
  if (!input.startedAt || !input.finishedAt) return null;
  const span = Math.floor((Date.parse(input.finishedAt) - Date.parse(input.startedAt)) / 1000);
  if (!Number.isFinite(span) || span < 0) return null;
  return Math.max(0, span - Math.max(0, Math.floor(input.playedSeconds)));
}

export function formatClock(totalSeconds: number): string {
  const sign = totalSeconds < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(totalSeconds));
  const hours = Math.floor(abs / 3600);
  const minutes = Math.floor((abs % 3600) / 60);
  const seconds = abs % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) return `${sign}${hours}:${mm}:${ss}`;
  return `${sign}${mm}:${ss}`;
}
