import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvKey } from './env.js';
import { readControlOwner } from './owner.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const defaultStorePath = path.join(dataDir, 'attendance.json');

/** Weekday (Sun–Thu) morning attendance title — must match info-bot store titles. */
export const ATTENDANCE_TITLE_WEEKDAY = 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت';
/** Friday morning attendance title. */
export const ATTENDANCE_TITLE_FRIDAY = 'کاتژمێر 9:30 ی بەیانی لە دەوام بیت';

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
};

export type AttendancePendingPost = {
  id: string;
  createdAt: string;
  completion: AttendanceCompletion;
  photoPath: string | null;
};

export type AttendanceStore = {
  employees: Record<string, AttendanceEmployee>;
  /** localDate → userId → ISO sent-at */
  remindersSent: Record<string, Record<string, string>>;
  /** localDate → userId → completion */
  completions: Record<string, Record<string, AttendanceCompletion>>;
  log: AttendanceCompletion[];
  pendingPosts: AttendancePendingPost[];
};

let storePathOverride: string | null = null;

export function setAttendanceStorePathForTests(next: string | null) {
  storePathOverride = next;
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

export function todayAttendanceTitle(now: Date = new Date(), timeZone = getAttendanceTimezone()): string {
  return isFriday(now, timeZone) ? ATTENDANCE_TITLE_FRIDAY : ATTENDANCE_TITLE_WEEKDAY;
}

export function isAttendanceTitle(title: string): boolean {
  const t = title.trim();
  return t === ATTENDANCE_TITLE_WEEKDAY || t === ATTENDANCE_TITLE_FRIDAY;
}

/** True when this attendance title should be visible in point lists today. */
export function isAttendanceTitleVisibleToday(
  title: string,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  if (!isAttendanceTitle(title)) return false;
  return title.trim() === todayAttendanceTitle(now, timeZone);
}

export function attendanceDeadlineParts(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): { hour: number; minute: number } {
  return isFriday(now, timeZone) ? { hour: 9, minute: 30 } : { hour: 9, minute: 0 };
}

export function reminderSlotParts(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): { hour: number; minute: number } {
  return isFriday(now, timeZone) ? { hour: 9, minute: 25 } : { hour: 8, minute: 55 };
}

export function isLateForAttendance(
  at: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const parts = getZonedParts(at, timeZone);
  const deadline = attendanceDeadlineParts(at, timeZone);
  const atMinutes = parts.hour * 60 + parts.minute;
  const dueMinutes = deadline.hour * 60 + deadline.minute;
  return atMinutes > dueMinutes;
}

export function isReminderMinute(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): boolean {
  const parts = getZonedParts(now, timeZone);
  const slot = reminderSlotParts(now, timeZone);
  return parts.hour === slot.hour && parts.minute === slot.minute;
}

export function registerEmployee(input: {
  userId: number;
  username?: string | null;
  name?: string | null;
}): AttendanceEmployee {
  const store = readAttendanceStore();
  const key = String(input.userId);
  const now = new Date().toISOString();
  const prev = store.employees[key];
  const employee: AttendanceEmployee = {
    userId: input.userId,
    username: input.username ?? prev?.username ?? null,
    name: (input.name || prev?.name || 'employee').trim() || 'employee',
    registeredAt: prev?.registeredAt || now,
    lastSeenAt: now,
  };
  store.employees[key] = employee;
  writeStore(store);
  return employee;
}

export function listEmployees(): AttendanceEmployee[] {
  return Object.values(readAttendanceStore().employees).sort((a, b) => a.userId - b.userId);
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
  const store = readAttendanceStore();
  const key = String(input.userId);
  registerEmployee({
    userId: input.userId,
    username: input.username,
    name: input.name,
  });
  const employee = store.employees[key] || readAttendanceStore().employees[key]!;
  // re-read after register
  const fresh = readAttendanceStore();
  const existing = fresh.completions[parts.localDate]?.[key];

  if (existing && input.clientUploadId && existing.clientUploadId === input.clientUploadId) {
    const next: AttendanceCompletion = {
      ...existing,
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

  const late = isLateForAttendance(at, timeZone);
  const completion: AttendanceCompletion = {
    userId: input.userId,
    name: input.name || employee?.name || 'employee',
    username: input.username ?? employee?.username ?? null,
    title: todayAttendanceTitle(at, timeZone),
    at: at.toISOString(),
    localDate: parts.localDate,
    localTime: parts.localTime,
    late,
    photoPath: input.photoPath,
    clientUploadId: input.clientUploadId || null,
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

export function enqueueAttendancePost(completion: AttendanceCompletion): AttendancePendingPost {
  const store = readAttendanceStore();
  const post: AttendancePendingPost = {
    id: `ap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    completion,
    photoPath: completion.photoPath,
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

export function formatAttendanceCaption(completion: AttendanceCompletion): string {
  const status = completion.late ? 'دواکەوتوو (late)' : 'لە کاتدا (on time)';
  return [
    `👤 ${completion.name}${completion.username ? ` (@${completion.username})` : ''}`,
    `📅 ${completion.localDate}  🕒 ${completion.localTime}`,
    `📌 ${completion.title}`,
    `⏱ ${status}`,
  ].join('\n');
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
