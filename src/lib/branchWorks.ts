import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import prisma from './prisma';
import { branchCodeToId, branchIdToCode } from './branchCodes';
import {
  acceptAfterPhotos,
  acceptBeforePhotos,
  ROLL_CUT_PHOTO_MIN,
  WORK_PHOTO_MIN,
  addAfterPhoto,
  addBeforePhoto,
  assertNoUnfinishedTask,
  assertUniqueTitle,
  blankWork,
  catalogTemplates,
  checkWorkDone,
  planCatalogSend,
  revokeWork,
  sendBackForAfterPhotos,
  statusLabel,
  takeWork,
  type WorkState,
  type WorkStatus,
  WorkFlowError,
} from './branchWorkFlow';
import { cutRollToPiece } from './rollCut';
import { isBelowRemnantThreshold } from './inventoryRules';
import { normalizeDesignCode, noteWithoutRollCutMarker, parseRollCutMarker } from './rollCutTask';
import {
  allowedSecondsFromMinutes,
  fallbackPausedSeconds,
  parseTimerMarks,
  pauseTimer,
  pausedSecondsFromMarks,
  playTimer,
  type TimerMark,
  type WorkTimer,
} from './workTimer';

const photosRoot = path.join(process.cwd(), 'uploads', 'branch-works');

export type BranchWorkDto = {
  id: string;
  branch: string;
  branchName: string;
  title: string;
  note: string;
  requirement: 'required' | 'optional';
  status: WorkStatus;
  createdAt: string;
  assignedAt: string | null;
  takenAt: string | null;
  beforePhotoAt: string | null;
  doneCheckedAt: string | null;
  afterPhotoAt: string | null;
  completedAt: string | null;
  zeroCount: number;
  sentBackForChange: boolean;
  takenBy: { id: string; name: string } | null;
  beforePhotos: Array<{ id: string; at: string }>;
  afterPhotos: Array<{ id: string; at: string }>;
  hasBeforePhoto: boolean;
  hasAfterPhoto: boolean;
  allowedSeconds: number | null;
  timerAccumulatedSeconds: number;
  timerRunningSince: string | null;
  timerEvents: TimerMark[];
  playedSeconds: number;
  pausedSeconds: number;
  rollCut: boolean;
  rollCutPieceId: string | null;
};

type StoredPhoto = {
  id: string;
  kind: string;
  path: string;
  createdAt: Date;
};

type WorkRow = {
  id: string;
  branchId: string;
  title: string;
  note: string;
  requirement: string;
  status: string;
  createdAt: Date;
  assignedAt: Date | null;
  takenById: string | null;
  takenAt: Date | null;
  beforePhotoPath: string | null;
  beforePhotoAt: Date | null;
  doneCheckedAt: Date | null;
  afterPhotoPath: string | null;
  afterPhotoAt: Date | null;
  completedAt: Date | null;
  zeroCount: number;
  sentBackForChange: boolean;
  allowedSeconds: number | null;
  timerAccumulatedSeconds: number;
  timerRunningSince: Date | null;
  timerEvents?: unknown;
  rollCutPieceId?: string | null;
  branch: { id: string; code: string; name: string };
  takenBy: { id: string; name: string } | null;
  photos: StoredPhoto[];
};

const workInclude = {
  branch: { select: { id: true, code: true, name: true } },
  takenBy: { select: { id: true, name: true } },
  photos: { orderBy: { createdAt: 'asc' as const } },
} as const;

function ensurePhotosDir() {
  fs.mkdirSync(photosRoot, { recursive: true });
}

export function decodeCameraJpeg(imageBase64: string): Buffer {
  const cleaned = String(imageBase64 || '').replace(/^data:image\/\w+;base64,/, '').trim();
  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.length < 1000) {
    throw new WorkFlowError('PHOTO_TOO_SMALL', 'وێنە زۆر بچووکە');
  }
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
    throw new WorkFlowError('PHOTO_INVALID', 'وێنەکە دەبێت لە کامێرا گیرابێت.');
  }
  return buffer;
}

