/** Same state machine as telegram-bot/src/erakekan.ts.
 * listed (info only) → open (sent to the point) → taken → before → done_checked → completed
 */

export type WorkStatus =
  | 'listed'
  | 'open'
  | 'taken'
  | 'before'
  | 'done_checked'
  | 'completed';

export const WORK_STATUSES: WorkStatus[] = [
  'listed',
  'open',
  'taken',
  'before',
  'done_checked',
  'completed',
];

export type WorkPhotoStamp = {
  uploadedAt: string;
};

export const WORK_PHOTO_MIN = 3;
export const WORK_PHOTO_MAX = 10;
export const ROLL_CUT_PHOTO_MIN = 1;

export type WorkState = {
  id: string;
  title: string;
  note: string;
  status: WorkStatus;
  createdAt: string;
  assignedAt: string | null;
  takenById: string | null;
  takenAt: string | null;
  beforeCount: number;
  beforePhoto: WorkPhotoStamp | null;
  doneCheckedAt: string | null;
  afterCount: number;
  afterPhoto: WorkPhotoStamp | null;
  completedAt: string | null;
  zeroCount: number;
  sentBackForChange: boolean;
};

export class WorkFlowError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'WorkFlowError';
    this.code = code;
  }
}

const STATUS_LABEL: Record<WorkStatus, string> = {
  listed: 'لە زانیاری (نەنێردراو)',
  open: 'کراوە — چاوەڕوانی وەرگرتن',
  taken: 'وەرگیرا — وێنەی پێش',
  before: 'قبوڵکرا — لە کارکردندایە',
  done_checked: 'تەواو — وێنەی دوای بۆ داخستن',
  completed: 'تەواوکرا',
};

export function statusLabel(status: WorkStatus): string {
  return STATUS_LABEL[status];
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function isActiveStatus(status: WorkStatus): boolean {
  return status === 'taken' || status === 'before' || status === 'done_checked';
}

export function blankWork(input: {
  id: string;
  title: string;
  note?: string;
  now: string;
}): WorkState {
  const title = normalizeName(input.title);
  if (!title) {
    throw new WorkFlowError('TITLE_REQUIRED', 'ناوی ئەرک پێویستە');
  }
  return {
    id: input.id,
    title,
    note: (input.note || '').trim(),
    status: 'listed',
    createdAt: input.now,
    assignedAt: null,
    takenById: null,
    takenAt: null,
    beforeCount: 0,
    beforePhoto: null,
    doneCheckedAt: null,
    afterCount: 0,
    afterPhoto: null,
    completedAt: null,
    zeroCount: 0,
    sentBackForChange: false,
  };
}

export function assertUniqueTitle(existingTitles: string[], title: string): string {
  const cleaned = normalizeName(title);
  if (!cleaned) {
    throw new WorkFlowError('TITLE_REQUIRED', 'ناوی ئەرک پێویستە');
  }
  if (existingTitles.some((current) => current.toLowerCase() === cleaned.toLowerCase())) {
    throw new WorkFlowError('DUPLICATE', `ئەرکی "${cleaned}" لەم لقەدا پێشتر هەیە`);
  }
  return cleaned;
}

let copySeq = 0;

function openCopy(work: WorkState, id: string, now: string): WorkState {
  return {
    ...work,
    id,
    status: 'open',
    createdAt: now,
    assignedAt: now,
    takenById: null,
    takenAt: null,
    beforeCount: 0,
    beforePhoto: null,
    doneCheckedAt: null,
    afterCount: 0,
    afterPhoto: null,
    completedAt: null,
    zeroCount: 0,
    sentBackForChange: false,
  };
}

/** One sendable task per title. A listed row is the template; otherwise the earliest row is. */
export function catalogTemplates(works: WorkState[]): WorkState[] {
  const sorted = [...works].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  );
  const chosen = new Map<string, WorkState>();
  const order: string[] = [];
  for (const work of sorted) {
    const current = chosen.get(work.title);
    if (!current) {
      chosen.set(work.title, work);
      order.push(work.title);
      continue;
    }
    if (work.status === 'listed' && current.status !== 'listed') {
      chosen.set(work.title, work);
    }
  }
  return order.map((title) => chosen.get(title)!);
}

export type CatalogSend = {
  sourceId: string;
  openId: string;
  listedId: string | null;
};

