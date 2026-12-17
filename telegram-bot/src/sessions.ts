import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type ControlSession =
  | { kind: 'idle' }
  | { kind: 'await_branch_name' }
  | { kind: 'await_remove_branch_name' }
  | { kind: 'await_work_branch' }
  | { kind: 'await_work_title'; branchName: string }
  | { kind: 'await_work_type'; branchName: string; title: string }
  | {
      kind: 'await_work_duration';
      branchName: string;
      title: string;
      taskType: 'mandatory' | 'optional';
    }
  | { kind: 'await_duration_branch' }
  | { kind: 'await_work_duration_edit'; branchId: string; workId: string }
  | { kind: 'await_remove_work_branch' }
  | { kind: 'await_remove_work_title'; branchName: string }
  | { kind: 'await_change_type_branch' }
  | { kind: 'await_assign_branch' }
  | { kind: 'assign_pick'; branchId: string; selected: string[] }
  | { kind: 'await_points_value'; branchId: string; workId: string }
  | {
      kind: 'await_point_member_name';
      userId: number;
      purpose: 'approve' | 'rename';
    }
  | {
      kind: 'shift_schedule_weekdays';
      userId: number;
      daysPerWeek: number;
      selected: number[];
    }
  | {
      kind: 'await_adjust_attendance_time';
      targetUserId: number;
      localDate: string;
      branchId?: string;
      branchName?: string;
      creating?: boolean;
    };

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const storePath = path.join(rootDir, 'data', 'control-sessions.json');

type SessionStore = Record<string, ControlSession>;

function ensureDataDir() {
  const dir = path.dirname(storePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readAll(): SessionStore {
  try {
    if (!fs.existsSync(storePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as SessionStore;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

function writeAll(store: SessionStore) {
  ensureDataDir();
  fs.writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
}

export function getControlSession(userId: number | string): ControlSession {
  return readAll()[String(userId)] || { kind: 'idle' };
}

export function setControlSession(userId: number | string, session: ControlSession): void {
  const store = readAll();
  const key = String(userId);
  if (session.kind === 'idle') {
    delete store[key];
  } else {
    store[key] = session;
  }
  writeAll(store);
}

export function clearControlSession(userId: number | string): void {
  setControlSession(userId, { kind: 'idle' });
}

export type PointSession =
  | { kind: 'idle' }
  | { kind: 'await_before'; branchId: string; workId: string }
  | { kind: 'await_after'; branchId: string; workId: string }
  /** Attendance selfie via Mini App (native capture fallback). Chat Photo gated by feature flag. */
  | { kind: 'await_attendance'; localDate: string };

const pointStorePath = path.join(rootDir, 'data', 'point-sessions.json');

type PointSessionStore = Record<string, PointSession>;

function readPointAll(): PointSessionStore {
  try {
    if (!fs.existsSync(pointStorePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(pointStorePath, 'utf8')) as PointSessionStore;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

function writePointAll(store: PointSessionStore) {
  ensureDataDir();
  fs.writeFileSync(pointStorePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
}

export function getPointSession(userId: number | string): PointSession {
  return readPointAll()[String(userId)] || { kind: 'idle' };
}

export function setPointSession(userId: number | string, session: PointSession): void {
  const store = readPointAll();
  const key = String(userId);
  if (session.kind === 'idle') {
    delete store[key];
  } else {
    store[key] = session;
  }
  writePointAll(store);
}

export function clearPointSession(userId: number | string): void {
  setPointSession(userId, { kind: 'idle' });
}

/** Clear before/after sessions that point at attendance titles (selfie-only flow). */
export function clearAttendancePointSessions(
  isAttendanceWork: (branchId: string, workId: string) => boolean
): number {
  const store = readPointAll();
  let cleared = 0;
  for (const [userId, session] of Object.entries(store)) {
    if (session.kind !== 'await_before' && session.kind !== 'await_after') continue;
    if (!isAttendanceWork(session.branchId, session.workId)) continue;
    delete store[userId];
    cleared += 1;
  }
  if (cleared > 0) writePointAll(store);
  return cleared;
}

/**
 * Drop task photo sessions for users who must not see Point tasks (non-testers while flag OFF).
 * Leaves `await_attendance` sessions intact.
 */
export function clearTaskPointSessionsForUsers(
  shouldClear: (userId: number) => boolean
): number {
  const store = readPointAll();
  let cleared = 0;
  for (const [key, session] of Object.entries(store)) {
    if (session.kind !== 'await_before' && session.kind !== 'await_after') continue;
    const userId = Number(key);
    if (!Number.isFinite(userId) || !shouldClear(userId)) continue;
    delete store[key];
    cleared += 1;
  }
  if (cleared > 0) writePointAll(store);
  return cleared;
}
