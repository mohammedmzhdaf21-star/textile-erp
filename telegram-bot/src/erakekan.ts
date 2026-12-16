import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasAnyAfternoonShiftToday } from './shiftSchedule.js';
import {
  formatTaskDurationButton,
  formatTaskDurationLabel,
  parseStoredDurationSeconds,
} from './taskDuration.js';

/** listed (info only) → open (point) → taken → before → done_checked → completed
 *  revoked = withdrawn from point after a mistaken send (info master list keeps the row). */
export type WorkStatus =
  | 'listed'
  | 'open'
  | 'taken'
  | 'before'
  | 'done_checked'
  | 'completed'
  | 'revoked';

/**
 * Point-facing requirement:
 * - mandatory (پێویست) — only when explicitly chosen in the info bot
 * - optional (ئارەزوومەندانە) — default for legacy / unset rows
 */
export type WorkTaskType = 'mandatory' | 'optional';

export type WorkPhoto = {
  fileId: string;
  localPath: string;
  uploadedAt: string;
  /** Optional client id so camera retries replace the same slot instead of duplicating. */
  clientUploadId?: string | null;
};

export type WorkTaker = {
  userId: number;
  username: string | null;
  name: string;
};

/** Before and after photo sets: at least 3, at most 5. */
export const TASK_PHOTO_MIN = 3;
export const TASK_PHOTO_MAX = 5;

export const TASK_TYPE_MANDATORY_LABEL = 'پێویست';
export const TASK_TYPE_OPTIONAL_LABEL = 'ئارەزوومەندانە';

export type WorkItem = {
  id: string;
  title: string;
  note: string;
  createdAt: string;
  /** `listed` = info bot only; `open` = assigned to point bot for users to take. */
  status: WorkStatus;
  /**
   * Requirement for point workers. Missing/legacy values migrate to `optional`
   * (including the restored branch-C list) until the info bot marks them mandatory.
   */
  taskType: WorkTaskType;
  /** Set when assigned to the point bot (`open`). */
  assignedAt: string | null;
  takenBy: WorkTaker | null;
  takenAt: string | null;
  /** Collected before photos (3–5 required to finish). Legacy `beforePhoto` migrates here. */
  beforePhotos: WorkPhoto[];
  doneCheckedAt: string | null;
  /** Collected after photos (3–5 required to complete). Legacy `afterPhoto` migrates here. */
  afterPhotos: WorkPhoto[];
  completedAt: string | null;
  /** When before+after album was posted to the linked group (idempotency). */
  groupAlbumPostedAt: string | null;
  /** Set when an Info-bot manager withdraws a mistaken point send. */
  revokedAt: string | null;
  /** How long the task should take, in seconds. Null until the owner sets it. */
  durationSeconds: number | null;
  /** When the taker pressed activate after before photos. */
  activatedAt: string | null;
  /** Chat/message the live countdown edits. */
  countdownChatId: number | null;
  countdownMessageId: number | null;
  /** True when the bound countdown message is a photo caption, not plain text. */
  countdownUsesCaption: boolean;
  /** When the current pause started. Null while the countdown is running. */
  pausedAt: string | null;
  /** Completed pause intervals, in seconds. Open pauses are not included yet. */
  pausedSeconds: number;
  /** Each pause start, and the resume time when the employee started the clock again. */
  countdownPauses: CountdownPause[];
};

export type CountdownPause = {
  pausedAt: string;
  /** Null while this pause is still open, including when the task finished paused. */
  resumedAt: string | null;
};

export type Branch = {
  id: string;
  name: string;
  works: WorkItem[];
  createdAt: string;
};

type ErakekanStore = {
  branches: Branch[];
};

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const defaultStorePath = path.join(dataDir, 'erakekan.json');
const photosDir = path.join(dataDir, 'photos');

/** Tests must never touch the live bot store — set a temp path, then clear it. */
let storePathOverride: string | null = null;

export function setErakekanStorePathForTests(next: string | null) {
  storePathOverride = next;
}

function resolveStorePath(): string {
  if (storePathOverride) return storePathOverride;
  const fromEnv = process.env.ERAKEKAN_STORE_PATH?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return defaultStorePath;
}

const STATUS_LABEL: Record<WorkStatus, string> = {
  listed: 'لە زانیاری (نەنێردراو)',
  open: 'کراوە — چاوەڕوانی وەرگرتن',
  taken: 'وەرگیرا — وێنەی پێش',
  before: 'قبوڵکرا — لە کارکردندایە',
  done_checked: 'تەواو — وێنەی دوای بۆ داخستن',
  completed: 'تەواوکرا',
  revoked: 'هەڵوەشێنراو (لە پۆینت لابرا)',
};

const TASK_TYPE_LABEL: Record<WorkTaskType, string> = {
  mandatory: TASK_TYPE_MANDATORY_LABEL,
  optional: TASK_TYPE_OPTIONAL_LABEL,
};

/** Missing field → optional (legacy + restored branch C). */
export function parseTaskType(raw: unknown): WorkTaskType {
  const value = String(raw || '').trim();
  const lower = value.toLowerCase();
  if (
    lower === 'mandatory' ||
    lower === 'required' ||
    value === TASK_TYPE_MANDATORY_LABEL ||
    lower === 'پێویست'
  ) {
    return 'mandatory';
  }
  return 'optional';
}

export function taskTypeLabel(taskType: WorkTaskType): string {
  return TASK_TYPE_LABEL[taskType];
}

/** Short prefix for lists/buttons. */
export function taskTypeListMark(taskType: WorkTaskType): string {
  return taskType === 'mandatory' ? `[${TASK_TYPE_MANDATORY_LABEL}]` : `[${TASK_TYPE_OPTIONAL_LABEL}]`;
}

export function compareWorksByTaskType(a: WorkItem, b: WorkItem): number {
  if (a.taskType === b.taskType) return 0;
  return a.taskType === 'mandatory' ? -1 : 1;
}

function backupStoreBeforeTaskTypeMigration(storePath: string) {
  try {
    if (!fs.existsSync(storePath)) return;
    const backupDir = path.join(path.dirname(storePath), 'backups');
    if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(backupDir, `erakekan.before-task-type-${stamp}.json`);
    fs.copyFileSync(storePath, dest);
    console.log(`[erakekan] backed up store before taskType migration → ${dest}`);
  } catch (error) {
    console.error('[erakekan] backup before taskType migration failed:', error);
  }
}

function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

export function ensurePhotosDir() {
  ensureDataDir();
  if (!fs.existsSync(photosDir)) {
    fs.mkdirSync(photosDir, { recursive: true });
  }
  return photosDir;
}

function newId() {
  return randomBytes(6).toString('hex');
}

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

