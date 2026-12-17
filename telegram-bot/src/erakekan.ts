import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pauseTimer, playTimer, timerReport, type WorkTimer } from './workTimer.js';

/** listed (info only) → open (point) → taken → before → done_checked → completed */
export type WorkStatus =
  | 'listed'
  | 'open'
  | 'taken'
  | 'before'
  | 'done_checked'
  | 'completed';

export type WorkPhoto = {
  fileId: string;
  localPath: string;
  uploadedAt: string;
};

export type WorkTaker = {
  userId: number;
  username: string | null;
  name: string;
};

export type WorkItem = {
  id: string;
  title: string;
  note: string;
  createdAt: string;
  /** `listed` = info bot only; `open` = assigned to point bot for users to take. */
  status: WorkStatus;
  /** Set when assigned to the point bot (`open`). */
  assignedAt: string | null;
  takenBy: WorkTaker | null;
  takenAt: string | null;
  beforePhoto: WorkPhoto | null;
  doneCheckedAt: string | null;
  afterPhoto: WorkPhoto | null;
  completedAt: string | null;
  allowedSeconds: number | null;
  timerAccumulatedSeconds: number;
  timerRunningSince: string | null;
  timerChatId: string | null;
  timerMessageId: number | null;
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
const storePath = path.join(dataDir, 'erakekan.json');
const photosDir = path.join(dataDir, 'photos');

const STATUS_LABEL: Record<WorkStatus, string> = {
  listed: 'لە زانیاری (نەنێردراو)',
  open: 'کراوە — چاوەڕوانی وەرگرتن',
  taken: 'وەرگیرا — وێنەی پێش',
  before: 'قبوڵکرا — لە کارکردندایە',
  done_checked: 'تەواو — وێنەی دوای بۆ داخستن',
  completed: 'تەواوکرا',
};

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
    value === 'completed'
  ) {
    return value;
  }
  // Legacy rows without status are selectable in info-bot until assigned.
  return 'listed';
}

function parsePhoto(raw: unknown): WorkPhoto | null {
  if (!raw || typeof raw !== 'object') return null;
  const photo = raw as Record<string, unknown>;
  const fileId = String(photo.fileId || '');
  const localPath = String(photo.localPath || '');
  if (!fileId || !localPath) return null;
  return {
    fileId,
    localPath,
    uploadedAt: String(photo.uploadedAt || new Date().toISOString()),
  };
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
  return {
    id: String(raw.id || newId()),
    title,
    note: typeof raw.note === 'string' ? raw.note : '',
    createdAt,
    status: parseStatus(raw.status),
    assignedAt: raw.assignedAt == null || raw.assignedAt === '' ? null : String(raw.assignedAt),
    takenBy: parseTaker(raw.takenBy),
    takenAt: raw.takenAt == null ? null : String(raw.takenAt),
    beforePhoto: parsePhoto(raw.beforePhoto),
    doneCheckedAt: raw.doneCheckedAt == null ? null : String(raw.doneCheckedAt),
    afterPhoto: parsePhoto(raw.afterPhoto),
    completedAt: raw.completedAt == null ? null : String(raw.completedAt),
    allowedSeconds: Number.isInteger(raw.allowedSeconds) ? Number(raw.allowedSeconds) : null,
    timerAccumulatedSeconds: Number.isInteger(raw.timerAccumulatedSeconds) ? Number(raw.timerAccumulatedSeconds) : 0,
    timerRunningSince: raw.timerRunningSince == null ? null : String(raw.timerRunningSince),
    timerChatId: raw.timerChatId == null ? null : String(raw.timerChatId),
    timerMessageId: Number.isInteger(raw.timerMessageId) ? Number(raw.timerMessageId) : null,
  };
}

function asTimer(work: WorkItem): WorkTimer {
  return {
    allowedSeconds: work.allowedSeconds,
    accumulatedSeconds: work.timerAccumulatedSeconds,
    runningSince: work.timerRunningSince,
  };
}

