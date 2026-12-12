import {
  attendanceDeadlineParts,
  getAttendanceTimezone,
  getZonedParts,
  listEmployees,
  readAttendanceStore,
  type AttendanceCompletion,
} from './attendance.js';
import { isAbsentTrackingDate } from './attendanceAbsent.js';
import { readControlOwner } from './owner.js';
import { listPointMembers } from './pointMembers.js';

/** Week runs Saturday → Friday (Asia/Baghdad local dates). */
export type WeekRange = {
  /** Saturday local date YYYY-MM-DD */
  startDate: string;
  /** Friday local date YYYY-MM-DD */
  endDate: string;
  dates: string[];
};

export type EmployeeLatenessStats = {
  userId: number;
  name: string;
  /** Present (selfie / owner-adjusted) days only — excludes absent. */
  attendanceDays: number;
  /** Days marked absent at 23:30 close (not counted in late minutes). */
  absentDays: number;
  lateDays: number;
  lateRate: number;
  /** Mean minutes late across late days only (0 if none). */
  avgMinutesLate: number;
  /** Highest single-day lateness minutes (0 if none). */
  maxMinutesLate: number;
  /** Lowest single-day lateness minutes among late days (0 if none). */
  minMinutesLate: number;
  lateMinutes: number[];
};

export type WeeklyLatenessReport = {
  week: WeekRange;
  rows: EmployeeLatenessStats[];
  excluded: Array<{ userId: number; name: string; reason: string }>;
};

