import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isGenericPlaceholderName, resolvePersonDisplayName } from './displayName.js';
import { loadEnvKey } from './env.js';
import { readControlOwner } from './owner.js';
import {
  AFTERNOON_DEADLINE,
  AFTERNOON_REMINDER,
  ATTENDANCE_TITLE_AFTERNOON,
  getShiftSchedule,
  hasAnyAfternoonShiftToday,
  isAfternoonShiftDay,
} from './shiftSchedule.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const defaultStorePath = path.join(dataDir, 'attendance.json');

/** Weekday (Sun–Thu) morning attendance title — must match info-bot store titles. */
export const ATTENDANCE_TITLE_WEEKDAY = 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت';
/** Friday morning attendance title. */
export const ATTENDANCE_TITLE_FRIDAY = 'کاتژمێر 9:30 ی بەیانی لە دەوام بیت';
/** Afternoon shift title (16:00) for employees with a configured shift day. */
export { ATTENDANCE_TITLE_AFTERNOON };

export type AttendanceEmployee = {
  userId: number;
  username: string | null;
  name: string;
  registeredAt: string;
  lastSeenAt: string;
};

export type AttendanceCompletion = {
  userId: number;
  name: string;
  username: string | null;
  title: string;
  at: string;
  localDate: string;
  localTime: string;
  late: boolean;
  photoPath: string | null;
  clientUploadId: string | null;
  /** ISO when the selfie was successfully posted to the attendance group. */
  groupPostedAt?: string | null;
  groupMessageId?: number | null;
  /** Branch the employee will work in today (chosen after selfie). */
  workBranchId?: string | null;
  workBranchName?: string | null;
  workBranchAt?: string | null;
  /**
   * Actual selfie / photo capture instant (ISO). Frozen on first owner adjust so
   * `at` can move earlier while the photo timestamp stays auditable.
   */
  originalAt?: string | null;
  /** Wall-clock (Asia/Baghdad) of the selfie photo, HH:MM:SS. */
  originalLocalTime?: string | null;
  /** Owner corrected the recorded attendance time (photo may be later). */
  adjustedAt?: string | null;
  adjustedBy?: number | null;
  adjustedFromLocalTime?: string | null;
  adjustedNote?: string | null;
  /**
   * Marked absent at 23:30 close when expected but no selfie.
   * Not late; excluded from lateness minutes; convertible by owner adjust.
   */
  absent?: boolean;
};

export type AttendancePendingPost = {
  id: string;
  createdAt: string;
  completion: AttendanceCompletion;
  photoPath: string | null;
  attempts?: number;
  nextAttemptAt?: string | null;
  lastError?: string | null;
  ownerNotifiedAt?: string | null;
};

export type AttendanceStore = {
  employees: Record<string, AttendanceEmployee>;
  /** localDate → userId → ISO sent-at */
  remindersSent: Record<string, Record<string, string>>;
  /** localDate → userId → completion */
  completions: Record<string, Record<string, AttendanceCompletion>>;
  log: AttendanceCompletion[];
  pendingPosts: AttendancePendingPost[];
  /** localDates whose 23:30 absent sweep already ran (idempotent catch-up). */
  absentSettledDates?: string[];
  /** localDates where owner already got the absentees DM. */
  absentOwnerNotifiedDates?: string[];
};

let storePathOverride: string | null = null;

export function setAttendanceStorePathForTests(next: string | null) {
  storePathOverride = next;
}

export function getAttendanceStorePath() {
  return resolveStorePath();
}

function resolveStorePath() {
  return storePathOverride || defaultStorePath;
}

function emptyStore(): AttendanceStore {
  return {
    employees: {},
    remindersSent: {},
    completions: {},
    log: [],
    pendingPosts: [],
    absentSettledDates: [],
    absentOwnerNotifiedDates: [],
  };
}

function ensureDataDir() {
  const dir = path.dirname(resolveStorePath());
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function writeStore(store: AttendanceStore): AttendanceStore {
  ensureDataDir();
  const storePath = resolveStorePath();
  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, storePath);
  return store;
}

/** Persist a full attendance store (used by owner adjust-time flow). */
export function writeAttendanceStore(store: AttendanceStore): AttendanceStore {
  return writeStore(store);
}

