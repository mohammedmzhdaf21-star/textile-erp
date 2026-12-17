export type WorkClockState = {
  allowedSeconds: number | null;
  timerAccumulatedSeconds: number;
  timerRunningSince: string | null;
};

export function elapsedSeconds(work: WorkClockState, nowMs: number): number {
  const accumulated = Math.max(0, Math.floor(work.timerAccumulatedSeconds || 0));
  if (!work.timerRunningSince) return accumulated;
  const started = Date.parse(work.timerRunningSince);
  if (!Number.isFinite(started)) return accumulated;
  return accumulated + Math.max(0, Math.floor((nowMs - started) / 1000));
}

export function remainingSeconds(work: WorkClockState, nowMs: number): number | null {
  if (work.allowedSeconds == null) return null;
  return work.allowedSeconds - elapsedSeconds(work, nowMs);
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
