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
  limit?: number;
}): AbsentReportEntry[] {
  const since = opts?.sinceDate || ABSENT_TRACKING_START;
  const limit = Math.max(1, Math.min(100, opts?.limit ?? 30));
  return readStore()
    .reports.filter((r) => r.localDate >= since)
    .sort((a, b) => b.localDate.localeCompare(a.localDate))
    .slice(0, limit);
}

export function formatAbsentReportsList(reports: AbsentReportEntry[]): string {
  if (reports.length === 0) {
    return [
      '📋 مێژووی غایبان',
      `لە ${ABSENT_TRACKING_START}ەوە هیچ ڕاپۆرتێکی غایب پاشەکەوت نەکراوە.`,
    ].join('\n');
  }
  const lines = ['📋 مێژووی غایبان (Info bot)', ''];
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