function toState(row: {
  id: string;
  title: string;
  note: string;
  status: string;
  createdAt: Date;
  assignedAt: Date | null;
  takenById: string | null;
  takenAt: Date | null;
  beforePhotoAt: Date | null;
  doneCheckedAt: Date | null;
  afterPhotoAt: Date | null;
  completedAt: Date | null;
  zeroCount?: number;
  sentBackForChange?: boolean;
  photos?: StoredPhoto[];
  beforePhotoPath?: string | null;
  afterPhotoPath?: string | null;
}): WorkState {
  const status = row.status as WorkStatus;
  const photos = row.photos ?? [];
  const beforeRows = photos.filter((photo) => photo.kind === 'before');
  const afterRows = photos.filter((photo) => photo.kind === 'after');
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    status,
    createdAt: row.createdAt.toISOString(),
    assignedAt: row.assignedAt?.toISOString() ?? null,
    takenById: row.takenById,
    takenAt: row.takenAt?.toISOString() ?? null,
    beforeCount: beforeRows.length || (row.beforePhotoPath ? 1 : 0),
    beforePhoto: row.beforePhotoAt ? { uploadedAt: row.beforePhotoAt.toISOString() } : null,
    doneCheckedAt: row.doneCheckedAt?.toISOString() ?? null,
    afterCount: afterRows.length || (row.afterPhotoPath ? 1 : 0),
    afterPhoto: row.afterPhotoAt ? { uploadedAt: row.afterPhotoAt.toISOString() } : null,
    completedAt: row.completedAt?.toISOString() ?? null,
    zeroCount: row.zeroCount ?? 0,
    sentBackForChange: Boolean(row.sentBackForChange),
  };
}

function photoList(row: WorkRow, kind: 'before' | 'after') {
  const saved = row.photos.filter((photo) => photo.kind === kind).map((photo) => ({
    id: photo.id,
    at: photo.createdAt.toISOString(),
  }));
  if (saved.length > 0) return saved;
  const legacyPath = kind === 'before' ? row.beforePhotoPath : row.afterPhotoPath;
  const legacyAt = kind === 'before' ? row.beforePhotoAt : row.afterPhotoAt;
  if (!legacyPath) return [];
  return [{ id: kind === 'before' ? 'legacy-before' : 'legacy-after', at: (legacyAt ?? row.createdAt).toISOString() }];
}

function timerSummary(row: WorkRow) {
  const marks = parseTimerMarks(row.timerEvents);
  const played = row.timerAccumulatedSeconds ?? 0;
  const finishedAt = row.doneCheckedAt?.toISOString() ?? row.completedAt?.toISOString() ?? null;
  const paused = marks.length
    ? pausedSecondsFromMarks(marks, finishedAt)
    : fallbackPausedSeconds({
        playedSeconds: played,
        startedAt: row.beforePhotoAt?.toISOString() ?? null,
        finishedAt,
      }) ?? 0;
  return { marks, played, paused };
}