function parseStatus(raw: unknown): WorkStatus {
  const value = String(raw || '');
  if (
    value === 'listed' ||
    value === 'open' ||
    value === 'taken' ||
    value === 'before' ||
    value === 'done_checked' ||
    value === 'completed' ||
    value === 'revoked'
  ) {
    return value;
  }
  // Legacy rows without status are selectable in info-bot until assigned.
  return 'listed';
}

/** Statuses that are (or were) visible on the point bot and can be withdrawn. */
export function isRevocableWorkStatus(status: WorkStatus): boolean {
  return (
    status === 'open' ||
    status === 'taken' ||
    status === 'before' ||
    status === 'done_checked' ||
    status === 'completed'
  );
}

function parsePhoto(raw: unknown): WorkPhoto | null {
  if (!raw || typeof raw !== 'object') return null;
  const photo = raw as Record<string, unknown>;
  const fileId = String(photo.fileId || '');
  const localPath = String(photo.localPath || '');
  if (!fileId || !localPath) return null;
  const clientUploadId =
    photo.clientUploadId == null || photo.clientUploadId === ''
      ? null
      : String(photo.clientUploadId);
  return {
    fileId,
    localPath,
    uploadedAt: String(photo.uploadedAt || new Date().toISOString()),
    ...(clientUploadId ? { clientUploadId } : {}),
  };
}