/** Upsert one day's completion and keep log/pending in sync. */
export function upsertAttendanceCompletion(
  completion: AttendanceCompletion
): AttendanceCompletion {
  const store = readAttendanceStore();
  const localDate = completion.localDate;
  const key = String(completion.userId);
  if (!store.completions[localDate]) store.completions[localDate] = {};
  store.completions[localDate]![key] = completion;
  if (completion.clientUploadId) {
    let matched = false;
    store.log = store.log.map((entry) => {
      if (
        entry.userId === completion.userId &&
        entry.localDate === localDate &&
        entry.clientUploadId === completion.clientUploadId
      ) {
        matched = true;
        return { ...completion };
      }
      return entry;
    });
    if (!matched) store.log.push(completion);
  } else {
    store.log.push(completion);
  }
  if (store.log.length > 5000) store.log = store.log.slice(-4000);
  for (const post of store.pendingPosts) {
    if (
      post.completion.userId === completion.userId &&
      post.completion.localDate === localDate
    ) {
      post.completion = { ...completion };
      post.photoPath = completion.photoPath;
    }
  }
  writeStore(store);
  return completion;
}

export function readAttendanceStore(): AttendanceStore {
  try {
    const storePath = resolveStorePath();
    if (!fs.existsSync(storePath)) return emptyStore();
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<AttendanceStore>;
    return {
      employees: parsed.employees && typeof parsed.employees === 'object' ? parsed.employees : {},
      remindersSent:
        parsed.remindersSent && typeof parsed.remindersSent === 'object' ? parsed.remindersSent : {},
      completions:
        parsed.completions && typeof parsed.completions === 'object' ? parsed.completions : {},
      log: Array.isArray(parsed.log) ? parsed.log : [],
      pendingPosts: Array.isArray(parsed.pendingPosts) ? parsed.pendingPosts : [],
      absentSettledDates: Array.isArray(parsed.absentSettledDates)
        ? parsed.absentSettledDates.map(String)
        : [],
      absentOwnerNotifiedDates: Array.isArray(parsed.absentOwnerNotifiedDates)
        ? parsed.absentOwnerNotifiedDates.map(String)
        : [],
    };
  } catch {
    return emptyStore();
  }
}

export function getAttendanceTimezone(): string {
  return (
    loadEnvKey('ATTENDANCE_TZ') ||
    loadEnvKey('TZ_ATTENDANCE') ||
    process.env.ATTENDANCE_TZ ||
    'Asia/Baghdad'
  ).trim() || 'Asia/Baghdad';
}

/** Parts of `now` in the attendance timezone. */
export function getZonedParts(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0=Sun … 6=Sat (JS)
  localDate: string;
  localTime: string;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  const weekday = weekdayMap[String(parts.weekday)] ?? now.getUTCDay();
  const localDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const localTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  return { year, month, day, hour, minute, second, weekday, localDate, localTime };
}

export function isFriday(now: Date = new Date(), timeZone = getAttendanceTimezone()): boolean {
  return getZonedParts(now, timeZone).weekday === 5;
}

export function todayAttendanceTitle(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone(),
  userId?: number
): string {
  if (userId != null && isAfternoonShiftDay(userId, now, timeZone)) {
    return ATTENDANCE_TITLE_AFTERNOON;
  }
  return isFriday(now, timeZone) ? ATTENDANCE_TITLE_FRIDAY : ATTENDANCE_TITLE_WEEKDAY;
}

export function isAttendanceTitle(title: string): boolean {
  const t = title.trim();
  return (
    t === ATTENDANCE_TITLE_WEEKDAY ||
    t === ATTENDANCE_TITLE_FRIDAY ||
    t === ATTENDANCE_TITLE_AFTERNOON
  );
}

/** True when this attendance title should be visible in point lists today. */
export function isAttendanceTitleVisibleToday(
  title: string,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  if (!isAttendanceTitle(title)) return false;
  const t = title.trim();
  if (t === ATTENDANCE_TITLE_AFTERNOON) {
    return hasAnyAfternoonShiftToday(now, timeZone);
  }
  return t === todayAttendanceTitle(now, timeZone);
}

export function attendanceDeadlineParts(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone(),
  userId?: number
): { hour: number; minute: number } {
  if (userId != null && isAfternoonShiftDay(userId, now, timeZone)) {
    return { hour: AFTERNOON_DEADLINE.hour, minute: AFTERNOON_DEADLINE.minute };
  }
  return isFriday(now, timeZone) ? { hour: 9, minute: 30 } : { hour: 9, minute: 0 };
}

