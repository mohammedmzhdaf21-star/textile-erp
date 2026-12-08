import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listEmployees, registerEmployee } from './attendance.js';
import { readControlOwner } from './owner.js';

export type PointMemberStatus = 'pending' | 'approved' | 'rejected' | 'removed';

export type PointMember = {
  userId: number;
  username: string | null;
  name: string;
  status: PointMemberStatus;
  requestedAt: string;
  decidedAt: string | null;
  decidedBy: number | null;
  /** ISO — rejected users may re-request after this. */
  rejectCooldownUntil: string | null;
  lastOwnerNotifyAt: string | null;
  lastUserNotifyAt: string | null;
};

type PointMembersStore = {
  members: Record<string, PointMember>;
  /** Set once after grandfathering existing employees/owner. */
  grandfatheredAt: string | null;
};

const REJECT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const OWNER_NOTIFY_THROTTLE_MS = 10 * 60 * 1000;
const USER_WAITING_THROTTLE_MS = 2 * 60 * 1000;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultStorePath = path.join(rootDir, 'data', 'point-members.json');

let storePathOverride: string | null = null;

export function setPointMembersStorePathForTests(next: string | null): void {
  storePathOverride = next;
}

function storePath(): string {
  return storePathOverride || defaultStorePath;
}

function emptyStore(): PointMembersStore {
  return { members: {}, grandfatheredAt: null };
}