function toDto(row: WorkRow): BranchWorkDto {
  const timing = timerSummary(row);
  return {
    id: row.id,
    branch: branchIdToCode(row.branchId) || row.branch.code,
    branchName: row.branch.name,
    title: row.title,
    note: noteWithoutRollCutMarker(row.note),
    requirement: row.requirement === 'optional' ? 'optional' : 'required',
    status: row.status as WorkStatus,
    createdAt: row.createdAt.toISOString(),
    assignedAt: row.assignedAt?.toISOString() ?? null,
    takenAt: row.takenAt?.toISOString() ?? null,
    beforePhotoAt: row.beforePhotoAt?.toISOString() ?? null,
    doneCheckedAt: row.doneCheckedAt?.toISOString() ?? null,
    afterPhotoAt: row.afterPhotoAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    zeroCount: row.zeroCount ?? 0,
    sentBackForChange: Boolean(row.sentBackForChange),
    takenBy: row.takenBy ? { id: row.takenBy.id, name: row.takenBy.name } : null,
    beforePhotos: photoList(row, 'before'),
    afterPhotos: photoList(row, 'after'),
    hasBeforePhoto: photoList(row, 'before').length > 0,
    hasAfterPhoto: photoList(row, 'after').length > 0,
    allowedSeconds: row.allowedSeconds ?? null,
    timerAccumulatedSeconds: row.timerAccumulatedSeconds ?? 0,
    timerRunningSince: row.timerRunningSince?.toISOString() ?? null,
    timerEvents: timing.marks,
    playedSeconds: timing.played,
    pausedSeconds: timing.paused,
    rollCut: parseRollCutMarker(row.note) !== null,
    rollCutPieceId: row.rollCutPieceId ?? null,
  };
}

function timerOf(row: {
  allowedSeconds?: number | null;
  timerAccumulatedSeconds?: number | null;
  timerRunningSince?: Date | null;
}): WorkTimer {
  return {
    allowedSeconds: row.allowedSeconds ?? null,
    accumulatedSeconds: row.timerAccumulatedSeconds ?? 0,
    runningSince: row.timerRunningSince?.toISOString() ?? null,
  };
}

async function requireBranch(branchCodeOrId: string) {
  const cleaned = branchCodeOrId.trim();
  const mapped = branchCodeToId(cleaned);
  const branch = await prisma.branch.findFirst({
    where: {
      deletedAt: null,
      OR: [
        ...(mapped ? [{ id: mapped }] : []),
        { id: cleaned },
        { code: { equals: cleaned, mode: 'insensitive' as const } },
        { name: { equals: cleaned, mode: 'insensitive' as const } },
      ],
    },
  });
  if (!branch) {
    throw new WorkFlowError('BRANCH_NOT_FOUND', `لقی "${cleaned}" نەدۆزرایەوە`);
  }
  return branch;
}

async function requireRow(id: string) {
  const row = await prisma.branchWork.findUnique({ where: { id }, include: workInclude });
  if (!row) {
    throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
  }
  return row;
}

