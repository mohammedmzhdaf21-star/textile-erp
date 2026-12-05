import type { Branch, WorkItem } from './erakekan.js';
import { statusLabel } from './erakekan.js';

export const BTN = {
  erakekan: 'ئەرکەکان',
  branches: 'لقەکان',
  myTasks: 'ئەرکەکانی من',
  addBranch: 'زیادکردنی لق',
  listBranches: 'لیستی لقەکان',
  removeBranch: 'سڕینەوەی لق',
  addWork: 'زیادکردنی ئەرک',
  list: 'لیستی ئەرکەکان',
  removeWork: 'سڕینەوەی ئەرک',
  help: 'یارمەتی',
  back: 'گەڕانەوە',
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
    keyboard: [[BTN.addWork, BTN.list], [BTN.removeWork], [BTN.back]],
    resize_keyboard: true,
  };
}

export function pointHomeKeyboard() {
  return {
    keyboard: [
      [BTN.erakekan, BTN.myTasks],
      [BTN.branches, BTN.help],
    ],
    resize_keyboard: true,
  };
}

/** Point-bot callback data prefixes (keep short for Telegram's 64-byte limit). */
export const POINT_CB = {
  branches: 'p:b',
  branch: (branchId: string) => `p:br:${branchId}`,
  work: (branchId: string, workId: string) => `p:w:${branchId}:${workId}`,
  take: (branchId: string, workId: string) => `p:t:${branchId}:${workId}`,
  done: (branchId: string, workId: string) => `p:d:${branchId}:${workId}`,
  mine: 'p:m',
  home: 'p:h',
} as const;

export function parsePointCallback(data: string):
  | { kind: 'home' }
  | { kind: 'branches' }
  | { kind: 'mine' }
  | { kind: 'branch'; branchId: string }
  | { kind: 'work'; branchId: string; workId: string }
  | { kind: 'take'; branchId: string; workId: string }
  | { kind: 'done'; branchId: string; workId: string }
  | null {
  if (data === POINT_CB.home) return { kind: 'home' };
  if (data === POINT_CB.branches) return { kind: 'branches' };
  if (data === POINT_CB.mine) return { kind: 'mine' };
  if (data.startsWith('p:br:')) {
    const branchId = data.slice('p:br:'.length);
    return branchId ? { kind: 'branch', branchId } : null;
  }
  const pair = (prefix: string, kind: 'work' | 'take' | 'done') => {
    if (!data.startsWith(prefix)) return null;
    const rest = data.slice(prefix.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return null;
    const branchId = rest.slice(0, sep);
    const workId = rest.slice(sep + 1);
    return branchId && workId ? { kind, branchId, workId } : null;
  };
  return pair('p:w:', 'work') || pair('p:t:', 'take') || pair('p:d:', 'done');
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

/** Open works for one branch (takeable). */
export function pointWorksInlineKeyboard(branch: Branch, works: WorkItem[]) {
  const rows = works.map((work) => [
    {
      text: truncateButtonText(work.title),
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
  const keyboard = rows.map(({ branch, work }) => [
    {
      text: truncateButtonText(`${work.title} [${statusLabel(work.status)}]`),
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

/** After before-photo: check done (before after-photo). */
export function pointCheckDoneKeyboard(branchId: string, workId: string) {
  return {
    inline_keyboard: [
      [{ text: '✔️ پشکنینی تەواو', callback_data: POINT_CB.done(branchId, workId) }],
      [
        { text: 'ئەرکەکانی من', callback_data: POINT_CB.mine },
        { text: BTN.back, callback_data: POINT_CB.home },
      ],
    ],
  };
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
