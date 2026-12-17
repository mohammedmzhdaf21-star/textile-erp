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
import { canUseTasks, isTasksEnabled } from './features.js';
import { formatTaskDurationButton } from './taskDuration.js';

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
  revoke: 'هەڵوەشاندنەوەی ناردن',
  renewAttendance: 'نوێکردنەوەی ئامادەبوون',
  sendAttendanceReminder: 'ناردنی بیرخستنەوە',
  pointMembers: 'ئەندامانی پۆینت',
  points: 'حسابی خاڵەکان',
  pointsSet: 'دانانی خاڵی ئەرک',
  pointsEmployees: 'خاڵی کارمەندان',
  pointsClear: 'سڕینەوەی خاڵ (٠)',
  myPoints: 'خاڵەکانم',
  list: 'لیستی ئەرکەکان',
  removeWork: 'سڕینەوەی ئەرک',
  changeTaskType: 'گۆڕینی جۆری ئەرک',
  taskDuration: 'ماوەی ئەرک',
  confirmRevoke: 'بەڵێ — هەڵیبوەشێنە',
  cancelRevoke: 'نەخێر',
  taskTypeMandatory: TASK_TYPE_MANDATORY_LABEL,
  taskTypeOptional: TASK_TYPE_OPTIONAL_LABEL,
  help: 'یارمەتی',
  back: 'گەڕانەوە',
  /** Info-bot: employee Point tasks feature flag (ON/OFF). */
  features: 'تایبەتمەندییەکان',
  /** Info-bot: per-employee 16:00 afternoon attendance days. */
  afternoonShift: 'دەوامی ٤:٠٠',
  /** Info-bot: weekly lateness chart. */
  latenessChart: 'خشتەی دواکەوتن',
  /** Info-bot: saved daily absentee reports (from 23:30 close). */
  absenteesHistory: 'مێژووی غایبان',
  /** Info-bot: owner corrects an employee check-in time. */
  adjustAttendance: 'ڕێکخستنی کاتی ئامادەبوون',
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
      [BTN.points, BTN.pointMembers],
      [BTN.afternoonShift, BTN.latenessChart],
      [BTN.absenteesHistory, BTN.adjustAttendance],
      [BTN.features, BTN.help],
    ],
    resize_keyboard: true,
  };
}

export function controlPointsKeyboard() {
  return {
    keyboard: [[BTN.pointsSet], [BTN.pointsEmployees], [BTN.back]],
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
      [BTN.revoke, BTN.changeTaskType],
      [BTN.taskDuration, BTN.list],
      [BTN.removeWork],
      [BTN.renewAttendance, BTN.sendAttendanceReminder],
      [BTN.back],
    ],
    resize_keyboard: true,
  };
}