export async function listBranchWorks(input: {
  branch?: string;
  scope: 'listed' | 'open' | 'mine' | 'all' | 'completed';
  userId: string;
}): Promise<BranchWorkDto[]> {
  const branch = input.branch ? await requireBranch(input.branch) : null;
  const rows = await prisma.branchWork.findMany({
    where: {
      ...(branch ? { branchId: branch.id } : {}),
      ...(input.scope === 'listed' ? { status: 'listed' } : {}),
      ...(input.scope === 'open' ? { status: 'open' } : {}),
      ...(input.scope === 'mine'
        ? { takenById: input.userId, status: { in: ['taken', 'before', 'done_checked'] } }
        : {}),
      ...(input.scope === 'completed' ? { status: 'completed' } : {}),
    },
    include: workInclude,
    orderBy:
      input.scope === 'completed'
        ? [{ completedAt: 'desc' as const }, { id: 'asc' as const }]
        : [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
  });
  return rows.map(toDto);
}

export async function countBranchWorks(userId: string) {
  const grouped = await prisma.branchWork.groupBy({
    by: ['status'],
    _count: { _all: true },
  });
  const countOf = (status: string) =>
    grouped.find((row) => row.status === status)?._count._all ?? 0;
  const mine = await prisma.branchWork.count({
    where: {
      takenById: userId,
      status: { in: ['taken', 'before', 'done_checked'] },
    },
  });
  return {
    listed: countOf('listed'),
    open: countOf('open'),
    active: countOf('taken') + countOf('before') + countOf('done_checked'),
    completed: countOf('completed'),
    mine,
  };
}

export async function createBranchWork(input: {
  branch: string;
  title: string;
  note?: string;
  requirement?: 'required' | 'optional';
  minutes?: number;
  createdAt?: Date;
}) {
  let allowedSeconds: number;
  try {
    allowedSeconds = allowedSecondsFromMinutes(input.minutes ?? NaN);
  } catch {
    throw new WorkFlowError('MINUTES_INVALID', 'کاتی ئەرک دەبێت لە ١ خولەکەوە تا ١٢ کاتژمێر بێت.');
  }
  const branch = await requireBranch(input.branch);
  const existing = await prisma.branchWork.findMany({
    where: { branchId: branch.id },
    select: { title: true },
  });
  const now = new Date();
  const draft = blankWork({
    id: randomUUID(),
    title: assertUniqueTitle(
      existing.map((row) => row.title),
      input.title
    ),
    note: input.note,
    now: now.toISOString(),
  });
  const row = await prisma.branchWork.create({
    data: {
      id: draft.id,
      branchId: branch.id,
      title: draft.title,
      note: draft.note,
      requirement: input.requirement === 'optional' ? 'optional' : 'required',
      status: 'listed',
      allowedSeconds,
      timerAccumulatedSeconds: 0,
      timerRunningSince: null,
      createdAt: input.createdAt ?? now,
    },
    include: workInclude,
  });
  return toDto(row);
}

export async function updateBranchWorkMinutes(id: string, minutes: number) {
  let allowedSeconds: number;
  try {
    allowedSeconds = allowedSecondsFromMinutes(minutes);
  } catch {
    throw new WorkFlowError('MINUTES_INVALID', 'کاتی ئەرک دەبێت لە ١ خولەکەوە تا ١٢ کاتژمێر بێت.');
  }
  const row = await requireRow(id);
  const listed = await prisma.branchWork.findFirst({
    where: { branchId: row.branchId, title: row.title, status: 'listed' },
  });
  await prisma.branchWork.updateMany({
    where: {
      branchId: row.branchId,
      title: row.title,
      status: { in: ['listed', 'open'] },
      timerRunningSince: null,
    },
    data: { allowedSeconds },
  });
  if (listed) return toDto(await requireRow(listed.id));
  const created = await prisma.branchWork.create({
    data: {
      branchId: row.branchId,
      title: row.title,
      note: row.note,
      requirement: row.requirement,
      status: 'listed',
      allowedSeconds,
      timerAccumulatedSeconds: 0,
      timerRunningSince: null,
      createdAt: row.createdAt,
    },
    include: workInclude,
  });
  return toDto(created);
}

export async function assignBranchWorks(input: {
  branch: string;
  workIds?: string[];
  all?: boolean;
}) {
  const branch = await requireBranch(input.branch);
  const now = new Date();
  const assignedIds = await prisma.$transaction(async (tx) => {
    const rows = await tx.branchWork.findMany({ where: { branchId: branch.id } });
    const states = rows.map(toState);
    const ids = input.all ? catalogTemplates(states).map((work) => work.id) : input.workIds || [];
    if (input.all && ids.length === 0) {
      throw new WorkFlowError('NONE_LISTED', `لقی "${branch.name}" ئەرکی نەنێردراوی نییە.`);
    }
    const plans = planCatalogSend(states, ids, () => randomUUID());
    for (const plan of plans) {
      const source = rows.find((row) => row.id === plan.sourceId);
      if (!source) {
        throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
      }
      if (plan.listedId) {
        await tx.branchWork.create({
          data: {
            id: plan.listedId,
            branchId: branch.id,
            title: source.title,
            note: source.note,
            requirement: source.requirement,
            status: 'listed',
            allowedSeconds: source.allowedSeconds,
            timerAccumulatedSeconds: 0,
            timerRunningSince: null,
            createdAt: source.createdAt,
          },
        });
      }
      await tx.branchWork.create({
        data: {
          id: plan.openId,
          branchId: branch.id,
          title: source.title,
          note: source.note,
          requirement: source.requirement,
          status: 'open',
          allowedSeconds: source.allowedSeconds,
          timerAccumulatedSeconds: 0,
          timerRunningSince: null,
          assignedAt: now,
          createdAt: now,
        },
      });
    }
    return plans.map((plan) => plan.openId);
  });
  const rows = await prisma.branchWork.findMany({
    where: { id: { in: assignedIds } },
    include: workInclude,
  });
  return rows.map(toDto);
}

function unlinkStored(stored: string | null | undefined) {
  if (!stored) return;
  const absolute = path.resolve(process.cwd(), stored);
  const relativeToRoot = path.relative(photosRoot, absolute);
  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) return;
  if (fs.existsSync(absolute)) fs.unlinkSync(absolute);
}

