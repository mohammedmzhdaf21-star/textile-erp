import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatLatenessCaption,
  formatLatenessRate,
  formatWeeklyLatenessText,
  type WeeklyLatenessReport,
} from './latenessReport.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = path.join(rootDir, 'scripts', 'render-lateness-chart.py');

export type LatenessChartResult = {
  report: WeeklyLatenessReport;
  text: string;
  caption: string;
  /** PNG buffer when image rendering succeeded. */
  imagePng: Buffer | null;
  imageError?: string;
};

function buildChartPayload(report: WeeklyLatenessReport) {
  return {
    title: 'Weekly lateness',
    subtitle: `${report.week.startDate} → ${report.week.endDate}  (Sat–Fri · Asia/Baghdad)`,
    bars: report.rows.slice(0, 12).map((row) => ({
      label: row.name,
      value: row.avgMinutesLate,
      detail: `${row.lateDays}/${row.attendanceDays} late (${formatLatenessRate(row.lateRate)}) · avg ${row.avgMinutesLate}m · max ${row.maxMinutesLate}m · min ${row.minMinutesLate}m`,
    })),
    footer: report.excluded.length
      ? `Excluded: ${report.excluded.map((e) => e.name).join(', ')}`
      : 'Deadline-aware (morning / Friday / 16:00 shift)',
  };
}

/** Try Pillow helper; returns null when Python/Pillow unavailable. */
export function renderLatenessChartPng(report: WeeklyLatenessReport): {
  png: Buffer | null;
  error?: string;
} {
  if (!fs.existsSync(scriptPath)) {
    return { png: null, error: 'chart script missing' };
  }
  const payload = JSON.stringify(buildChartPayload(report));
  const result = spawnSync('python3', [scriptPath], {
    input: payload,
    encoding: 'buffer',
    maxBuffer: 8 * 1024 * 1024,
    timeout: 15_000,
  });
  if (result.error) {
    return { png: null, error: result.error.message };
  }
  if (result.status !== 0) {
    const err = (result.stderr?.toString('utf8') || `exit ${result.status}`).trim();
    return { png: null, error: err || 'chart render failed' };
  }
  const png = result.stdout;
  if (!png || png.length < 32 || png[0] !== 0x89 || png[1] !== 0x50) {
    return { png: null, error: 'invalid PNG output' };
  }
  return { png };
}

export function buildLatenessChart(report: WeeklyLatenessReport): LatenessChartResult {
  const text = formatWeeklyLatenessText(report);
  const caption = formatLatenessCaption(report);
  const rendered = renderLatenessChartPng(report);
  return {
    report,
    text,
    caption,
    imagePng: rendered.png,
    imageError: rendered.error,
  };
}