export function reminderSlotParts(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone(),
  userId?: number
): { hour: number; minute: number } {
  if (userId != null && isAfternoonShiftDay(userId, now, timeZone)) {
    return { hour: AFTERNOON_REMINDER.hour, minute: AFTERNOON_REMINDER.minute };
  }
  return isFriday(now, timeZone) ? { hour: 9, minute: 25 } : { hour: 8, minute: 55 };
}

export function isLateForAttendance(
  at: Date = new Date(),
  timeZone = getAttendanceTimezone(),
  userId?: number
): boolean {
  const parts = getZonedParts(at, timeZone);
  const deadline = attendanceDeadlineParts(at, timeZone, userId);
  const atMinutes = parts.hour * 60 + parts.minute;
  const dueMinutes = deadline.hour * 60 + deadline.minute;
  return atMinutes > dueMinutes;
}

/** Daily attendance window closes at 23:30 Asia/Baghdad. */
export const ATTENDANCE_DAY_CLOSE = { hour: 23, minute: 30 } as const;

export function isPastAttendanceDayClose(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const parts = getZonedParts(now, timeZone);
  return parts.hour * 60 + parts.minute >= ATTENDANCE_DAY_CLOSE.hour * 60 + ATTENDANCE_DAY_CLOSE.minute;
}

/** True when employees may no longer submit a selfie for `localDate`. */
export function isAttendanceDayClosed(
  localDate: string,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const today = getZonedParts(now, timeZone).localDate;
  if (localDate < today) return true;
  if (localDate > today) return false;
  if (isPastAttendanceDayClose(now, timeZone)) return true;
  const store = readAttendanceStore();
  return (store.absentSettledDates || []).includes(localDate);
}

export function attendanceDayClosedMessage(localDate?: string): string {
  const day = localDate ? ` (${localDate})` : '';
  return [
    '⛔ کاتی ئامادەبوون بۆ ئەم ڕۆژە داخراوە.',
    `دوای ${ATTENDANCE_DAY_CLOSE.hour}:${String(ATTENDANCE_DAY_CLOSE.minute).padStart(2, '0')} (کاتی بەغدا) ناتوانرێت سێڵفی بنێردرێت${day}.`,
    'ئەگەر هەڵە بوو، خاوەن دەتوانێت لە بۆتی Info کات ڕێکبخات.',
  ].join('\n');
}

export function isAbsentCompletion(
  completion: AttendanceCompletion | null | undefined
): boolean {
  return Boolean(completion?.absent);
}

/** Present selfie (not absent placeholder). */
export function hasPresentAttendanceOnDate(userId: number, localDate: string): boolean {
  const completion = getCompletionForDate(userId, localDate);
  return Boolean(completion && !completion.absent);
}

export function isReminderMinute(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone(),
  userId?: number
): boolean {
  const parts = getZonedParts(now, timeZone);
  const slot = reminderSlotParts(now, timeZone, userId);
  return parts.hour === slot.hour && parts.minute === slot.minute;
}

function minutesInWindow(
  nowMinutes: number,
  slot: { hour: number; minute: number },
  deadline: { hour: number; minute: number }
): boolean {
  const slotMinutes = slot.hour * 60 + slot.minute;
  const deadlineMinutes = deadline.hour * 60 + deadline.minute;
  return nowMinutes >= slotMinutes && nowMinutes <= deadlineMinutes;
}

/**
 * Reminder window for one employee: morning (8:55–9:00 / Fri 9:25–9:30) or
 * afternoon (15:55–16:00) when that weekday is configured for them.
 *
 * Employees with a shift-schedule entry are afternoon-only workers: remind only
 * on their configured weekdays at 15:55 (never morning on other days).
 */
export function isReminderDueForEmployee(
  userId: number,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const schedule = getShiftSchedule(userId);
  if (schedule && schedule.weekdays.length > 0 && !isAfternoonShiftDay(userId, now, timeZone)) {
    return false;
  }
  const parts = getZonedParts(now, timeZone);
  const nowMinutes = parts.hour * 60 + parts.minute;
  const slot = reminderSlotParts(now, timeZone, userId);
  const deadline = attendanceDeadlineParts(now, timeZone, userId);
  return minutesInWindow(nowMinutes, slot, deadline);
}

