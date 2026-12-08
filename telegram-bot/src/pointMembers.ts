import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TelegramApi } from './api.js';
import {
  listEmployees,
  registerEmployee,
  renameEmployeeDisplayEverywhere,
  updateEmployeeProfile,
} from './attendance.js';
import {
  formatMemberListLabel,
  isGenericPlaceholderName,
  resolvePersonDisplayName,
} from './displayName.js';
import { readControlOwner } from './owner.js';

export type PointMemberStatus = 'pending' | 'approved' | 'rejected' | 'removed';

export type PointMember = {
  userId: number;
  username: string | null;
  name: string;
  /** Raw Telegram profile parts captured at join / backfill. */
  firstName: string | null;
  lastName: string | null;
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
        const username = (raw as PointMember).username ?? null;
        const firstName = (raw as PointMember).firstName ?? null;
        const lastName = (raw as PointMember).lastName ?? null;
        const name = resolvePersonDisplayName({
          registeredName: (raw as PointMember).name,
          firstName,
          lastName,
          username,
          fallbackId: userId,
        });
        members[String(userId)] = {
          userId,
          username,
          name,
          firstName,
          lastName,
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
      const name = resolvePersonDisplayName({
        registeredName: employee.name,
        username: employee.username,
        fallbackId: employee.userId,
      });
      store.members[key] = {
        userId: employee.userId,
        username: employee.username ?? null,
        name,
        firstName: null,
        lastName: null,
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
        const name = resolvePersonDisplayName({
          registeredName: store.members[key]?.name,
          username: owner.username,
          fallbackId: oid,
        });
        store.members[key] = {
          userId: oid,
          username: owner.username,
          name,
          firstName: null,
          lastName: null,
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
  const rows = Object.values(readStore().members).map((member) => ({
    ...member,
    name: resolvePersonDisplayName({
      registeredName: member.name,
      username: member.username,
      fallbackId: member.userId,
    }),
  }));
  const filtered = status ? rows.filter((m) => m.status === status) : rows;
  return filtered.sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
}

/** Persist a cleaner display name / username for a member (+ attendance employee). */
export function updatePointMemberIdentity(
  userId: number,
  patch: {
    name?: string | null;
    username?: string | null;
    firstName?: string | null;
    lastName?: string | null;
  }
): PointMember | null {
  ensurePointMembersGrandfathered();
  const store = readStore();
  const key = String(userId);
  const prev = store.members[key];
  if (!prev) return null;
  const username =
    patch.username !== undefined ? patch.username : prev.username;
  const firstName =
    patch.firstName !== undefined ? patch.firstName : prev.firstName;
  const lastName = patch.lastName !== undefined ? patch.lastName : prev.lastName;
  const name = resolvePersonDisplayName({
    registeredName: patch.name ?? prev.name,
    firstName,
    lastName,
    username,
    fallbackId: userId,
  });
  const member: PointMember = {
    ...prev,
    name,
    username: username ?? null,
    firstName: firstName ?? null,
    lastName: lastName ?? null,
  };
  store.members[key] = member;
  writeStore(store);
  updateEmployeeProfile(userId, { name: member.name, username: member.username });
  if (member.status === 'approved') {
    registerEmployee({
      userId,
      username: member.username,
      name: member.name,
      firstName: member.firstName,
      lastName: member.lastName,
    });
  }
  return member;
}

export function pointMemberDisplayLabel(member: PointMember): string {
  return formatMemberListLabel({
    name: member.name,
    username: member.username,
    userId: member.userId,
  });
}

function needsNameBackfill(member: PointMember): boolean {
  return (
    isGenericPlaceholderName(member.name) ||
    !member.firstName ||
    isGenericPlaceholderName(member.firstName) ||
    (member.lastName != null && isGenericPlaceholderName(member.lastName) && !member.username)
  );
}

/**
 * Refresh weak/placeholder names via Telegram getChat (Point bot).
 * Returns how many member rows changed.
 */
export async function backfillPointMemberNames(api: TelegramApi): Promise<number> {
  ensurePointMembersGrandfathered();
  let updated = 0;
  for (const member of Object.values(readStore().members)) {
    if (!needsNameBackfill(member)) continue;
    const before = `${member.name}|${member.username || ''}|${member.firstName || ''}`;
    try {
      const chat = await api.getChat(member.userId);
      const next = updatePointMemberIdentity(member.userId, {
        firstName: chat.first_name || null,
        lastName: chat.last_name || null,
        username: chat.username || member.username,
      });
      const after = next
        ? `${next.name}|${next.username || ''}|${next.firstName || ''}`
        : before;
      if (after !== before) updated += 1;
    } catch (error) {
      const next = updatePointMemberIdentity(member.userId, {
        name: member.name,
        username: member.username,
        firstName: member.firstName,
        lastName: member.lastName,
      });
      if (next && next.name !== member.name) updated += 1;
      console.error('[point-members] getChat backfill failed', member.userId, error);
    }
  }
  return updated;
}

/** Hard-delete a member row (e.g. fake test IDs). Does not DM. */
export function deletePointMemberRecord(userId: number): boolean {
  const store = readStore();
  const key = String(userId);
  if (!store.members[key]) return false;
  delete store.members[key];
  writeStore(store);
  return true;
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
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  now?: Date;
}): { member: PointMember; created: boolean; shouldNotifyOwner: boolean } {
  ensurePointMembersGrandfathered();
  const now = input.now || new Date();
  const store = readStore();
  const key = String(input.userId);
  const prev = store.members[key];
  const username = input.username ?? prev?.username ?? null;
  const firstName = input.firstName ?? prev?.firstName ?? null;
  const lastName = input.lastName ?? prev?.lastName ?? null;
  const name = resolvePersonDisplayName({
    registeredName: input.name ?? prev?.name,
    firstName,
    lastName,
    username,
    fallbackId: input.userId,
  });
  if (prev?.status === 'approved') {
    // Keep approved identity fresh when they message again.
    const refreshed = updatePointMemberIdentity(input.userId, {
      name,
      username,
      firstName,
      lastName,
    });
    return { member: refreshed || prev, created: false, shouldNotifyOwner: false };
  }
  if (prev?.status === 'pending') {
    const shouldNotifyOwner =
      !prev.lastOwnerNotifyAt ||
      Date.parse(prev.lastOwnerNotifyAt) + OWNER_NOTIFY_THROTTLE_MS <= now.getTime();
    const next: PointMember = {
      ...prev,
      username,
      firstName,
      lastName,
      name,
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
    username,
    name,
    firstName,
    lastName,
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

/** Owner-typed display name for Accept / Rename flows. */
export const OWNER_ASSIGNED_NAME_MAX = 64;

export function parseOwnerAssignedName(
  raw: string
): { ok: true; name: string } | { ok: false; error: string } {
  const name = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!name) {
    return { ok: false, error: 'ناو بەتاڵە — تکایە ناوی کارمەند بنووسە.' };
  }
  if (name.length > OWNER_ASSIGNED_NAME_MAX) {
    return {
      ok: false,
      error: `ناو زۆر درێژە (زۆرترین ${OWNER_ASSIGNED_NAME_MAX} پیت). کورتتری بنووسە.`,
    };
  }
  // Reject pure punctuation / privacy dots so the owner must type a real label.
  if (isGenericPlaceholderName(name) || /^[.\s]+$/.test(name)) {
    return {
      ok: false,
      error: 'ئەم ناوە بەکارنایەت — ناوی ڕاستەقینەی کارمەند بنووسە (نەک . یان user).',
    };
  }
  return { ok: true, name };
}

/**
 * Save owner-chosen display name on the member + attendance/completions.
 * Does not change approval status by itself.
 */
export function applyOwnerAssignedDisplayName(
  userId: number,
  displayName: string
): PointMember | null {
  const parsed = parseOwnerAssignedName(displayName);
  if (!parsed.ok) return null;
  const prev = getPointMember(userId);
  if (!prev) return null;
  const member = updatePointMemberIdentity(userId, {
    name: parsed.name,
    username: prev.username,
    firstName: prev.firstName,
    lastName: prev.lastName,
  });
  renameEmployeeDisplayEverywhere(userId, parsed.name, prev.username);
  return member;
}

export { REJECT_COOLDOWN_MS, OWNER_NOTIFY_THROTTLE_MS };