/** Plan open copies for the chosen tasks. A task that lost its listed row gets that row back. */
export function planCatalogSend(
  works: WorkState[],
  workIds: string[],
  newId: () => string = () => {
    copySeq += 1;
    return `open-${copySeq}`;
  }
): CatalogSend[] {
  const uniqueIds = [...new Set(workIds.map(String).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw new WorkFlowError('NONE_SELECTED', 'هیچ ئەرکێک هەڵنەبژێردراوە.');
  }
  const plans: CatalogSend[] = [];
  for (const workId of uniqueIds) {
    const work = works.find((item) => item.id === workId);
    if (!work) {
      throw new WorkFlowError('WORK_NOT_FOUND', `ئەرکی "${workId}" لەم لقەدا نەدۆزرایەوە`);
    }
    const listed = works.find((item) => item.title === work.title && item.status === 'listed');
    const source = listed ?? work;
    plans.push({
      sourceId: source.id,
      openId: newId(),
      listedId: listed ? null : newId(),
    });
  }
  return plans;
}

/** Send listed tasks to the point as new open copies. The listed task stays. */
export function assignListedWorks(
  works: WorkState[],
  workIds: string[],
  now: string,
  newId: () => string = () => {
    copySeq += 1;
    return `open-${copySeq}`;
  }
): { works: WorkState[]; assigned: WorkState[] } {
  const uniqueIds = [...new Set(workIds.map(String).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw new WorkFlowError('NONE_SELECTED', 'هیچ ئەرکێک هەڵنەبژێردراوە.');
  }

  const next = works.map((work) => ({ ...work }));
  const assigned: WorkState[] = [];

  for (const workId of uniqueIds) {
    const index = next.findIndex((work) => work.id === workId);
    if (index < 0) {
      throw new WorkFlowError('WORK_NOT_FOUND', `ئەرکی "${workId}" لەم لقەدا نەدۆزرایەوە`);
    }
    const work = next[index]!;
    if (work.status !== 'listed') {
      throw new WorkFlowError(
        'NOT_LISTED',
        `ئەرکی "${work.title}" ئامادەی ناردن نییە (${statusLabel(work.status)}).`
      );
    }
    const copy = openCopy(work, newId(), now);
    next.push(copy);
    assigned.push(copy);
  }

  return { works: next, assigned };
}

export function listedIds(works: WorkState[]): string[] {
  return works.filter((work) => work.status === 'listed').map((work) => work.id);
}

const UNFINISHED: WorkStatus[] = ['taken', 'before', 'done_checked'];

/** An employee finishes the task they already hold before taking another. */
export function assertNoUnfinishedTask(works: WorkState[], takerId: string) {
  const held = works.find(
    (work) => work.takenById === takerId && UNFINISHED.includes(work.status)
  );
  if (!held) return;
  throw new WorkFlowError(
    'BUSY_WITH_TASK',
    `سەرەتا «${held.title}» تەواو بکە، پاشان ئەرکێکی تر وەربگرە.`
  );
}

export function takeWork(work: WorkState, takerId: string, now: string): WorkState {
  if (work.status !== 'open') {
    if (work.takenById === takerId) {
      throw new WorkFlowError('ALREADY_MINE', 'ئەم ئەرکەت پێشتر گرتووە.');
    }
    throw new WorkFlowError('NOT_OPEN', `ئەم ئەرکە ئامادە نییە (${statusLabel(work.status)}).`);
  }
  return {
    ...work,
    status: 'taken',
    takenById: takerId,
    takenAt: now,
    beforeCount: 0,
    beforePhoto: null,
    doneCheckedAt: null,
    afterCount: 0,
    afterPhoto: null,
    completedAt: null,
    sentBackForChange: false,
  };
}

export function addBeforePhoto(work: WorkState, userId: string): WorkState {
  if (work.takenById !== userId) {
    throw new WorkFlowError('NOT_TAKER_BEFORE', 'تەنها کەسی وەرگر دەتوانێت وێنەی پێش بنێرێت.');
  }
  if (work.status !== 'taken') {
    throw new WorkFlowError('NOT_BEFORE_TIME', 'ئێستا کاتی وێنەی پێش نییە — سەرەتا ئەرک وەربگرە.');
  }
  if (work.beforeCount >= WORK_PHOTO_MAX) {
    throw new WorkFlowError('TOO_MANY_BEFORE', 'زیاتر لە ١٠ وێنەی پێش نادرێت.');
  }
  return { ...work, beforeCount: work.beforeCount + 1 };
}

export function acceptBeforePhotos(
  work: WorkState,
  userId: string,
  now: string,
  minimum = WORK_PHOTO_MIN
): WorkState {
  const required = Math.max(1, minimum);
  if (work.takenById !== userId) {
    throw new WorkFlowError('NOT_TAKER_BEFORE', 'تەنها کەسی وەرگر دەتوانێت وێنەی پێش بنێرێت.');
  }
  if (work.status === 'before' && work.beforeCount >= required) {
    return work;
  }
  if (work.status !== 'taken') {
    throw new WorkFlowError('NOT_BEFORE_TIME', 'ئێستا کاتی وێنەی پێش نییە — سەرەتا ئەرک وەربگرە.');
  }
  if (work.beforeCount < required) {
    throw new WorkFlowError(
      required === 1 ? 'NEED_ONE_BEFORE' : 'NEED_MORE_BEFORE',
      required === 1
        ? 'لانیکەم ١ وێنەی پێش پێویستە بۆ قبوڵکردن.'
        : 'لانیکەم ٣ وێنەی پێش پێویستە بۆ قبوڵکردن.'
    );
  }
  return {
    ...work,
    status: 'before',
    beforePhoto: { uploadedAt: now },
  };
}

export function checkWorkDone(work: WorkState, userId: string, now: string): WorkState {
  if (work.takenById !== userId) {
    throw new WorkFlowError('NOT_TAKER_DONE', 'تەنها کەسی وەرگر دەتوانێت تەواوی بکات.');
  }
  if (work.status === 'done_checked' && work.beforePhoto) {
    return work;
  }
  if (work.status !== 'before' || !work.beforePhoto) {
    throw new WorkFlowError(
      'NEED_BEFORE',
      'سەرەتا ٣ وێنەی پێش قبوڵ بکە، پاشان «تەواوبوونی ئەرک» دابگرە.'
    );
  }
  return {
    ...work,
    status: 'done_checked',
    doneCheckedAt: now,
  };
}

export function addAfterPhoto(work: WorkState, userId: string): WorkState {
  if (work.takenById !== userId) {
    throw new WorkFlowError('NOT_TAKER_AFTER', 'تەنها کەسی وەرگر دەتوانێت وێنەی دوای بنێرێت.');
  }
  if (work.status !== 'done_checked') {
    throw new WorkFlowError(
      'NEED_DONE',
      'سەرەتا «تەواوبوونی ئەرک» دابگرە، پاشان وێنەی دوای بنێرە.'
    );
  }
  if (work.afterCount >= WORK_PHOTO_MAX) {
    throw new WorkFlowError('TOO_MANY_AFTER', 'زیاتر لە ١٠ وێنەی دوای نادرێت.');
  }
  return { ...work, afterCount: work.afterCount + 1 };
}

export function acceptAfterPhotos(
  work: WorkState,
  userId: string,
  now: string,
  minimum = WORK_PHOTO_MIN
): WorkState {
  const required = Math.max(1, minimum);
  if (work.takenById !== userId) {
    throw new WorkFlowError('NOT_TAKER_AFTER', 'تەنها کەسی وەرگر دەتوانێت وێنەی دوای بنێرێت.');
  }
  if (work.status === 'completed' && work.afterCount >= required) {
    return work;
  }
  if (work.status !== 'done_checked') {
    throw new WorkFlowError(
      'NEED_DONE',
      'سەرەتا «تەواوبوونی ئەرک» دابگرە، پاشان وێنەی دوای بنێرە.'
    );
  }
  if (work.afterCount < required) {
    throw new WorkFlowError(
      required === 1 ? 'NEED_ONE_AFTER' : 'NEED_MORE_AFTER',
      required === 1
        ? 'لانیکەم ١ وێنەی دوای پێویستە بۆ داخستن.'
        : 'لانیکەم ٣ وێنەی دوای پێویستە بۆ داخستن.'
    );
  }
  return {
    ...work,
    status: 'completed',
    afterPhoto: { uploadedAt: now },
    completedAt: work.completedAt ?? now,
    sentBackForChange: false,
  };
}

export function sendBackForAfterPhotos(work: WorkState): WorkState {
  if (work.status !== 'completed') {
    throw new WorkFlowError('NOT_COMPLETED', 'تەنها ئەرکی تەواوکراو دەگەڕێتەوە بۆ گۆڕین.');
  }
  return {
    ...work,
    status: 'done_checked',
    afterCount: 0,
    afterPhoto: null,
    completedAt: null,
    sentBackForChange: true,
  };
}

export function revokeWork(work: WorkState): WorkState {
  if (work.status !== 'completed') {
    throw new WorkFlowError('NOT_COMPLETED', 'تەنها ئەرکی تەواوکراو ڕەتدەکرێتەوە.');
  }
  return {
    ...work,
    status: 'open',
    takenById: null,
    takenAt: null,
    beforeCount: 0,
    beforePhoto: null,
    doneCheckedAt: null,
    afterCount: 0,
    afterPhoto: null,
    completedAt: null,
    sentBackForChange: false,
    zeroCount: work.zeroCount + 1,
  };
}
