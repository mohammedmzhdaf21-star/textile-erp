import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getAttendanceTimezone,
  getCompletionForDate,
  getEmployee,
  getZonedParts,
  isLateForAttendance,
  readAttendanceStore,
  registerEmployee,
  todayAttendanceTitle,
  upsertAttendanceCompletion,
  writeAttendanceStore,
  type AttendanceCompletion,
} from './attendance.js';
import { resolvePersonDisplayName } from './displayName.js';
import { addLocalDays } from './latenessReport.js';
import { listPointMembers } from './pointMembers.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const defaultAuditPath = path.join(dataDir, 'attendance-adjustments.json');

export type AttendanceAdjustmentAudit = {
  id: string;
  at: string;
  ownerUserId: number;
  targetUserId: number;
  localDate: string;
  created: boolean;
  /** Actual selfie / photo capture time (ISO), preserved across adjusts. */
  originalAt: string | null;
  originalLocalTime: string | null;
  oldLocalTime: string | null;
  oldAt: string | null;
  oldLate: boolean | null;
  newLocalTime: string;
  newAt: string;
  newLate: boolean;
  branchId: string | null;
  branchName: string | null;
};

type AuditStore = { entries: AttendanceAdjustmentAudit[] };

let auditPathOverride: string | null = null;

export function setAttendanceAdjustAuditPathForTests(next: string | null) {
  auditPathOverride = next;
}

function auditPath() {
  return auditPathOverride || defaultAuditPath;
}

function ensureDataDir() {
  const dir = path.dirname(auditPath());
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readAudit(): AuditStore {
  try {
    if (!fs.existsSync(auditPath())) return { entries: [] };
    const parsed = JSON.parse(fs.readFileSync(auditPath(), 'utf8')) as Partial<AuditStore>;
    return { entries: Array.isArray(parsed.entries) ? parsed.entries : [] };
  } catch {
    return { entries: [] };
  }
}

function writeAudit(store: AuditStore) {
  ensureDataDir();
  const p = auditPath();
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, p);
}

