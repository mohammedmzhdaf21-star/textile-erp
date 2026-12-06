import type { Branch, WorkItem, WorkTaskType } from './erakekan.js';
import {
  TASK_PHOTO_MAX,
  TASK_PHOTO_MIN,
  TASK_TYPE_MANDATORY_LABEL,
  TASK_TYPE_OPTIONAL_LABEL,
  canConfirmAfterPhotos,
  canConfirmBeforePhotos,
  compareWorksByTaskType,
  photoProgressLabel,
  statusLabel,
  taskTypeListMark,
} from './erakekan.js';

export const BTN = {
  erakekan: 'ئەرکەکان',
  branches: 'لقەکان',
  myTasks: 'ئەرکەکانی من',
  attendance: '📷 ئامادەبوون (سێڵفی)',
  addBranch: 'زیادکردنی لق',
  listBranches: 'لیستی لقەکان',
  removeBranch: 'سڕینەوەی لق',
  addWork: 'زیادکردنی ئەرک',
  assign: 'ناردن بۆ پۆینت',
  list: 'لیستی ئەرکەکان',
  removeWork: 'سڕینەوەی ئەرک',
  changeTaskType: 'گۆڕینی جۆری ئەرک',
  taskTypeMandatory: TASK_TYPE_MANDATORY_LABEL,
  taskTypeOptional: TASK_TYPE_OPTIONAL_LABEL,
  help: 'یارمەتی',
  back: 'گەڕانەوە',
  /** Plain text — bot answers with a fresh Mini App URL at click time (never embeds a stale tunnel). */
  openCamera: '📷 کردنەوەی کامێرا',
  refreshCamera: '🔄 نوێکردنەوەی کامێرا',
} as const;

/** Telegram button label limit */
const BUTTON_TEXT_MAX = 64;