/**
 * Global gate: morning window open, or afternoon window open (for anyone on shift).
 * Prefer `isReminderDueForEmployee` when sending to a specific user.
 */
export function isReminderDue(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const parts = getZonedParts(now, timeZone);
  const nowMinutes = parts.hour * 60 + parts.minute;
  const morningSlot = isFriday(now, timeZone)
    ? { hour: 9, minute: 25 }
    : { hour: 8, minute: 55 };
  const morningDeadline = isFriday(now, timeZone)
    ? { hour: 9, minute: 30 }
    : { hour: 9, minute: 0 };
  if (minutesInWindow(nowMinutes, morningSlot, morningDeadline)) return true;
  if (
    minutesInWindow(nowMinutes, AFTERNOON_REMINDER, AFTERNOON_DEADLINE) &&
    hasAnyAfternoonShiftToday(now, timeZone)
  ) {
    return true;
  }
  return false;
}

/** True when the tick is on an exact reminder minute (morning or afternoon). */
export function isAnyReminderMinute(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const parts = getZonedParts(now, timeZone);
  const morning = reminderSlotParts(now, timeZone);
  if (parts.hour === morning.hour && parts.minute === morning.minute) return true;
  return (
    parts.hour === AFTERNOON_REMINDER.hour &&
    parts.minute === AFTERNOON_REMINDER.minute &&
    hasAnyAfternoonShiftToday(now, timeZone)
  );
}

