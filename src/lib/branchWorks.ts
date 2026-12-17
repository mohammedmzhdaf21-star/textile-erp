import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import prisma from './prisma';
import { branchCodeToId, branchIdToCode } from './branchCodes';
import {
  assertUniqueTitle,
  assignListedWorks,
  blankWork,
  checkWorkDone,
  listedIds,
  setAfterPhoto,
  statusLabel,
  setBeforePhoto,
  takeWork,
  type WorkState,
  type WorkStatus,
  WorkFlowError,
} from './branchWorkFlow';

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
  takenBy: { id: string; name: string } | null;
  hasBeforePhoto: boolean;
  hasAfterPhoto: boolean;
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
  branch: { id: string; code: string; name: string };
  takenBy: { id: string; name: string } | null;
};

const workInclude = {
  branch: { select: { id: true, code: true, name: true } },
  takenBy: { select: { id: true, name: true } },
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
}): WorkState {
  const status = row.status as WorkStatus;
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    status,
    createdAt: row.createdAt.toISOString(),
    assignedAt: row.assignedAt?.toISOString() ?? null,
    takenById: row.takenById,
    takenAt: row.takenAt?.toISOString() ?? null,
    beforePhoto: row.beforePhotoAt ? { uploadedAt: row.beforePhotoAt.toISOString() } : null,
    doneCheckedAt: row.doneCheckedAt?.toISOString() ?? null,
    afterPhoto: row.afterPhotoAt ? { uploadedAt: row.afterPhotoAt.toISOString() } : null,
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

function toDto(row: WorkRow): BranchWorkDto {
  return {
    id: row.id,
    branch: branchIdToCode(row.branchId) || row.branch.code,
    branchName: row.branch.name,
    title: row.title,
    note: row.note,
    requirement: row.requirement === 'optional' ? 'optional' : 'required',
    status: row.status as WorkStatus,
    createdAt: row.createdAt.toISOString(),
    assignedAt: row.assignedAt?.toISOString() ?? null,
    takenAt: row.takenAt?.toISOString() ?? null,
    beforePhotoAt: row.beforePhotoAt?.toISOString() ?? null,
    doneCheckedAt: row.doneCheckedAt?.toISOString() ?? null,
    afterPhotoAt: row.afterPhotoAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    takenBy: row.takenBy ? { id: row.takenBy.id, name: row.takenBy.name } : null,
    hasBeforePhoto: Boolean(row.beforePhotoPath),
    hasAfterPhoto: Boolean(row.afterPhotoPath),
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
  scope: 'listed' | 'open' | 'mine' | 'all';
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
    },
    include: workInclude,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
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
  createdAt?: Date;
}) {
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
      createdAt: input.createdAt ?? now,
    },
    include: workInclude,
  });
  return toDto(row);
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
    const ids = input.all ? listedIds(states) : input.workIds || [];
    if (input.all && ids.length === 0) {
      throw new WorkFlowError('NONE_LISTED', `لقی "${branch.name}" ئەرکی نەنێردراوی نییە.`);
    }
    const result = assignListedWorks(states, ids, now.toISOString());
    for (const work of result.assigned) {
      await tx.branchWork.update({
        where: { id: work.id },
        data: { status: 'open', assignedAt: now },
      });
    }
    return result.assigned.map((work) => work.id);
  });
  const rows = await prisma.branchWork.findMany({
    where: { id: { in: assignedIds } },
    include: workInclude,
  });
  return rows.map(toDto);
}

export async function removeBranchWork(id: string) {
  const row = await requireRow(id);
  await prisma.branchWork.delete({ where: { id } });
  for (const stored of [row.beforePhotoPath, row.afterPhotoPath]) {
    if (!stored) continue;
    const absolute = path.resolve(process.cwd(), stored);
    const relativeToRoot = path.relative(photosRoot, absolute);
    if (!relativeToRoot.startsWith('..') && !path.isAbsolute(relativeToRoot) && fs.existsSync(absolute)) {
      fs.unlinkSync(absolute);
    }
  }
  return toDto(row);
}

export async function takeBranchWork(id: string, userId: string) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const row = await tx.branchWork.findUnique({ where: { id } });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    const next = takeWork(toState(row), userId, now.toISOString());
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

function photoRelative(id: string, kind: 'before' | 'after') {
  return path.join('uploads', 'branch-works', `${id}-${kind}.jpg`);
}

async function savePhoto(
  id: string,
  userId: string,
  kind: 'before' | 'after',
  buffer: Buffer
) {
  const uploadedAt = new Date();
  const relative = photoRelative(id, kind);
  await prisma.$transaction(async (tx) => {
    const row = await tx.branchWork.findUnique({ where: { id } });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    const state = toState(row);
    const next =
      kind === 'before'
        ? setBeforePhoto(state, userId, uploadedAt.toISOString())
        : setAfterPhoto(state, userId, uploadedAt.toISOString());
    ensurePhotosDir();
    fs.writeFileSync(path.join(process.cwd(), relative), buffer);
    await tx.branchWork.update({
      where: { id },
      data:
        kind === 'before'
          ? {
              status: next.status,
              beforePhotoPath: relative,
              beforePhotoAt: uploadedAt,
            }
          : {
              status: next.status,
              afterPhotoPath: relative,
              afterPhotoAt: uploadedAt,
              completedAt: next.completedAt ? new Date(next.completedAt) : null,
            },
    });
  });
  return toDto(await requireRow(id));
}

export function saveBeforePhoto(id: string, userId: string, imageBase64: string) {
  return savePhoto(id, userId, 'before', decodeCameraJpeg(imageBase64));
}

export function saveAfterPhoto(id: string, userId: string, imageBase64: string) {
  return savePhoto(id, userId, 'after', decodeCameraJpeg(imageBase64));
}

export async function finishBranchWork(id: string, userId: string) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const row = await tx.branchWork.findUnique({ where: { id } });
    if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
    const next = checkWorkDone(toState(row), userId, now.toISOString());
    if (next.status === row.status && next.doneCheckedAt === toState(row).doneCheckedAt) {
      return;
    }
    await tx.branchWork.update({
      where: { id },
      data: { status: 'done_checked', doneCheckedAt: now },
    });
  });
  return toDto(await requireRow(id));
}

export function readWorkPhoto(row: { beforePhotoPath: string | null; afterPhotoPath: string | null }, kind: 'before' | 'after') {
  const stored = kind === 'before' ? row.beforePhotoPath : row.afterPhotoPath;
  if (!stored) return null;
  const absolute = path.resolve(process.cwd(), stored);
  const relative = path.relative(photosRoot, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  if (!fs.existsSync(absolute)) return null;
  return absolute;
}

export async function getWorkPhotoPath(id: string, kind: 'before' | 'after') {
  const row = await prisma.branchWork.findUnique({
    where: { id },
    select: { beforePhotoPath: true, afterPhotoPath: true },
  });
  if (!row) throw new WorkFlowError('WORK_NOT_FOUND', 'ئەم ئەرکە نەماوە.');
  const absolute = readWorkPhoto(row, kind);
  if (!absolute) throw new WorkFlowError('PHOTO_MISSING', 'وێنەکە نەدۆزرایەوە.');
  return absolute;
}
