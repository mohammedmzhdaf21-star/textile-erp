import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const defaultStorePath = path.join(dataDir, 'shift-schedule.json');

/** JS weekday: 0=Sunday … 6=Saturday */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

function attendanceTimeZone(): string {
  return (
    process.env.ATTENDANCE_TZ?.trim() ||
    process.env.TZ_ATTENDANCE?.trim() ||
    'Asia/Baghdad'
  );
}

function weekdayInTimeZone(now: Date, timeZone = attendanceTimeZone()): WeekdayIndex {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' });
  const map: Record<string, WeekdayIndex> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[fmt.format(now)] ?? (now.getUTCDay() as WeekdayIndex);
}

export type ShiftScheduleEntry = {
  userId: number;
  /** How many afternoon days per week (must equal weekdays.length). */
  daysPerWeek: number;
  /** Weekdays this employee comes at 16:00 Asia/Baghdad. */
  weekdays: WeekdayIndex[];
  updatedAt: string;
};

export type ShiftScheduleStore = {
  schedules: Record<string, ShiftScheduleEntry>;
};

/** Reminder 15 minutes before 16:00. */
export const AFTERNOON_REMINDER = { hour: 15, minute: 55 } as const;
/** Afternoon attendance deadline. */
export const AFTERNOON_DEADLINE = { hour: 16, minute: 0 } as const;

export const ATTENDANCE_TITLE_AFTERNOON = 'کاتژمێر 4:00 ی دوای نیوەڕۆ لە دەوام بیت';

export const WEEKDAY_LABELS_KU: Record<WeekdayIndex, string> = {
  0: 'یەکشەممە',
  1: 'دووشەممە',
  2: 'سێشەممە',
  3: 'چوارشەممە',
  4: 'پێنجشەممە',
  5: 'هەینی',
  6: 'شەممە',
};

export const ALL_WEEKDAYS: WeekdayIndex[] = [0, 1, 2, 3, 4, 5, 6];

let storePathOverride: string | null = null;

export function setShiftScheduleStorePathForTests(next: string | null) {
  storePathOverride = next;
}

function resolveStorePath() {
  return storePathOverride || defaultStorePath;
}

function emptyStore(): ShiftScheduleStore {
  return { schedules: {} };
}

function ensureDataDir() {
  const dir = path.dirname(resolveStorePath());
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function writeStore(store: ShiftScheduleStore): ShiftScheduleStore {
  ensureDataDir();
  const storePath = resolveStorePath();
  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, storePath);
  return store;
}

function normalizeWeekdays(raw: unknown): WeekdayIndex[] {
  if (!Array.isArray(raw)) return [];
  const out: WeekdayIndex[] = [];
  for (const value of raw) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 6) continue;
    const day = n as WeekdayIndex;
    if (!out.includes(day)) out.push(day);
  }
  return out.sort((a, b) => a - b);
}

export function readShiftScheduleStore(): ShiftScheduleStore {
  try {
    const storePath = resolveStorePath();
    if (!fs.existsSync(storePath)) return emptyStore();
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<ShiftScheduleStore>;
    const schedules: Record<string, ShiftScheduleEntry> = {};
    if (parsed.schedules && typeof parsed.schedules === 'object') {
      for (const [key, entry] of Object.entries(parsed.schedules)) {
        if (!entry || typeof entry !== 'object') continue;
        const userId = Number((entry as ShiftScheduleEntry).userId ?? key);
        if (!Number.isFinite(userId) || userId <= 0) continue;
        const weekdays = normalizeWeekdays((entry as ShiftScheduleEntry).weekdays);
        if (weekdays.length === 0) continue;
        const daysPerWeek = Math.min(
          7,
          Math.max(1, Number((entry as ShiftScheduleEntry).daysPerWeek) || weekdays.length)
        );
        schedules[String(userId)] = {
          userId,
          daysPerWeek: weekdays.length || daysPerWeek,
          weekdays,
          updatedAt:
            typeof (entry as ShiftScheduleEntry).updatedAt === 'string'
              ? (entry as ShiftScheduleEntry).updatedAt
              : new Date().toISOString(),
        };
      }
    }
    return { schedules };
  } catch {
    return emptyStore();
  }
}

export function getShiftSchedule(userId: number): ShiftScheduleEntry | null {
  return readShiftScheduleStore().schedules[String(userId)] || null;
}

export function listShiftSchedules(): ShiftScheduleEntry[] {
  return Object.values(readShiftScheduleStore().schedules).sort((a, b) => a.userId - b.userId);
}

export function setShiftSchedule(input: {
  userId: number;
  daysPerWeek: number;
  weekdays: number[];
}): ShiftScheduleEntry {
  const userId = Math.trunc(Number(input.userId));
  if (!Number.isFinite(userId) || userId <= 0) {
    throw new Error('ناسنامەی کارمەند نادروستە.');
  }
  const weekdays = normalizeWeekdays(input.weekdays);
  const daysPerWeek = Math.trunc(Number(input.daysPerWeek));
  if (!Number.isInteger(daysPerWeek) || daysPerWeek < 1 || daysPerWeek > 7) {
    throw new Error('ژمارەی ڕۆژەکان دەبێت لە ١ تا ٧ بێت.');
  }
  if (weekdays.length !== daysPerWeek) {
    throw new Error(`پێویستە دقیقاً ${daysPerWeek} ڕۆژ هەڵبژێریت (ئێستا ${weekdays.length}).`);
  }
  const entry: ShiftScheduleEntry = {
    userId,
    daysPerWeek,
    weekdays,
    updatedAt: new Date().toISOString(),
  };
  const store = readShiftScheduleStore();
  store.schedules[String(userId)] = entry;
  writeStore(store);
  return entry;
}

export function clearShiftSchedule(userId: number): boolean {
  const store = readShiftScheduleStore();
  const key = String(userId);
  if (!store.schedules[key]) return false;
  delete store.schedules[key];
  writeStore(store);
  return true;
}

export function formatWeekdaysKu(weekdays: number[]): string {
  return normalizeWeekdays(weekdays)
    .map((day) => WEEKDAY_LABELS_KU[day])
    .join('، ');
}

export function formatShiftScheduleSummary(entry: ShiftScheduleEntry): string {
  return [
    `ڕۆژ لە هەفتە: ${entry.daysPerWeek}`,
    `ڕۆژەکان: ${formatWeekdaysKu(entry.weekdays)}`,
    'کاتی دەوام: ٤:٠٠ ی دوای نیوەڕۆ',
    'بیرخستنەوە: ٣:٥٥ ی دوای نیوەڕۆ (کاتی بەغدا)',
  ].join('\n');
}

/** True when this employee is on the 16:00 shift for the local weekday of `now`. */
export function isAfternoonShiftDay(
  userId: number,
  now: Date = new Date(),
  timeZone = attendanceTimeZone()
): boolean {
  const entry = getShiftSchedule(userId);
  if (!entry || entry.weekdays.length === 0) return false;
  const weekday = weekdayInTimeZone(now, timeZone);
  return entry.weekdays.includes(weekday);
}

export function hasAnyAfternoonShiftToday(
  now: Date = new Date(),
  timeZone = attendanceTimeZone()
): boolean {
  const weekday = weekdayInTimeZone(now, timeZone);
  return listShiftSchedules().some((entry) => entry.weekdays.includes(weekday));
}