function ensureDir(filePath: string) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readStore(): PointMembersStore {
  try {
    if (!fs.existsSync(storePath())) return emptyStore();
    const parsed = JSON.parse(fs.readFileSync(storePath(), 'utf8')) as Partial<PointMembersStore>;
    const members: Record<string, PointMember> = {};
    if (parsed.members && typeof parsed.members === 'object') {
      for (const [key, raw] of Object.entries(parsed.members)) {
        if (!raw || typeof raw !== 'object') continue;
        const userId = Number((raw as PointMember).userId || key);
        if (!Number.isFinite(userId)) continue;
        const status = (raw as PointMember).status;
        if (
          status !== 'pending' &&
          status !== 'approved' &&
          status !== 'rejected' &&
          status !== 'removed'
        ) {
          continue;
        }
        members[String(userId)] = {
          userId,
          username: (raw as PointMember).username ?? null,
          name: String((raw as PointMember).name || `ID ${userId}`),
          status,
          requestedAt: String((raw as PointMember).requestedAt || new Date().toISOString()),
          decidedAt: (raw as PointMember).decidedAt ?? null,
          decidedBy:
            (raw as PointMember).decidedBy == null
              ? null
              : Number((raw as PointMember).decidedBy),
          rejectCooldownUntil: (raw as PointMember).rejectCooldownUntil ?? null,
          lastOwnerNotifyAt: (raw as PointMember).lastOwnerNotifyAt ?? null,
          lastUserNotifyAt: (raw as PointMember).lastUserNotifyAt ?? null,
        };
      }
    }
    return {
      members,
      grandfatheredAt: parsed.grandfatheredAt ? String(parsed.grandfatheredAt) : null,
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(store: PointMembersStore): void {
  ensureDir(storePath());
  fs.writeFileSync(storePath(), `${JSON.stringify(store, null, 2)}\n`, 'utf8');
}

function nowIso(now: Date = new Date()): string {
  return now.toISOString();
}

/** One-time: every current attendance employee + control owner → approved. */
export function ensurePointMembersGrandfathered(now: Date = new Date()): {
  added: number;
  totalApproved: number;
} {
  const store = readStore();
  if (store.grandfatheredAt) {
    return {
      added: 0,
      totalApproved: Object.values(store.members).filter((m) => m.status === 'approved').length,
    };
  }
  let added = 0;
  const stamp = nowIso(now);
  for (const employee of listEmployees()) {
    const key = String(employee.userId);
    if (!store.members[key] || store.members[key]!.status !== 'approved') {
      store.members[key] = {
        userId: employee.userId,
        username: employee.username ?? null,
        name: employee.name,
        status: 'approved',
        requestedAt: employee.registeredAt || stamp,
        decidedAt: stamp,
        decidedBy: null,
        rejectCooldownUntil: null,
        lastOwnerNotifyAt: null,
        lastUserNotifyAt: null,
      };
      added += 1;
    }
  }
  const owner = readControlOwner();
  if (owner?.telegramUserId) {
    const oid = Number(owner.telegramUserId);
    if (Number.isFinite(oid)) {
      const key = String(oid);
      if (!store.members[key] || store.members[key]!.status !== 'approved') {
        store.members[key] = {
          userId: oid,
          username: owner.username,
          name: store.members[key]?.name || owner.username || `ID ${oid}`,
          status: 'approved',
          requestedAt: stamp,
          decidedAt: stamp,
          decidedBy: null,
          rejectCooldownUntil: null,
          lastOwnerNotifyAt: null,
          lastUserNotifyAt: null,
        };
        added += 1;
      }
    }
  }
  store.grandfatheredAt = stamp;
  writeStore(store);
  return {
    added,
    totalApproved: Object.values(store.members).filter((m) => m.status === 'approved').length,
  };
}

export function getPointMember(userId: number): PointMember | null {
  ensurePointMembersGrandfathered();
  return readStore().members[String(userId)] || null;
}

export function isApprovedPointMember(userId: number): boolean {
  const member = getPointMember(userId);
  return member?.status === 'approved';
}

export function listPointMembers(status?: PointMemberStatus): PointMember[] {
  ensurePointMembersGrandfathered();
  const rows = Object.values(readStore().members);
  const filtered = status ? rows.filter((m) => m.status === status) : rows;
  return filtered.sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
}

export function canReRequestAccess(userId: number, now: Date = new Date()): boolean {
  const member = getPointMember(userId);
  if (!member) return true;
  if (member.status === 'approved' || member.status === 'pending') return false;
  if (member.status === 'removed') return true;
  if (member.status === 'rejected') {
    if (!member.rejectCooldownUntil) return true;
    return Date.parse(member.rejectCooldownUntil) <= now.getTime();
  }
  return false;
}

export function upsertPendingAccessRequest(input: {
  userId: number;
  username?: string | null;
  name: string;
  now?: Date;
}): { member: PointMember; created: boolean; shouldNotifyOwner: boolean } {
  ensurePointMembersGrandfathered();
  const now = input.now || new Date();
  const store = readStore();
  const key = String(input.userId);
  const prev = store.members[key];
  if (prev?.status === 'approved') {
    return { member: prev, created: false, shouldNotifyOwner: false };
  }
  if (prev?.status === 'pending') {
    const shouldNotifyOwner =
      !prev.lastOwnerNotifyAt ||
      Date.parse(prev.lastOwnerNotifyAt) + OWNER_NOTIFY_THROTTLE_MS <= now.getTime();
    const next: PointMember = {
      ...prev,
      username: input.username ?? prev.username,
      name: input.name || prev.name,
    };
    store.members[key] = next;
    writeStore(store);
    return { member: next, created: false, shouldNotifyOwner };
  }
  if (prev && !canReRequestAccess(input.userId, now)) {
    return { member: prev, created: false, shouldNotifyOwner: false };
  }
  const member: PointMember = {
    userId: input.userId,
    username: input.username ?? null,
    name: input.name,
    status: 'pending',
    requestedAt: nowIso(now),
    decidedAt: null,
    decidedBy: null,
    rejectCooldownUntil: null,
    lastOwnerNotifyAt: null,
    lastUserNotifyAt: null,
  };
  store.members[key] = member;
  writeStore(store);
  return { member, created: true, shouldNotifyOwner: true };
}

export function markOwnerNotified(userId: number, now: Date = new Date()): void {
  const store = readStore();
  const key = String(userId);
  const member = store.members[key];
  if (!member) return;
  member.lastOwnerNotifyAt = nowIso(now);
  writeStore(store);
}

export function shouldTellUserWaiting(userId: number, now: Date = new Date()): boolean {
  const member = getPointMember(userId);
  if (!member) return true;
  if (!member.lastUserNotifyAt) return true;
  return Date.parse(member.lastUserNotifyAt) + USER_WAITING_THROTTLE_MS <= now.getTime();
}

export function markUserWaitingNotified(userId: number, now: Date = new Date()): void {
  const store = readStore();
  const key = String(userId);
  const member = store.members[key];
  if (!member) return;
  member.lastUserNotifyAt = nowIso(now);
  writeStore(store);
}

export function acceptPointMember(
  userId: number,
  decidedBy: number | null = null,
  now: Date = new Date()
): PointMember | null {
  ensurePointMembersGrandfathered();
  const store = readStore();
  const key = String(userId);
  const prev = store.members[key];
  if (!prev) return null;
  const member: PointMember = {
    ...prev,
    status: 'approved',
    decidedAt: nowIso(now),
    decidedBy,
    rejectCooldownUntil: null,
  };
  store.members[key] = member;
  writeStore(store);
  registerEmployee({
    userId: member.userId,
    username: member.username,
    name: member.name,
  });
  return member;
}

export function rejectPointMember(
  userId: number,
  decidedBy: number | null = null,
  now: Date = new Date()
): PointMember | null {
  ensurePointMembersGrandfathered();
  const store = readStore();
  const key = String(userId);
  const prev = store.members[key];
  if (!prev) return null;
  const member: PointMember = {
    ...prev,
    status: 'rejected',
    decidedAt: nowIso(now),
    decidedBy,
    rejectCooldownUntil: new Date(now.getTime() + REJECT_COOLDOWN_MS).toISOString(),
  };
  store.members[key] = member;
  writeStore(store);
  return member;
}

export function removePointMember(
  userId: number,
  decidedBy: number | null = null,
  now: Date = new Date()
): PointMember | null {
  ensurePointMembersGrandfathered();
  const store = readStore();
  const key = String(userId);
  const prev = store.members[key];
  if (!prev) return null;
  const member: PointMember = {
    ...prev,
    status: 'removed',
    decidedAt: nowIso(now),
    decidedBy,
    rejectCooldownUntil: null,
  };
  store.members[key] = member;
  writeStore(store);
  return member;
}

export function reapprovePointMember(
  userId: number,
  decidedBy: number | null = null,
  now: Date = new Date()
): PointMember | null {
  return acceptPointMember(userId, decidedBy, now);
}

export function pointAccessBlockedMessage(member: PointMember | null, now: Date = new Date()): string {
  if (!member || member.status === 'pending') {
    return [
      '⏳ داواکارییەکەت نێردرا بۆ خاوەنی بۆت.',
      'تکایە چاوەڕێ بکە تا قبوڵ بکرێیت — پێش قبوڵکردن ناتوانیت بۆتی پۆینت بەکاربهێنیت.',
    ].join('\n');
  }
  if (member.status === 'rejected') {
    const until = member.rejectCooldownUntil
      ? new Date(member.rejectCooldownUntil).toLocaleString('en-GB', { timeZone: 'Asia/Baghdad' })
      : null;
    const cooled = canReRequestAccess(member.userId, now);
    return cooled
      ? [
          '❌ داواکارییەکەت ڕەتکرایەوە.',
          'ئەگەر پێویستت هەیە، /start بنێرە بۆ داواکاریی نوێ.',
        ].join('\n')
      : [
          '❌ داواکارییەکەت ڕەتکرایەوە.',
          until ? `دووبارە داواکردن دوای: ${until} (کاتی بەغدا)` : 'دوای ماوەیەک دووبارە هەوڵبدە.',
        ].join('\n');
  }
  if (member.status === 'removed') {
    return [
      '🚫 دەستگەیشتنت بۆ بۆتی پۆینت لابرا.',
      'بۆ داواکاریی دووبارە /start بنێرە (پێویستی بە قبوڵکردنی خاوەن هەیە).',
    ].join('\n');
  }
  return 'ناتوانیت بۆتی پۆینت بەکاربهێنیت.';
}

export { REJECT_COOLDOWN_MS, OWNER_NOTIFY_THROTTLE_MS };
