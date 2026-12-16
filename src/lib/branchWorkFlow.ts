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

export type WorkState = {
  id: string;
  title: string;
  note: string;
  status: WorkStatus;
  createdAt: string;
  assignedAt: string | null;
  takenById: string | null;
  takenAt: string | null;
  beforePhoto: WorkPhotoStamp | null;
  doneCheckedAt: string | null;
  afterPhoto: WorkPhotoStamp | null;
  completedAt: string | null;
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
    beforePhoto: null,
    doneCheckedAt: null,
    afterPhoto: null,
    completedAt: null,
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

/** Assign listed works so they show on the point as open. All-or-nothing. */
export function assignListedWorks(
  works: WorkState[],
  workIds: string[],
  now: string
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
    const updated: WorkState = { ...work, status: 'open', assignedAt: now };
    next[index] = updated;
    assigned.push(updated);
  }

  return { works: next, assigned };
}

export function listedIds(works: WorkState[]): string[] {
  return works.filter((work) => work.status === 'listed').map((work) => work.id);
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
    beforePhoto: null,
    doneCheckedAt: null,
    afterPhoto: null,
    completedAt: null,
  };
}

export function setBeforePhoto(work: WorkState, userId: string, uploadedAt: string): WorkState {
  if (work.takenById !== userId) {
    throw new WorkFlowError('NOT_TAKER_BEFORE', 'تەنها کەسی وەرگر دەتوانێت وێنەی پێش بنێرێت.');
  }
  if (work.status === 'before' && work.beforePhoto) {
    return { ...work, beforePhoto: { uploadedAt } };
  }
  if (work.status !== 'taken') {
    throw new WorkFlowError('NOT_BEFORE_TIME', 'ئێستا کاتی وێنەی پێش نییە — سەرەتا ئەرک وەربگرە.');
  }
  return {
    ...work,
    status: 'before',
    beforePhoto: { uploadedAt },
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
      'سەرەتا وێنەی پێش بنێرە، پاشان «تەواوبوونی ئەرک» دابگرە.'
    );
  }
  return {
    ...work,
    status: 'done_checked',
    doneCheckedAt: now,
  };
}

export function setAfterPhoto(work: WorkState, userId: string, uploadedAt: string): WorkState {
  if (work.takenById !== userId) {
    throw new WorkFlowError('NOT_TAKER_AFTER', 'تەنها کەسی وەرگر دەتوانێت وێنەی دوای بنێرێت.');
  }
  if (work.status === 'completed' && work.afterPhoto) {
    return { ...work, afterPhoto: { uploadedAt } };
  }
  if (work.status !== 'done_checked') {
    throw new WorkFlowError(
      'NEED_DONE',
      'سەرەتا «تەواوبوونی ئەرک» دابگرە، پاشان وێنەی دوای بنێرە.'
    );
  }
  return {
    ...work,
    status: 'completed',
    afterPhoto: { uploadedAt },
    completedAt: uploadedAt,
  };
}
