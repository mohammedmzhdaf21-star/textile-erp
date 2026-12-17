import { isTasksEnabled } from './features.js';
import { settleMandatoryMisses } from './points.js';

export type PointsSchedulerOptions = {
  intervalMs?: number;
  now?: () => Date;
};

/** Background ticker: after 23:00 Asia/Baghdad, settle mandatory point deductions once/day. */
export function startPointsScheduler(options: PointsSchedulerOptions = {}): NodeJS.Timeout {
  const intervalMs = options.intervalMs ?? 60_000;
  console.log(`[points] scheduler started (mandatory cutoff 23:00 Asia/Baghdad, every ${intervalMs}ms)`);

  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    try {
      // Global tasks flag only — never settle while OFF (would deduct real employees).
      if (!isTasksEnabled()) return;
      const now = options.now?.() || new Date();
      const result = settleMandatoryMisses({ now });
      if (result.deducted > 0) {
        console.log(
          `[points] settled mandatory misses localDate=${result.localDate} entries=${result.deducted}`
        );
      }
    } catch (error) {
      console.error('[points] scheduler tick failed', error);
    } finally {
      running = false;
    }
  };

  void tick();
  return setInterval(tick, intervalMs);
}