export function workTimerText(work: WorkItem, nowMs = Date.now()): string {
  return timerReport(asTimer(work), nowMs);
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
        assignedAt: null,
        takenBy: null,
        takenAt: null,
        beforePhoto: null,
        doneCheckedAt: null,
        afterPhoto: null,
        completedAt: null,
        allowedSeconds: null,
        timerAccumulatedSeconds: 0,
        timerRunningSince: null,
        timerChatId: null,
        timerMessageId: null,
      });
    }
  }
  return works;
}

function readStore(): ErakekanStore {
  try {
    if (!fs.existsSync(storePath)) return { branches: [] };
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Record<string, unknown>;

    if (!Array.isArray(parsed.branches) && Array.isArray(parsed.types)) {
      const works = migrateBranchWorks({ types: parsed.types });
      if (works.length === 0) return { branches: [] };
      return {
        branches: [
          {
            id: newId(),
            name: 'گشتی',
            works,
            createdAt: new Date().toISOString(),
          },
        ],
      };
    }

    if (!Array.isArray(parsed.branches)) return { branches: [] };

    return {
      branches: parsed.branches
        .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry) => ({
          id: String(entry.id || newId()),
          name: normalizeName(String(entry.name || '')),
          createdAt: String(entry.createdAt || new Date().toISOString()),
          works: migrateBranchWorks(entry),
        }))
        .filter((entry) => entry.name.length > 0),
    };
  } catch {
    return { branches: [] };
  }
}

function writeStore(store: ErakekanStore): ErakekanStore {
  ensureDataDir();
  fs.writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  return store;
}

function findBranchIndex(store: ErakekanStore, nameOrId: string): number {
  const key = normalizeName(nameOrId).toLowerCase();
  return store.branches.findIndex(
    (branch) => branch.id === nameOrId || branch.name.toLowerCase() === key
  );
}

function findWorkInBranch(branch: Branch, workIdOrTitle: string): number {
  const byId = branch.works.findIndex((work) => work.id === workIdOrTitle);
  if (byId >= 0) return byId;
  const key = normalizeName(workIdOrTitle).toLowerCase();
  return branch.works.findIndex((work) => work.title.toLowerCase() === key);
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
  return storePath;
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
  allowedSeconds: number | null = null
): { branch: Branch; work: WorkItem } {
  const cleanedTitle = normalizeName(title);
  if (!cleanedTitle) throw new Error('ناوی ئەرک پێویستە');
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
    assignedAt: null,
    takenBy: null,
    takenAt: null,
    beforePhoto: null,
    doneCheckedAt: null,
    afterPhoto: null,
    completedAt: null,
    allowedSeconds,
    timerAccumulatedSeconds: 0,
    timerRunningSince: null,
    timerChatId: null,
    timerMessageId: null,
  };
  branch.works.push(work);
  writeStore(store);
  return { branch, work };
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

