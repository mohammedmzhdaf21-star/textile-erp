import {
  attendanceCameraBranchId,
  attendanceCameraWorkId,
  getAttendanceTimezone,
  getZonedParts,
  hasCompletedAttendanceToday,
  isReminderMinute,
  listEmployees,
  markReminderSent,
  resolveAttendanceChatId,
  todayAttendanceTitle,
  wasReminderSentToday,
} from './attendance.js';
import { flushPendingAttendancePosts } from './attendanceNotify.js';
import { TelegramApi } from './api.js';
import { buildCameraUrl } from './cameraServer.js';
import { loadEnvKey } from './env.js';
import { pointCameraWebAppInline } from './keyboards.js';

export type AttendanceSchedulerOptions = {
  api: TelegramApi;
  botToken: string;
  resolvePublicCameraUrl: () => string | null;
  /** Tick interval ms (default 20s). */
  intervalMs?: number;
  /** Injected clock for tests. */
  now?: () => Date;
};

function reminderText(title: string): string {
  return [
    '⏰ بیرخستنەوەی ئامادەبوون',
    `ئەرک: ${title}`,
    '',
    'تکایە سێڵفی لە کاتدا بنێرە (تەنها کامێرای پێشەوە — گەلەری قەدەغەیە).',
    'دوگمەی خوارەوە دابگرە:',
  ].join('\n');
}

export async function sendAttendanceReminderToUser(
  options: AttendanceSchedulerOptions,
  userId: number,
  opts?: { force?: boolean; now?: Date }
): Promise<{ sent: boolean; reason?: string }> {
  const now = opts?.now || options.now?.() || new Date();
  if (!opts?.force && wasReminderSentToday(userId, now)) {
    return { sent: false, reason: 'already_sent' };
  }
  if (hasCompletedAttendanceToday(userId, now)) {
    markReminderSent(userId, now);
    return { sent: false, reason: 'already_completed' };
  }

  const title = todayAttendanceTitle(now);
  const { localDate } = getZonedParts(now);
  const publicUrl = options.resolvePublicCameraUrl();
  const text = reminderText(title);

  try {
    if (publicUrl) {
      const url = buildCameraUrl(
        publicUrl,
        attendanceCameraBranchId(),
        attendanceCameraWorkId(localDate),
        'attendance',
        { userId, botToken: options.botToken }
      );
      await options.api.sendMessage(userId, text, {
        reply_markup: pointCameraWebAppInline(url, 'attendance'),
      });
    } else {
      await options.api.sendMessage(
        userId,
        [
          text,
          '',
          'CAMERA_WEBAPP_URL دانەنراوە — لە چاتی بۆت /start بکە و دووبارە هەوڵبدە.',
        ].join('\n')
      );
    }
    markReminderSent(userId, now);
    return { sent: true };
  } catch (error) {
    console.error('[attendance] reminder send failed for', userId, error);
    return { sent: false, reason: 'send_failed' };
  }
}

export async function runAttendanceReminderPass(
  options: AttendanceSchedulerOptions,
  opts?: { force?: boolean; now?: Date }
): Promise<{ attempted: number; sent: number }> {
  const now = opts?.now || options.now?.() || new Date();
  if (!opts?.force && !isReminderMinute(now)) {
    return { attempted: 0, sent: 0 };
  }
  const employees = listEmployees();
  let sent = 0;
  for (const employee of employees) {
    const result = await sendAttendanceReminderToUser(options, employee.userId, {
      force: opts?.force,
      now,
    });
    if (result.sent) sent += 1;
  }
  return { attempted: employees.length, sent };
}

/** Start background ticker. Safe to call once from index. */
export function startAttendanceScheduler(options: AttendanceSchedulerOptions): NodeJS.Timeout {
  const intervalMs = options.intervalMs ?? 20_000;
  console.log(
    `[attendance] scheduler started (tz=${getAttendanceTimezone()}, every ${intervalMs}ms)`
  );
  const { chatId, source } = resolveAttendanceChatId();
  if (!chatId) {
    console.error(
      '[attendance] No attendance group linked yet — selfies queue until /attendance_link (or ATTENDANCE_CHAT_ID).'
    );
  } else {
    console.log(`[attendance] selfie destination: ${source}`);
  }

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await flushPendingAttendancePosts(options.api);
      const now = options.now?.() || new Date();
      if (isReminderMinute(now)) {
        const result = await runAttendanceReminderPass(options, { now });
        if (result.attempted > 0) {
          console.log(
            `[attendance] reminder pass attempted=${result.attempted} sent=${result.sent} tz=${getAttendanceTimezone()}`
          );
        }
      }
    } catch (error) {
      console.error('[attendance] scheduler tick failed', error);
    } finally {
      running = false;
    }
  };

  void tick();
  return setInterval(() => {
    void tick();
  }, intervalMs);
}

export function resolveCameraPublicUrlForAttendance(): string | null {
  return (
    loadEnvKey('CAMERA_WEBAPP_URL') ||
    loadEnvKey('TELEGRAM_CAMERA_WEBAPP_URL') ||
    process.env.CAMERA_WEBAPP_URL ||
    null
  );
}

export { deliverAttendanceSelfie, flushPendingAttendancePosts } from './attendanceNotify.js';
