import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type ControlSession =
  | { kind: 'idle' }
  | { kind: 'await_branch_name' }
  | { kind: 'await_remove_branch_name' }
  | { kind: 'await_work_branch' }
  | { kind: 'await_work_title'; branchName: string }
  | { kind: 'await_remove_work_branch' }
  | { kind: 'await_remove_work_title'; branchName: string };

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