/** Assign one or more listed works on a branch so they appear on the point bot. */
export function assignWorksToPoint(
  branchNameOrId: string,
  workIds: string[]
): { branch: Branch; assigned: WorkItem[] } {
  const uniqueIds = [...new Set(workIds.map(String).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw new Error('هیچ ئەرکێک هەڵنەبژێردراوە.');
  }

  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;
  const now = new Date().toISOString();
  const assigned: WorkItem[] = [];

  for (const workId of uniqueIds) {
    const workIndex = findWorkInBranch(branch, workId);
    if (workIndex < 0) {
      throw new Error(`ئەرکی "${workId}" لەم لقەدا نەدۆزرایەوە`);
    }
    const work = branch.works[workIndex]!;
    if (work.status !== 'listed') {
      throw new Error(`ئەرکی "${work.title}" ئامادەی ناردن نییە (${statusLabel(work.status)}).`);
    }
    const copy: WorkItem = {
      ...work,
      id: newId(),
      status: 'open',
      createdAt: now,
      assignedAt: now,
      takenBy: null,
      takenAt: null,
      beforePhoto: null,
      doneCheckedAt: null,
      afterPhoto: null,
      completedAt: null,
      timerAccumulatedSeconds: 0,
      timerRunningSince: null,
      timerChatId: null,
      timerMessageId: null,
    };
    branch.works.push(copy);
    assigned.push(copy);
  }

  writeStore(store);
  return { branch, assigned };
}

export function assignAllListedInBranch(
  branchNameOrId: string
): { branch: Branch; assigned: WorkItem[] } {
  const branch = findBranch(branchNameOrId);
  if (!branch) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const ids = branch.works.filter((work) => work.status === 'listed').map((work) => work.id);
  if (ids.length === 0) {
    throw new Error(`لقی "${branch.name}" ئەرکی نەنێردراوی نییە.`);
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

/** Open tasks users can take on the point bot. */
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
      if (work.status === 'open') rows.push({ branch, work });
    }
  }
  return rows;
}

export function listUserActiveWorks(
  userId: number
): Array<{ branch: Branch; work: WorkItem }> {
  const rows: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of listBranches()) {
    for (const work of branch.works) {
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

export function takeWork(
  branchNameOrId: string,
  workIdOrTitle: string,
  taker: WorkTaker
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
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
      beforePhoto: null,
      doneCheckedAt: null,
      afterPhoto: null,
      completedAt: null,
      timerAccumulatedSeconds: 0,
      timerRunningSince: null,
      timerChatId: null,
      timerMessageId: null,
    };
  });
}

export function setBeforePhoto(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number,
  photo: WorkPhoto
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت وێنەی پێش بنێرێت.');
    }
    // Idempotent retry: if before photo already saved, refresh the file and succeed.
    if (work.status === 'before' && work.beforePhoto) {
      return {
        ...work,
        beforePhoto: photo,
      };
    }
    if (work.status !== 'taken') {
      throw new Error('ئێستا کاتی وێنەی پێش نییە — سەرەتا ئەرک وەربگرە.');
    }
    const now = new Date().toISOString();
    return {
      ...work,
      status: 'before',
      beforePhoto: photo,
      timerAccumulatedSeconds: 0,
      timerRunningSince: work.timerRunningSince ?? now,
    };
  });
}

/** Finished must happen after before-photo and before after-photo. */
export function checkWorkDone(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت تەواوی بکات.');
    }
    if (work.status === 'done_checked' && work.beforePhoto) {
      return work;
    }
    if (work.status !== 'before' || !work.beforePhoto) {
      throw new Error('سەرەتا وێنەی پێش بنێرە، پاشان «تەواوبوونی ئەرک» دابگرە.');
    }
    const now = new Date();
    const frozen = pauseTimer(asTimer(work), now.getTime());
    return {
      ...work,
      status: 'done_checked',
      doneCheckedAt: now.toISOString(),
      timerAccumulatedSeconds: frozen.accumulatedSeconds,
      timerRunningSince: null,
      timerChatId: null,
      timerMessageId: null,
    };
  });
}

export function setWorkTimer(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number,
  action: 'play' | 'pause'
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت کاتەکە بوەستێنێت یان دەست پێبکاتەوە.');
    }
    if (work.status !== 'before') {
      throw new Error('کاتەکە تەنها لەکاتی کارکردندا دەجوڵێت.');
    }
    const now = new Date();
    const next = action === 'pause' ? pauseTimer(asTimer(work), now.getTime()) : playTimer(asTimer(work), now.toISOString());
    return {
      ...work,
      timerAccumulatedSeconds: next.accumulatedSeconds,
      timerRunningSince: next.runningSince,
    };
  });
}

