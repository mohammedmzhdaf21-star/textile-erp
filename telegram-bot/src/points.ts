import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getAttendanceTimezone,
  getCompletionForDate,
  getZonedParts,
  hasCompletedAttendanceToday,
  listEmployees,
} from './attendance.js';
import {
  findWork,
  isAttendanceWorkTitle,
  isAttendanceWorkVisibleToday,
  listBranches,
  type WorkItem,
  type WorkTaskType,
} from './erakekan.js';
import { isTasksEnabled } from './features.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const defaultStorePath = path.join(dataDir, 'points.json');

/** Local hour (Asia/Baghdad) at/after which mandatory misses for that day are settled. */
export const POINTS_MANDATORY_CUTOFF_HOUR = 23;

export type PointsTaskRule = {
  branchId: string;
  workId: string;
  /** Positive integer. Meaning depends on the task's current type when applied. */
  points: number;
  updatedAt: string;
  updatedBy: number | null;
};

export type PointsLedgerReason =
  | 'optional_complete'
  | 'mandatory_miss'
  | 'manual_adjust';

export type PointsLedgerEntry = {
  id: string;
  userId: number;
  delta: number;
  balanceAfter: number;
  reason: PointsLedgerReason;
  branchId: string;
  workId: string;
  workTitle: string;
  localDate: string;
  at: string;
  note?: string | null;
};

export type PointsStore = {
  /** `${branchId}:${workId}` → rule */
  rules: Record<string, PointsTaskRule>;
  /** telegram userId → balance */
  balances: Record<string, number>;
  ledger: PointsLedgerEntry[];
  /** localDate → idempotencyKey → entryId */
  applied: Record<string, Record<string, string>>;
  /** localDates already fully settled for mandatory misses */
  settledDates: string[];
};

let storePathOverride: string | null = null;

export function setPointsStorePathForTests(next: string | null) {
  storePathOverride = next;
}

export function getPointsStorePath() {
  return storePathOverride || defaultStorePath;
}

function emptyStore(): PointsStore {
  return { rules: {}, balances: {}, ledger: [], applied: {}, settledDates: [] };
}

