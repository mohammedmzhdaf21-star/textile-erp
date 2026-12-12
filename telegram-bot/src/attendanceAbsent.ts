import {
  ATTENDANCE_DAY_CLOSE,
  getAttendanceTimezone,
  getCompletionForDate,
  getEmployee,
  getZonedParts,
  isPastAttendanceDayClose,
  listEmployees,
  readAttendanceStore,
  todayAttendanceTitle,
  upsertAttendanceCompletion,
  writeAttendanceStore,
  type AttendanceCompletion,
  type AttendanceEmployee,
} from './attendance.js';
import { resolvePersonDisplayName } from './displayName.js';
import { addLocalDays } from './latenessReport.js';
import { readControlOwner } from './owner.js';
import { isApprovedPointMember, listPointMembers } from './pointMembers.js';
import { reverseAttendancePointsForDay } from './points.js';
import { getShiftSchedule, isAfternoonShiftDay } from './shiftSchedule.js';

/**
 * First Asia/Baghdad local date where absent tracking is valid.
 * Catch-up must never invent absences before this feature shipped.
 */
export const ABSENT_TRACKING_START = '2026-12-09';

export function isAbsentTrackingDate(localDate: string): boolean {
  return Boolean(localDate) && localDate >= ABSENT_TRACKING_START;
}

