import type { Branch, WorkItem } from './erakekan.js';

export const BTN = {
  erakekan: 'ئەرکەکان',
  branches: 'لقەکان',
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
      [BTN.branches, BTN.erakekan],
      [BTN.help],
    ],
    resize_keyboard: true,
  };
}

/** Point-bot callback data prefixes (keep short for Telegram's 64-byte limit). */
export const POINT_CB = {
  branches: 'p:b',
  branch: (branchId: string) => `p:br:${branchId}`,
  work: (branchId: string, workId: string) => `p:w:${branchId}:${workId}`,
  home: 'p:h',
} as const;

export function parsePointCallback(data: string):
  | { kind: 'home' }
  | { kind: 'branches' }
  | { kind: 'branch'; branchId: string }
  | { kind: 'work'; branchId: string; workId: string }
  | null {
  if (data === POINT_CB.home) return { kind: 'home' };
  if (data === POINT_CB.branches) return { kind: 'branches' };
  if (data.startsWith('p:br:')) {
    const branchId = data.slice('p:br:'.length);
    return branchId ? { kind: 'branch', branchId } : null;
  }
  if (data.startsWith('p:w:')) {
    const rest = data.slice('p:w:'.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return null;
    const branchId = rest.slice(0, sep);
    const workId = rest.slice(sep + 1);
    return branchId && workId ? { kind: 'work', branchId, workId } : null;
  }
  return null;
}

/** Inline branch picker — not a plain text list. */
export function pointBranchesInlineKeyboard(branches: Branch[]) {
  const rows = branches.map((branch) => [
    {
      text: truncateButtonText(`${branch.name} (${branch.works.length})`),
      callback_data: POINT_CB.branch(branch.id),
    },
  ]);
  rows.push([{ text: BTN.back, callback_data: POINT_CB.home }]);
  return { inline_keyboard: rows };
}

/** Inline works for one branch — tappable buttons, not a numbered dump. */
export function pointWorksInlineKeyboard(branch: Branch, works: WorkItem[] = branch.works) {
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

export function pointWorkDetailInlineKeyboard(branchId: string) {
  return {
    inline_keyboard: [
      [
        { text: 'ئەرکەکانی ئەم لقە', callback_data: POINT_CB.branch(branchId) },
        { text: BTN.back, callback_data: POINT_CB.home },
      ],
    ],
  };
}