export async function removeBranchWork(id: string) {
  const row = await requireRow(id);
  await prisma.branchWork.delete({ where: { id } });
  for (const photo of row.photos) unlinkStored(photo.path);
  unlinkStored(row.beforePhotoPath);
  unlinkStored(row.afterPhotoPath);
  return toDto(row);
}

export async function takeBranchWork(id: string, userId: string) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const held = await tx.branchWork.findMany({
      where: {
        takenById: userId,
        status: { in: ['taken', 'before', 'done_checked'] },
      },
    });
    assertNoUnfinishedTask(
      held.map((row) => toState(row)),
      userId
    );
    const row = await tx.branchWork.findUnique({ where: { id }, include: { photos: true } });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    const next = takeWork(toState(row), userId, now.toISOString());
    for (const photo of row.photos) unlinkStored(photo.path);
    await tx.branchWorkPhoto.deleteMany({ where: { workId: id } });
    const updated = await tx.branchWork.updateMany({
      where: { id, status: 'open' },
      data: {
        status: next.status,
        takenById: next.takenById,
        takenAt: now,
        beforePhotoPath: null,
        beforePhotoAt: null,
        doneCheckedAt: null,
        afterPhotoPath: null,
        afterPhotoAt: null,
        completedAt: null,
        sentBackForChange: false,
        timerAccumulatedSeconds: 0,
        timerRunningSince: null,
        timerEvents: [],
      },
    });
    if (updated.count !== 1) {
      const latest = await tx.branchWork.findUnique({ where: { id } });
      if (!latest) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
      takeWork(toState(latest), userId, now.toISOString());
      throw new WorkFlowError(
        'NOT_OPEN',
        `ئەم ئەرکە ئامادە نییە (${statusLabel(latest.status as WorkStatus)}).`
      );
    }
  });
  return toDto(await requireRow(id));
}

async function addWorkPhoto(id: string, userId: string, kind: 'before' | 'after', buffer: Buffer) {
  const photoId = randomUUID();
  const relative = path.join('uploads', 'branch-works', `${id}-${photoId}.jpg`);
  const absolute = path.join(process.cwd(), relative);
  let wrote = false;
  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.branchWork.findUnique({ where: { id }, include: { photos: true } });
      if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
      const state = toState(row);
      if (kind === 'before') addBeforePhoto(state, userId);
      else addAfterPhoto(state, userId);
      const alreadySent = row.photos.some((photo) => {
        if (photo.kind !== kind) return false;
        const stored = readStoredFile(photo.path);
        return stored ? fs.readFileSync(stored).equals(buffer) : false;
      });
      if (alreadySent) {
        throw new WorkFlowError('PHOTO_DUPLICATE', 'ئەم وێنەیە پێشتر نێردراوە. وێنەیەکی نوێ بگرە.');
      }
      ensurePhotosDir();
      fs.writeFileSync(absolute, buffer);
      wrote = true;
      await tx.branchWorkPhoto.create({
        data: { id: photoId, workId: id, kind, path: relative },
      });
    });
  } catch (error) {
    if (wrote) unlinkStored(relative);
    throw error;
  }
  return toDto(await requireRow(id));
}

export function saveBeforePhoto(id: string, userId: string, imageBase64: string) {
  return addWorkPhoto(id, userId, 'before', decodeCameraJpeg(imageBase64));
}