export function registerEmployee(input: {
  userId: number;
  username?: string | null;
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): AttendanceEmployee {
  const store = readAttendanceStore();
  const key = String(input.userId);
  const now = new Date().toISOString();
  const prev = store.employees[key];
  const incoming = resolvePersonDisplayName({
    registeredName: input.name,
    firstName: input.firstName,
    lastName: input.lastName,
    username: input.username ?? prev?.username,
    fallbackId: input.userId,
  });
  // Never clobber a good registered name with a placeholder from Mini App / token auth.
  const keepPrev =
    prev?.name &&
    !isGenericPlaceholderName(prev.name) &&
    isGenericPlaceholderName(input.name) &&
    !input.firstName;
  const employee: AttendanceEmployee = {
    userId: input.userId,
    username: input.username ?? prev?.username ?? null,
    name: keepPrev ? prev!.name : incoming,
    registeredAt: prev?.registeredAt || now,
    lastSeenAt: now,
  };
  store.employees[key] = employee;
  writeStore(store);
  return employee;
}

/** Resolve the public display name for an employee id (store first, never "user"). */
export function resolveEmployeeDisplayName(
  userId: number,
  extras?: {
    name?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    username?: string | null;
  }
): { name: string; username: string | null } {
  const employee = getEmployee(userId);
  const name = resolvePersonDisplayName({
    registeredName: employee?.name,
    firstName: extras?.firstName,
    lastName: extras?.lastName,
    username: extras?.username ?? employee?.username,
    fallbackId: userId,
  });
  // If extras.name is a real name and store was placeholder, prefer extras only when
  // it came from Telegram profile fields (first/last) — not a bare web "user".
  const fromExtras = resolvePersonDisplayName({
    registeredName: extras?.name,
    firstName: extras?.firstName,
    lastName: extras?.lastName,
    username: extras?.username ?? employee?.username,
    fallbackId: userId,
  });
  const chosen =
    !isGenericPlaceholderName(employee?.name) ? name : fromExtras;
  return {
    name: chosen,
    username: extras?.username ?? employee?.username ?? null,
  };
}

export function updateEmployeeProfile(
  userId: number,
  patch: { name?: string | null; username?: string | null }
): AttendanceEmployee | null {
  const store = readAttendanceStore();
  const key = String(userId);
  const prev = store.employees[key];
  if (!prev) return null;
  const username = patch.username !== undefined ? patch.username : prev.username;
  const nextName = resolvePersonDisplayName({
    registeredName: patch.name ?? prev.name,
    username,
    fallbackId: userId,
  });
  const employee: AttendanceEmployee = {
    ...prev,
    name: nextName,
    username: username ?? null,
    lastSeenAt: new Date().toISOString(),
  };
  store.employees[key] = employee;
  writeStore(store);
  return employee;
}

export function markAttendanceGroupPosted(
  userId: number,
  localDate: string,
  info: { messageId?: number | null; at?: string } = {}
): AttendanceCompletion | null {
  const store = readAttendanceStore();
  const day = store.completions[localDate];
  const key = String(userId);
  const existing = day?.[key];
  if (!existing) return null;
  const next: AttendanceCompletion = {
    ...existing,
    groupPostedAt: info.at || new Date().toISOString(),
    groupMessageId: info.messageId ?? existing.groupMessageId ?? null,
  };
  day![key] = next;
  writeStore(store);
  return next;
}

export function updateCompletionDisplayName(
  userId: number,
  localDate: string,
  name: string,
  username: string | null
): AttendanceCompletion | null {
  const store = readAttendanceStore();
  const key = String(userId);
  const existing = store.completions[localDate]?.[key];
  if (!existing) return null;
  const next: AttendanceCompletion = {
    ...existing,
    name,
    username,
  };
  store.completions[localDate]![key] = next;
  // Keep log entries in sync for the same clientUploadId/day.
  store.log = store.log.map((entry) =>
    entry.userId === userId && entry.localDate === localDate
      ? { ...entry, name, username }
      : entry
  );
  writeStore(store);
  return next;
}

/**
 * Owner-assigned display name: update employee registry + every selfie
 * completion/log row for that user (group captions / reports).
 */
export function renameEmployeeDisplayEverywhere(
  userId: number,
  displayName: string,
  username?: string | null
): { employeeUpdated: boolean; completionsUpdated: number } {
  const name = String(displayName || '').trim();
  const store = readAttendanceStore();
  const key = String(userId);
  let employeeUpdated = false;
  const prev = store.employees[key];
  const nextUsername =
    username !== undefined ? username : prev?.username ?? null;
  if (prev) {
    store.employees[key] = {
      ...prev,
      name,
      username: nextUsername,
      lastSeenAt: new Date().toISOString(),
    };
    employeeUpdated = true;
  } else {
    store.employees[key] = {
      userId,
      username: nextUsername,
      name,
      registeredAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
    };
    employeeUpdated = true;
  }
  let completionsUpdated = 0;
  for (const [localDate, day] of Object.entries(store.completions || {})) {
    if (!day?.[key]) continue;
    day[key] = { ...day[key]!, name, username: nextUsername };
    completionsUpdated += 1;
    void localDate;
  }
  store.log = (store.log || []).map((entry) =>
    entry.userId === userId ? { ...entry, name, username: nextUsername } : entry
  );
  writeStore(store);
  return { employeeUpdated, completionsUpdated };
}

export function listTodayCompletions(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): AttendanceCompletion[] {
  const { localDate } = getZonedParts(now, timeZone);
  const day = readAttendanceStore().completions[localDate] || {};
  return Object.values(day);
}

export function listEmployees(): AttendanceEmployee[] {
  return Object.values(readAttendanceStore().employees).sort((a, b) => a.userId - b.userId);
}

export function isRegisteredEmployee(userId: number): boolean {
  return Boolean(readAttendanceStore().employees[String(userId)]);
}

export function getEmployee(userId: number): AttendanceEmployee | null {
  return readAttendanceStore().employees[String(userId)] || null;
}

export function hasCompletedAttendanceToday(
  userId: number,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const { localDate } = getZonedParts(now, timeZone);
  const day = readAttendanceStore().completions[localDate];
  return Boolean(day?.[String(userId)]);
}

export function getTodayCompletion(
  userId: number,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): AttendanceCompletion | null {
  const { localDate } = getZonedParts(now, timeZone);
  return readAttendanceStore().completions[localDate]?.[String(userId)] || null;
}

export function getCompletionForDate(
  userId: number,
  localDate: string
): AttendanceCompletion | null {
  return readAttendanceStore().completions[localDate]?.[String(userId)] || null;
}

export function wasReminderSentToday(
  userId: number,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const { localDate } = getZonedParts(now, timeZone);
  return Boolean(readAttendanceStore().remindersSent[localDate]?.[String(userId)]);
}

export function markReminderSent(
  userId: number,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): void {
  const store = readAttendanceStore();
  const { localDate } = getZonedParts(now, timeZone);
  if (!store.remindersSent[localDate]) store.remindersSent[localDate] = {};
  store.remindersSent[localDate]![String(userId)] = now.toISOString();
  writeStore(store);
}

/**
 * Record a selfie for today. Idempotent on clientUploadId for the same user/day
 * (retries replace the same completion). One selfie per employee per day.
 */
export function recordAttendanceSelfie(input: {
  userId: number;
  username?: string | null;
  name?: string | null;
  photoPath: string | null;
  clientUploadId?: string | null;
  at?: Date;
  timeZone?: string;
}): { completion: AttendanceCompletion; created: boolean; replaced: boolean } {
  const at = input.at || new Date();
  const timeZone = input.timeZone || getAttendanceTimezone();
  const parts = getZonedParts(at, timeZone);
  if (isAttendanceDayClosed(parts.localDate, at, timeZone)) {
    throw new Error(attendanceDayClosedMessage(parts.localDate));
  }
  const key = String(input.userId);
  const fresh = readAttendanceStore();
  const employee = fresh.employees[key];
  if (!employee) {
    throw new Error(
      'تەنها کارمەندی تۆمارکراو دەتوانێت سێڵفی ئامادەبوون بنێرێت. سەرەتا /start لە بۆتی پۆینت بنێرە.'
    );
  }
  const existingAbsent = fresh.completions[parts.localDate]?.[key];
  if (existingAbsent?.absent) {
    throw new Error(attendanceDayClosedMessage(parts.localDate));
  }
  // Display name comes from the stored employee record (Telegram id), never a
  // Mini App / camera-token placeholder like "user".
  const display = resolveEmployeeDisplayName(input.userId, {
    name: input.name,
    username: input.username,
  });
  fresh.employees[key] = {
    ...employee,
    username: display.username ?? employee.username,
    name: display.name,
    lastSeenAt: at.toISOString(),
  };
  writeStore(fresh);
  const existing = fresh.completions[parts.localDate]?.[key];

  if (existing && input.clientUploadId && existing.clientUploadId === input.clientUploadId) {
    const next: AttendanceCompletion = {
      ...existing,
      name: display.name,
      username: display.username,
      photoPath: input.photoPath ?? existing.photoPath,
      at: existing.at,
    };
    if (!fresh.completions[parts.localDate]) fresh.completions[parts.localDate] = {};
    fresh.completions[parts.localDate]![key] = next;
    writeStore(fresh);
    return { completion: next, created: false, replaced: true };
  }

  if (existing && (!input.clientUploadId || existing.clientUploadId !== input.clientUploadId)) {
    // Already completed today with a different upload — keep first, ignore new.
    return { completion: existing, created: false, replaced: false };
  }

  const late = isLateForAttendance(at, timeZone, input.userId);
  const completion: AttendanceCompletion = {
    userId: input.userId,
    name: display.name,
    username: display.username,
    title: todayAttendanceTitle(at, timeZone, input.userId),
    at: at.toISOString(),
    localDate: parts.localDate,
    localTime: parts.localTime,
    late,
    photoPath: input.photoPath,
    clientUploadId: input.clientUploadId || null,
    groupPostedAt: null,
    groupMessageId: null,
  };

  if (!fresh.completions[parts.localDate]) fresh.completions[parts.localDate] = {};
  fresh.completions[parts.localDate]![key] = completion;
  fresh.log.push(completion);
  // Cap log length
  if (fresh.log.length > 5000) fresh.log = fresh.log.slice(-4000);
  writeStore(fresh);
  return { completion, created: true, replaced: false };
}

export function resolveAttendanceChatId(): {
  chatId: string | null;
  source: 'linked' | 'env' | 'owner_dm' | 'none';
  title?: string;
} {
  // Prefer live /attendance_link binding (data/attendance-group.json).
  try {
    // Lazy require-style import avoided — use filesystem read mirroring store.ts
    const groupPath = path.join(dataDir, 'attendance-group.json');
    if (fs.existsSync(groupPath)) {
      const parsed = JSON.parse(fs.readFileSync(groupPath, 'utf8')) as {
        chatId?: string;
        title?: string;
      };
      if (parsed.chatId && String(parsed.chatId).trim()) {
        return {
          chatId: String(parsed.chatId).trim(),
          source: 'linked',
          title: parsed.title,
        };
      }
    }
  } catch {
    // continue
  }

  const fromEnv =
    loadEnvKey('ATTENDANCE_CHAT_ID') ||
    process.env.ATTENDANCE_CHAT_ID ||
    loadEnvKey('TELEGRAM_ATTENDANCE_CHAT_ID');
  if (fromEnv && String(fromEnv).trim()) {
    return { chatId: String(fromEnv).trim(), source: 'env' };
  }
  const owner =
    loadEnvKey('TELEGRAM_CONTROL_OWNER_ID') ||
    process.env.TELEGRAM_CONTROL_OWNER_ID ||
    readControlOwner()?.telegramUserId;
  if (owner && String(owner).trim()) {
    return { chatId: String(owner).trim(), source: 'owner_dm' };
  }
  return { chatId: null, source: 'none' };
}

export function enqueueAttendancePost(
  completion: AttendanceCompletion,
  meta: Partial<
    Pick<AttendancePendingPost, 'attempts' | 'nextAttemptAt' | 'lastError' | 'ownerNotifiedAt'>
  > = {}
): AttendancePendingPost {
  const store = readAttendanceStore();
  // Replace any existing pending row for the same user/day to avoid duplicate floods.
  store.pendingPosts = store.pendingPosts.filter(
    (p) =>
      !(
        p.completion.userId === completion.userId &&
        p.completion.localDate === completion.localDate
      )
  );
  const post: AttendancePendingPost = {
    id: `ap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    completion,
    photoPath: completion.photoPath,
    attempts: meta.attempts ?? 0,
    nextAttemptAt: meta.nextAttemptAt ?? null,
    lastError: meta.lastError ?? null,
    ownerNotifiedAt: meta.ownerNotifiedAt ?? null,
  };
  store.pendingPosts.push(post);
  writeStore(store);
  return post;
}

export function listPendingAttendancePosts(): AttendancePendingPost[] {
  return readAttendanceStore().pendingPosts.slice();
}

export function removePendingAttendancePost(id: string): void {
  const store = readAttendanceStore();
  store.pendingPosts = store.pendingPosts.filter((p) => p.id !== id);
  writeStore(store);
}

export function writeAttendancePendingPost(post: AttendancePendingPost): void {
  const store = readAttendanceStore();
  const idx = store.pendingPosts.findIndex((p) => p.id === post.id);
  if (idx >= 0) store.pendingPosts[idx] = post;
  else store.pendingPosts.push(post);
  writeStore(store);
}

export function formatAttendanceCaption(completion: AttendanceCompletion): string {
  const identity = resolveEmployeeDisplayName(completion.userId, {
    name: completion.name,
    username: completion.username,
  });
  const status = completion.late ? 'دواکەوتوو (late)' : 'لە کاتدا (on time)';
  const handle =
    identity.username && !identity.name.includes(`@${identity.username}`)
      ? ` (@${identity.username})`
      : '';
  const lines = [
    `👤 ${identity.name}${handle}`,
    `📅 ${completion.localDate}  🕒 ${completion.localTime}`,
    `📌 ${completion.title}`,
    `⏱ ${status}`,
  ];
  if (completion.workBranchName || completion.workBranchId) {
    lines.push(`🏪 لق: ${completion.workBranchName || completion.workBranchId}`);
  }
  if (
    completion.originalLocalTime &&
    completion.originalLocalTime !== completion.localTime
  ) {
    lines.push(`📷 وێنە گیراوە لە: ${completion.originalLocalTime}`);
  }
  if (completion.adjustedAt) {
    const from = completion.adjustedFromLocalTime
      ? ` (پێشتر ${completion.adjustedFromLocalTime})`
      : '';
    lines.push(`✏️ کاتی ئامادەبوون لەلایەن خاوەنەوە ڕێکخرا${from}`);
  }
  return lines.join('\n');
}

/** Today's attendance work-branch choice, if any. */
export function getTodayWorkBranch(
  userId: number,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): { branchId: string; branchName: string } | null {
  const done = getTodayCompletion(userId, now, timeZone);
  if (!done?.workBranchId) return null;
  return {
    branchId: done.workBranchId,
    branchName: done.workBranchName || done.workBranchId,
  };
}

/**
 * Save which branch the employee will work in today (requires today's selfie).
 * Idempotent when the same branch is chosen again.
 */
export function setAttendanceWorkBranch(input: {
  userId: number;
  branchId: string;
  branchName: string;
  /** Local date stamped on the inline button — rejects stale day callbacks. */
  expectedLocalDate?: string;
  at?: Date;
  timeZone?: string;
}): {
  completion: AttendanceCompletion;
  changed: boolean;
  stale: boolean;
  missingSelfie: boolean;
} {
  const at = input.at || new Date();
  const timeZone = input.timeZone || getAttendanceTimezone();
  const { localDate } = getZonedParts(at, timeZone);
  if (input.expectedLocalDate && input.expectedLocalDate !== localDate) {
    const existing = getTodayCompletion(input.userId, at, timeZone);
    return {
      completion: existing || ({
        userId: input.userId,
        name: '',
        username: null,
        title: '',
        at: at.toISOString(),
        localDate,
        localTime: '',
        late: false,
        photoPath: null,
        clientUploadId: null,
      } as AttendanceCompletion),
      changed: false,
      stale: true,
      missingSelfie: !existing,
    };
  }

  const store = readAttendanceStore();
  const key = String(input.userId);
  const existing = store.completions[localDate]?.[key];
  if (!existing) {
    return {
      completion: {
        userId: input.userId,
        name: '',
        username: null,
        title: '',
        at: at.toISOString(),
        localDate,
        localTime: '',
        late: false,
        photoPath: null,
        clientUploadId: null,
      },
      changed: false,
      stale: false,
      missingSelfie: true,
    };
  }

  const same =
    existing.workBranchId === input.branchId &&
    (existing.workBranchName || '') === (input.branchName || '');
  const next: AttendanceCompletion = {
    ...existing,
    workBranchId: input.branchId,
    workBranchName: input.branchName,
    workBranchAt: same ? existing.workBranchAt || at.toISOString() : at.toISOString(),
  };
  store.completions[localDate]![key] = next;
  // Keep pending queue caption in sync if group post not delivered yet.
  for (const post of store.pendingPosts) {
    if (
      post.completion.userId === input.userId &&
      post.completion.localDate === localDate
    ) {
      post.completion = { ...post.completion, ...next };
    }
  }
  writeStore(store);
  return {
    completion: next,
    changed: !same,
    stale: false,
    missingSelfie: false,
  };
}

/**
 * Clear today's selfie + work-branch for one employee so they can submit again.
 * Does not touch other employees or other days.
 */
export function clearTodayAttendanceForUser(
  userId: number,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): {
  localDate: string;
  clearedCompletion: boolean;
  clearedReminder: boolean;
  clearedPending: number;
  previous: AttendanceCompletion | null;
} {
  const { localDate } = getZonedParts(now, timeZone);
  const store = readAttendanceStore();
  const key = String(userId);
  const previous = store.completions[localDate]?.[key] || null;
  let clearedCompletion = false;
  if (store.completions[localDate]?.[key]) {
    delete store.completions[localDate]![key];
    if (Object.keys(store.completions[localDate]!).length === 0) {
      delete store.completions[localDate];
    }
    clearedCompletion = true;
  }
  let clearedReminder = false;
  if (store.remindersSent[localDate]?.[key]) {
    delete store.remindersSent[localDate]![key];
    if (Object.keys(store.remindersSent[localDate]!).length === 0) {
      delete store.remindersSent[localDate];
    }
    clearedReminder = true;
  }
  const beforePending = store.pendingPosts.length;
  store.pendingPosts = store.pendingPosts.filter(
    (p) => !(p.completion.userId === userId && p.completion.localDate === localDate)
  );
  const clearedPending = beforePending - store.pendingPosts.length;
  // Keep historical log rows but mark renewals by leaving them; live "done today" uses completions only.
  writeStore(store);
  return {
    localDate,
    clearedCompletion,
    clearedReminder,
    clearedPending,
    previous,
  };
}

export function attendanceCameraBranchId(): string {
  return 'att';
}

export function attendanceCameraWorkId(localDate: string): string {
  return localDate;
}

export function backupAttendanceStore(): string | null {
  try {
    const storePath = resolveStorePath();
    if (!fs.existsSync(storePath)) return null;
    const backupDir = path.join(path.dirname(storePath), 'backups');
    if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(backupDir, `attendance.before-feature-${stamp}.json`);
    fs.copyFileSync(storePath, dest);
    return dest;
  } catch {
    return null;
  }
}