function parseOptionalId(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Prefer `beforePhotos`/`afterPhotos` arrays; fall back to legacy single photo fields. */
function parsePhotoList(rawList: unknown, legacySingle: unknown): WorkPhoto[] {
  if (Array.isArray(rawList)) {
    return rawList
      .map((entry) => parsePhoto(entry))
      .filter((photo): photo is WorkPhoto => Boolean(photo))
      .slice(0, TASK_PHOTO_MAX);
  }
  const one = parsePhoto(legacySingle);
  return one ? [one] : [];
}

export function photoProgressLabel(count: number): string {
  return `${count}/${TASK_PHOTO_MIN} کەمترین · زۆرترین ${TASK_PHOTO_MAX}`;
}

export function canConfirmBeforePhotos(work: WorkItem): boolean {
  return work.beforePhotos.length >= TASK_PHOTO_MIN;
}

export function canConfirmAfterPhotos(work: WorkItem): boolean {
  return work.afterPhotos.length >= TASK_PHOTO_MIN;
}

function upsertPhoto(list: WorkPhoto[], photo: WorkPhoto): WorkPhoto[] {
  const byClient =
    photo.clientUploadId != null && photo.clientUploadId !== ''
      ? list.findIndex((entry) => entry.clientUploadId === photo.clientUploadId)
      : -1;
  const byFile = list.findIndex((entry) => entry.fileId === photo.fileId);
  const index = byClient >= 0 ? byClient : byFile;
  if (index >= 0) {
    const next = list.slice();
    next[index] = photo;
    return next;
  }
  if (list.length >= TASK_PHOTO_MAX) {
    throw new Error(`گەیشتیتە زۆرترین ${TASK_PHOTO_MAX} وێنە.`);
  }
  return [...list, photo];
}

function parseTaker(raw: unknown): WorkTaker | null {
  if (!raw || typeof raw !== 'object') return null;
  const taker = raw as Record<string, unknown>;
  const userId = Number(taker.userId);
  if (!Number.isFinite(userId)) return null;
  return {
    userId,
    username: taker.username == null ? null : String(taker.username),
    name: String(taker.name || 'user'),
  };
}

function parseWork(raw: Record<string, unknown>): WorkItem | null {
  const title = normalizeName(String(raw.title || ''));
  if (!title) return null;
  const createdAt = String(raw.createdAt || new Date().toISOString());
  const taskTypeRaw =
    raw.taskType != null && raw.taskType !== ''
      ? raw.taskType
      : raw.requirement != null && raw.requirement !== ''
        ? raw.requirement
        : raw.kind;
  return {
    id: String(raw.id || newId()),
    title,
    note: typeof raw.note === 'string' ? raw.note : '',
    createdAt,
    status: parseStatus(raw.status),
    // Legacy rows (no taskType) → optional, including the 18 under branch C.
    taskType: parseTaskType(taskTypeRaw),
    assignedAt: raw.assignedAt == null || raw.assignedAt === '' ? null : String(raw.assignedAt),
    takenBy: parseTaker(raw.takenBy),
    takenAt: raw.takenAt == null ? null : String(raw.takenAt),
    beforePhotos: parsePhotoList(raw.beforePhotos, raw.beforePhoto),
    doneCheckedAt: raw.doneCheckedAt == null ? null : String(raw.doneCheckedAt),
    afterPhotos: parsePhotoList(raw.afterPhotos, raw.afterPhoto),
    completedAt: raw.completedAt == null ? null : String(raw.completedAt),
    groupAlbumPostedAt:
      raw.groupAlbumPostedAt == null || raw.groupAlbumPostedAt === ''
        ? null
        : String(raw.groupAlbumPostedAt),
    revokedAt: raw.revokedAt == null || raw.revokedAt === '' ? null : String(raw.revokedAt),
    durationSeconds: parseStoredDurationSeconds(raw.durationSeconds),
    activatedAt: raw.activatedAt == null || raw.activatedAt === '' ? null : String(raw.activatedAt),
    countdownChatId: parseOptionalId(raw.countdownChatId),
    countdownMessageId: parseOptionalId(raw.countdownMessageId),
    countdownUsesCaption: raw.countdownUsesCaption === true,
    pausedAt: raw.pausedAt == null || raw.pausedAt === '' ? null : String(raw.pausedAt),
    pausedSeconds: parsePausedSeconds(raw.pausedSeconds),
    countdownPauses: parseCountdownPauses(raw.countdownPauses),
  };
}

function parseCountdownPauses(raw: unknown): CountdownPause[] {
  if (!Array.isArray(raw)) return [];
  const pauses: CountdownPause[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (row.pausedAt == null || row.pausedAt === '') continue;
    pauses.push({
      pausedAt: String(row.pausedAt),
      resumedAt: row.resumedAt == null || row.resumedAt === '' ? null : String(row.resumedAt),
    });
  }
  return pauses;
}

function parsePausedSeconds(raw: unknown): number {
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/** True when the on-disk row lacked an explicit taskType (needs persist). */
function workNeedsTaskTypePersist(raw: Record<string, unknown>): boolean {
  return !(
    (raw.taskType != null && String(raw.taskType).trim() !== '') ||
    (raw.requirement != null && String(raw.requirement).trim() !== '') ||
    (raw.kind != null && String(raw.kind).trim() !== '')
  );
}

function parseWorks(raw: unknown): WorkItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((work): work is Record<string, unknown> => Boolean(work && typeof work === 'object'))
    .map((work) => parseWork(work))
    .filter((work): work is WorkItem => Boolean(work));
}

/** Flatten legacy branch.types[].works into branch.works */
function migrateBranchWorks(entry: Record<string, unknown>): WorkItem[] {
  if (Array.isArray(entry.works)) {
    return parseWorks(entry.works);
  }

  if (!Array.isArray(entry.types)) return [];

  const works: WorkItem[] = [];
  for (const type of entry.types) {
    if (!type || typeof type !== 'object') continue;
    const typed = type as Record<string, unknown>;
    const typeName = normalizeName(String(typed.name || ''));
    for (const work of parseWorks(typed.works)) {
      works.push({
        ...work,
        note: work.note || (typeName ? `جۆر: ${typeName}` : ''),
      });
    }
    if (parseWorks(typed.works).length === 0 && typeName) {
      const createdAt = String(typed.createdAt || new Date().toISOString());
      works.push({
        id: String(typed.id || newId()),
        title: typeName,
        note: '',
        createdAt,
        status: 'listed',
        taskType: 'optional',
        assignedAt: null,
        takenBy: null,
        takenAt: null,
        beforePhotos: [],
        doneCheckedAt: null,
        afterPhotos: [],
        completedAt: null,
        groupAlbumPostedAt: null,
        revokedAt: null,
        durationSeconds: null,
        activatedAt: null,
        countdownChatId: null,
        countdownMessageId: null,
        countdownUsesCaption: false,
        pausedAt: null,
        pausedSeconds: 0,
        countdownPauses: [],
      });
    }
  }
  return works;
}

function readStore(): ErakekanStore {
  try {
    const storePath = resolveStorePath();
    if (!fs.existsSync(storePath)) return { branches: [] };
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Record<string, unknown>;

    let needsPersist = false;

    if (!Array.isArray(parsed.branches) && Array.isArray(parsed.types)) {
      const works = migrateBranchWorks({ types: parsed.types });
      if (works.length === 0) return { branches: [] };
      needsPersist = true;
      const migrated: ErakekanStore = {
        branches: [
          {
            id: newId(),
            name: 'گشتی',
            works,
            createdAt: new Date().toISOString(),
          },
        ],
      };
      backupStoreBeforeTaskTypeMigration(storePath);
      writeStore(migrated);
      return migrated;
    }

    if (!Array.isArray(parsed.branches)) return { branches: [] };

    const branches = parsed.branches
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map((entry) => {
        const rawWorks = Array.isArray(entry.works) ? entry.works : [];
        for (const raw of rawWorks) {
          if (raw && typeof raw === 'object' && workNeedsTaskTypePersist(raw as Record<string, unknown>)) {
            needsPersist = true;
          }
        }
        if (!Array.isArray(entry.works) && Array.isArray(entry.types)) {
          needsPersist = true;
        }
        return {
          id: String(entry.id || newId()),
          name: normalizeName(String(entry.name || '')),
          createdAt: String(entry.createdAt || new Date().toISOString()),
          works: migrateBranchWorks(entry),
        };
      })
      .filter((entry) => entry.name.length > 0);

    const store: ErakekanStore = { branches };
    if (needsPersist) {
      backupStoreBeforeTaskTypeMigration(storePath);
      writeStore(store);
    }
    return store;
  } catch {
    return { branches: [] };
  }
}

function writeStore(store: ErakekanStore): ErakekanStore {
  const storePath = resolveStorePath();
  const dir = path.dirname(storePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  // Atomic-ish write so a crash mid-write cannot wipe the live master list.
  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, storePath);
  return store;
}

function findBranchIndex(store: ErakekanStore, nameOrId: string): number {
  const key = normalizeName(nameOrId).toLowerCase();
  return store.branches.findIndex(
    (branch) => branch.id === nameOrId || branch.name.toLowerCase() === key
  );
}

function findWorkInBranch(branch: Branch, workIdOrTitle: string): number {
  const key = normalizeName(workIdOrTitle).toLowerCase();
  return branch.works.findIndex(
    (work) => work.id === workIdOrTitle || work.title.toLowerCase() === key
  );
}

function mutateWork(
  branchNameOrId: string,
  workIdOrTitle: string,
  update: (work: WorkItem) => WorkItem
): { branch: Branch; work: WorkItem } {
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;
  const workIndex = findWorkInBranch(branch, workIdOrTitle);
  if (workIndex < 0) throw new Error(`ئەرکی "${workIdOrTitle}" نەدۆزرایەوە`);
  const next = update(branch.works[workIndex]!);
  branch.works[workIndex] = next;
  writeStore(store);
  return { branch, work: next };
}

export function getErakekanPath() {
  return resolveStorePath();
}

export function getPhotosDir() {
  return photosDir;
}

export function statusLabel(status: WorkStatus): string {
  return STATUS_LABEL[status];
}

export function listBranches(): Branch[] {
  return readStore().branches.slice().sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
}

export function findBranch(nameOrId: string): Branch | null {
  const store = readStore();
  const index = findBranchIndex(store, nameOrId);
  return index >= 0 ? store.branches[index]! : null;
}

export function findWork(
  branchNameOrId: string,
  workIdOrTitle: string
): { branch: Branch; work: WorkItem } | null {
  const branch = findBranch(branchNameOrId);
  if (!branch) return null;
  const index = findWorkInBranch(branch, workIdOrTitle);
  if (index < 0) return null;
  return { branch, work: branch.works[index]! };
}

export function addBranch(name: string): Branch {
  const cleaned = normalizeName(name);
  if (!cleaned) throw new Error('ناوی لق پێویستە');
  const store = readStore();
  if (store.branches.some((branch) => branch.name.toLowerCase() === cleaned.toLowerCase())) {
    throw new Error(`لقی "${cleaned}" پێشتر هەیە`);
  }
  const branch: Branch = {
    id: newId(),
    name: cleaned,
    works: [],
    createdAt: new Date().toISOString(),
  };
  store.branches.push(branch);
  writeStore(store);
  return branch;
}

export function removeBranch(nameOrId: string): Branch {
  const store = readStore();
  const index = findBranchIndex(store, nameOrId);
  if (index < 0) throw new Error(`لقی "${nameOrId}" نەدۆزرایەوە`);
  const [removed] = store.branches.splice(index, 1);
  writeStore(store);
  return removed!;
}

/** Creating a work in the info bot keeps it `listed` until assigned to the point bot. */
export function addWork(
  branchNameOrId: string,
  title: string,
  note = '',
  taskType: WorkTaskType = 'optional',
  durationSeconds: number | null = null
): { branch: Branch; work: WorkItem } {
  const cleanedTitle = normalizeName(title);
  if (!cleanedTitle) throw new Error('ناوی ئەرک پێویستە');
  const resolvedType = parseTaskType(taskType);
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە. سەرەتا لق زیاد بکە.`);
  const branch = store.branches[branchIndex]!;

  if (branch.works.some((work) => work.title.toLowerCase() === cleanedTitle.toLowerCase())) {
    throw new Error(`ئەرکی "${cleanedTitle}" لەم لقەدا پێشتر هەیە`);
  }

  const now = new Date().toISOString();
  const work: WorkItem = {
    id: newId(),
    title: cleanedTitle,
    note: note.trim(),
    createdAt: now,
    status: 'listed',
    taskType: resolvedType,
    assignedAt: null,
    takenBy: null,
    takenAt: null,
    beforePhotos: [],
    doneCheckedAt: null,
    afterPhotos: [],
    completedAt: null,
    groupAlbumPostedAt: null,
    revokedAt: null,
    durationSeconds: parseStoredDurationSeconds(durationSeconds),
    activatedAt: null,
    countdownChatId: null,
    countdownMessageId: null,
    countdownUsesCaption: false,
    pausedAt: null,
    pausedSeconds: 0,
    countdownPauses: [],
  };
  branch.works.push(work);
  writeStore(store);
  return { branch, work };
}

export function setWorkDuration(
  branchNameOrId: string,
  workIdOrTitle: string,
  durationSeconds: number
): { branch: Branch; work: WorkItem } {
  const stored = parseStoredDurationSeconds(durationSeconds);
  if (stored == null) throw new Error('ماوەی ئەرک دروست نییە');
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => ({
    ...work,
    durationSeconds: stored,
  }));
}

export function setWorkTaskType(
  branchNameOrId: string,
  workIdOrTitle: string,
  taskType: WorkTaskType
): { branch: Branch; work: WorkItem } {
  const resolved = parseTaskType(taskType);
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => ({
    ...work,
    taskType: resolved,
  }));
}

export function listListedWorks(
  branchFilter?: string
): Array<{ branch: Branch; work: WorkItem }> {
  const branches = listBranches();
  const scoped = branchFilter
    ? branches.filter(
        (branch) =>
          branch.id === branchFilter ||
          branch.name.toLowerCase() === normalizeName(branchFilter).toLowerCase()
      )
    : branches;

  const rows: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of scoped) {
    for (const work of branch.works) {
      if (work.status === 'listed') rows.push({ branch, work });
    }
  }
  return rows;
}

/**
 * Every non-revoked work on the info master list is (re)sendable to point.
 * Status only labels progress — it never removes a task from the assign picker
 * (except withdrawn/revoked rows, which stay off point until re-added or re-sent
 * after a future restore; revoked rows are excluded here).
 */
export function isAssignableWork(work: WorkItem): boolean {
  return Boolean(work?.id) && work.status !== 'revoked';
}

/**
 * Recently sent / on-point tasks a manager can withdraw (per branch).
 * Attendance selfie titles are excluded — they are not normal point assignments.
 */
export function listRevocableWorks(
  branchFilter?: string,
  limit = 25
): Array<{ branch: Branch; work: WorkItem }> {
  const branches = listBranches();
  const scoped = branchFilter
    ? branches.filter(
        (branch) =>
          branch.id === branchFilter ||
          branch.name.toLowerCase() === normalizeName(branchFilter).toLowerCase()
      )
    : branches;

  const rows: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of scoped) {
    for (const work of branch.works) {
      if (!isRevocableWorkStatus(work.status)) continue;
      if (isAttendanceWorkTitle(work.title)) continue;
      rows.push({ branch, work });
    }
  }

  rows.sort((a, b) => {
    const aAt = a.work.assignedAt || a.work.takenAt || a.work.completedAt || a.work.createdAt;
    const bAt = b.work.assignedAt || b.work.takenAt || b.work.completedAt || b.work.createdAt;
    return String(bAt).localeCompare(String(aAt));
  });
  return rows.slice(0, Math.max(1, limit));
}

export type RevokeWorkResult = {
  branch: Branch;
  work: WorkItem;
  /** Previous status before revoke (for UI warnings). */
  previousStatus: WorkStatus;
  /** Employee who had the lock, if any — caller should DM and clear their point session. */
  releasedTaker: WorkTaker | null;
};

/**
 * Withdraw a mistaken point send: remove from point queue / active locks,
 * mark `revoked` so it does not appear on point or in open/active/completed totals.
 */
export function revokeWork(
  branchNameOrId: string,
  workIdOrTitle: string
): RevokeWorkResult {
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;
  const workIndex = findWorkInBranch(branch, workIdOrTitle);
  if (workIndex < 0) throw new Error(`ئەرکی "${workIdOrTitle}" نەدۆزرایەوە`);

  const work = branch.works[workIndex]!;
  if (isAttendanceWorkTitle(work.title)) {
    throw new Error('ئەرکی ئامادەبوون هەڵناوەشێتەوە لێرە — ڕۆژانەیە و جیاوازە.');
  }
  if (!isRevocableWorkStatus(work.status)) {
    throw new Error(
      work.status === 'revoked'
        ? `ئەرکی "${work.title}" پێشتر هەڵوەشێنراوە.`
        : `ئەرکی "${work.title}" نەنێردراوە بۆ پۆینت (${statusLabel(work.status)}).`
    );
  }

  const previousStatus = work.status;
  const releasedTaker =
    work.takenBy &&
    (previousStatus === 'taken' ||
      previousStatus === 'before' ||
      previousStatus === 'done_checked')
      ? { ...work.takenBy }
      : null;

  const now = new Date().toISOString();
  const next: WorkItem = {
    ...work,
    status: 'revoked',
    assignedAt: null,
    ...resetPointCycle(work),
    revokedAt: now,
  };
  branch.works[workIndex] = next;
  writeStore(store);
  return { branch, work: next, previousStatus, releasedTaker };
}

export function listAssignableWorks(
  branchFilter?: string
): Array<{ branch: Branch; work: WorkItem }> {
  const branches = listBranches();
  const scoped = branchFilter
    ? branches.filter(
        (branch) =>
          branch.id === branchFilter ||
          branch.name.toLowerCase() === normalizeName(branchFilter).toLowerCase()
      )
    : branches;

  const rows: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of scoped) {
    for (const work of branch.works) {
      if (isAssignableWork(work)) rows.push({ branch, work });
    }
  }
  return rows;
}

/** Clear point-cycle fields so a resent task starts fresh on the point bot. */
function resetPointCycle(_work: WorkItem): Pick<
  WorkItem,
  | 'takenBy'
  | 'takenAt'
  | 'beforePhotos'
  | 'doneCheckedAt'
  | 'afterPhotos'
  | 'completedAt'
  | 'groupAlbumPostedAt'
  | 'revokedAt'
  | 'activatedAt'
  | 'countdownChatId'
  | 'countdownMessageId'
  | 'countdownUsesCaption'
  | 'pausedAt'
  | 'pausedSeconds'
  | 'countdownPauses'
> {
  return {
    takenBy: null,
    takenAt: null,
    beforePhotos: [],
    doneCheckedAt: null,
    afterPhotos: [],
    completedAt: null,
    groupAlbumPostedAt: null,
    revokedAt: null,
    activatedAt: null,
    countdownChatId: null,
    countdownMessageId: null,
    countdownUsesCaption: false,
    pausedAt: null,
    pausedSeconds: 0,
    countdownPauses: [],
  };
}

/**
 * Send / resend works to the point bot.
 * - Master info list keeps every work (status labels only change).
 * - Any selected work becomes `open` (completed / in-progress reset for a new cycle).
 * - Other untaken `open` works on the branch return to `listed` so point does not stack leftovers.
 */
export function assignWorksToPoint(
  branchNameOrId: string,
  workIds: string[]
): { branch: Branch; assigned: WorkItem[]; recalled: WorkItem[] } {
  const uniqueIds = [...new Set(workIds.map(String).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw new Error('هیچ ئەرکێک هەڵنەبژێردراوە.');
  }
  const selected = new Set(uniqueIds);

  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;
  const now = new Date().toISOString();
  const assigned: WorkItem[] = [];
  const recalled: WorkItem[] = [];

  // Keep point queue to this send only (no duplicate stacking). Works stay on the info list.
  for (let i = 0; i < branch.works.length; i += 1) {
    const work = branch.works[i]!;
    if (work.status === 'open' && !selected.has(work.id)) {
      const next: WorkItem = {
        ...work,
        status: 'listed',
        assignedAt: null,
      };
      branch.works[i] = next;
      recalled.push(next);
    }
  }

  for (const workId of uniqueIds) {
    const workIndex = findWorkInBranch(branch, workId);
    if (workIndex < 0) {
      throw new Error(`ئەرکی "${workId}" لەم لقەدا نەدۆزرایەوە`);
    }
    const work = branch.works[workIndex]!;
    if (!isAssignableWork(work)) {
      throw new Error(`ئەرکی "${work.title}" ئامادەی ناردن نییە (${statusLabel(work.status)}).`);
    }

    // Any prior cycle (completed or mid-flight) is cleared when explicitly (re)sent.
    const next: WorkItem = {
      ...work,
      status: 'open',
      assignedAt: now,
      ...resetPointCycle(work),
    };
    branch.works[workIndex] = next;
    assigned.push(next);
  }

  writeStore(store);
  return { branch, assigned, recalled };
}

export function assignAllListedInBranch(
  branchNameOrId: string
): { branch: Branch; assigned: WorkItem[]; recalled: WorkItem[] } {
  const branch = findBranch(branchNameOrId);
  if (!branch) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const ids = branch.works.map((work) => work.id);
  if (ids.length === 0) {
    throw new Error(`لقی "${branch.name}" ئەرکی تێدا نییە.`);
  }
  return assignWorksToPoint(branch.id, ids);
}

export function removeWork(
  branchNameOrId: string,
  workTitleOrId: string
): { branch: Branch; work: WorkItem } {
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;

  const index = findWorkInBranch(branch, workTitleOrId);
  if (index < 0) throw new Error(`ئەرکی "${workTitleOrId}" نەدۆزرایەوە`);
  const [work] = branch.works.splice(index, 1);
  writeStore(store);
  return { branch, work: work! };
}

/**
 * Attendance titles (9:00 / Friday 9:30 / afternoon 4:00) are daily selfie tasks
 * handled outside take/active lock. Exported for point UI — keep titles in the store
 * but gate visibility by weekday / shift schedule.
 */
export function isAttendanceWorkTitle(title: string): boolean {
  const t = String(title || '').trim();
  return (
    t === 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت' ||
    t === 'کاتژمێر 9:30 ی بەیانی لە دەوام بیت' ||
    t === 'کاتژمێر 4:00 ی دوای نیوەڕۆ لە دەوام بیت'
  );
}

function weekdayInTimeZone(now: Date, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' });
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[fmt.format(now)] ?? now.getUTCDay();
}

/** True when this open attendance title should appear today (Baghdad unless ATTENDANCE_TZ set). */
export function isAttendanceWorkVisibleToday(title: string, now = new Date()): boolean {
  if (!isAttendanceWorkTitle(title)) return false;
  const tz = process.env.ATTENDANCE_TZ?.trim() || 'Asia/Baghdad';
  const t = title.trim();
  if (t === 'کاتژمێر 4:00 ی دوای نیوەڕۆ لە دەوام بیت') {
    return hasAnyAfternoonShiftToday(now, tz);
  }
  const friday = weekdayInTimeZone(now, tz) === 5;
  if (friday) return t === 'کاتژمێر 9:30 ی بەیانی لە دەوام بیت';
  return t === 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت';
}

/** Open tasks users can take on the point bot (attendance titles included only for today). */
export function listOpenWorks(branchFilter?: string): Array<{ branch: Branch; work: WorkItem }> {
  const branches = listBranches();
  const scoped = branchFilter
    ? branches.filter(
        (branch) =>
          branch.id === branchFilter ||
          branch.name.toLowerCase() === normalizeName(branchFilter).toLowerCase()
      )
    : branches;

  const rows: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of scoped) {
    for (const work of branch.works) {
      if (work.status !== 'open') continue;
      if (isAttendanceWorkTitle(work.title) && !isAttendanceWorkVisibleToday(work.title)) {
        continue;
      }
      rows.push({ branch, work });
    }
  }
  rows.sort((a, b) => compareWorksByTaskType(a.work, b.work));
  return rows;
}

export function listUserActiveWorks(
  userId: number
): Array<{ branch: Branch; work: WorkItem }> {
  const rows: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of listBranches()) {
    for (const work of branch.works) {
      // Attendance titles never participate in the one-active-task lock.
      if (isAttendanceWorkTitle(work.title)) continue;
      if (
        work.takenBy?.userId === userId &&
        (work.status === 'taken' || work.status === 'before' || work.status === 'done_checked')
      ) {
        rows.push({ branch, work });
      }
    }
  }
  return rows;
}

/**
 * Reset any attendance titles stuck in take/before/after cycles back to `open`.
 * Attendance is a daily selfie outside the normal photo workflow.
 */
export function resetAttendanceWorksToOpen(): number {
  const store = readStore();
  let changed = 0;
  for (const branch of store.branches) {
    for (let i = 0; i < branch.works.length; i += 1) {
      const work = branch.works[i]!;
      if (!isAttendanceWorkTitle(work.title)) continue;
      if (work.status === 'open' && !work.takenBy) continue;
      branch.works[i] = {
        ...work,
        status: 'open',
        takenBy: null,
        takenAt: null,
        beforePhotos: [],
        doneCheckedAt: null,
        afterPhotos: [],
        completedAt: null,
        groupAlbumPostedAt: null,
      };
      changed += 1;
    }
  }
  if (changed > 0) writeStore(store);
  return changed;
}

const POINT_QUEUE_STATUSES: ReadonlySet<WorkStatus> = new Set([
  'open',
  'taken',
  'before',
  'done_checked',
]);

/**
 * Hide non-attendance Point queue items from employees without deleting Info definitions.
 * Moves open/taken/before/done_checked real works → `listed` and clears take/photo cycle fields.
 * Attendance titles stay `open`. Reversible via Info-bot assign.
 */
export function recallNonAttendancePointQueueToListed(): {
  recalled: Array<{ branchId: string; branchName: string; workId: string; title: string; previousStatus: WorkStatus }>;
} {
  const store = readStore();
  const recalled: Array<{
    branchId: string;
    branchName: string;
    workId: string;
    title: string;
    previousStatus: WorkStatus;
  }> = [];

  for (const branch of store.branches) {
    for (let i = 0; i < branch.works.length; i += 1) {
      const work = branch.works[i]!;
      if (isAttendanceWorkTitle(work.title)) continue;
      if (!POINT_QUEUE_STATUSES.has(work.status)) continue;
      const previousStatus = work.status;
      const next: WorkItem = {
        ...work,
        status: 'listed',
        assignedAt: null,
        ...resetPointCycle(work),
      };
      branch.works[i] = next;
      recalled.push({
        branchId: branch.id,
        branchName: branch.name,
        workId: work.id,
        title: work.title,
        previousStatus,
      });
    }
  }

  if (recalled.length > 0) writeStore(store);
  return { recalled };
}

/** First incomplete task for this user (taken / before / done_checked), if any. */
export function getUserActiveWork(
  userId: number
): { branch: Branch; work: WorkItem } | null {
  return listUserActiveWorks(userId)[0] ?? null;
}

/**
 * Release all in-progress locks for a user back to `open` (still assigned to point).
 * Used when a Point member is removed/revoked.
 */
export function releaseUserActiveWorks(
  userId: number
): Array<{ branch: Branch; work: WorkItem }> {
  const store = readStore();
  const released: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of store.branches) {
    for (let i = 0; i < branch.works.length; i += 1) {
      const work = branch.works[i]!;
      if (isAttendanceWorkTitle(work.title)) continue;
      if (work.takenBy?.userId !== userId) continue;
      if (
        work.status !== 'taken' &&
        work.status !== 'before' &&
        work.status !== 'done_checked'
      ) {
        continue;
      }
      const next: WorkItem = {
        ...work,
        status: 'open',
        ...resetPointCycle(work),
        assignedAt: work.assignedAt,
      };
      branch.works[i] = next;
      released.push({ branch, work: next });
    }
  }
  if (released.length > 0) writeStore(store);
  return released;
}

/** Kurdish block explaining why another take is refused. */
export function activeTaskBlockMessage(active: {
  branch: Branch;
  work: WorkItem;
}): string {
  return [
    'ناتوانیت ئەرکێکی تر وەربگریت تا ئەم ئەرکە تەواو دەکەیت (وێنەی دوای).',
    `ئەرکی چالاک: ${active.work.title}`,
    `لق: ${active.branch.name}`,
    `جۆر: ${taskTypeLabel(active.work.taskType)}`,
    `دۆخ: ${statusLabel(active.work.status)}`,
  ].join('\n');
}

export function takeWork(
  branchNameOrId: string,
  workIdOrTitle: string,
  taker: WorkTaker
): { branch: Branch; work: WorkItem } {
  const preview = findWork(branchNameOrId, workIdOrTitle);
  if (preview && isAttendanceWorkTitle(preview.work.title)) {
    throw new Error(
      'ئەمە ئەرکی ئامادەبوونە — وەرگرتن/وێنەی پێش-دوای نییە. تەنها یەک سێڵفی بنێرە.'
    );
  }

  const active = getUserActiveWork(taker.userId);
  if (active) {
    throw new Error(activeTaskBlockMessage(active));
  }

  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (isAttendanceWorkTitle(work.title)) {
      throw new Error(
        'ئەمە ئەرکی ئامادەبوونە — وەرگرتن/وێنەی پێش-دوای نییە. تەنها یەک سێڵفی بنێرە.'
      );
    }
    if (work.status !== 'open') {
      throw new Error(
        work.takenBy?.userId === taker.userId
          ? 'ئەم ئەرکەت پێشتر گرتووە.'
          : `ئەم ئەرکە ئامادە نییە (${statusLabel(work.status)}).`
      );
    }
    const now = new Date().toISOString();
    return {
      ...work,
      status: 'taken',
      takenBy: taker,
      takenAt: now,
      beforePhotos: [],
      doneCheckedAt: null,
      afterPhotos: [],
      completedAt: null,
      groupAlbumPostedAt: null,
      activatedAt: null,
      countdownChatId: null,
      countdownMessageId: null,
      countdownUsesCaption: false,
      pausedAt: null,
      pausedSeconds: 0,
      countdownPauses: [],
    };
  });
}

/**
 * Add (or idempotently replace) a before photo.
 * Status becomes `before` on the first photo; finish is gated separately at min 3.
 */
export function setBeforePhoto(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number,
  photo: WorkPhoto
): { branch: Branch; work: WorkItem } {
  const preview = findWork(branchNameOrId, workIdOrTitle);
  if (preview && isAttendanceWorkTitle(preview.work.title)) {
    throw new Error(
      'ئەمە ئەرکی ئامادەبوونە — وێنەی پێش نییە. تەنها سێڵفی ئامادەبوون بنێرە.'
    );
  }
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (isAttendanceWorkTitle(work.title)) {
      throw new Error(
        'ئەمە ئەرکی ئامادەبوونە — وێنەی پێش نییە. تەنها سێڵفی ئامادەبوون بنێرە.'
      );
    }
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت وێنەی پێش بنێرێت.');
    }
    if (work.status === 'done_checked' || work.status === 'completed') {
      throw new Error('وێنەی پێش داخراوە — ناتوانیت زیاتر زیاد بکەیت.');
    }
    if (work.status !== 'taken' && work.status !== 'before') {
      throw new Error('ئێستا کاتی وێنەی پێش نییە — سەرەتا ئەرک وەربگرە.');
    }
    const beforePhotos = upsertPhoto(work.beforePhotos, photo);
    return {
      ...work,
      status: 'before',
      beforePhotos,
    };
  });
}

/** Finished must happen after ≥3 before photos and before after photos. */
/** Start the expected-duration countdown after before photos are in. */
export function activateWork(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت ئەرک چالاک بکات.');
    }
    if (work.activatedAt && (work.status === 'before' || work.status === 'done_checked')) {
      return work;
    }
    if (work.status !== 'before') {
      throw new Error('سەرەتا وێنەی پێش بنێرە، پاشان «چالاککردن» دابگرە.');
    }
    if (!canConfirmBeforePhotos(work)) {
      throw new Error(
        `هێشتا وێنەی پێش بەس نییە — ${photoProgressLabel(work.beforePhotos.length)}. لانیکەم ${TASK_PHOTO_MIN} وێنە بنێرە.`
      );
    }
    if (work.durationSeconds == null || work.durationSeconds <= 0) {
      throw new Error(
        'ماوەی ئەم ئەرکە دانەنراوە. خاوەن دەبێت ماوە دابنێت پێش چالاککردن.'
      );
    }
    return {
      ...work,
      activatedAt: new Date().toISOString(),
      pausedAt: null,
      pausedSeconds: 0,
      countdownPauses: [],
    };
  });
}

function pauseHistory(work: WorkItem): CountdownPause[] {
  const stored = Array.isArray(work.countdownPauses) ? work.countdownPauses : [];
  if (stored.length > 0 || !work.pausedAt) return stored.map((pause) => ({ ...pause }));
  return [{ pausedAt: work.pausedAt, resumedAt: null }];
}

function requireCountdownOwner(work: WorkItem, userId: number): void {
  if (work.takenBy?.userId !== userId) {
    throw new Error('تەنها کەسی وەرگر دەتوانێت ژمێریار بگۆڕێت.');
  }
  if (work.status !== 'before' || !work.activatedAt) {
    throw new Error('ژمێریار تەنها کاتێک چالاکە دەوەستێت یان دەست پێدەکاتەوە.');
  }
}

function closedPausedSeconds(work: WorkItem, at: Date): number {
  const base = Math.max(0, Math.floor(work.pausedSeconds || 0));
  if (!work.pausedAt) return base;
  const started = Date.parse(work.pausedAt);
  if (!Number.isFinite(started)) return base;
  return base + Math.max(0, Math.floor((at.getTime() - started) / 1000));
}

/** Pause the live countdown. Paused time is not counted. */
export function pauseWork(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number,
  now = new Date()
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    requireCountdownOwner(work, userId);
    if (work.pausedAt) return work;
    const pausedAt = now.toISOString();
    return {
      ...work,
      pausedAt,
      countdownPauses: [...pauseHistory(work), { pausedAt, resumedAt: null }],
    };
  });
}

/** Resume a paused countdown. The open pause is added to pausedSeconds. */
export function resumeWork(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number,
  now = new Date()
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    requireCountdownOwner(work, userId);
    if (!work.pausedAt) return work;
    const resumedAt = now.toISOString();
    const countdownPauses = pauseHistory(work);
    const last = countdownPauses[countdownPauses.length - 1];
    if (last && last.resumedAt == null) last.resumedAt = resumedAt;
    return {
      ...work,
      pausedAt: null,
      pausedSeconds: closedPausedSeconds(work, now),
      countdownPauses,
    };
  });
}

export function bindTaskCountdownMessage(
  branchNameOrId: string,
  workIdOrTitle: string,
  chatId: number,
  messageId: number,
  usesCaption = false
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => ({
    ...work,
    countdownChatId: chatId,
    countdownMessageId: messageId,
    countdownUsesCaption: usesCaption,
  }));
}

export function listActiveTaskCountdowns(): Array<{ branch: Branch; work: WorkItem }> {
  const rows: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of listBranches()) {
    for (const work of branch.works) {
      if (!work.activatedAt || work.status !== 'before') continue;
      if (work.countdownChatId == null || work.countdownMessageId == null) continue;
      rows.push({ branch, work });
    }
  }
  return rows;
}

export function checkWorkDone(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت تەواوی بکات.');
    }
    if (work.status === 'done_checked' && canConfirmBeforePhotos(work)) {
      return work;
    }
    if (work.status !== 'before') {
      throw new Error(
        `سەرەتا وێنەی پێش بنێرە (${photoProgressLabel(work.beforePhotos.length)})، پاشان «چالاککردن» دابگرە.`
      );
    }
    if (!canConfirmBeforePhotos(work)) {
      throw new Error(
        `هێشتا وێنەی پێش بەس نییە — ${photoProgressLabel(work.beforePhotos.length)}. لانیکەم ${TASK_PHOTO_MIN} وێنە بنێرە.`
      );
    }
    if (!work.activatedAt) {
      throw new Error('سەرەتا «چالاککردن» دابگرە تا ژمێریاری ماوە دەست پێ بکات.');
    }
    const finishedAt = new Date();
    return {
      ...work,
      status: 'done_checked',
      doneCheckedAt: finishedAt.toISOString(),
      pausedAt: null,
      pausedSeconds: closedPausedSeconds(work, finishedAt),
      countdownPauses: pauseHistory(work),
    };
  });
}

/**
 * Add (or idempotently replace) an after photo.
 * Stays `done_checked` until min 3 are confirmed (or max 5 auto-completes).
 */
export function setAfterPhoto(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number,
  photo: WorkPhoto
): { branch: Branch; work: WorkItem } {
  const preview = findWork(branchNameOrId, workIdOrTitle);
  if (preview && isAttendanceWorkTitle(preview.work.title)) {
    throw new Error(
      'ئەمە ئەرکی ئامادەبوونە — وێنەی دوای نییە. تەنها سێڵفی ئامادەبوون بنێرە.'
    );
  }
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (isAttendanceWorkTitle(work.title)) {
      throw new Error(
        'ئەمە ئەرکی ئامادەبوونە — وێنەی دوای نییە. تەنها سێڵفی ئامادەبوون بنێرە.'
      );
    }
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت وێنەی دوای بنێرێت.');
    }
    // Idempotent retry after already completed: replace matching slot or last photo.
    if (work.status === 'completed') {
      const afterPhotos = upsertPhoto(
        work.afterPhotos.length > 0 ? work.afterPhotos : [],
        photo
      );
      return { ...work, afterPhotos };
    }
    if (work.status !== 'done_checked') {
      throw new Error('سەرەتا «تەواوبوونی ئەرک» دابگرە، پاشان وێنەی دوای بنێرە.');
    }
    const afterPhotos = upsertPhoto(work.afterPhotos, photo);
    // Auto-complete only when the maximum set is reached.
    if (afterPhotos.length >= TASK_PHOTO_MAX) {
      return {
        ...work,
        status: 'completed',
        afterPhotos,
        completedAt: new Date().toISOString(),
      };
    }
    return {
      ...work,
      afterPhotos,
    };
  });
}

/** Confirm after-photo set (≥3) and mark the work completed. */
export function confirmAfterPhotos(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت ئەرک تەواو بکات.');
    }
    if (work.status === 'completed' && canConfirmAfterPhotos(work)) {
      return work;
    }
    if (work.status !== 'done_checked') {
      throw new Error('سەرەتا وێنەی دوای بنێرە، پاشان تەواوکردن دابگرە.');
    }
    if (!canConfirmAfterPhotos(work)) {
      throw new Error(
        `هێشتا وێنەی دوای بەس نییە — ${photoProgressLabel(work.afterPhotos.length)}. لانیکەم ${TASK_PHOTO_MIN} وێنە بنێرە.`
      );
    }
    return {
      ...work,
      status: 'completed',
      completedAt: new Date().toISOString(),
    };
  });
}

export function needsGroupAlbumPost(work: WorkItem): boolean {
  return (
    work.status === 'completed' &&
    !work.groupAlbumPostedAt &&
    work.beforePhotos.some((photo) => Boolean(photo.localPath)) &&
    work.afterPhotos.some((photo) => Boolean(photo.localPath))
  );
}

/** Mark album as posted (idempotent). Returns false if it was already marked. */
export function markGroupAlbumPosted(
  branchNameOrId: string,
  workIdOrTitle: string
): { branch: Branch; work: WorkItem; newlyMarked: boolean } {
  let newlyMarked = false;
  const result = mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (work.groupAlbumPostedAt) {
      newlyMarked = false;
      return work;
    }
    newlyMarked = true;
    return {
      ...work,
      groupAlbumPostedAt: new Date().toISOString(),
    };
  });
  return { ...result, newlyMarked };
}

export function formatBranchesSection(branches: Branch[] = listBranches()): string {
  if (branches.length === 0) {
    return 'بەشی لقەکان بەتاڵە.\nلە بۆتی زانیاری لق زیاد بکە.';
  }
  return [
    'لقەکان',
    '',
    ...branches.map((branch, index) => {
      const countable = branch.works.filter((work) => work.status !== 'revoked');
      const open = countable.filter((work) => work.status === 'open').length;
      return `${index + 1}) ${branch.name} — ${countable.length} ئەرک (${open} کراوە)`;
    }),
  ].join('\n');
}

/** Telegram Bot API hard limit for sendMessage text. Keep a small margin for footers. */
export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

function formatWorkListLine(work: WorkItem, workIndex: number): string {
  const note = work.note ? ` — ${work.note}` : '';
  const duration = formatTaskDurationLabel(work.durationSeconds);
  const durationBit = duration ? ` · ${duration}` : ' · ماوە: دانەنراوە';
  const who = work.takenBy ? ` @${work.takenBy.username || work.takenBy.name}` : '';
  return `   ${workIndex + 1}. ${taskTypeListMark(work.taskType)} ${work.title}${note}${durationBit}\n      [${statusLabel(work.status)}]${who}`;
}

export function taskDurationButtonSuffix(work: WorkItem): string {
  return formatTaskDurationButton(work.durationSeconds);
}

function formatBranchWorkBlock(branch: Branch): string {
  const header = `لق: ${branch.name}`;
  if (branch.works.length === 0) {
    return `${header}\n   • هێشتا ئەرک نییە`;
  }
  const ordered = branch.works.slice().sort(compareWorksByTaskType);
  const works = ordered.map((work, workIndex) => formatWorkListLine(work, workIndex)).join('\n');
  return `${header}\n${works}`;
}

/**
 * Split long branch blocks so each chunk is under Telegram's message limit.
 * Very long single titles are truncated as a last resort (should be rare).
 */
function chunkBranchBlock(block: string, maxLen: number): string[] {
  if (block.length <= maxLen) return [block];
  const lines = block.split('\n');
  const header = lines[0] || 'لق:';
  const chunks: string[] = [];
  let current = header;
  for (const line of lines.slice(1)) {
    const candidate = `${current}\n${line}`;
    if (candidate.length <= maxLen) {
      current = candidate;
      continue;
    }
    if (current !== header) chunks.push(current);
    if (`${header}\n${line}`.length <= maxLen) {
      current = `${header}\n${line}`;
      continue;
    }
    // Last resort: hard-trim an oversized single line under the header.
    const budget = Math.max(16, maxLen - header.length - 2);
    current = `${header}\n${line.slice(0, budget - 1)}…`;
    chunks.push(current);
    current = header;
  }
  if (current !== header) chunks.push(current);
  return chunks.length > 0 ? chunks : [block.slice(0, maxLen)];
}

export function formatErakekanSection(
  branches: Branch[] = listBranches(),
  branchFilter?: string
): string {
  return formatErakekanMessages(branches, branchFilter).join('\n\n');
}

/**
 * Info-bot ئەرکەکان / list: one or more Telegram-safe messages.
 * Packs whole branches when possible; splits a branch across messages if needed.
 */
export function formatErakekanMessages(
  branches: Branch[] = listBranches(),
  branchFilter?: string,
  opts?: { footer?: string; maxLen?: number }
): string[] {
  const maxLen = opts?.maxLen ?? TELEGRAM_MAX_MESSAGE_LENGTH;
  const footer = opts?.footer?.trim() ? `\n\n${opts.footer.trim()}` : '';
  const contentBudget = Math.max(256, maxLen - footer.length);

  const scoped = branchFilter
    ? branches.filter(
        (branch) =>
          branch.id === branchFilter ||
          branch.name.toLowerCase() === normalizeName(branchFilter).toLowerCase()
      )
    : branches;

  if (scoped.length === 0) {
    const empty = branchFilter
      ? `هیچ ئەرکێک بۆ لقی "${branchFilter}" نییە.`
      : 'بەشی ئەرکەکان بەتاڵە.\nسەرەتا لق زیاد بکە، پاشان ئەرک لەژێر ئەو لقە.';
    return [`${empty}${footer}`];
  }

  const blocks = scoped.flatMap((branch) =>
    chunkBranchBlock(formatBranchWorkBlock(branch), contentBudget - 'ئەرکەکان\n\n'.length)
  );

  const messages: string[] = [];
  let current = 'ئەرکەکان';
  for (const block of blocks) {
    const candidate = `${current}\n\n${block}`;
    if (candidate.length <= contentBudget) {
      current = candidate;
      continue;
    }
    if (current !== 'ئەرکەکان') messages.push(current);
    // Block alone may still need its own message (already chunked to contentBudget).
    current = `ئەرکەکان\n\n${block}`.length <= contentBudget ? `ئەرکەکان\n\n${block}` : block;
  }
  if (current) messages.push(current);

  if (!footer) return messages;
  return messages.map((msg, index) =>
    index === messages.length - 1 ? `${msg}${footer}` : msg
  );
}

export function countStats(branches: Branch[] = listBranches()) {
  const works = branches.flatMap((branch) => branch.works);
  const countable = works.filter((work) => work.status !== 'revoked');
  return {
    branches: branches.length,
    works: countable.length,
    listed: countable.filter((work) => work.status === 'listed').length,
    open: countable.filter((work) => work.status === 'open').length,
    active: countable.filter(
      (work) =>
        work.status === 'taken' || work.status === 'before' || work.status === 'done_checked'
    ).length,
    completed: countable.filter((work) => work.status === 'completed').length,
    revoked: works.filter((work) => work.status === 'revoked').length,
  };
}