export function saveAfterPhoto(id: string, userId: string, imageBase64: string) {
  return addWorkPhoto(id, userId, 'after', decodeCameraJpeg(imageBase64));
}

export async function acceptBeforeWorkPhotos(id: string, userId: string) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const row = await tx.branchWork.findUnique({ where: { id }, include: { photos: true } });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    const next = acceptBeforePhotos(
      toState(row),
      userId,
      now.toISOString(),
      parseRollCutMarker(row.note) ? ROLL_CUT_PHOTO_MIN : WORK_PHOTO_MIN
    );
    if (next.status === row.status) return;
    await tx.branchWork.update({
      where: { id },
      data: {
        status: 'before',
        beforePhotoAt: now,
        timerAccumulatedSeconds: 0,
        timerRunningSince: row.timerRunningSince ?? now,
        timerEvents: [{ action: 'play', at: now.toISOString(), elapsedSeconds: 0 }],
      },
    });
  });
  return toDto(await requireRow(id));
}

export async function acceptAfterWorkPhotos(id: string, userId: string) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const row = await tx.branchWork.findUnique({ where: { id }, include: { photos: true } });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    const next = acceptAfterPhotos(
      toState(row),
      userId,
      now.toISOString(),
      parseRollCutMarker(row.note) ? ROLL_CUT_PHOTO_MIN : WORK_PHOTO_MIN
    );
    if (next.status === row.status) return;
    await tx.branchWork.update({
      where: { id },
      data: { status: 'completed', afterPhotoAt: now, completedAt: now, sentBackForChange: false },
    });
  });
  return toDto(await requireRow(id));
}

export async function sendWorkBackForChange(id: string) {
  const row = await requireRow(id);
  sendBackForAfterPhotos(toState(row));
  const afterPhotos = row.photos.filter((photo) => photo.kind === 'after');
  await prisma.$transaction(async (tx) => {
    const updated = await tx.branchWork.updateMany({
      where: { id, status: 'completed' },
      data: {
        status: 'done_checked',
        afterPhotoPath: null,
        afterPhotoAt: null,
        completedAt: null,
        sentBackForChange: true,
      },
    });
    if (updated.count !== 1) {
      throw new WorkFlowError('NOT_COMPLETED', 'تەنها ئەرکی تەواوکراو دەگەڕێتەوە بۆ گۆڕین.');
    }
    await tx.branchWorkPhoto.deleteMany({ where: { workId: id, kind: 'after' } });
  });
  for (const photo of afterPhotos) unlinkStored(photo.path);
  unlinkStored(row.afterPhotoPath);
  return toDto(await requireRow(id));
}

export async function revokeCompletedWork(id: string) {
  const row = await requireRow(id);
  const next = revokeWork(toState(row));
  await prisma.$transaction(async (tx) => {
    const updated = await tx.branchWork.updateMany({
      where: { id, status: 'completed' },
      data: {
        status: 'open',
        takenById: null,
        takenAt: null,
        beforePhotoPath: null,
        beforePhotoAt: null,
        doneCheckedAt: null,
        afterPhotoPath: null,
        afterPhotoAt: null,
        completedAt: null,
        sentBackForChange: false,
        zeroCount: next.zeroCount,
        timerAccumulatedSeconds: 0,
        timerRunningSince: null,
        timerEvents: [],
      },
    });
    if (updated.count !== 1) {
      throw new WorkFlowError('NOT_COMPLETED', 'تەنها ئەرکی تەواوکراو ڕەتدەکرێتەوە.');
    }
    await tx.branchWorkPhoto.deleteMany({ where: { workId: id } });
  });
  for (const photo of row.photos) unlinkStored(photo.path);
  unlinkStored(row.beforePhotoPath);
  unlinkStored(row.afterPhotoPath);
  return toDto(await requireRow(id));
}