/** UTC instant for noon on a local calendar day (stable weekday in attendance TZ). */
function localDateNoonUtc(localDate: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate.trim());
  if (!m) throw new Error(`ڕێکەوتی نادروست: ${localDate}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
}

/**
 * Wall-clock localDate + HH:MM:SS → UTC (Asia/Baghdad), same algorithm as adjust helper.
 */
function zonedLocalDateTimeToUtc(
  localDate: string,
  hour: number,
  minute: number,
  second = 0,
  timeZone = getAttendanceTimezone()
): Date {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate.trim());
  if (!dateMatch) throw new Error(`ڕێکەوتی نادروست: ${localDate}`);
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  let utc = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 4; i += 1) {
    const parts = getZonedParts(new Date(utc), timeZone);
    const wantMin = hour * 60 + minute;
    const gotMin = parts.hour * 60 + parts.minute;
    if (parts.localDate === localDate && gotMin === wantMin && parts.second === second) {
      return new Date(utc);
    }
    const dayDelta =
      parts.localDate < localDate ? 1 : parts.localDate > localDate ? -1 : 0;
    const minuteDelta = wantMin - gotMin + dayDelta * 24 * 60;
    const secondDelta = second - parts.second;
    utc += (minuteDelta * 60 + secondDelta) * 1000;
  }
  return new Date(utc);
}

function ownerUserId(): number | null {
  const configured = process.env.TELEGRAM_CONTROL_OWNER_ID?.trim();
  if (configured && Number.isFinite(Number(configured))) return Number(configured);
  const owner = readControlOwner();
  if (!owner) return null;
  const id = Number(owner.telegramUserId);
  return Number.isFinite(id) ? id : null;
}

function displayName(userId: number): string {
  const employee = getEmployee(userId);
  if (employee?.name?.trim()) return employee.name.trim();
  const member = listPointMembers().find((m) => m.userId === userId);
  return (
    resolvePersonDisplayName({
      registeredName: member?.name,
      username: member?.username,
      fallbackId: userId,
    }) || String(userId)
  );
}

/**
 * Whether this employee was expected to attend on `localDate`.
 *
 * Assumptions:
 * - Control owner never marked absent.
 * - Employees with a shift-schedule entry are expected only on those weekdays
 *   (afternoon days = their working days; other weekdays = no absent record).
 * - Employees without a shift schedule are expected every calendar day (morning).
 * - Only registered attendance employees who are approved Point members.
 */
export function isEmployeeExpectedOnDate(
  userId: number,
  localDate: string,
  timeZone = getAttendanceTimezone()
): boolean {
  const ownerId = ownerUserId();
  if (ownerId != null && userId === ownerId) return false;
  if (!getEmployee(userId)) return false;
  if (!isApprovedPointMember(userId)) return false;

  const sample = localDateNoonUtc(localDate);
  const schedule = getShiftSchedule(userId);
  if (schedule && schedule.weekdays.length > 0) {
    return isAfternoonShiftDay(userId, sample, timeZone);
  }
  return true;
}

export function listExpectedEmployeesForDate(
  localDate: string,
  timeZone = getAttendanceTimezone()
): AttendanceEmployee[] {
  return listEmployees()
    .filter((employee) => isEmployeeExpectedOnDate(employee.userId, localDate, timeZone))
    .sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
}

export function buildAbsentCompletion(input: {
  userId: number;
  localDate: string;
  timeZone?: string;
  now?: Date;
}): AttendanceCompletion {
  const timeZone = input.timeZone || getAttendanceTimezone();
  const now = input.now || new Date();
  const closeAt = zonedLocalDateTimeToUtc(
    input.localDate,
    ATTENDANCE_DAY_CLOSE.hour,
    ATTENDANCE_DAY_CLOSE.minute,
    0,
    timeZone
  );
  const name = displayName(input.userId);
  const username =
    getEmployee(input.userId)?.username ??
    listPointMembers().find((m) => m.userId === input.userId)?.username ??
    null;
  return {
    userId: input.userId,
    name,
    username,
    title: todayAttendanceTitle(closeAt, timeZone, input.userId),
    at: closeAt.toISOString(),
    localDate: input.localDate,
    localTime: `${String(ATTENDANCE_DAY_CLOSE.hour).padStart(2, '0')}:${String(ATTENDANCE_DAY_CLOSE.minute).padStart(2, '0')}:00`,
    late: false,
    absent: true,
    photoPath: null,
    clientUploadId: `absent_${input.localDate}`,
    groupPostedAt: null,
    groupMessageId: null,
    workBranchId: null,
    workBranchName: null,
    workBranchAt: null,
    adjustedAt: null,
    adjustedBy: null,
    adjustedFromLocalTime: null,
    adjustedNote: `غایب تۆمارکرا لە ${now.toISOString()}`,
  };
}

export type SettleAbsencesResult = {
  localDate: string;
  ran: boolean;
  alreadySettled: boolean;
  tooEarly: boolean;
  marked: AttendanceCompletion[];
  skippedPresent: number;
  skippedAlreadyAbsent: number;
  ownerNotified: boolean;
};

/**
 * After 23:30 Asia/Baghdad: mark expected employees without a present selfie as absent.
 * Idempotent via `absentSettledDates`. Safe to call on every scheduler tick / restart.
 */
export function settleDailyAbsences(options?: {
  now?: Date;
  timeZone?: string;
  /** Force a specific local date (tests). */
  forceDate?: string;
  /** Skip the 23:30 gate (tests). */
  force?: boolean;
}): SettleAbsencesResult {
  const timeZone = options?.timeZone || getAttendanceTimezone();
  const now = options?.now || new Date();
  const { localDate: today } = getZonedParts(now, timeZone);
  const localDate = options?.forceDate || today;

  const empty = (extra: Partial<SettleAbsencesResult>): SettleAbsencesResult => ({
    localDate,
    ran: false,
    alreadySettled: false,
    tooEarly: false,
    marked: [],
    skippedPresent: 0,
    skippedAlreadyAbsent: 0,
    ownerNotified: false,
    ...extra,
  });

  if (!isAbsentTrackingDate(localDate)) {
    return empty({ tooEarly: false, alreadySettled: false });
  }

  if (!options?.force && localDate === today && !isPastAttendanceDayClose(now, timeZone)) {
    return empty({ tooEarly: true });
  }

  const store = readAttendanceStore();
  const settled = store.absentSettledDates || [];
  if (settled.includes(localDate)) {
    return empty({ alreadySettled: true });
  }

  const expected = listExpectedEmployeesForDate(localDate, timeZone);
  const marked: AttendanceCompletion[] = [];
  let skippedPresent = 0;
  let skippedAlreadyAbsent = 0;

  for (const employee of expected) {
    const existing = getCompletionForDate(employee.userId, localDate);
    if (existing && !existing.absent) {
      skippedPresent += 1;
      continue;
    }
    if (existing?.absent) {
      skippedAlreadyAbsent += 1;
      continue;
    }
    const completion = buildAbsentCompletion({
      userId: employee.userId,
      localDate,
      timeZone,
      now,
    });
    upsertAttendanceCompletion(completion);
    // Undo any mandatory-miss points settled earlier at 23:00 — absent is not late.
    reverseAttendancePointsForDay(employee.userId, localDate);
    marked.push(completion);
  }

  const next = readAttendanceStore();
  const dates = [...(next.absentSettledDates || [])];
  if (!dates.includes(localDate)) dates.push(localDate);
  next.absentSettledDates = dates.slice(-400);
  writeAttendanceStore(next);

  return {
    localDate,
    ran: true,
    alreadySettled: false,
    tooEarly: false,
    marked,
    skippedPresent,
    skippedAlreadyAbsent,
    ownerNotified: false,
  };
}

/**
 * Catch up any local days whose 23:30 window has already passed (including
 * yesterday when the bot restarts after midnight). Idempotent per day.
 */
export function settleRecentAbsenceDays(options?: {
  now?: Date;
  timeZone?: string;
  /** How many calendar days back from today to consider (default 7). */
  lookbackDays?: number;
}): SettleAbsencesResult[] {
  const timeZone = options?.timeZone || getAttendanceTimezone();
  const now = options?.now || new Date();
  const lookback = Math.max(1, Math.min(31, options?.lookbackDays ?? 7));
  const { localDate: today } = getZonedParts(now, timeZone);
  const results: SettleAbsencesResult[] = [];

  for (let offset = lookback; offset >= 0; offset -= 1) {
    const localDate = addLocalDays(today, -offset);
    if (!isAbsentTrackingDate(localDate)) continue;
    const isToday = localDate === today;
    if (isToday && !isPastAttendanceDayClose(now, timeZone)) continue;
    // Past days (on/after tracking start) are eligible; today only after 23:30.
    const result = settleDailyAbsences({
      now,
      timeZone,
      forceDate: localDate,
      // Past days: skip the "too early today" gate inside settleDailyAbsences.
      force: !isToday,
    });
    results.push(result);
  }
  return results;
}

export type PurgedAbsentRecord = {
  localDate: string;
  userId: number;
  name: string;
};

/**
 * Remove absent placeholder completions before ABSENT_TRACKING_START (or `beforeDate`).
 * Also drops matching dates from absentSettledDates / absentOwnerNotifiedDates.
 * Present (non-absent) completions are never touched.
 */
export function purgeAbsentRecordsBefore(options?: {
  /** Exclusive upper bound — defaults to ABSENT_TRACKING_START. */
  beforeDate?: string;
  dryRun?: boolean;
}): {
  beforeDate: string;
  dryRun: boolean;
  removed: PurgedAbsentRecord[];
  settledDatesRemoved: string[];
  ownerNotifiedDatesRemoved: string[];
} {
  const beforeDate = options?.beforeDate || ABSENT_TRACKING_START;
  const dryRun = Boolean(options?.dryRun);
  const store = readAttendanceStore();
  const removed: PurgedAbsentRecord[] = [];

  for (const localDate of Object.keys(store.completions || {})) {
    if (localDate >= beforeDate) continue;
    const day = store.completions[localDate];
    if (!day) continue;
    for (const [key, completion] of Object.entries(day)) {
      if (!completion?.absent) continue;
      removed.push({
        localDate,
        userId: completion.userId,
        name: completion.name || key,
      });
      if (!dryRun) {
        delete day[key];
      }
    }
    if (!dryRun && day && Object.keys(day).length === 0) {
      delete store.completions[localDate];
    }
  }

  const settledDatesRemoved = (store.absentSettledDates || []).filter((d) => d < beforeDate);
  const ownerNotifiedDatesRemoved = (store.absentOwnerNotifiedDates || []).filter(
    (d) => d < beforeDate
  );
  if (!dryRun) {
    store.absentSettledDates = (store.absentSettledDates || []).filter((d) => d >= beforeDate);
    store.absentOwnerNotifiedDates = (store.absentOwnerNotifiedDates || []).filter(
      (d) => d >= beforeDate
    );
    writeAttendanceStore(store);
  }

  removed.sort((a, b) =>
    a.localDate === b.localDate ? a.userId - b.userId : a.localDate.localeCompare(b.localDate)
  );
  return {
    beforeDate,
    dryRun,
    removed,
    settledDatesRemoved,
    ownerNotifiedDatesRemoved,
  };
}

export function markAbsentOwnerNotified(localDate: string): void {
  const store = readAttendanceStore();
  const dates = [...(store.absentOwnerNotifiedDates || [])];
  if (!dates.includes(localDate)) dates.push(localDate);
  store.absentOwnerNotifiedDates = dates.slice(-400);
  writeAttendanceStore(store);
}

export function wasAbsentOwnerNotified(localDate: string): boolean {
  return (readAttendanceStore().absentOwnerNotifiedDates || []).includes(localDate);
}

export function formatAbsenteesOwnerMessage(
  localDate: string,
  absentees: Array<{ userId: number; name: string }>
): string {
  if (absentees.length === 0) {
    return [
      `✅ داخستنی ئامادەبوون (${localDate})`,
      'هیچ غایبێک نەبوو — هەموو چاوەڕوانکراوەکان سێڵفیان نارد.',
    ].join('\n');
  }
  return [
    `📋 غایبانی ئامادەبوون — ${localDate}`,
    `دوای ${ATTENDANCE_DAY_CLOSE.hour}:${String(ATTENDANCE_DAY_CLOSE.minute).padStart(2, '0')} (بەغدا) کاتی ئامادەبوون داخرا.`,
    '',
    ...absentees.map((a, i) => `${i + 1}. ${a.name}`),
    '',
    'دەتوانیت لە «ڕێکخستنی کاتی ئامادەبوون» غایب بگۆڕیت بۆ ئامادەبوون.',
  ].join('\n');
}