function parseLocalDate(date: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!m) throw new Error(`Invalid local date: ${date}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** UTC noon on that calendar day → stable weekday in the attendance TZ. */
export function localDateToSampleUtc(date: string): Date {
  const { year, month, day } = parseLocalDate(date);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

export function addLocalDays(date: string, delta: number): string {
  const { year, month, day } = parseLocalDate(date);
  const utc = new Date(Date.UTC(year, month - 1, day + delta, 12, 0, 0));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Days since Saturday for JS weekday (0=Sun … 6=Sat):
 * Sat→0, Sun→1, … Fri→6.
 */
export function daysSinceSaturday(weekday: number): number {
  return (weekday + 1) % 7;
}

export function weekRangeContaining(
  localDate: string,
  timeZone = getAttendanceTimezone()
): WeekRange {
  const sample = localDateToSampleUtc(localDate);
  const { weekday } = getZonedParts(sample, timeZone);
  const startDate = addLocalDays(localDate, -daysSinceSaturday(weekday));
  const dates: string[] = [];
  for (let i = 0; i < 7; i += 1) dates.push(addLocalDays(startDate, i));
  return { startDate, endDate: dates[6]!, dates };
}

export function currentWeekRange(
  now: Date = new Date(),
  timeZone = getAttendanceTimezone()
): WeekRange {
  const { localDate } = getZonedParts(now, timeZone);
  return weekRangeContaining(localDate, timeZone);
}

export function shiftWeek(week: WeekRange, deltaWeeks: number): WeekRange {
  return weekRangeContaining(addLocalDays(week.startDate, deltaWeeks * 7));
}

/** Minutes late vs that day's deadline (morning / Friday / afternoon shift). Absent → 0. */
export function minutesLateForCompletion(
  completion: AttendanceCompletion,
  timeZone = getAttendanceTimezone()
): number {
  if (completion.absent) return 0;
  const at = new Date(completion.at);
  if (Number.isNaN(at.getTime())) return 0;
  const parts = getZonedParts(at, timeZone);
  const deadline = attendanceDeadlineParts(at, timeZone, completion.userId);
  const atSec = parts.hour * 3600 + parts.minute * 60 + parts.second;
  const dueSec = deadline.hour * 3600 + deadline.minute * 60;
  const lateSec = Math.max(0, atSec - dueSec);
  return Math.round(lateSec / 60);
}

function ownerUserId(): number | null {
  const configured = process.env.TELEGRAM_CONTROL_OWNER_ID?.trim();
  if (configured && Number.isFinite(Number(configured))) return Number(configured);
  const owner = readControlOwner();
  if (!owner) return null;
  const id = Number(owner.telegramUserId);
  return Number.isFinite(id) ? id : null;
}

function displayNameFor(userId: number): string {
  const employee = listEmployees().find((e) => e.userId === userId);
  if (employee?.name?.trim()) return employee.name.trim();
  const member = listPointMembers().find((m) => m.userId === userId);
  if (member?.name?.trim()) return member.name.trim();
  return String(userId);
}

export function buildWeeklyLatenessReport(opts?: {
  week?: WeekRange;
  now?: Date;
  timeZone?: string;
  /** Override who to exclude (defaults to control owner). */
  excludeUserIds?: number[];
}): WeeklyLatenessReport {
  const timeZone = opts?.timeZone || getAttendanceTimezone();
  const week = opts?.week || currentWeekRange(opts?.now, timeZone);
  const exclude = new Set<number>(
    opts?.excludeUserIds ??
      (() => {
        const id = ownerUserId();
        return id != null ? [id] : [];
      })()
  );

  const store = readAttendanceStore();
  const byUser = new Map<number, { lateMinutes: number[]; absentDays: number }>();

  for (const localDate of week.dates) {
    const day = store.completions[localDate];
    if (!day) continue;
    for (const completion of Object.values(day)) {
      if (!completion || !Number.isFinite(completion.userId)) continue;
      const bucket = byUser.get(completion.userId) || { lateMinutes: [], absentDays: 0 };
      if (completion.absent) {
        // Absences before feature start must never appear in charts/summaries.
        if (!isAbsentTrackingDate(localDate)) continue;
        bucket.absentDays += 1;
      } else {
        bucket.lateMinutes.push(minutesLateForCompletion(completion, timeZone));
      }
      byUser.set(completion.userId, bucket);
    }
  }

  const excluded: WeeklyLatenessReport['excluded'] = [];
  const approvedIds = new Set(listPointMembers('approved').map((m) => m.userId));

  const rows: EmployeeLatenessStats[] = [];
  for (const [userId, bucket] of byUser) {
    if (exclude.has(userId)) {
      excluded.push({
        userId,
        name: displayNameFor(userId),
        reason: 'خاوەن / تاقیکردنەوە (لە خشتە لابرا)',
      });
      continue;
    }
    // Prefer approved Point members; still include other registered employees with data.
    if (approvedIds.size > 0 && !approvedIds.has(userId) && !store.employees[String(userId)]) {
      continue;
    }
    const lateMinutes = bucket.lateMinutes;
    const attendanceDays = lateMinutes.length;
    const lateOnly = lateMinutes.filter((m) => m > 0);
    const lateDays = lateOnly.length;
    const avgMinutesLate =
      lateOnly.length > 0
        ? Math.round((lateOnly.reduce((a, b) => a + b, 0) / lateOnly.length) * 10) / 10
        : 0;
    rows.push({
      userId,
      name: displayNameFor(userId),
      attendanceDays,
      absentDays: bucket.absentDays,
      lateDays,
      lateRate: attendanceDays > 0 ? lateDays / attendanceDays : 0,
      avgMinutesLate,
      maxMinutesLate: lateOnly.length ? Math.max(...lateOnly) : 0,
      minMinutesLate: lateOnly.length ? Math.min(...lateOnly) : 0,
      lateMinutes,
    });
  }

  rows.sort((a, b) => {
    // Absent-only people still rank (after late stats) so they are visible in the table.
    if (b.avgMinutesLate !== a.avgMinutesLate) return b.avgMinutesLate - a.avgMinutesLate;
    if (b.maxMinutesLate !== a.maxMinutesLate) return b.maxMinutesLate - a.maxMinutesLate;
    if (b.lateDays !== a.lateDays) return b.lateDays - a.lateDays;
    if (b.lateRate !== a.lateRate) return b.lateRate - a.lateRate;
    if (b.absentDays !== a.absentDays) return b.absentDays - a.absentDays;
    return a.name.localeCompare(b.name, 'ckb');
  });

  return { week, rows, excluded };
}

export function formatLatenessRate(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export function formatWeeklyLatenessText(report: WeeklyLatenessReport): string {
  const lines = [
    'خشتەی دواکەوتنی هەفتەیی',
    `هەفتە: ${report.week.startDate} → ${report.week.endDate} (شەممە–هەینی)`,
    '',
  ];
  if (report.rows.length === 0) {
    lines.push('هیچ تۆماری ئامادەبوون / غایب بۆ ئەم هەفتەیە نەدۆزرایەوە.');
  } else {
    lines.push('ڕیزبەندی (زۆرترین دواکەوتن → کەمترین؛ غایبیش دەرکەوێت):');
    lines.push('');
    report.rows.forEach((row, index) => {
      const barLen = Math.min(12, Math.max(0, Math.round(row.avgMinutesLate / 5)));
      const bar = '█'.repeat(barLen) || '·';
      const absentOnly = row.attendanceDays === 0 && row.absentDays > 0;
      lines.push(`${index + 1}. ${row.name || String(row.userId)}`);
      if (absentOnly) {
        lines.push(`   غایب: ${row.absentDays} ڕۆژ (هیچ سێڵفی نییە — لە خولەکی دواکەوتن ناژمێردرێت)`);
      } else {
        lines.push(
          `   دواکەوتن: ${row.lateDays}/${row.attendanceDays} (${formatLatenessRate(row.lateRate)})`,
          `   غایب: ${row.absentDays} ڕۆژ`,
          `   ناوەند: ${row.avgMinutesLate} خول · زۆر: ${row.maxMinutesLate} · کەم: ${row.minMinutesLate}`,
          `   ${bar}`
        );
      }
      lines.push('');
    });
  }
  const absentees = report.rows.filter((r) => r.absentDays > 0);
  if (absentees.length) {
    lines.push(
      'کۆی غایب (ئەم هەفتەیە):',
      ...absentees.map((r) => `· ${r.name || r.userId}: ${r.absentDays} ڕۆژ`),
      ''
    );
  }
  if (report.excluded.length) {
    lines.push(
      'لابراو:',
      ...report.excluded.map((e) => `· ${e.name} — ${e.reason}`),
      ''
    );
  }
  lines.push('کاتەکان بەپێی وادەی هەر ڕۆژ (بەیانی / هەینی / ٤:٠٠). غایب = دواکەوتن نییە.');
  return lines.filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n');
}

export function formatLatenessCaption(report: WeeklyLatenessReport): string {
  const top = report.rows.slice(0, 8).map((row, i) => {
    const name = row.name || String(row.userId);
    if (row.attendanceDays === 0 && row.absentDays > 0) {
      return `${i + 1}) ${name}: غایب ${row.absentDays}`;
    }
    const absent = row.absentDays > 0 ? ` · غایب ${row.absentDays}` : '';
    return `${i + 1}) ${name}: ${row.lateDays}/${row.attendanceDays} · ناوەند ${row.avgMinutesLate}خ · زۆر ${row.maxMinutesLate}${absent}`;
  });
  const lines = [
    `دواکەوتنی هەفتە ${report.week.startDate} → ${report.week.endDate}`,
    top.length ? top.join('\n') : 'هیچ داتایەک نییە.',
  ];
  if (report.excluded.length) {
    lines.push(`لابراو: ${report.excluded.map((e) => e.name).join('، ')}`);
  }
  return lines.join('\n').slice(0, 1000);
}