export async function cutAssignedRoll(id: string, userId: string, rollId: string, cutMeters: number) {
  const row = await prisma.branchWork.findUnique({ where: { id } });
  if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
  if (row.takenById !== userId) {
    throw new WorkFlowError('NOT_TAKER_DONE', 'تەنها وەرگری ئەرک دەتوانێت تۆپەکە ببڕێت.');
  }
  if (row.status !== 'before') {
    throw new WorkFlowError('NEED_BEFORE', 'سەرەتا وێنەکانی پێش قبوڵ بکە، پاشان تۆپەکە ببڕە.');
  }
  const marker = parseRollCutMarker(row.note);
  if (!marker) {
    throw new WorkFlowError('NOT_ROLL_CUT', 'ئەم ئەرکە بڕینی تۆپ نییە.');
  }
  if (row.rollCutPieceId) {
    return savedRollCut(id, row.rollCutPieceId);
  }

  const meters = Number(cutMeters);
  if (!Number.isFinite(meters) || meters <= 0) {
    throw new WorkFlowError('CUT_METERS', 'مەترێکی دروست بنووسە.');
  }
  if (isBelowRemnantThreshold(meters)) {
    throw new WorkFlowError('CUT_TOO_SHORT', 'لانیکەم ٢ مەتر ببڕە تا ببێتە پارچە.');
  }

  const roll = await prisma.inventoryItem.findUnique({ where: { id: rollId.trim() } });
  if (!roll || roll.isArchived || roll.type !== 'ROLL') {
    throw new WorkFlowError('ROLL_REQUIRED', 'QR ی تۆپێک سکان بکە.');
  }
  if (
    roll.branchId !== row.branchId ||
    roll.code !== marker.code ||
    roll.colorId !== marker.colorId ||
    normalizeDesignCode(roll.designCode) !== marker.designCode
  ) {
    throw new WorkFlowError(
      'ROLL_MISMATCH',
      'ئەم تۆپە هی ئەم ئەرکە نییە. تۆپی هەمان کۆد و دیزاین و ڕەنگ سکان بکە.'
    );
  }
  const available = roll.meters ? Number(roll.meters.toString()) : 0;
  if (meters > available + 0.001) {
    throw new WorkFlowError('CUT_EXCEEDS', 'مەترەکە لە تۆپەکە زیاترە.');
  }

  try {
    const result = await cutRollToPiece(
      {
        rollId: roll.id,
        version: roll.version,
        cutMeters: meters,
        uniquePiece: false,
        matchShelfPiece: true,
        taskWorkId: id,
      },
      userId
    );
    return {
      work: toDto(await requireRow(id)),
      pieceItemId: result.pieceItemId,
      qrCodeDataUrl: result.qrCodeDataUrl,
      addedToExisting: result.addedToExisting,
      createAsRemnant: result.createAsRemnant,
    };
  } catch (error) {
    if (error instanceof WorkFlowError) throw error;
    const message = error instanceof Error ? error.message : '';
    if (message.includes('already saved')) {
      const fresh = await prisma.branchWork.findUnique({ where: { id } });
      if (fresh?.rollCutPieceId) return savedRollCut(id, fresh.rollCutPieceId);
    }
    if (message.includes('exceeds')) throw new WorkFlowError('CUT_EXCEEDS', 'مەترەکە لە تۆپەکە زیاترە.');
    if (message.includes('modified')) {
      throw new WorkFlowError('ROLL_CHANGED', 'تۆپەکە گۆڕدرا. دووبارە سکان بکە.');
    }
    throw error;
  }
}

async function savedRollCut(id: string, pieceItemId: string) {
  const piece = await prisma.inventoryItem.findUnique({ where: { id: pieceItemId } });
  return {
    work: toDto(await requireRow(id)),
    pieceItemId,
    qrCodeDataUrl: piece?.qrCodeDataUrl ?? null,
    addedToExisting: true,
    createAsRemnant: piece?.type === 'REMANENT',
  };
}