export function appendAttendanceAdjustment(
  entry: Omit<AttendanceAdjustmentAudit, 'id' | 'at'> & { at?: string }
): AttendanceAdjustmentAudit {
  const store = readAudit();
  const full: AttendanceAdjustmentAudit = {
    id: `adj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    at: entry.at || new Date().toISOString(),
    ownerUserId: entry.ownerUserId,
    targetUserId: entry.targetUserId,
    localDate: entry.localDate,
    created: entry.created,
    originalAt: entry.originalAt,
    originalLocalTime: entry.originalLocalTime,
    oldLocalTime: entry.oldLocalTime,
    oldAt: entry.oldAt,
    oldLate: entry.oldLate,
    newLocalTime: entry.newLocalTime,
    newAt: entry.newAt,
    newLate: entry.newLate,
    branchId: entry.branchId,
    branchName: entry.branchName,
  };
  store.entries.push(full);
  if (store.entries.length > 5000) store.entries = store.entries.slice(-4000);
  writeAudit(store);
  return full;
}

export function listAttendanceAdjustments(limit = 50): AttendanceAdjustmentAudit[] {
  return readAudit().entries.slice(-limit).reverse();
}

export type ParsedAttendanceTime = {
  hour: number;
  minute: number;
  second: number;
};

/**
 * Parse HH:MM:SS or HH:MM / H:MM (24h). Missing seconds default to 00.
 * Returns null if invalid.
 */
export function parseHhMmSs(raw: string): ParsedAttendanceTime | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(raw || '').trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  const second = m[3] != null ? Number(m[3]) : 0;
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    !Number.isInteger(second)
  ) {
    return null;
  }
  if (
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  return { hour, minute, second };
}

/** @deprecated Prefer parseHhMmSs — kept for callers that only need HH:MM. */
export function parseHhMm(raw: string): { hour: number; minute: number } | null {
  const parsed = parseHhMmSs(raw);
  if (!parsed) return null;
  return { hour: parsed.hour, minute: parsed.minute };
}

/**
 * Build a UTC Date whose attendance-TZ wall clock equals localDate + HH:MM:SS.
 */
export function zonedLocalDateTimeToUtc(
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

export function recentLocalDates(
  count = 8,
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): string[] {
  const { localDate } = getZonedParts(now, timeZone);
  const dates: string[] = [];
  for (let i = 0; i < count; i += 1) dates.push(addLocalDays(localDate, -i));
  return dates;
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

function formatHms(hour: number, minute: number, second: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
}

/** Photo-taken instant for an existing record (frozen after first adjust). */
export function resolveOriginalPhotoTime(
  previous: AttendanceCompletion | null,
  timeZone = getAttendanceTimezone()
): { originalAt: string | null; originalLocalTime: string | null } {
  if (!previous || previous.absent) return { originalAt: null, originalLocalTime: null };
  if (previous.originalAt) {
    return {
      originalAt: previous.originalAt,
      originalLocalTime:
        previous.originalLocalTime ||
        getZonedParts(new Date(previous.originalAt), timeZone).localTime,
    };
  }
  // First adjust: current `at` is the real selfie capture time.
  return {
    originalAt: previous.at,
    originalLocalTime: previous.localTime,
  };
}

export type AdjustAttendanceResult = {
  completion: AttendanceCompletion;
  created: boolean;
  previous: AttendanceCompletion | null;
  audit: AttendanceAdjustmentAudit;
  lateChanged: boolean;
};

/**
 * Set / create attendance check-in time for a user on a local date (Asia/Baghdad).
 * Existing selfie photo + branch are kept; corrected time may be earlier than the photo.
 */
export function adjustAttendanceCheckIn(input: {
  targetUserId: number;
  localDate: string;
  hour: number;
  minute: number;
  second?: number;
  ownerUserId: number;
  branchId?: string | null;
  branchName?: string | null;
  timeZone?: string;
  now?: Date;
}): AdjustAttendanceResult {
  const timeZone = input.timeZone || getAttendanceTimezone();
  const now = input.now || new Date();
  const second = input.second ?? 0;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.localDate)) {
    throw new Error('ڕێکەوتی نادروستە (YYYY-MM-DD).');
  }
  if (
    !Number.isInteger(input.hour) ||
    !Number.isInteger(input.minute) ||
    !Number.isInteger(second) ||
    input.hour < 0 ||
    input.hour > 23 ||
    input.minute < 0 ||
    input.minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    throw new Error('کات نادروستە — نموونە: 09:16:11 یان 08:55');
  }

  const at = zonedLocalDateTimeToUtc(
    input.localDate,
    input.hour,
    input.minute,
    second,
    timeZone
  );
  const parts = getZonedParts(at, timeZone);
  if (parts.localDate !== input.localDate) {
    throw new Error('کات/ڕێکەوت ناگونجێن — دووبارە هەوڵبدە.');
  }
  const localTime = formatHms(input.hour, input.minute, second);
  const late = isLateForAttendance(at, timeZone, input.targetUserId);
  const title = todayAttendanceTitle(at, timeZone, input.targetUserId);

  const previous = getCompletionForDate(input.targetUserId, input.localDate);
  const name = displayName(input.targetUserId);
  const username =
    getEmployee(input.targetUserId)?.username ??
    listPointMembers().find((m) => m.userId === input.targetUserId)?.username ??
    null;

  const previousAbsent = Boolean(previous?.absent);
  const branchId =
    input.branchId !== undefined ? input.branchId : previous?.workBranchId ?? null;
  const branchName =
    input.branchName !== undefined
      ? input.branchName
      : previous?.workBranchName ?? null;

  // New day or converting absent → attended needs a branch.
  if ((!previous || previousAbsent) && (!branchId || !branchName)) {
    throw new Error('بۆ دروستکردنی تۆماری نوێ پێویستە لق هەڵبژێردرێت.');
  }

  if (!getEmployee(input.targetUserId)) {
    registerEmployee({ userId: input.targetUserId, name, username });
  } else {
    const store = readAttendanceStore();
    const key = String(input.targetUserId);
    store.employees[key] = {
      ...store.employees[key]!,
      name,
      lastSeenAt: now.toISOString(),
    };
    writeAttendanceStore(store);
  }

  const { originalAt, originalLocalTime } = resolveOriginalPhotoTime(previous, timeZone);

  const completion: AttendanceCompletion = {
    userId: input.targetUserId,
    name,
    username,
    title,
    at: at.toISOString(),
    localDate: input.localDate,
    localTime,
    late,
    absent: false,
    photoPath: previousAbsent ? null : previous?.photoPath ?? null,
    clientUploadId: previousAbsent
      ? `owner_adjust_${input.localDate}`
      : previous?.clientUploadId ?? `owner_adjust_${input.localDate}`,
    groupPostedAt: previousAbsent ? null : previous?.groupPostedAt ?? null,
    groupMessageId: previousAbsent ? null : previous?.groupMessageId ?? null,
    workBranchId: branchId,
    workBranchName: branchName,
    workBranchAt: previousAbsent ? now.toISOString() : previous?.workBranchAt ?? now.toISOString(),
    originalAt,
    originalLocalTime,
    adjustedAt: now.toISOString(),
    adjustedBy: input.ownerUserId,
    adjustedFromLocalTime: previousAbsent ? null : previous?.localTime ?? null,
    adjustedNote: previousAbsent
      ? 'غایب لەلایەن خاوەنەوە گۆڕدرا بۆ ئامادەبوون'
      : previous
        ? 'کاتی تۆمارکراوی ئامادەبوون لەلایەن خاوەنەوە ڕێکخرا (وێنە هەر خۆی)'
        : 'تۆماری ئامادەبوون لەلایەن خاوەنەوە دروستکرا (سێڵفی لەبیرچوو)',
  };

  upsertAttendanceCompletion(completion);

  const audit = appendAttendanceAdjustment({
    ownerUserId: input.ownerUserId,
    targetUserId: input.targetUserId,
    localDate: input.localDate,
    created: !previous || previousAbsent,
    originalAt,
    originalLocalTime,
    oldLocalTime: previousAbsent ? null : previous?.localTime ?? null,
    oldAt: previousAbsent ? null : previous?.at ?? null,
    oldLate: previousAbsent ? null : previous?.late ?? null,
    newLocalTime: localTime,
    newAt: completion.at,
    newLate: late,
    branchId: branchId || null,
    branchName: branchName || null,
  });

  return {
    completion,
    created: !previous || previousAbsent,
    previous,
    audit,
    lateChanged: Boolean(previous) && !previousAbsent && previous!.late !== late,
  };
}