export function controlPointMembersKeyboard() {
  return {
    keyboard: [
      [BTN.pointMembers],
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

/** Control-bot assign / revoke callbacks (multi-select listed works for a branch). */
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
  durationBranch: (branchId: string) => `c:db:${branchId}`,
  pickDurationWork: (branchId: string, workId: string) => `c:dw:${branchId}:${workId}`,
  editDuration: (branchId: string, workId: string) => `c:de:${branchId}:${workId}`,
  revokeBranches: 'c:rb',
  revokeBranch: (branchId: string) => `c:rbr:${branchId}`,
  revokePick: (branchId: string, workId: string) => `c:rw:${branchId}:${workId}`,
  revokeConfirm: (branchId: string, workId: string) => `c:rok:${branchId}:${workId}`,
  pointsType: (taskType: WorkTaskType) => `c:pt:${taskType === 'mandatory' ? 'm' : 'o'}`,
  pointsBranch: (taskType: WorkTaskType, branchId: string) =>
    `c:pb:${taskType === 'mandatory' ? 'm' : 'o'}:${branchId}`,
  pointsPick: (branchId: string, workId: string) => `c:pp:${branchId}:${workId}`,
  pointsClear: (branchId: string, workId: string) => `c:pc:${branchId}:${workId}`,
  pointsEmployee: (userId: number) => `c:pe:${userId}`,
  renewAttendancePick: (userId: number) => `c:rap:${userId}`,
  renewAttendanceConfirm: (userId: number) => `c:rak:${userId}`,
  sendReminderSelf: 'c:srs',
  sendReminderPick: (userId: number) => `c:srp:${userId}`,
  sendReminderConfirm: (userId: number) => `c:srk:${userId}`,
  sendReminderAllAsk: 'c:sra',
  sendReminderAllConfirm: 'c:srall',
  pointMembersHome: 'c:pmh',
  pointMemberView: (userId: number) => `c:pmv:${userId}`,
  pointMemberRemoveAsk: (userId: number) => `c:pmx:${userId}`,
  pointMemberRemoveConfirm: (userId: number) => `c:pmz:${userId}`,
  pointMemberReapprove: (userId: number) => `c:pma:${userId}`,
  pointMemberRename: (userId: number) => `c:pmn:${userId}`,
  pointJoinAccept: (userId: number) => `c:pja:${userId}`,
  pointJoinReject: (userId: number) => `c:pjr:${userId}`,
  /** Toggle employee Point tasks (tasks_enabled feature). */
  tasksFeatureToggle: 'c:ft',
  /** Afternoon shift schedule (دەوامی ٤:٠٠). */
  shiftHome: 'c:ssh',
  shiftPick: (userId: number) => `c:ssp:${userId}`,
  shiftConfigure: (userId: number) => `c:ssn:${userId}`,
  shiftDays: (userId: number, days: number) => `c:ssd:${userId}:${days}`,
  shiftToggleDay: (weekday: number) => `c:sst:${weekday}`,
  shiftConfirm: 'c:ssk',
  shiftClearAsk: (userId: number) => `c:ssx:${userId}`,
  shiftClearConfirm: (userId: number) => `c:ssz:${userId}`,
  /** Weekly lateness chart — weekStart is Saturday YYYY-MM-DD. */
  latenessWeek: (weekStart: string) => `c:lw:${weekStart}`,
  latenessPrev: (weekStart: string) => `c:lwp:${weekStart}`,
  latenessNext: (weekStart: string) => `c:lwn:${weekStart}`,
  /** Absent history month windows — startDate is the inclusive window start. */
  absentHistoryPrev: (startDate: string) => `c:ahp:${startDate}`,
  absentHistoryNext: (startDate: string) => `c:ahn:${startDate}`,
  /** Owner adjust attendance time. */
  adjustHome: 'c:adjh',
  adjustEmployee: (userId: number) => `c:adje:${userId}`,
  adjustDate: (userId: number, localDate: string) => `c:adjd:${userId}:${localDate}`,
  adjustBranch: (userId: number, localDate: string, branchId: string) =>
    `c:adjb:${userId}:${localDate}:${branchId}`,
} as const;

function parseBranchWork(rest: string): { branchId: string; workId: string } | null {
  const sep = rest.indexOf(':');
  if (sep <= 0) return null;
  const branchId = rest.slice(0, sep);
  const workId = rest.slice(sep + 1);
  return branchId && workId ? { branchId, workId } : null;
}

export function parseControlCallback(data: string):
  | { kind: 'assign_branches' }
  | { kind: 'cancel' }
  | { kind: 'assign_branch'; branchId: string }
  | { kind: 'toggle'; branchId: string; workId: string }
  | { kind: 'assign_selected'; branchId: string }
  | { kind: 'assign_all'; branchId: string }
  | { kind: 'set_type'; branchId: string; workId: string; taskType: WorkTaskType }
  | { kind: 'pick_type_work'; branchId: string; workId: string }
  | { kind: 'duration_branch'; branchId: string }
  | { kind: 'pick_duration_work'; branchId: string; workId: string }
  | { kind: 'edit_duration'; branchId: string; workId: string }
  | { kind: 'revoke_branches' }
  | { kind: 'revoke_branch'; branchId: string }
  | { kind: 'revoke_pick'; branchId: string; workId: string }
  | { kind: 'revoke_confirm'; branchId: string; workId: string }
  | { kind: 'points_type'; taskType: WorkTaskType }
  | { kind: 'points_branch'; taskType: WorkTaskType; branchId: string }
  | { kind: 'points_pick'; branchId: string; workId: string }
  | { kind: 'points_clear'; branchId: string; workId: string }
  | { kind: 'points_employee'; userId: number }
  | { kind: 'renew_attendance_pick'; userId: number }
  | { kind: 'renew_attendance_confirm'; userId: number }
  | { kind: 'send_reminder_self' }
  | { kind: 'send_reminder_pick'; userId: number }
  | { kind: 'send_reminder_confirm'; userId: number }
  | { kind: 'send_reminder_all_ask' }
  | { kind: 'send_reminder_all_confirm' }
  | { kind: 'point_members_home' }
  | { kind: 'point_member_view'; userId: number }
  | { kind: 'point_member_remove_ask'; userId: number }
  | { kind: 'point_member_remove_confirm'; userId: number }
  | { kind: 'point_member_reapprove'; userId: number }
  | { kind: 'point_member_rename'; userId: number }
  | { kind: 'point_join_accept'; userId: number }
  | { kind: 'point_join_reject'; userId: number }
  | { kind: 'tasks_feature_toggle' }
  | { kind: 'shift_home' }
  | { kind: 'shift_pick'; userId: number }
  | { kind: 'shift_configure'; userId: number }
  | { kind: 'shift_days'; userId: number; days: number }
  | { kind: 'shift_toggle_day'; weekday: number }
  | { kind: 'shift_confirm' }
  | { kind: 'shift_clear_ask'; userId: number }
  | { kind: 'shift_clear_confirm'; userId: number }
  | { kind: 'lateness_week'; weekStart: string }
  | { kind: 'lateness_prev'; weekStart: string }
  | { kind: 'lateness_next'; weekStart: string }
  | { kind: 'absent_history_prev'; startDate: string }
  | { kind: 'absent_history_next'; startDate: string }
  | { kind: 'adjust_home' }
  | { kind: 'adjust_employee'; userId: number }
  | { kind: 'adjust_date'; userId: number; localDate: string }
  | { kind: 'adjust_branch'; userId: number; localDate: string; branchId: string }
  | null {
  if (data === CONTROL_CB.assignBranches) return { kind: 'assign_branches' };
  if (data === CONTROL_CB.revokeBranches) return { kind: 'revoke_branches' };
  if (data === CONTROL_CB.cancel) return { kind: 'cancel' };
  if (data === CONTROL_CB.sendReminderSelf) return { kind: 'send_reminder_self' };
  if (data === CONTROL_CB.sendReminderAllAsk) return { kind: 'send_reminder_all_ask' };
  if (data === CONTROL_CB.sendReminderAllConfirm) return { kind: 'send_reminder_all_confirm' };
  if (data === CONTROL_CB.pointMembersHome) return { kind: 'point_members_home' };
  if (data === CONTROL_CB.tasksFeatureToggle) return { kind: 'tasks_feature_toggle' };
  if (data === CONTROL_CB.shiftHome) return { kind: 'shift_home' };
  if (data === CONTROL_CB.shiftConfirm) return { kind: 'shift_confirm' };
  if (data.startsWith('c:ssp:')) {
    const userId = Number(data.slice('c:ssp:'.length));
    return Number.isFinite(userId) ? { kind: 'shift_pick', userId } : null;
  }
  if (data.startsWith('c:ssn:')) {
    const userId = Number(data.slice('c:ssn:'.length));
    return Number.isFinite(userId) ? { kind: 'shift_configure', userId } : null;
  }
  if (data.startsWith('c:ssd:')) {
    const rest = data.slice('c:ssd:'.length);
    const sep = rest.lastIndexOf(':');
    if (sep <= 0) return null;
    const userId = Number(rest.slice(0, sep));
    const days = Number(rest.slice(sep + 1));
    return Number.isFinite(userId) && Number.isFinite(days)
      ? { kind: 'shift_days', userId, days }
      : null;
  }
  if (data.startsWith('c:sst:')) {
    const weekday = Number(data.slice('c:sst:'.length));
    return Number.isInteger(weekday) && weekday >= 0 && weekday <= 6
      ? { kind: 'shift_toggle_day', weekday }
      : null;
  }
  if (data.startsWith('c:ssx:')) {
    const userId = Number(data.slice('c:ssx:'.length));
    return Number.isFinite(userId) ? { kind: 'shift_clear_ask', userId } : null;
  }
  if (data.startsWith('c:ssz:')) {
    const userId = Number(data.slice('c:ssz:'.length));
    return Number.isFinite(userId) ? { kind: 'shift_clear_confirm', userId } : null;
  }
  if (data.startsWith('c:lwp:')) {
    const weekStart = data.slice('c:lwp:'.length);
    return /^\d{4}-\d{2}-\d{2}$/.test(weekStart)
      ? { kind: 'lateness_prev', weekStart }
      : null;
  }
  if (data.startsWith('c:lwn:')) {
    const weekStart = data.slice('c:lwn:'.length);
    return /^\d{4}-\d{2}-\d{2}$/.test(weekStart)
      ? { kind: 'lateness_next', weekStart }
      : null;
  }
  if (data.startsWith('c:ahp:')) {
    const startDate = data.slice('c:ahp:'.length);
    return /^\d{4}-\d{2}-\d{2}$/.test(startDate)
      ? { kind: 'absent_history_prev', startDate }
      : null;
  }
  if (data.startsWith('c:ahn:')) {
    const startDate = data.slice('c:ahn:'.length);
    return /^\d{4}-\d{2}-\d{2}$/.test(startDate)
      ? { kind: 'absent_history_next', startDate }
      : null;
  }
  if (data.startsWith('c:lw:')) {
    const weekStart = data.slice('c:lw:'.length);
    return /^\d{4}-\d{2}-\d{2}$/.test(weekStart)
      ? { kind: 'lateness_week', weekStart }
      : null;
  }
  if (data === CONTROL_CB.adjustHome) return { kind: 'adjust_home' };
  if (data.startsWith('c:adje:')) {
    const userId = Number(data.slice('c:adje:'.length));
    return Number.isFinite(userId) ? { kind: 'adjust_employee', userId } : null;
  }
  if (data.startsWith('c:adjd:')) {
    const rest = data.slice('c:adjd:'.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return null;
    const userId = Number(rest.slice(0, sep));
    const localDate = rest.slice(sep + 1);
    return Number.isFinite(userId) && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
      ? { kind: 'adjust_date', userId, localDate }
      : null;
  }
  if (data.startsWith('c:adjb:')) {
    // c:adjb:userId:YYYY-MM-DD:branchId
    const rest = data.slice('c:adjb:'.length);
    const first = rest.indexOf(':');
    if (first <= 0) return null;
    const userId = Number(rest.slice(0, first));
    const afterUser = rest.slice(first + 1);
    const second = afterUser.indexOf(':');
    if (second <= 0) return null;
    const localDate = afterUser.slice(0, second);
    const branchId = afterUser.slice(second + 1);
    return Number.isFinite(userId) &&
      /^\d{4}-\d{2}-\d{2}$/.test(localDate) &&
      branchId
      ? { kind: 'adjust_branch', userId, localDate, branchId }
      : null;
  }
  if (data === 'c:pt:m') return { kind: 'points_type', taskType: 'mandatory' };
  if (data === 'c:pt:o') return { kind: 'points_type', taskType: 'optional' };
  if (data.startsWith('c:rak:')) {
    const userId = Number(data.slice('c:rak:'.length));
    return Number.isFinite(userId) ? { kind: 'renew_attendance_confirm', userId } : null;
  }
  if (data.startsWith('c:rap:')) {
    const userId = Number(data.slice('c:rap:'.length));
    return Number.isFinite(userId) ? { kind: 'renew_attendance_pick', userId } : null;
  }
  if (data.startsWith('c:srk:')) {
    const userId = Number(data.slice('c:srk:'.length));
    return Number.isFinite(userId) ? { kind: 'send_reminder_confirm', userId } : null;
  }
  if (data.startsWith('c:srp:')) {
    const userId = Number(data.slice('c:srp:'.length));
    return Number.isFinite(userId) ? { kind: 'send_reminder_pick', userId } : null;
  }
  if (data.startsWith('c:pmv:')) {
    const userId = Number(data.slice('c:pmv:'.length));
    return Number.isFinite(userId) ? { kind: 'point_member_view', userId } : null;
  }
  if (data.startsWith('c:pmx:')) {
    const userId = Number(data.slice('c:pmx:'.length));
    return Number.isFinite(userId) ? { kind: 'point_member_remove_ask', userId } : null;
  }
  if (data.startsWith('c:pmz:')) {
    const userId = Number(data.slice('c:pmz:'.length));
    return Number.isFinite(userId) ? { kind: 'point_member_remove_confirm', userId } : null;
  }
  if (data.startsWith('c:pma:')) {
    const userId = Number(data.slice('c:pma:'.length));
    return Number.isFinite(userId) ? { kind: 'point_member_reapprove', userId } : null;
  }
  if (data.startsWith('c:pmn:')) {
    const userId = Number(data.slice('c:pmn:'.length));
    return Number.isFinite(userId) ? { kind: 'point_member_rename', userId } : null;
  }
  if (data.startsWith('c:pja:')) {
    const userId = Number(data.slice('c:pja:'.length));
    return Number.isFinite(userId) ? { kind: 'point_join_accept', userId } : null;
  }
  if (data.startsWith('c:pjr:')) {
    const userId = Number(data.slice('c:pjr:'.length));
    return Number.isFinite(userId) ? { kind: 'point_join_reject', userId } : null;
  }
  if (data.startsWith('c:pb:')) {
    // c:pb:m|o:branchId
    const rest = data.slice('c:pb:'.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return null;
    const flag = rest.slice(0, sep);
    const branchId = rest.slice(sep + 1);
    if (!branchId || (flag !== 'm' && flag !== 'o')) return null;
    return {
      kind: 'points_branch',
      taskType: flag === 'm' ? 'mandatory' : 'optional',
      branchId,
    };
  }
  if (data.startsWith('c:pe:')) {
    const userId = Number(data.slice('c:pe:'.length));
    return Number.isFinite(userId) ? { kind: 'points_employee', userId } : null;
  }
  if (data.startsWith('c:pp:')) {
    const pair = parseBranchWork(data.slice('c:pp:'.length));
    return pair ? { kind: 'points_pick', ...pair } : null;
  }
  if (data.startsWith('c:pc:')) {
    const pair = parseBranchWork(data.slice('c:pc:'.length));
    return pair ? { kind: 'points_clear', ...pair } : null;
  }
  if (data.startsWith('c:abr:')) {
    const branchId = data.slice('c:abr:'.length);
    return branchId ? { kind: 'assign_branch', branchId } : null;
  }
  if (data.startsWith('c:rbr:')) {
    const branchId = data.slice('c:rbr:'.length);
    return branchId ? { kind: 'revoke_branch', branchId } : null;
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
    const pair = parseBranchWork(data.slice('c:at:'.length));
    return pair ? { kind: 'toggle', ...pair } : null;
  }
  if (data.startsWith('c:rw:')) {
    const pair = parseBranchWork(data.slice('c:rw:'.length));
    return pair ? { kind: 'revoke_pick', ...pair } : null;
  }
  if (data.startsWith('c:rok:')) {
    const pair = parseBranchWork(data.slice('c:rok:'.length));
    return pair ? { kind: 'revoke_confirm', ...pair } : null;
  }
  if (data.startsWith('c:st:')) {
    // c:st:m|o:branchId:workId
    const rest = data.slice('c:st:'.length);
    const first = rest.indexOf(':');
    if (first <= 0) return null;
    const flag = rest.slice(0, first);
    const rem = rest.slice(first + 1);
    const pair = parseBranchWork(rem);
    if (!pair) return null;
    if (flag !== 'm' && flag !== 'o') return null;
    return {
      kind: 'set_type',
      ...pair,
      taskType: flag === 'm' ? 'mandatory' : 'optional',
    };
  }
  if (data.startsWith('c:tw:')) {
    const pair = parseBranchWork(data.slice('c:tw:'.length));
    return pair ? { kind: 'pick_type_work', ...pair } : null;
  }
  if (data.startsWith('c:db:')) {
    const branchId = data.slice('c:db:'.length);
    return branchId ? { kind: 'duration_branch', branchId } : null;
  }
  if (data.startsWith('c:dw:')) {
    const pair = parseBranchWork(data.slice('c:dw:'.length));
    return pair ? { kind: 'pick_duration_work', ...pair } : null;
  }
  if (data.startsWith('c:de:')) {
    const pair = parseBranchWork(data.slice('c:de:'.length));
    return pair ? { kind: 'edit_duration', ...pair } : null;
  }
  return null;
}

export function controlChangeTaskTypeInlineKeyboard(branch: Branch) {
  const ordered = branch.works.slice().sort(compareWorksByTaskType);
  const rows = ordered.map((work) => [
    {
      text: truncateButtonText(
        `${taskTypeListMark(work.taskType)} ${work.title}${formatTaskDurationButton(work.durationSeconds)}`
      ),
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
      [
        {
          text: truncateButtonText('گۆڕینی ماوە'),
          callback_data: CONTROL_CB.editDuration(branchId, workId),
        },
      ],
      [{ text: BTN.back, callback_data: CONTROL_CB.cancel }],
    ],
  };
}

export function controlDurationBranchesInlineKeyboard(branches: Branch[]) {
  const rows = branches
    .filter((branch) => branch.works.length > 0)
    .map((branch) => [
      {
        text: truncateButtonText(`${branch.name} (${branch.works.length} ئەرک)`),
        callback_data: CONTROL_CB.durationBranch(branch.id),
      },
    ]);
  rows.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: rows };
}

export function controlDurationWorksInlineKeyboard(branch: Branch) {
  const ordered = branch.works.slice().sort(compareWorksByTaskType);
  const rows = ordered.map((work) => [
    {
      text: truncateButtonText(
        `${taskTypeListMark(work.taskType)} ${work.title}${formatTaskDurationButton(work.durationSeconds)}`
      ),
      callback_data: CONTROL_CB.pickDurationWork(branch.id, work.id),
    },
  ]);
  rows.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: rows };
}

export function controlAssignBranchesInlineKeyboard(branches: Branch[]) {
  const rows = branches.map((branch) => {
    // Non-revoked master-list works are (re)sendable.
    const total = branch.works.filter((work) => work.status !== 'revoked').length;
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

/** Branch picker for withdrawing mistaken point sends. */
export function controlRevokeBranchesInlineKeyboard(
  branches: Array<{ branch: Branch; count: number }>
) {
  const rows = branches.map(({ branch, count }) => [
    {
      text: truncateButtonText(`${branch.name} (${count} نێردراو)`),
      callback_data: CONTROL_CB.revokeBranch(branch.id),
    },
  ]);
  rows.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: rows };
}

/** Recently sent / in-progress / completed tasks that can be withdrawn. */
export function controlRevokeWorksInlineKeyboard(
  rows: Array<{ branch: Branch; work: WorkItem }>
) {
  const keyboard = rows.map(({ branch, work }, index) => [
    {
      text: truncateButtonText(
        `${index + 1}. ${taskTypeListMark(work.taskType)} ${work.title}${formatTaskDurationButton(work.durationSeconds)} [${statusLabel(work.status)}]`
      ),
      callback_data: CONTROL_CB.revokePick(branch.id, work.id),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlRevokeConfirmInlineKeyboard(branchId: string, workId: string) {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText(BTN.confirmRevoke),
          callback_data: CONTROL_CB.revokeConfirm(branchId, workId),
        },
      ],
      [{ text: truncateButtonText(BTN.cancelRevoke), callback_data: CONTROL_CB.cancel }],
    ],
  };
}

export function controlPointsTypeInlineKeyboard() {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText(BTN.taskTypeMandatory),
          callback_data: CONTROL_CB.pointsType('mandatory'),
        },
        {
          text: truncateButtonText(BTN.taskTypeOptional),
          callback_data: CONTROL_CB.pointsType('optional'),
        },
      ],
      [{ text: BTN.back, callback_data: CONTROL_CB.cancel }],
    ],
  };
}

/** After type: pick a branch that has tasks of that type. */
export function controlPointsBranchesInlineKeyboard(
  taskType: WorkTaskType,
  rows: Array<{ branchId: string; branchName: string; count: number }>
) {
  const keyboard = rows.map((row) => [
    {
      text: truncateButtonText(`${row.branchName} (${row.count} ئەرک)`),
      callback_data: CONTROL_CB.pointsBranch(taskType, row.branchId),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

/** All tasks of one type on one branch (including revoked). */
export function controlPointsTasksInlineKeyboard(
  rows: Array<{ branchId: string; work: WorkItem; points: number | null }>,
  opts?: { backTaskType?: WorkTaskType }
) {
  const keyboard = rows.map(({ branchId, work, points }, index) => [
    {
      text: truncateButtonText(
        `${index + 1}. ${work.title}${formatTaskDurationButton(work.durationSeconds)}${points != null ? ` · ${points}` : ''}${
          work.status === 'revoked' ? ' [هەڵوەشێنراو]' : ''
        }`
      ),
      callback_data: CONTROL_CB.pointsPick(branchId, work.id),
    },
  ]);
  if (opts?.backTaskType) {
    keyboard.push([
      {
        text: BTN.back,
        callback_data: CONTROL_CB.pointsType(opts.backTaskType),
      },
    ]);
  } else {
    keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  }
  return { inline_keyboard: keyboard };
}

export function controlPointsValueInlineKeyboard(branchId: string, workId: string) {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText(BTN.pointsClear),
          callback_data: CONTROL_CB.pointsClear(branchId, workId),
        },
      ],
      [{ text: BTN.back, callback_data: CONTROL_CB.cancel }],
    ],
  };
}

export function controlRenewAttendanceEmployeesInlineKeyboard(
  rows: Array<{ userId: number; name: string; doneToday: boolean }>
) {
  const keyboard = rows.map((row) => [
    {
      text: truncateButtonText(
        `${row.doneToday ? '✅' : '○'} ${row.name}${row.doneToday ? ' — ئەمڕۆ تۆمارکراوە' : ''}`
      ),
      callback_data: CONTROL_CB.renewAttendancePick(row.userId),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlRenewAttendanceConfirmInlineKeyboard(userId: number) {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText('بەڵێ — نوێی بکەرەوە'),
          callback_data: CONTROL_CB.renewAttendanceConfirm(userId),
        },
      ],
      [{ text: truncateButtonText(BTN.cancelRevoke), callback_data: CONTROL_CB.cancel }],
    ],
  };
}

export function controlSendReminderPickerInlineKeyboard(
  rows: Array<{ userId: number; name: string; doneToday: boolean }>,
  ownerUserId: number
) {
  const keyboard: Array<Array<{ text: string; callback_data: string }>> = [
    [
      {
        text: truncateButtonText('👤 تەنها خۆم (تاقیکردنەوە)'),
        callback_data: CONTROL_CB.sendReminderSelf,
      },
    ],
  ];
  for (const row of rows.slice(0, 35)) {
    if (row.userId === ownerUserId) continue;
    keyboard.push([
      {
        text: truncateButtonText(
          `${row.doneToday ? '✅' : '○'} ${row.name}${row.doneToday ? ' — تەواوە' : ''}`
        ),
        callback_data: CONTROL_CB.sendReminderPick(row.userId),
      },
    ]);
  }
  keyboard.push([
    {
      text: truncateButtonText('📢 هەموو کارمەندان (پێویستی بە دڵنیایی)'),
      callback_data: CONTROL_CB.sendReminderAllAsk,
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlSendReminderConfirmInlineKeyboard(userId: number) {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText('بەڵێ — بیرخستنەوە بنێرە'),
          callback_data: CONTROL_CB.sendReminderConfirm(userId),
        },
      ],
      [{ text: truncateButtonText(BTN.cancelRevoke), callback_data: CONTROL_CB.cancel }],
    ],
  };
}

export function controlSendReminderAllConfirmInlineKeyboard() {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText('بەڵێ — بنێرە بۆ هەموو'),
          callback_data: CONTROL_CB.sendReminderAllConfirm,
        },
      ],
      [{ text: truncateButtonText(BTN.cancelRevoke), callback_data: CONTROL_CB.cancel }],
    ],
  };
}