export function rememberTimerMessage(
  branchNameOrId: string,
  workIdOrTitle: string,
  chatId: string,
  messageId: number
): void {
  mutateWork(branchNameOrId, workIdOrTitle, (work) => ({
    ...work,
    timerChatId: chatId,
    timerMessageId: messageId,
  }));
}

export function listLiveTimers(): Array<{ branch: Branch; work: WorkItem }> {
  const rows: Array<{ branch: Branch; work: WorkItem }> = [];
  for (const branch of listBranches()) {
    for (const work of branch.works) {
      if (work.status === 'before' && work.timerRunningSince && work.timerMessageId != null && work.timerChatId) {
        rows.push({ branch, work });
      }
    }
  }
  return rows;
}

export function setAfterPhoto(
  branchNameOrId: string,
  workIdOrTitle: string,
  userId: number,
  photo: WorkPhoto
): { branch: Branch; work: WorkItem } {
  return mutateWork(branchNameOrId, workIdOrTitle, (work) => {
    if (work.takenBy?.userId !== userId) {
      throw new Error('تەنها کەسی وەرگر دەتوانێت وێنەی دوای بنێرێت.');
    }
    // Idempotent retry: closing photo already saved.
    if (work.status === 'completed' && work.afterPhoto) {
      return {
        ...work,
        afterPhoto: photo,
      };
    }
    if (work.status !== 'done_checked') {
      throw new Error('سەرەتا «تەواوبوونی ئەرک» دابگرە، پاشان وێنەی دوای بنێرە.');
    }
    const now = new Date().toISOString();
    return {
      ...work,
      status: 'completed',
      afterPhoto: photo,
      completedAt: now,
    };
  });
}

export function formatBranchesSection(branches: Branch[] = listBranches()): string {
  if (branches.length === 0) {
    return 'بەشی لقەکان بەتاڵە.\nلە بۆتی زانیاری لق زیاد بکە.';
  }
  return [
    'لقەکان',
    '',
    ...branches.map((branch, index) => {
      const open = branch.works.filter((work) => work.status === 'open').length;
      return `${index + 1}) ${branch.name} — ${branch.works.length} ئەرک (${open} کراوە)`;
    }),
  ].join('\n');
}

export function formatErakekanSection(
  branches: Branch[] = listBranches(),
  branchFilter?: string
): string {
  const scoped = branchFilter
    ? branches.filter(
        (branch) =>
          branch.id === branchFilter ||
          branch.name.toLowerCase() === normalizeName(branchFilter).toLowerCase()
      )
    : branches;

  if (scoped.length === 0) {
    return branchFilter
      ? `هیچ ئەرکێک بۆ لقی "${branchFilter}" نییە.`
      : 'بەشی ئەرکەکان بەتاڵە.\nسەرەتا لق زیاد بکە، پاشان ئەرک لەژێر ئەو لقە.';
  }

  const blocks = scoped.map((branch) => {
    const header = `لق: ${branch.name}`;
    if (branch.works.length === 0) {
      return `${header}\n   • هێشتا ئەرک نییە`;
    }
    const works = branch.works
      .map((work, workIndex) => {
        const note = work.note ? ` — ${work.note}` : '';
        const who = work.takenBy ? ` @${work.takenBy.username || work.takenBy.name}` : '';
        return `   ${workIndex + 1}. ${work.title}${note}\n      [${statusLabel(work.status)}]${who}`;
      })
      .join('\n');
    return `${header}\n${works}`;
  });

  return `ئەرکەکان\n\n${blocks.join('\n\n')}`;
}

export function countStats(branches: Branch[] = listBranches()) {
  const works = branches.flatMap((branch) => branch.works);
  return {
    branches: branches.length,
    works: works.length,
    listed: works.filter((work) => work.status === 'listed').length,
    open: works.filter((work) => work.status === 'open').length,
    active: works.filter((work) =>
      work.status === 'taken' || work.status === 'before' || work.status === 'done_checked'
    ).length,
    completed: works.filter((work) => work.status === 'completed').length,
  };
}
