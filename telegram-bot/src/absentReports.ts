import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ABSENT_TRACKING_START } from './attendanceAbsent.js';

export type AbsentReportEntry = {
  localDate: string;
  at: string;
  absentees: Array<{ userId: number; name: string }>;
  /** True when the Info-bot DM was delivered. */
  notified: boolean;
};

type AbsentReportsStore = {
  reports: AbsentReportEntry[];
};

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultStorePath = path.join(rootDir, 'data', 'absent-reports.json');
const MAX_REPORTS = 400;

let storePathOverride: string | null = null;

export function setAbsentReportsStorePathForTests(next: string | null): void {
  storePathOverride = next;
}

export function getAbsentReportsStorePath(): string {
  return storePathOverride || defaultStorePath;
}

function emptyStore(): AbsentReportsStore {
  return { reports: [] };
}

function readStore(): AbsentReportsStore {
  try {
    const file = getAbsentReportsStorePath();
    if (!fs.existsSync(file)) return emptyStore();
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<AbsentReportsStore>;
    const reports = Array.isArray(parsed.reports)
      ? parsed.reports.filter(
          (row): row is AbsentReportEntry =>
            Boolean(row) &&
            typeof row.localDate === 'string' &&
            Array.isArray(row.absentees)
        )
      : [];
    return { reports };
  } catch {
    return emptyStore();
  }
}

function writeStore(store: AbsentReportsStore): void {
  const file = getAbsentReportsStorePath();
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const trimmed =
    store.reports.length > MAX_REPORTS
      ? store.reports.slice(store.reports.length - MAX_REPORTS)
      : store.reports;
  fs.writeFileSync(file, `${JSON.stringify({ reports: trimmed }, null, 2)}\n`, 'utf8');
}

export function saveAbsentReport(input: {
  localDate: string;
  absentees: Array<{ userId: number; name: string }>;
  notified: boolean;
  at?: string;
}): AbsentReportEntry {
  const store = readStore();
  const entry: AbsentReportEntry = {
    localDate: input.localDate,
    at: input.at || new Date().toISOString(),
    absentees: input.absentees.map((a) => ({
      userId: a.userId,
      name: a.name,
    })),
    notified: Boolean(input.notified),
  };
  store.reports = store.reports.filter((r) => r.localDate !== entry.localDate);
  store.reports.push(entry);
  store.reports.sort((a, b) => a.localDate.localeCompare(b.localDate));
  writeStore(store);
  return entry;
}

export function listAbsentReports(opts?: {
  sinceDate?: string;
  untilDate?: string;
  limit?: number;
}): AbsentReportEntry[] {
  const since = opts?.sinceDate || ABSENT_TRACKING_START;
  const until = opts?.untilDate;
  const limit = Math.max(1, Math.min(100, opts?.limit ?? 30));
  return readStore()
    .reports.filter(
      (r) => r.localDate >= since && (until == null || r.localDate <= until)
    )
    .sort((a, b) => b.localDate.localeCompare(a.localDate))
    .slice(0, limit);
}

