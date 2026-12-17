export type WorkTimer = {
  allowedSeconds: number | null;
  accumulatedSeconds: number;
  runningSince: string | null;
};

export function allowedSecondsFromMinutes(minutes: number): number {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 12 * 60) {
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

export function timerReport(timer: WorkTimer, nowMs: number): string {
  if (timer.allowedSeconds == null) return '';
  const used = elapsedSeconds(timer, nowMs);
  const remaining = timer.allowedSeconds - used;
  const result = remaining < 0 ? `${formatClock(Math.abs(remaining))} تێپەڕیوە` : `${formatClock(remaining)} ماوە`;
  return [
    `کات: ${formatClock(remaining)}`,
    `دیاریکراو: ${formatClock(timer.allowedSeconds)}`,
    `بەکارهێنراو: ${formatClock(used)}`,
    result,
  ].join('\n');
}