export function truncateButtonText(text: string, max = BUTTON_TEXT_MAX): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, Math.max(0, max - 1))}…`;
}

export function controlHomeKeyboard() {
  return {
    keyboard: [
      [BTN.branches, BTN.erakekan],
      [BTN.help],
    ],
    resize_keyboard: true,
  };
}

export function controlBranchesKeyboard() {
  return {
    keyboard: [[BTN.addBranch, BTN.listBranches], [BTN.removeBranch], [BTN.back]],
    resize_keyboard: true,
  };
}

export function controlErakekanKeyboard() {
  return {
    keyboard: [
      [BTN.addWork, BTN.assign],
      [BTN.list, BTN.changeTaskType],
      [BTN.removeWork],
      [BTN.back],
    ],
    resize_keyboard: true,
  };
}

export function controlTaskTypeKeyboard() {
  return {
    keyboard: [
      [BTN.taskTypeMandatory, BTN.taskTypeOptional],
      [BTN.back],
    ],
    resize_keyboard: true,
  };
}

/** Control-bot assign callbacks (multi-select listed works for a branch). */
export const CONTROL_CB = {
  assignBranches: 'c:ab',
  assignBranch: (branchId: string) => `c:abr:${branchId}`,
  toggle: (branchId: string, workId: string) => `c:at:${branchId}:${workId}`,
  assignSelected: (branchId: string) => `c:ac:${branchId}`,
  assignAll: (branchId: string) => `c:aa:${branchId}`,
  cancel: 'c:ax',
  setType: (branchId: string, workId: string, taskType: WorkTaskType) =>
    `c:st:${taskType === 'mandatory' ? 'm' : 'o'}:${branchId}:${workId}`,
  pickTypeWork: (branchId: string, workId: string) => `c:tw:${branchId}:${workId}`,
} as const;

export function parseControlCallback(data: string):
  | { kind: 'assign_branches' }
  | { kind: 'cancel' }
  | { kind: 'assign_branch'; branchId: string }
  | { kind: 'toggle'; branchId: string; workId: string }
  | { kind: 'assign_selected'; branchId: string }
  | { kind: 'assign_all'; branchId: string }
  | { kind: 'set_type'; branchId: string; workId: string; taskType: WorkTaskType }
  | { kind: 'pick_type_work'; branchId: string; workId: string }
  | null {
  if (data === CONTROL_CB.assignBranches) return { kind: 'assign_branches' };
  if (data === CONTROL_CB.cancel) return { kind: 'cancel' };
  if (data.startsWith('c:abr:')) {
    const branchId = data.slice('c:abr:'.length);
    return branchId ? { kind: 'assign_branch', branchId } : null;
  }
  if (data.startsWith('c:ac:')) {
    const branchId = data.slice('c:ac:'.length);
    return branchId ? { kind: 'assign_selected', branchId } : null;
  }
  if (data.startsWith('c:aa:')) {
    const branchId = data.slice('c:aa:'.length);
    return branchId ? { kind: 'assign_all', branchId } : null;
  }
  if (data.startsWith('c:at:')) {
    const rest = data.slice('c:at:'.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return null;
    const branchId = rest.slice(0, sep);
    const workId = rest.slice(sep + 1);
    return branchId && workId ? { kind: 'toggle', branchId, workId } : null;
  }
  if (data.startsWith('c:st:')) {
    // c:st:m|o:branchId:workId
    const rest = data.slice('c:st:'.length);
    const first = rest.indexOf(':');
    if (first <= 0) return null;
    const flag = rest.slice(0, first);
    const rem = rest.slice(first + 1);
    const sep = rem.indexOf(':');
    if (sep <= 0) return null;
    const branchId = rem.slice(0, sep);
    const workId = rem.slice(sep + 1);
    if (!branchId || !workId) return null;
    if (flag !== 'm' && flag !== 'o') return null;
    return {
      kind: 'set_type',
      branchId,
      workId,
      taskType: flag === 'm' ? 'mandatory' : 'optional',
    };
  }
  if (data.startsWith('c:tw:')) {
    const rest = data.slice('c:tw:'.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return null;
    const branchId = rest.slice(0, sep);
    const workId = rest.slice(sep + 1);
    return branchId && workId ? { kind: 'pick_type_work', branchId, workId } : null;
  }
  return null;
}

export function controlChangeTaskTypeInlineKeyboard(branch: Branch) {
  const ordered = branch.works.slice().sort(compareWorksByTaskType);
  const rows = ordered.map((work) => [
    {
      text: truncateButtonText(`${taskTypeListMark(work.taskType)} ${work.title}`),
      callback_data: CONTROL_CB.pickTypeWork(branch.id, work.id),
    },
  ]);
  rows.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: rows };
}

export function controlSetTaskTypeInlineKeyboard(branchId: string, workId: string) {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText(BTN.taskTypeMandatory),
          callback_data: CONTROL_CB.setType(branchId, workId, 'mandatory'),
        },
        {
          text: truncateButtonText(BTN.taskTypeOptional),
          callback_data: CONTROL_CB.setType(branchId, workId, 'optional'),
        },
      ],
      [{ text: BTN.back, callback_data: CONTROL_CB.cancel }],
    ],
  };
}

export function controlAssignBranchesInlineKeyboard(branches: Branch[]) {
  const rows = branches.map((branch) => {
    // All master-list works are always (re)sendable — count every status.
    const total = branch.works.length;
    return [
      {
        text: truncateButtonText(`${branch.name} (${total} ئەرک)`),
        callback_data: CONTROL_CB.assignBranch(branch.id),
      },
    ];
  });
  rows.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: rows };
}

/** One inline button per task for multi-select assign. */
export function controlAssignWorksInlineKeyboard(
  branch: Branch,
  listedWorks: WorkItem[],
  selectedIds: string[]
) {
  const selected = new Set(selectedIds);
  const ordered = listedWorks.slice().sort(compareWorksByTaskType);
  const rows = ordered.map((work, index) => {
    const mark = selected.has(work.id) ? '✅' : '⬜️';
    return [
      {
        text: truncateButtonText(
          `${mark} ${index + 1}. ${taskTypeListMark(work.taskType)} ${work.title}`
        ),
        callback_data: CONTROL_CB.toggle(branch.id, work.id),
      },
    ];
  });
  rows.push([
    {
      text: truncateButtonText(`📤 ناردنی هەڵبژێردراوەکان (${selectedIds.length})`),
      callback_data: CONTROL_CB.assignSelected(branch.id),
    },
  ]);
  rows.push([
    {
      text: truncateButtonText(`📤 ناردنی هەموو (${listedWorks.length})`),
      callback_data: CONTROL_CB.assignAll(branch.id),
    },
  ]);
  rows.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: rows };
}

export function pointHomeKeyboard() {
  return {
    keyboard: [
      [BTN.attendance],
      [BTN.erakekan, BTN.myTasks],
      [BTN.branches, BTN.help],
    ],
    resize_keyboard: true,
  };
}

/**
 * Reply keyboard for the camera step — NO embedded web_app URL.
 * Telegram freezes web_app URLs in keyboards; after a tunnel rotate those buttons die.
 * Users tap «کردنەوەی کامێرا» and the bot sends a fresh Mini App link at click time.
 */
export function pointCameraKeyboard(_kind: 'before' | 'after' | 'attendance' = 'before') {
  return {
    keyboard: [[BTN.openCamera], [BTN.refreshCamera], [BTN.myTasks, BTN.back]],
    resize_keyboard: true,
  };
}

/** Inline Mini App button with a freshly built HTTPS URL (valid for this message only). */
export function pointCameraWebAppInline(
  cameraUrl: string,
  kind: 'before' | 'after' | 'attendance' = 'before'
) {
  const label =
    kind === 'attendance'
      ? '📷 سێڵفی ئامادەبوون'
      : kind === 'after'
        ? `📷 وێنەی دوای (${TASK_PHOTO_MIN}–${TASK_PHOTO_MAX})`
        : `📷 وێنەی پێش (${TASK_PHOTO_MIN}–${TASK_PHOTO_MAX})`;
  return {
    inline_keyboard: [
      [
        {
          text: label,
          web_app: { url: cameraUrl },
        },
      ],
    ],
  };
}

export function pointAttendanceActionsKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '📷 سێڵفی ئامادەبوون', callback_data: POINT_CB.attendance }],
      [{ text: BTN.back, callback_data: POINT_CB.home }],
    ],
  };
}

export function pointBeforeCameraKeyboard(_cameraUrl?: string) {
  return pointCameraKeyboard('before');
}

export function pointAfterCameraKeyboard(_cameraUrl?: string) {
  return pointCameraKeyboard('after');
}

/** Point-bot callback data prefixes (keep short for Telegram's 64-byte limit). */
export const POINT_CB = {
  branches: 'p:b',
  branch: (branchId: string) => `p:br:${branchId}`,
  work: (branchId: string, workId: string) => `p:w:${branchId}:${workId}`,
  take: (branchId: string, workId: string) => `p:t:${branchId}:${workId}`,
  done: (branchId: string, workId: string) => `p:d:${branchId}:${workId}`,
  /** Confirm after-photo set (≥3) and complete the task. */
  completeAfter: (branchId: string, workId: string) => `p:ca:${branchId}:${workId}`,
  attendance: 'p:att',
  mine: 'p:m',
  home: 'p:h',
} as const;

export function parsePointCallback(data: string):
  | { kind: 'home' }
  | { kind: 'branches' }
  | { kind: 'mine' }
  | { kind: 'attendance' }
  | { kind: 'branch'; branchId: string }
  | { kind: 'work'; branchId: string; workId: string }
  | { kind: 'take'; branchId: string; workId: string }
  | { kind: 'done'; branchId: string; workId: string }
  | { kind: 'complete_after'; branchId: string; workId: string }
  | null {
  if (data === POINT_CB.home) return { kind: 'home' };
  if (data === POINT_CB.branches) return { kind: 'branches' };
  if (data === POINT_CB.mine) return { kind: 'mine' };
  if (data === POINT_CB.attendance) return { kind: 'attendance' };
  if (data.startsWith('p:br:')) {
    const branchId = data.slice('p:br:'.length);
    return branchId ? { kind: 'branch', branchId } : null;
  }
  const pair = (
    prefix: string,
    kind: 'work' | 'take' | 'done' | 'complete_after'
  ) => {
    if (!data.startsWith(prefix)) return null;
    const rest = data.slice(prefix.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return null;
    const branchId = rest.slice(0, sep);
    const workId = rest.slice(sep + 1);
    return branchId && workId ? { kind, branchId, workId } : null;
  };
  return (
    pair('p:w:', 'work') ||
    pair('p:t:', 'take') ||
    pair('p:d:', 'done') ||
    pair('p:ca:', 'complete_after')
  );
}

/** Inline branch picker — open-task counts. */
export function pointBranchesInlineKeyboard(branches: Branch[]) {
  const rows = branches.map((branch) => {
    const open = branch.works.filter((work) => work.status === 'open').length;
    return [
      {
        text: truncateButtonText(`${branch.name} (${open} کراوە)`),
        callback_data: POINT_CB.branch(branch.id),
      },
    ];
  });
  rows.push([{ text: BTN.back, callback_data: POINT_CB.home }]);
  return { inline_keyboard: rows };
}

/** Open works for one branch (takeable). Mandatory listed first. */
export function pointWorksInlineKeyboard(branch: Branch, works: WorkItem[]) {
  const ordered = works.slice().sort(compareWorksByTaskType);
  const rows = ordered.map((work) => [
    {
      text: truncateButtonText(`${taskTypeListMark(work.taskType)} ${work.title}`),
      callback_data: POINT_CB.work(branch.id, work.id),
    },
  ]);
  rows.push([
    { text: BTN.branches, callback_data: POINT_CB.branches },
    { text: BTN.back, callback_data: POINT_CB.home },
  ]);
  return { inline_keyboard: rows };
}

export function pointMyWorksInlineKeyboard(
  rows: Array<{ branch: Branch; work: WorkItem }>
) {
  const ordered = rows.slice().sort((a, b) => compareWorksByTaskType(a.work, b.work));
  const keyboard = ordered.map(({ branch, work }) => [
    {
      text: truncateButtonText(
        `${taskTypeListMark(work.taskType)} ${work.title} [${statusLabel(work.status)}]`
      ),
      callback_data: POINT_CB.work(branch.id, work.id),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: POINT_CB.home }]);
  return { inline_keyboard: keyboard };
}

export function pointOpenWorkActionsKeyboard(branchId: string, workId: string) {
  return {
    inline_keyboard: [
      [{ text: '✅ وەرگرتنی ئەرک', callback_data: POINT_CB.take(branchId, workId) }],
      [
        { text: 'ئەرکەکانی ئەم لقە', callback_data: POINT_CB.branch(branchId) },
        { text: BTN.back, callback_data: POINT_CB.home },
      ],
    ],
  };
}

/** Open work detail when the user already has an unfinished active task (no take button). */
export function pointOpenWorkBlockedKeyboard(branchId: string) {
  return {
    inline_keyboard: [
      [{ text: 'ئەرکەکانی من', callback_data: POINT_CB.mine }],
      [
        { text: 'ئەرکەکانی ئەم لقە', callback_data: POINT_CB.branch(branchId) },
        { text: BTN.back, callback_data: POINT_CB.home },
      ],
    ],
  };
}

export function pointAwaitBeforeKeyboard(branchId: string, workId: string) {
  return {
    inline_keyboard: [
      [
        { text: 'ئەرکەکانی من', callback_data: POINT_CB.mine },
        { text: BTN.back, callback_data: POINT_CB.home },
      ],
    ],
  };
}

/** After enough before photos: allow finish (still may add more via camera keyboard). */
export function pointCheckDoneKeyboard(branchId: string, workId: string) {
  return {
    inline_keyboard: [
      [{ text: '✔️ تەواوبوونی ئەرک', callback_data: POINT_CB.done(branchId, workId) }],
      [
        { text: 'ئەرکەکانی من', callback_data: POINT_CB.mine },
        { text: BTN.back, callback_data: POINT_CB.home },
      ],
    ],
  };
}

/** Inline actions while collecting before photos. */
export function pointBeforeProgressKeyboard(work: WorkItem, branchId: string) {
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  if (canConfirmBeforePhotos(work)) {
    rows.push([
      {
        text: `✔️ تەواوبوونی ئەرک (${photoProgressLabel(work.beforePhotos.length)})`,
        callback_data: POINT_CB.done(branchId, work.id),
      },
    ]);
  }
  rows.push([
    { text: 'ئەرکەکانی من', callback_data: POINT_CB.mine },
    { text: BTN.back, callback_data: POINT_CB.home },
  ]);
  return { inline_keyboard: rows };
}

export function pointAwaitAfterKeyboard(branchId: string, workId: string) {
  return {
    inline_keyboard: [
      [
        { text: 'ئەرکەکانی من', callback_data: POINT_CB.mine },
        { text: BTN.back, callback_data: POINT_CB.home },
      ],
    ],
  };
}

/** Inline actions while collecting after photos. */
export function pointAfterProgressKeyboard(work: WorkItem, branchId: string) {
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  if (canConfirmAfterPhotos(work)) {
    rows.push([
      {
        text: `🏁 تەواوکردن / داخستن (${photoProgressLabel(work.afterPhotos.length)})`,
        callback_data: POINT_CB.completeAfter(branchId, work.id),
      },
    ]);
  }
  rows.push([
    { text: 'ئەرکەکانی من', callback_data: POINT_CB.mine },
    { text: BTN.back, callback_data: POINT_CB.home },
  ]);
  return { inline_keyboard: rows };
}

export function pointCompletedKeyboard(branchId: string) {
  return {
    inline_keyboard: [
      [
        { text: 'ئەرکەکانی ئەم لقە', callback_data: POINT_CB.branch(branchId) },
        { text: BTN.back, callback_data: POINT_CB.home },
      ],
    ],
  };
}
