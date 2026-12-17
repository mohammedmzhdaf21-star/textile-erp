import {
  attendanceCameraBranchId,
  attendanceCameraWorkId,
  getAttendanceTimezone,
  getZonedParts,
  hasCompletedAttendanceToday,
  isAnyReminderMinute,
  isReminderDue,
  isReminderDueForEmployee,
  listEmployees,
  markReminderSent,
  resolveAttendanceChatId,
  todayAttendanceTitle,
  wasReminderSentToday,
} from './attendance.js';
import {
  formatAbsenteesOwnerMessage,
  markAbsentOwnerNotified,
  settleRecentAbsenceDays,
  wasAbsentOwnerNotified,
} from './attendanceAbsent.js';
import { saveAbsentReport } from './absentReports.js';
import { flushPendingAttendancePosts } from './attendanceNotify.js';
import { TelegramApi } from './api.js';
import { buildCameraUrl } from './cameraServer.js';
import { loadEnvKey } from './env.js';
import { notifyOwnerViaInfoBot } from './ownerNotify.js';
import { isApprovedPointMember } from './pointMembers.js';
import { pointCameraWebAppInline, pointHomeKeyboard } from './keyboards.js';

export type AttendanceSchedulerOptions = {
  api: TelegramApi;
  botToken: string;
  resolvePublicCameraUrl: () => string | null;
  /** Tick interval ms (default 20s). */
  intervalMs?: number;
  /** Injected clock for tests. */
  now?: () => Date;
};

export type ReminderSendResult = {
  sent: boolean;
  reason?:
    | 'already_sent'
    | 'already_completed'
    | 'not_approved'
    | 'not_due'
    | 'send_failed'
    | 'chat_unavailable';
  error?: string;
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

function isUnavailableChatError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return /chat not found|bot was blocked|user is deactivated|forbidden|PEER_ID_INVALID/i.test(
    msg
  );
}

export async function sendAttendanceReminderToUser(
  options: AttendanceSchedulerOptions,
  userId: number,
  opts?: {
    force?: boolean;
    /** Default true. Set false for Info-bot test pings that must not dedupe the day. */
    markSent?: boolean;
    now?: Date;
    /** Default true — skip users who are not approved Point members. */
    requireApproved?: boolean;
  }
): Promise<ReminderSendResult> {
  const now = opts?.now || options.now?.() || new Date();
  const markSent = opts?.markSent !== false;
  const requireApproved = opts?.requireApproved !== false;

  if (requireApproved && !isApprovedPointMember(userId)) {
    return { sent: false, reason: 'not_approved' };
  }
  if (!opts?.force && !isReminderDueForEmployee(userId, now)) {
    return { sent: false, reason: 'not_due' };
  }
  if (!opts?.force && wasReminderSentToday(userId, now)) {
    return { sent: false, reason: 'already_sent' };
  }
  if (hasCompletedAttendanceToday(userId, now)) {
    if (markSent) markReminderSent(userId, now);
    return { sent: false, reason: 'already_completed' };
  }

  const title = todayAttendanceTitle(now, undefined, userId);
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
        track: { kind: 'attendance' },
      });
    } else {
      await options.api.sendMessage(
        userId,
        [
          text,
          '',
          'CAMERA_WEBAPP_URL دانەنراوە — لە چاتی بۆت /start بکە و دووبارە هەوڵبدە.',
        ].join('\n'),
        { track: { kind: 'attendance' } }
      );
    }
    // Replace any sticky task reply keyboard with attendance-only (or tester full) home.
    try {
      await options.api.sendMessage(userId, 'مێنووی سەرەکی:', {
        reply_markup: pointHomeKeyboard({ userId }),
        track: { kind: 'attendance' },
      });
    } catch (keyboardError) {
      console.error('[attendance] home keyboard refresh failed for', userId, keyboardError);
    }
    if (markSent) markReminderSent(userId, now);
    return { sent: true };
  } catch (error) {
    console.error('[attendance] reminder send failed for', userId, error);
    const unavailable = isUnavailableChatError(error);
    // Permanent delivery failures: mark sent so catch-up does not hammer Telegram.
    if (unavailable && markSent) {
      markReminderSent(userId, now);
    }
    return {
      sent: false,
      reason: unavailable ? 'chat_unavailable' : 'send_failed',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function runAttendanceReminderPass(
  options: AttendanceSchedulerOptions,
  opts?: { force?: boolean; now?: Date; markSent?: boolean }
): Promise<{
  attempted: number;
  sent: number;
  results: Array<{ userId: number; name: string; result: ReminderSendResult }>;
}> {
  const now = opts?.now || options.now?.() || new Date();
  if (!opts?.force && !isReminderDue(now)) {
    return { attempted: 0, sent: 0, results: [] };
  }
  const employees = listEmployees().filter((employee) => isApprovedPointMember(employee.userId));
  let sent = 0;
  const results: Array<{ userId: number; name: string; result: ReminderSendResult }> = [];
  for (const employee of employees) {
    const result = await sendAttendanceReminderToUser(options, employee.userId, {
      force: opts?.force,
      markSent: opts?.markSent,
      now,
    });
    if (result.sent) sent += 1;
    results.push({ userId: employee.userId, name: employee.name, result });
  }
  return { attempted: employees.length, sent, results };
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
      if (isReminderDue(now)) {
        const result = await runAttendanceReminderPass(options, { now });
        if (result.attempted > 0 && (isAnyReminderMinute(now) || result.sent > 0)) {
          console.log(
            `[attendance] reminder pass attempted=${result.attempted} sent=${result.sent} tz=${getAttendanceTimezone()}`
          );
        }
      }
      // Catch up today (after 23:30) and any prior unsettled days (restart after midnight).
      const absResults = settleRecentAbsenceDays({ now, lookbackDays: 7 });
      for (const abs of absResults) {
        if (!abs.ran) continue;
        console.log(
          `[attendance] absent settle localDate=${abs.localDate} marked=${abs.marked.length} present=${abs.skippedPresent} alreadyAbsent=${abs.skippedAlreadyAbsent}`
        );
        if (wasAbsentOwnerNotified(abs.localDate)) continue;
        const absentees = abs.marked.map((m) => ({ userId: m.userId, name: m.name }));
        const text = formatAbsenteesOwnerMessage(abs.localDate, absentees);
        // Owner notices go through Info (control) bot only — never Point.
        const notify = await notifyOwnerViaInfoBot(text);
        saveAbsentReport({
          localDate: abs.localDate,
          absentees,
          notified: notify.sent,
        });
        if (notify.sent) {
          markAbsentOwnerNotified(abs.localDate);
        } else if (notify.reason === 'no_owner' || notify.reason === 'no_control_token') {
          // Nothing to retry against — avoid hammering every tick.
          markAbsentOwnerNotified(abs.localDate);
          console.error('[attendance] absent owner notify skipped', notify.reason);
        } else {
          console.error('[attendance] absent owner notify failed', notify.reason);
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