export type AbsentHistoryWindow = {
  /** Inclusive start date (YYYY-MM-DD). */
  startDate: string;
  /** Inclusive end date (YYYY-MM-DD). */
  endDate: string;
  /** First tracking window starts at ABSENT_TRACKING_START, not the 1st. */
  isFirst: boolean;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function parseIsoDate(localDate: string): { year: number; month: number; day: number } | null {
  if (!ISO_DATE.test(localDate)) return null;
  const year = Number(localDate.slice(0, 4));
  const month = Number(localDate.slice(5, 7));
  const day = Number(localDate.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/** First day of the month after `year-month`. */
export function firstOfNextMonth(year: number, month: number): string {
  if (month >= 12) return isoDate(year + 1, 1, 1);
  return isoDate(year, month + 1, 1);
}

export function firstAbsentHistoryWindow(): AbsentHistoryWindow {
  const start = parseIsoDate(ABSENT_TRACKING_START) || { year: 2026, month: 12, day: 9 };
  return {
    startDate: ABSENT_TRACKING_START,
    endDate: firstOfNextMonth(start.year, start.month),
    isFirst: true,
  };
}

export function calendarAbsentHistoryWindow(year: number, month: number): AbsentHistoryWindow {
  return {
    startDate: isoDate(year, month, 1),
    endDate: firstOfNextMonth(year, month),
    isFirst: false,
  };
}

export function absentHistoryWindowByStart(startDate: string): AbsentHistoryWindow | null {
  const first = firstAbsentHistoryWindow();
  if (startDate === first.startDate) return first;
  const parsed = parseIsoDate(startDate);
  if (!parsed || parsed.day !== 1) return null;
  if (startDate < first.endDate) return null;
  return calendarAbsentHistoryWindow(parsed.year, parsed.month);
}

export function shiftAbsentHistoryWindow(
  window: AbsentHistoryWindow,
  delta: -1 | 1
): AbsentHistoryWindow | null {
  const first = firstAbsentHistoryWindow();
  if (delta < 0) {
    if (window.isFirst || window.startDate <= first.startDate) return null;
    if (window.startDate === first.endDate) return first;
    const parsed = parseIsoDate(window.startDate);
    if (!parsed) return null;
    const prevMonth = parsed.month === 1 ? 12 : parsed.month - 1;
    const prevYear = parsed.month === 1 ? parsed.year - 1 : parsed.year;
    const prev = calendarAbsentHistoryWindow(prevYear, prevMonth);
    if (prev.startDate < first.endDate) return first;
    return prev;
  }
  return absentHistoryWindowByStart(window.endDate);
}

/**
 * Window that should open by default for `today`.
 * Before 1 Jan the first window (9 Dec → 1 Jan) is current.
 * From 1 Jan onward the matching calendar month is current.
 */
export function currentAbsentHistoryWindow(today: string): AbsentHistoryWindow {
  const first = firstAbsentHistoryWindow();
  if (!ISO_DATE.test(today) || today < first.endDate) return first;
  const parsed = parseIsoDate(today) || parseIsoDate(first.endDate)!;
  return calendarAbsentHistoryWindow(parsed.year, parsed.month);
}

export function listAbsentReportsForWindow(window: AbsentHistoryWindow): AbsentReportEntry[] {
  return listAbsentReports({
    sinceDate: window.startDate,
    untilDate: window.endDate,
    limit: 40,
  });
}

export function formatAbsentReportsList(
  reports: AbsentReportEntry[],
  window?: AbsentHistoryWindow
): string {
  const header = ['📋 مێژووی غایبان (Info bot)'];
  if (window) {
    header.push(`ماوە: ${window.startDate} تا ${window.endDate}`);
    header.push('هەردوو بەرواری دەستپێک و کۆتایی لە لیستەکەدان.');
    if (!window.isFirst) {
      header.push(`ڕۆژی ${window.startDate} لە ماوەی پێشووشدا دەردەکەوێت.`);
    } else {
      header.push(`ڕۆژی ${window.endDate} لە ماوەی داهاتووشدا دەردەکەوێت.`);
    }
  }
  if (reports.length === 0) {
    return [
      ...header,
      window
        ? 'لەم ماوەیەدا هیچ ڕاپۆرتێکی غایب پاشەکەوت نەکراوە.'
        : `لە ${ABSENT_TRACKING_START}ەوە هیچ ڕاپۆرتێکی غایب پاشەکەوت نەکراوە.`,
    ].join('\n');
  }
  const lines = [...header, ''];
  for (const report of reports) {
    lines.push(`• ${report.localDate} — ${report.absentees.length} غایب`);
    if (report.absentees.length === 0) {
      lines.push('   (هیچ غایبێک نەبوو)');
    } else {
      for (const a of report.absentees.slice(0, 12)) {
        lines.push(`   - ${a.name}`);
      }
      if (report.absentees.length > 12) {
        lines.push(`   … +${report.absentees.length - 12}`);
      }
    }
  }
  return lines.join('\n');
}

const TELEGRAM_SAFE_LENGTH = 3900;

/** Split a long month list so each Telegram message stays under the limit. */
export function formatAbsentHistoryMessages(
  reports: AbsentReportEntry[],
  window: AbsentHistoryWindow
): string[] {
  const full = formatAbsentReportsList(reports, window);
  if (full.length <= TELEGRAM_SAFE_LENGTH) return [full];
  const header = formatAbsentReportsList([], window).split('\n').slice(0, 4).join('\n');
  const chunks: string[] = [];
  let current = header;
  const bodyLines = full.split('\n').slice(header.split('\n').length);
  for (const line of bodyLines) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length > TELEGRAM_SAFE_LENGTH && current) {
      chunks.push(current);
      current = `${header}\n${line}`;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [full.slice(0, TELEGRAM_SAFE_LENGTH)];
}