export function controlPointJoinRequestInlineKeyboard(userId: number) {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText('✅ قبوڵکردن'),
          callback_data: CONTROL_CB.pointJoinAccept(userId),
        },
        {
          text: truncateButtonText('❌ ڕەتکردنەوە'),
          callback_data: CONTROL_CB.pointJoinReject(userId),
        },
      ],
    ],
  };
}

export function controlPointMembersListInlineKeyboard(
  rows: Array<{ userId: number; label: string }>
) {
  const keyboard = rows.slice(0, 40).map((row) => [
    {
      text: truncateButtonText(row.label),
      callback_data: CONTROL_CB.pointMemberView(row.userId),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlPointMemberActionsInlineKeyboard(
  userId: number,
  opts: { canRemove: boolean; canReapprove: boolean; canRename: boolean }
) {
  const keyboard: Array<Array<{ text: string; callback_data: string }>> = [];
  if (opts.canRename) {
    keyboard.push([
      {
        text: truncateButtonText('✏️ گۆڕینی ناو'),
        callback_data: CONTROL_CB.pointMemberRename(userId),
      },
    ]);
  }
  if (opts.canRemove) {
    keyboard.push([
      {
        text: truncateButtonText('🚫 لابردنی دەستگەیشتن'),
        callback_data: CONTROL_CB.pointMemberRemoveAsk(userId),
      },
    ]);
  }
  if (opts.canReapprove) {
    keyboard.push([
      {
        text: truncateButtonText('✅ قبوڵکردنەوە'),
        callback_data: CONTROL_CB.pointMemberReapprove(userId),
      },
    ]);
  }
  keyboard.push([
    { text: truncateButtonText('گەڕانەوە بۆ لیست'), callback_data: CONTROL_CB.pointMembersHome },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlPointMemberRemoveConfirmInlineKeyboard(userId: number) {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText('بەڵێ — لابردن'),
          callback_data: CONTROL_CB.pointMemberRemoveConfirm(userId),
        },
      ],
      [
        {
          text: truncateButtonText(BTN.cancelRevoke),
          callback_data: CONTROL_CB.pointMemberView(userId),
        },
      ],
    ],
  };
}

export function controlShiftEmployeesInlineKeyboard(
  rows: Array<{ userId: number; name: string; hasSchedule: boolean; daysLabel?: string }>
) {
  const keyboard = rows.slice(0, 40).map((row) => [
    {
      text: truncateButtonText(
        `${row.hasSchedule ? '🕓' : '○'} ${row.name}${
          row.hasSchedule && row.daysLabel ? ` — ${row.daysLabel}` : ''
        }`
      ),
      callback_data: CONTROL_CB.shiftPick(row.userId),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlShiftEmployeeActionsInlineKeyboard(
  userId: number,
  hasSchedule: boolean
) {
  const keyboard: Array<Array<{ text: string; callback_data: string }>> = [
    [
      {
        text: truncateButtonText(hasSchedule ? '✏️ گۆڕینی خشتە' : '➕ دانانی خشتە'),
        callback_data: CONTROL_CB.shiftConfigure(userId),
      },
    ],
  ];
  if (hasSchedule) {
    keyboard.push([
      {
        text: truncateButtonText('🗑 سڕینەوەی خشتە'),
        callback_data: CONTROL_CB.shiftClearAsk(userId),
      },
    ]);
  }
  keyboard.push([
    { text: truncateButtonText('گەڕانەوە بۆ لیست'), callback_data: CONTROL_CB.shiftHome },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlShiftDaysCountInlineKeyboard(userId: number) {
  const keyboard: Array<Array<{ text: string; callback_data: string }>> = [];
  const row1: Array<{ text: string; callback_data: string }> = [];
  const row2: Array<{ text: string; callback_data: string }> = [];
  for (let days = 1; days <= 7; days += 1) {
    const btn = {
      text: String(days),
      callback_data: CONTROL_CB.shiftDays(userId, days),
    };
    if (days <= 4) row1.push(btn);
    else row2.push(btn);
  }
  keyboard.push(row1, row2);
  keyboard.push([
    { text: truncateButtonText('گەڕانەوە'), callback_data: CONTROL_CB.shiftPick(userId) },
  ]);
  return { inline_keyboard: keyboard };
}

export function controlShiftWeekdaysInlineKeyboard(opts: {
  userId: number;
  selected: number[];
  daysPerWeek: number;
  weekdayLabels: Record<number, string>;
}) {
  const selected = new Set(opts.selected);
  const keyboard: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let day = 0; day <= 6; day += 1) {
    const mark = selected.has(day) ? '✅' : '○';
    keyboard.push([
      {
        text: truncateButtonText(`${mark} ${opts.weekdayLabels[day] || String(day)}`),
        callback_data: CONTROL_CB.shiftToggleDay(day),
      },
    ]);
  }
  const ready = selected.size === opts.daysPerWeek;
  if (ready) {
    keyboard.push([
      {
        text: truncateButtonText('بەڵێ — پاشەکەوت بکە'),
        callback_data: CONTROL_CB.shiftConfirm,
      },
    ]);
  }
  keyboard.push([
    { text: BTN.back, callback_data: CONTROL_CB.shiftPick(opts.userId) },
  ]);
  return { inline_keyboard: keyboard };
}

export function controlShiftClearConfirmInlineKeyboard(userId: number) {
  return {
    inline_keyboard: [
      [
        {
          text: truncateButtonText('بەڵێ — خشتە بسڕەوە'),
          callback_data: CONTROL_CB.shiftClearConfirm(userId),
        },
      ],
      [
        {
          text: truncateButtonText(BTN.cancelRevoke),
          callback_data: CONTROL_CB.shiftPick(userId),
        },
      ],
    ],
  };
}

export function controlAbsentHistoryInlineKeyboard(opts: {
  startDate: string;
  canGoPrev: boolean;
  canGoNext: boolean;
}) {
  const row: Array<{ text: string; callback_data: string }> = [];
  if (opts.canGoPrev) {
    row.push({
      text: truncateButtonText('◀ مانگی پێشوو'),
      callback_data: CONTROL_CB.absentHistoryPrev(opts.startDate),
    });
  }
  if (opts.canGoNext) {
    row.push({
      text: truncateButtonText('مانگی داهاتوو ▶'),
      callback_data: CONTROL_CB.absentHistoryNext(opts.startDate),
    });
  }
  const keyboard: Array<Array<{ text: string; callback_data: string }>> = [];
  if (row.length > 0) keyboard.push(row);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlLatenessWeekInlineKeyboard(opts: {
  weekStart: string;
  canGoNext: boolean;
}) {
  const row: Array<{ text: string; callback_data: string }> = [
    {
      text: truncateButtonText('◀ هەفتەی پێشوو'),
      callback_data: CONTROL_CB.latenessPrev(opts.weekStart),
    },
  ];
  if (opts.canGoNext) {
    row.push({
      text: truncateButtonText('هەفتەی دواتر ▶'),
      callback_data: CONTROL_CB.latenessNext(opts.weekStart),
    });
  }
  return {
    inline_keyboard: [row, [{ text: BTN.back, callback_data: CONTROL_CB.cancel }]],
  };
}

export function controlAdjustEmployeesInlineKeyboard(
  rows: Array<{ userId: number; name: string }>
) {
  const keyboard = rows.slice(0, 40).map((row) => [
    {
      text: truncateButtonText(row.name),
      callback_data: CONTROL_CB.adjustEmployee(row.userId),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlAdjustDatesInlineKeyboard(
  userId: number,
  dates: Array<{ localDate: string; label: string }>
) {
  const keyboard = dates.map((row) => [
    {
      text: truncateButtonText(row.label),
      callback_data: CONTROL_CB.adjustDate(userId, row.localDate),
    },
  ]);
  keyboard.push([
    { text: truncateButtonText('گەڕانەوە بۆ کارمەندان'), callback_data: CONTROL_CB.adjustHome },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlAdjustBranchesInlineKeyboard(
  userId: number,
  localDate: string,
  branches: Array<{ id: string; name: string }>
) {
  const keyboard = branches.map((branch) => [
    {
      text: truncateButtonText(branch.name),
      callback_data: CONTROL_CB.adjustBranch(userId, localDate, branch.id),
    },
  ]);
  keyboard.push([
    {
      text: truncateButtonText('گەڕانەوە بۆ ڕۆژ'),
      callback_data: CONTROL_CB.adjustEmployee(userId),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
}

export function controlPointsEmployeesInlineKeyboard(
  rows: Array<{ userId: number; name: string; username: string | null; balance: number }>
) {
  const keyboard = rows.map((row) => [
    {
      text: truncateButtonText(
        `${row.name}${row.username ? ` @${row.username}` : ''} · ${row.balance}`
      ),
      callback_data: CONTROL_CB.pointsEmployee(row.userId),
    },
  ]);
  keyboard.push([{ text: BTN.back, callback_data: CONTROL_CB.cancel }]);
  return { inline_keyboard: keyboard };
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
          `${mark} ${index + 1}. ${taskTypeListMark(work.taskType)} ${work.title}${formatTaskDurationButton(work.durationSeconds)}`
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

export function pointHomeKeyboard(opts?: {
  tasksEnabled?: boolean;
  /** When set, allowlisted testers still see full task menu while global flag is off. */
  userId?: number;
}) {
  const tasksEnabled =
    opts && Object.prototype.hasOwnProperty.call(opts, 'tasksEnabled')
      ? Boolean(opts.tasksEnabled)
      : opts?.userId != null
        ? canUseTasks(opts.userId)
        : isTasksEnabled();
  if (!tasksEnabled) {
    return {
      keyboard: [[BTN.attendance], [BTN.help]],
      resize_keyboard: true,
    };
  }
  return {
    keyboard: [
      [BTN.attendance],
      [BTN.erakekan, BTN.myTasks],
      [BTN.myPoints, BTN.branches],
      [BTN.help],
    ],
    resize_keyboard: true,
  };
}

/** Info-bot inline toggle for employee Point tasks. */
export function controlTasksFeatureInlineKeyboard(enabled: boolean) {
  return {
    inline_keyboard: [
      [
        {
          text: enabled
            ? '🔴 کوژاندنەوەی ئەرکەکانی پۆینت'
            : '🟢 کردنەوەی ئەرکەکانی پۆینت',
          callback_data: CONTROL_CB.tasksFeatureToggle,
        },
      ],
      [{ text: BTN.back, callback_data: CONTROL_CB.cancel }],
    ],
  };
}

/**
 * Reply keyboard for the camera step — NO embedded web_app URL.
 * Telegram freezes web_app URLs in keyboards; after a tunnel rotate those buttons die.
 * Users tap «کردنەوەی کامێرا» and the bot sends a fresh Mini App link at click time.
 */
export function pointCameraKeyboard(
  _kind: 'before' | 'after' | 'attendance' = 'before',
  opts?: { tasksEnabled?: boolean; userId?: number }
) {
  const tasksEnabled =
    opts && Object.prototype.hasOwnProperty.call(opts, 'tasksEnabled')
      ? Boolean(opts.tasksEnabled)
      : opts?.userId != null
        ? canUseTasks(opts.userId)
        : isTasksEnabled();
  // Never expose «ئەرکەکانی من» while tasks are off for this user (sticky reply keyboards leak).
  if (!tasksEnabled) {
    return {
      keyboard: [[BTN.openCamera], [BTN.refreshCamera], [BTN.back]],
      resize_keyboard: true,
    };
  }
  return {
    keyboard: [[BTN.openCamera], [BTN.refreshCamera], [BTN.myTasks, BTN.back]],
    resize_keyboard: true,
  };
}

/** Flat reply-keyboard labels an employee would see on Point home (for dry-checks / audits). */
export function previewPointHomeMenuLabels(userId: number): {
  userId: number;
  canUseTasks: boolean;
  labels: string[];
} {
  const kb = pointHomeKeyboard({ userId });
  return {
    userId,
    canUseTasks: canUseTasks(userId),
    labels: kb.keyboard.flat().map((cell) => (typeof cell === 'string' ? cell : String(cell))),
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
  activate: (branchId: string, workId: string) => `p:act:${branchId}:${workId}`,
  pause: (branchId: string, workId: string) => `p:pz:${branchId}:${workId}`,
  resume: (branchId: string, workId: string) => `p:rs:${branchId}:${workId}`,
  /** Confirm after-photo set (≥3) and complete the task. */
  completeAfter: (branchId: string, workId: string) => `p:ca:${branchId}:${workId}`,
  attendance: 'p:att',
  /** After selfie: pick today's work branch (`p:awb:YYYY-MM-DD:branchId`). */
  attendanceWorkBranch: (localDate: string, branchId: string) =>
    `p:awb:${localDate}:${branchId}`,
  mine: 'p:m',
  home: 'p:h',
} as const;

export function parsePointCallback(data: string):
  | { kind: 'home' }
  | { kind: 'branches' }
  | { kind: 'mine' }
  | { kind: 'attendance' }
  | { kind: 'attendance_work_branch'; localDate: string; branchId: string }
  | { kind: 'branch'; branchId: string }
  | { kind: 'work'; branchId: string; workId: string }
  | { kind: 'take'; branchId: string; workId: string }
  | { kind: 'done'; branchId: string; workId: string }
  | { kind: 'activate'; branchId: string; workId: string }
  | { kind: 'pause'; branchId: string; workId: string }
  | { kind: 'resume'; branchId: string; workId: string }
  | { kind: 'complete_after'; branchId: string; workId: string }
  | null {
  if (data === POINT_CB.home) return { kind: 'home' };
  if (data === POINT_CB.branches) return { kind: 'branches' };
  if (data === POINT_CB.mine) return { kind: 'mine' };
  if (data === POINT_CB.attendance) return { kind: 'attendance' };
  if (data.startsWith('p:awb:')) {
    // p:awb:YYYY-MM-DD:branchId
    const rest = data.slice('p:awb:'.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) return null;
    const localDate = rest.slice(0, sep);
    const branchId = rest.slice(sep + 1);
    return localDate && branchId
      ? { kind: 'attendance_work_branch', localDate, branchId }
      : null;
  }
  if (data.startsWith('p:br:')) {
    const branchId = data.slice('p:br:'.length);
    return branchId ? { kind: 'branch', branchId } : null;
  }
  const pair = (
    prefix: string,
    kind: 'work' | 'take' | 'done' | 'activate' | 'pause' | 'resume' | 'complete_after'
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
    pair('p:act:', 'activate') ||
    pair('p:pz:', 'pause') ||
    pair('p:rs:', 'resume') ||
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

/** After attendance selfie — pick today's work branch (C / E / F labels). */
export function pointAttendanceWorkBranchInlineKeyboard(
  branches: Branch[],
  localDate: string,
  selectedBranchId?: string | null
) {
  const rows = branches.map((branch) => {
    const mark = selectedBranchId && selectedBranchId === branch.id ? '✓ ' : '';
    return [
      {
        text: truncateButtonText(`${mark}${branch.name}`),
        callback_data: POINT_CB.attendanceWorkBranch(localDate, branch.id),
      },
    ];
  });
  return { inline_keyboard: rows };
}

/** Open works for one branch (takeable). Mandatory listed first. */
export function pointWorksInlineKeyboard(branch: Branch, works: WorkItem[]) {
  const ordered = works.slice().sort(compareWorksByTaskType);
  const rows = ordered.map((work) => [
    {
      text: truncateButtonText(
        `${taskTypeListMark(work.taskType)} ${work.title}${formatTaskDurationButton(work.durationSeconds)}`
      ),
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
        `${taskTypeListMark(work.taskType)} ${work.title}${formatTaskDurationButton(work.durationSeconds)} [${statusLabel(work.status)}]`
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
  if (canConfirmBeforePhotos(work) && !work.activatedAt) {
    rows.push([
      {
        text: `چالاککردن (${photoProgressLabel(work.beforePhotos.length)})`,
        callback_data: POINT_CB.activate(branchId, work.id),
      },
    ]);
  } else if (work.activatedAt && work.status === 'before') {
    rows.push([
      work.pausedAt
        ? {
            text: '▶️ دەستپێکردنەوەی ژمێریار',
            callback_data: POINT_CB.resume(branchId, work.id),
          }
        : {
            text: '⏸ وەستاندنی ژمێریار',
            callback_data: POINT_CB.pause(branchId, work.id),
          },
    ]);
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