export async function finishBranchWork(id: string, userId: string) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const row = await tx.branchWork.findUnique({ where: { id } });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    if (parseRollCutMarker(row.note) && !row.rollCutPieceId) {
      throw new WorkFlowError(
        'NEED_ROLL_CUT',
        'سەرەتا QR ی تۆپ سکان بکە، مەتر بنووسە و پاشەکەوت بکە، پاشان تەواوبوونی ئەرک.'
      );
    }
    const next = checkWorkDone(toState(row), userId, now.toISOString());
    if (next.status === row.status && next.doneCheckedAt === toState(row).doneCheckedAt) {
      return;
    }
    const frozen = pauseTimer(timerOf(row), now.getTime());
    const marks = parseTimerMarks(row.timerEvents);
    if (row.timerRunningSince) {
      marks.push({ action: 'pause', at: now.toISOString(), elapsedSeconds: frozen.accumulatedSeconds });
    }
    await tx.branchWork.update({
      where: { id },
      data: {
        status: 'done_checked',
        doneCheckedAt: now,
        timerAccumulatedSeconds: frozen.accumulatedSeconds,
        timerRunningSince: null,
        timerEvents: marks,
      },
    });
  });
  return toDto(await requireRow(id));
}

export async function setWorkTimer(id: string, userId: string, action: 'play' | 'pause') {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const row = await tx.branchWork.findUnique({ where: { id } });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    if (row.takenById !== userId) {
      throw new WorkFlowError('NOT_TAKER_TIMER', 'تەنها وەرگری ئەرک دەتوانێت کاتەکە بوەستێنێت یان دەست پێبکاتەوە.');
    }
    if (row.status !== 'before') {
      throw new WorkFlowError('TIMER_CLOSED', 'کاتەکە تەنها لەکاتی کارکردندا دەجوڵێت.');
    }
    const next = action === 'pause' ? pauseTimer(timerOf(row), now.getTime()) : playTimer(timerOf(row), now.toISOString());
    const changed =
      next.accumulatedSeconds !== (row.timerAccumulatedSeconds ?? 0) ||
      Boolean(next.runningSince) !== Boolean(row.timerRunningSince);
    const marks = parseTimerMarks(row.timerEvents);
    if (changed) {
      marks.push({ action, at: now.toISOString(), elapsedSeconds: next.accumulatedSeconds });
    }
    await tx.branchWork.update({
      where: { id },
      data: {
        timerAccumulatedSeconds: next.accumulatedSeconds,
        timerRunningSince: next.runningSince ? new Date(next.runningSince) : null,
        timerEvents: marks,
      },
    });
  });
  return toDto(await requireRow(id));
}

function readStoredFile(stored: string | null | undefined) {
  if (!stored) return null;
  const absolute = path.resolve(process.cwd(), stored);
  const relative = path.relative(photosRoot, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  if (!fs.existsSync(absolute)) return null;
  return absolute;
}

export async function getWorkPhotoPath(id: string, photoId: string) {
  if (photoId === 'legacy-before' || photoId === 'legacy-after') {
    const row = await prisma.branchWork.findUnique({
      where: { id },
      select: { beforePhotoPath: true, afterPhotoPath: true },
    });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    const absolute = readStoredFile(photoId === 'legacy-before' ? row.beforePhotoPath : row.afterPhotoPath);
    if (!absolute) throw new WorkFlowError('PHOTO_MISSING', 'وێنەکە نەدۆزرایەوە.');
    return absolute;
  }
  const photo = await prisma.branchWorkPhoto.findFirst({ where: { id: photoId, workId: id } });
  if (!photo) throw new WorkFlowError('PHOTO_MISSING', 'وێنەکە نەدۆزرایەوە.');
  const absolute = readStoredFile(photo.path);
  if (!absolute) throw new WorkFlowError('PHOTO_MISSING', 'وێنەکە نەدۆزرایەوە.');
  return absolute;
}
