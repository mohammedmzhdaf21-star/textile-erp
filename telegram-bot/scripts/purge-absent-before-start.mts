#!/usr/bin/env npx tsx
/**
 * Remove absent placeholder completions dated before ABSENT_TRACKING_START
 * (default 2026-12-09 Asia/Baghdad). Present selfies are never touched.
 *
 * Usage (from telegram-bot/):
 *   npx tsx scripts/purge-absent-before-start.mts            # dry-run
 *   npx tsx scripts/purge-absent-before-start.mts --execute  # backup + write
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ABSENT_TRACKING_START,
  purgeAbsentRecordsBefore,
} from '../src/attendanceAbsent.js';
import { getAttendanceStorePath, readAttendanceStore } from '../src/attendance.js';
import { getPointsStorePath } from '../src/points.js';

const botRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(botRoot, 'data');
const execute = process.argv.includes('--execute');

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function copyIfExists(src: string, dest: string) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function main() {
  const beforeDate = ABSENT_TRACKING_START;
  const attPath = getAttendanceStorePath();
  const pointsPath = getPointsStorePath();

  console.log(`ABSENT_TRACKING_START=${beforeDate}`);
  console.log(`attendance store: ${attPath}`);
  console.log(`mode: ${execute ? 'EXECUTE' : 'DRY-RUN'}`);

  const dry = purgeAbsentRecordsBefore({ beforeDate, dryRun: true });
  console.log(`would_remove_absents=${dry.removed.length}`);
  for (const row of dry.removed) {
    console.log(`  - ${row.localDate} uid=${row.userId} ${row.name}`);
  }
  console.log(
    `would_trim_settledDates=${JSON.stringify(dry.settledDatesRemoved)} ownerNotified=${JSON.stringify(dry.ownerNotifiedDatesRemoved)}`
  );

  // Points audit: ledger should have nothing to reverse for bogus absents
  // (marking absent already called reverseAttendancePointsForDay; live ledger is usually empty).
  type LedgerRow = { localDate?: string; userId?: number; delta?: number; reason?: string; workTitle?: string };
  let preStartLedger: LedgerRow[] = [];
  if (fs.existsSync(pointsPath)) {
    try {
      const points = JSON.parse(fs.readFileSync(pointsPath, 'utf8')) as {
        ledger?: LedgerRow[];
      };
      preStartLedger = (points.ledger || []).filter(
        (e) => e.localDate && e.localDate < beforeDate
      );
    } catch (error) {
      console.error('points.json read failed', error);
    }
  }
  console.log(`points_ledger_rows_before_start=${preStartLedger.length}`);
  for (const e of preStartLedger.slice(0, 20)) {
    console.log(
      `  ledger ${e.localDate} uid=${e.userId} delta=${e.delta} reason=${e.reason} title=${e.workTitle || ''}`
    );
  }

  const reportPath = path.join(
    dataDir,
    `purge-absent-before-${beforeDate}-${execute ? 'execute' : 'dry'}-${stamp()}.json`
  );
  const report = {
    beforeDate,
    execute,
    at: new Date().toISOString(),
    dry,
    pointsLedgerBeforeStart: preStartLedger,
    keptAbsentOnOrAfterStart: [] as Array<{ localDate: string; userId: number; name: string }>,
  };

  const store = readAttendanceStore();
  for (const localDate of Object.keys(store.completions || {}).sort()) {
    if (localDate < beforeDate) continue;
    const day = store.completions[localDate] || {};
    for (const completion of Object.values(day)) {
      if (!completion?.absent) continue;
      report.keptAbsentOnOrAfterStart.push({
        localDate,
        userId: completion.userId,
        name: completion.name,
      });
    }
  }

  if (!execute) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(`dry report → ${reportPath}`);
    console.log('Re-run with --execute to backup and apply.');
    return;
  }

  const backupDir = path.join(dataDir, 'backups', `purge-absent-before-${beforeDate}-${stamp()}`);
  fs.mkdirSync(backupDir, { recursive: true });
  copyIfExists(attPath, path.join(backupDir, 'attendance.json'));
  copyIfExists(pointsPath, path.join(backupDir, 'points.json'));
  console.log(`backup → ${backupDir}`);

  const applied = purgeAbsentRecordsBefore({ beforeDate, dryRun: false });
  report.dry = { ...applied, dryRun: false };
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`removed=${applied.removed.length}`);
  console.log(`execute report → ${reportPath}`);
}

main();