function ensureDataDir() {
  const dir = path.dirname(getPointsStorePath());
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readStore(): PointsStore {
  try {
    const storePath = getPointsStorePath();
    if (!fs.existsSync(storePath)) return emptyStore();
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<PointsStore>;
    return {
      rules: parsed.rules && typeof parsed.rules === 'object' ? parsed.rules : {},
      balances: parsed.balances && typeof parsed.balances === 'object' ? parsed.balances : {},
      ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
      applied: parsed.applied && typeof parsed.applied === 'object' ? parsed.applied : {},
      settledDates: Array.isArray(parsed.settledDates) ? parsed.settledDates.map(String) : [],
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(store: PointsStore): PointsStore {
  ensureDataDir();
  const storePath = getPointsStorePath();
  const tmp = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, storePath);
  return store;
}

function newId() {
  return randomBytes(6).toString('hex');
}

export function ruleKey(branchId: string, workId: string): string {
  return `${branchId}:${workId}`;
}

export function getPointsTimezone(): string {
  return getAttendanceTimezone();
}

export function parsePointsAmount(raw: string): number | null {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[^\d]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 99999) return null;
  return n;
}

export function getTaskPointsRule(branchId: string, workId: string): PointsTaskRule | null {
  return readStore().rules[ruleKey(branchId, workId)] || null;
}

export function setTaskPointsRule(
  branchId: string,
  workId: string,
  points: number,
  updatedBy: number | null = null
): PointsTaskRule {
  if (!Number.isInteger(points) || points < 1 || points > 99999) {
    throw new Error('ژمارەی خاڵ دەبێت لە ١ تا ٩٩٩٩٩ بێت.');
  }
  const found = findWork(branchId, workId);
  if (!found) throw new Error('ئەرک نەدۆزرایەوە.');
  // Revoked tasks stay on the master list — points may still be set/edited for later re-send.
  const store = readStore();
  const key = ruleKey(found.branch.id, found.work.id);
  const rule: PointsTaskRule = {
    branchId: found.branch.id,
    workId: found.work.id,
    points,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  store.rules[key] = rule;
  writeStore(store);
  return rule;
}

export function clearTaskPointsRule(branchId: string, workId: string): boolean {
  const store = readStore();
  const key = ruleKey(branchId, workId);
  if (!store.rules[key]) return false;
  delete store.rules[key];
  writeStore(store);
  return true;
}

export function listTaskPointsRules(): PointsTaskRule[] {
  return Object.values(readStore().rules);
}

/** All works of a type on a branch (including revoked) for the points picker. */
export function listPointsWorksForBranch(
  branchId: string,
  taskType: WorkTaskType
): Array<{ branchId: string; branchName: string; work: WorkItem; points: number | null }> {
  const branch = listBranches().find(
    (entry) =>
      entry.id === branchId || entry.name.toLowerCase() === String(branchId).trim().toLowerCase()
  );
  if (!branch) return [];
  return branch.works
    .filter((work) => work.taskType === taskType)
    .map((work) => ({
      branchId: branch.id,
      branchName: branch.name,
      work,
      points: getTaskPointsRule(branch.id, work.id)?.points ?? null,
    }));
}

/** Branches that have at least one work of the given type (including revoked). */
export function listPointsBranchesForType(
  taskType: WorkTaskType
): Array<{ branchId: string; branchName: string; count: number }> {
  return listBranches()
    .map((branch) => ({
      branchId: branch.id,
      branchName: branch.name,
      count: branch.works.filter((work) => work.taskType === taskType).length,
    }))
    .filter((row) => row.count > 0);
}

export function getEmployeeBalance(userId: number): number {
  const raw = readStore().balances[String(userId)];
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

export function listEmployeeBalances(): Array<{
  userId: number;
  name: string;
  username: string | null;
  balance: number;
}> {
  const store = readStore();
  const employees = listEmployees();
  const byId = new Map(employees.map((e) => [e.userId, e]));
  const ids = new Set<number>([
    ...employees.map((e) => e.userId),
    ...Object.keys(store.balances).map((id) => Number(id)).filter((n) => Number.isFinite(n)),
  ]);
  return [...ids]
    .map((userId) => {
      const emp = byId.get(userId);
      return {
        userId,
        name: emp?.name || `user ${userId}`,
        username: emp?.username ?? null,
        balance: getEmployeeBalance(userId),
      };
    })
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, 'ckb'));
}

export function listLedgerForUser(userId: number, limit = 15): PointsLedgerEntry[] {
  return readStore()
    .ledger.filter((entry) => entry.userId === userId)
    .slice()
    .reverse()
    .slice(0, Math.max(1, limit));
}

function alreadyApplied(store: PointsStore, localDate: string, key: string): boolean {
  return Boolean(store.applied[localDate]?.[key]);
}

function appendEntry(
  store: PointsStore,
  entry: Omit<PointsLedgerEntry, 'id' | 'balanceAfter' | 'at'> & { at?: string },
  idempotencyKey: string
): PointsLedgerEntry | null {
  if (alreadyApplied(store, entry.localDate, idempotencyKey)) return null;
  const prev = Number(store.balances[String(entry.userId)] || 0);
  const balanceAfter = prev + entry.delta;
  store.balances[String(entry.userId)] = balanceAfter;
  const full: PointsLedgerEntry = {
    id: newId(),
    userId: entry.userId,
    delta: entry.delta,
    balanceAfter,
    reason: entry.reason,
    branchId: entry.branchId,
    workId: entry.workId,
    workTitle: entry.workTitle,
    localDate: entry.localDate,
    at: entry.at || new Date().toISOString(),
    note: entry.note ?? null,
  };
  store.ledger.push(full);
  if (!store.applied[entry.localDate]) store.applied[entry.localDate] = {};
  store.applied[entry.localDate]![idempotencyKey] = full.id;
  return full;
}

/**
 * Award optional-task points when an employee completes the task.
 * Idempotent per completion timestamp.
 */
export function awardOptionalCompletion(options: {
  branchId: string;
  workId: string;
  userId: number;
  work?: WorkItem;
  now?: Date;
}): PointsLedgerEntry | null {
  const found = findWork(options.branchId, options.workId);
  const work = options.work || found?.work;
  const branch = found?.branch;
  if (!work || !branch) return null;
  if (work.taskType !== 'optional') return null;
  if (work.status === 'revoked') return null;
  if (work.status !== 'completed' || !work.completedAt) return null;

  const rule = getTaskPointsRule(branch.id, work.id);
  if (!rule || rule.points < 1) return null;

  const now = options.now || new Date();
  const completedAt = new Date(work.completedAt);
  const { localDate } = getZonedParts(
    Number.isNaN(completedAt.getTime()) ? now : completedAt,
    getPointsTimezone()
  );
  const idem = `opt:${branch.id}:${work.id}:${options.userId}:${work.completedAt}`;

  const store = readStore();
  const entry = appendEntry(
    store,
    {
      userId: options.userId,
      delta: rule.points,
      reason: 'optional_complete',
      branchId: branch.id,
      workId: work.id,
      workTitle: work.title,
      localDate,
      note: `+${rule.points} بۆ تەواوكردنی ئەركی ئارەزوومەندانە`,
    },
    idem
  );
  if (entry) writeStore(store);
  return entry;
}

function isPastMandatoryCutoff(now: Date, timeZone = getPointsTimezone()): boolean {
  const parts = getZonedParts(now, timeZone);
  return parts.hour > POINTS_MANDATORY_CUTOFF_HOUR ||
    (parts.hour === POINTS_MANDATORY_CUTOFF_HOUR && parts.minute >= 0);
}

/**
 * After the daily cutoff, deduct mandatory points for incomplete work.
 * - Normal mandatory: deduct from the taker if started but not completed.
 * - Attendance titles: deduct each registered employee without today's selfie
 *   (weekday vs Friday title visibility respected).
 * Revoked tasks skipped. Once per task/user/day.
 */
export function settleMandatoryMisses(options?: {
  now?: Date;
  forceDate?: string;
}): {
  localDate: string;
  deducted: number;
  skippedAlreadySettled: boolean;
  entries: PointsLedgerEntry[];
} {
  // Global tasks flag only (not tester bypass) — settlement would debit real employees.
  if (!isTasksEnabled()) {
    const nowEarly = options?.now || new Date();
    const partsEarly = getZonedParts(nowEarly, getPointsTimezone());
    return {
      localDate: options?.forceDate || partsEarly.localDate,
      deducted: 0,
      skippedAlreadySettled: false,
      entries: [],
    };
  }

  const now = options?.now || new Date();
  const tz = getPointsTimezone();
  const parts = getZonedParts(now, tz);
  const localDate = options?.forceDate || parts.localDate;

  const store = readStore();
  if (!options?.forceDate && store.settledDates.includes(localDate)) {
    return { localDate, deducted: 0, skippedAlreadySettled: true, entries: [] };
  }
  if (!options?.forceDate && !isPastMandatoryCutoff(now, tz)) {
    return { localDate, deducted: 0, skippedAlreadySettled: false, entries: [] };
  }

  const entries: PointsLedgerEntry[] = [];
  const employees = listEmployees();

  for (const branch of listBranches()) {
    for (const work of branch.works) {
      if (work.status === 'revoked') continue;
      if (work.taskType !== 'mandatory') continue;
      const rule = store.rules[ruleKey(branch.id, work.id)];
      if (!rule || rule.points < 1) continue;

      if (isAttendanceWorkTitle(work.title)) {
        if (!isAttendanceWorkVisibleToday(work.title, now)) continue;
        for (const employee of employees) {
          // Present selfie or absent placeholder — no mandatory-miss charge.
          // Absent is recorded at 23:30 and is not treated as lateness.
          if (getCompletionForDate(employee.userId, localDate)) continue;
          const idem = `man:${branch.id}:${work.id}:${employee.userId}:${localDate}`;
          const entry = appendEntry(
            store,
            {
              userId: employee.userId,
              delta: -rule.points,
              reason: 'mandatory_miss',
              branchId: branch.id,
              workId: work.id,
              workTitle: work.title,
              localDate,
              note: `-${rule.points} ئەركی پێویست تەواونەكرا (ئامادەبوون)`,
            },
            idem
          );
          if (entry) entries.push(entry);
        }
        continue;
      }

      // Normal mandatory: only charge the employee who started but did not finish.
      if (work.status === 'completed') continue;
      if (
        work.status !== 'taken' &&
        work.status !== 'before' &&
        work.status !== 'done_checked'
      ) {
        continue;
      }
      const takerId = work.takenBy?.userId;
      if (!takerId) continue;
      const idem = `man:${branch.id}:${work.id}:${takerId}:${localDate}`;
      const entry = appendEntry(
        store,
        {
          userId: takerId,
          delta: -rule.points,
          reason: 'mandatory_miss',
          branchId: branch.id,
          workId: work.id,
          workTitle: work.title,
          localDate,
          note: `-${rule.points} ئەركی پێویست تەواونەكرا`,
        },
        idem
      );
      if (entry) entries.push(entry);
    }
  }

  if (!store.settledDates.includes(localDate)) {
    store.settledDates.push(localDate);
  }
  writeStore(store);
  return {
    localDate,
    deducted: entries.length,
    skippedAlreadySettled: false,
    entries,
  };
}

/**
 * Undo today's attendance-related point ledger rows for one employee
 * (e.g. mandatory selfie miss) so a renewed selfie day starts clean.
 */
export function reverseAttendancePointsForDay(
  userId: number,
  localDate: string
): { removed: number; balanceDelta: number } {
  const store = readStore();
  const removeIds = new Set<string>();
  let sumDeltas = 0;
  for (const entry of store.ledger) {
    if (entry.userId !== userId || entry.localDate !== localDate) continue;
    const attendanceRelated =
      entry.reason === 'mandatory_miss' &&
      (isAttendanceWorkTitle(entry.workTitle || '') ||
        Boolean(entry.note && entry.note.includes('ئامادەبوون')));
    if (!attendanceRelated) continue;
    removeIds.add(entry.id);
    sumDeltas += entry.delta;
  }
  if (removeIds.size === 0) return { removed: 0, balanceDelta: 0 };

  store.ledger = store.ledger.filter((entry) => !removeIds.has(entry.id));
  const appliedDay = store.applied[localDate];
  if (appliedDay) {
    for (const [key, entryId] of Object.entries(appliedDay)) {
      if (removeIds.has(entryId) || key.includes(`:${userId}:${localDate}`)) {
        // Only drop man: keys that belong to this user/day (attendance renew).
        if (key.startsWith('man:') && key.includes(`:${userId}:${localDate}`)) {
          delete appliedDay[key];
        } else if (removeIds.has(entryId)) {
          delete appliedDay[key];
        }
      }
    }
    if (Object.keys(appliedDay).length === 0) delete store.applied[localDate];
  }
  // Undo the ledger deltas on the running balance.
  const prev = Number(store.balances[String(userId)] || 0);
  store.balances[String(userId)] = prev - sumDeltas;
  writeStore(store);
  return { removed: removeIds.size, balanceDelta: -sumDeltas };
}

export function formatPointsRuleHint(taskType: WorkTaskType, points: number | null): string {
  if (points == null || points < 1) return 'خاڵ دانەنراوە';
  if (taskType === 'optional') return `ئارەزوومەندانە: +${points} خاڵ کاتێک تەواو بێت`;
  return `پێویست: -${points} خاڵ ئەگەر تەواونەکرێت`;
}

export function formatBalanceLine(userId: number): string {
  return `خاڵەکانت: ${getEmployeeBalance(userId)}`;
}

export function formatLedgerLines(entries: PointsLedgerEntry[]): string {
  if (entries.length === 0) return 'هیچ جووڵەیەکی خاڵ نییە.';
  return entries
    .map((entry) => {
      const sign = entry.delta > 0 ? `+${entry.delta}` : `${entry.delta}`;
      return `• ${entry.localDate} ${sign} — ${entry.workTitle} (کۆ: ${entry.balanceAfter})`;
    })
    .join('\n');
}
