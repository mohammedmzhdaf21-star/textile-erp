import { TelegramApi } from './api.js';
import {
  addBranch,
  addWork,
  assignAllListedInBranch,
  assignWorksToPoint,
  countStats,
  findBranch,
  formatBranchesSection,
  formatErakekanMessages,
  isAssignableWork,
  listAssignableWorks,
  listBranches,
  listRevocableWorks,
  parseTaskType,
  removeBranch,
  removeWork,
  revokeWork,
  setWorkDuration,
  setWorkTaskType,
  statusLabel,
  taskTypeLabel,
  type WorkTaskType,
} from './erakekan.js';
import {
  BTN,
  controlAssignBranchesInlineKeyboard,
  controlAssignWorksInlineKeyboard,
  controlBranchesKeyboard,
  controlChangeTaskTypeInlineKeyboard,
  controlDurationBranchesInlineKeyboard,
  controlDurationWorksInlineKeyboard,
  controlErakekanKeyboard,
  controlHomeKeyboard,
  controlPointsBranchesInlineKeyboard,
  controlPointsEmployeesInlineKeyboard,
  controlPointsKeyboard,
  controlPointsTasksInlineKeyboard,
  controlPointsTypeInlineKeyboard,
  controlPointsValueInlineKeyboard,
  controlPointMemberActionsInlineKeyboard,
  controlPointMemberRemoveConfirmInlineKeyboard,
  controlPointMembersListInlineKeyboard,
  controlRenewAttendanceConfirmInlineKeyboard,
  controlRenewAttendanceEmployeesInlineKeyboard,
  controlRevokeBranchesInlineKeyboard,
  controlRevokeConfirmInlineKeyboard,
  controlRevokeWorksInlineKeyboard,
  controlSendReminderAllConfirmInlineKeyboard,
  controlSendReminderConfirmInlineKeyboard,
  controlSendReminderPickerInlineKeyboard,
  controlSetTaskTypeInlineKeyboard,
  controlAdjustBranchesInlineKeyboard,
  controlAdjustDatesInlineKeyboard,
  controlAdjustEmployeesInlineKeyboard,
  controlAbsentHistoryInlineKeyboard,
  controlLatenessWeekInlineKeyboard,
  controlShiftClearConfirmInlineKeyboard,
  controlShiftDaysCountInlineKeyboard,
  controlShiftEmployeeActionsInlineKeyboard,
  controlShiftEmployeesInlineKeyboard,
  controlShiftWeekdaysInlineKeyboard,
  controlTaskTypeKeyboard,
  controlTasksFeatureInlineKeyboard,
  parseControlCallback,
  pointHomeKeyboard,
} from './keyboards.js';
import {
  adjustAttendanceCheckIn,
  parseHhMmSs,
  recentLocalDates,
} from './attendanceAdjust.js';
import { syncAttendanceGroupAfterAdjust } from './attendanceNotify.js';
import {
  WEEKDAY_LABELS_KU,
  clearShiftSchedule,
  formatShiftScheduleSummary,
  formatWeekdaysKu,
  getShiftSchedule,
  setShiftSchedule,
  type WeekdayIndex,
} from './shiftSchedule.js';
import { buildLatenessChart } from './latenessChart.js';
import {
  buildWeeklyLatenessReport,
  currentWeekRange,
  shiftWeek,
  weekRangeContaining,
} from './latenessReport.js';
import {
  absentHistoryWindowByStart,
  currentAbsentHistoryWindow,
  firstAbsentHistoryWindow,
  formatAbsentHistoryMessages,
  formatAbsentReportsList,
  listAbsentReports,
  listAbsentReportsForWindow,
  shiftAbsentHistoryWindow,
  type AbsentHistoryWindow,
} from './absentReports.js';
import { ABSENT_TRACKING_START } from './attendanceAbsent.js';
import {
  canUseTasks,
  ensureTasksFeature,
  ensureTasksTestersDefaults,
  formatTasksFeatureStatus,
  isTasksEnabled,
  setTasksEnabled,
} from './features.js';
import { ensureControlOwner } from './owner.js';
import {
  clearTaskPointsRule,
  formatLedgerLines,
  formatPointsRuleHint,
  getTaskPointsRule,
  listEmployeeBalances,
  listLedgerForUser,
  listPointsBranchesForType,
  listPointsWorksForBranch,
  parsePointsAmount,
  reverseAttendancePointsForDay,
  setTaskPointsRule,
} from './points.js';
import {
  clearTodayAttendanceForUser,
  getCompletionForDate,
  getEmployee,
  getTodayWorkBranch,
  getZonedParts,
  hasCompletedAttendanceToday,
  listEmployees,
} from './attendance.js';
import {
  resolveCameraPublicUrlForAttendance,
  runAttendanceReminderPass,
  sendAttendanceReminderToUser,
} from './attendanceScheduler.js';
import { loadEnvKey } from './env.js';
import { getUserActiveWork, releaseUserActiveWorks } from './erakekan.js';
import {
  acceptPointMember,
  applyOwnerAssignedDisplayName,
  backfillPointMemberNames,
  getPointMember,
  listPointMembers,
  parseOwnerAssignedName,
  pointMemberDisplayLabel,
  rejectPointMember,
  removePointMember,
  reapprovePointMember,
} from './pointMembers.js';
import {
  clearControlSession,
  clearPointSession,
  getControlSession,
  setControlSession,
} from './sessions.js';
import { readLinkedGroup } from './store.js';
import {
  formatTaskDurationLabel,
  parseTaskDuration,
  TASK_DURATION_PROMPT,
} from './taskDuration.js';
import type { BotProfile, TelegramUpdate } from './types.js';

function controlHelp(controlUsername: string, mainUsername: string | null): string {
  return [
    `بۆتی زانیاری @${controlUsername}`,
    'ئەرک زیاد بکە، پاشان چەند دانە هەڵبژێرە و بنێرە بۆ بۆتی پۆینت.',
    mainUsername ? `بۆتی پۆینت: @${mainUsername}` : 'بۆتی پۆینت: دانەنراوە',
    '',
    `1) ${BTN.branches} — زیادکردن/سڕینەوەی لق`,
    `2) ${BTN.erakekan} — زیادکردنی ئەرک (پاش ناونان: ${BTN.taskTypeMandatory} یان ${BTN.taskTypeOptional}، پاشان ماوە)`,
    `3) ${BTN.changeTaskType} — گۆڕینی جۆری ئەرکی هەبوو`,
    `    ${BTN.taskDuration} — دانان/گۆڕینی ماوەی ئەرک (10 خولەک، یان 2:30:00)`,
    `4) ${BTN.assign} — ناردنی چەند ئەرک بۆ پۆینت (بەپێی لق)`,
    `5) ${BTN.revoke} — هەڵوەشاندنەوەی ئەرکی بەهەڵە نێردراو (لە پۆینت لادەچێت)`,
    `6) ${BTN.renewAttendance} — نوێکردنەوەی سێڵفی ئامادەبوونی ئەمڕۆ بۆ کارمەندێک`,
    `7) ${BTN.sendAttendanceReminder} — ناردنی بیرخستنەوەی ئامادەبوون (تاقیکردنەوە / هەموو)`,
    `8) ${BTN.pointMembers} — قبوڵکردن / لابردنی ئەندامانی بۆتی پۆینت`,
    `9) ${BTN.points} — دانانی خاڵ / بینینی خاڵی کارمەندان`,
    `10) ${BTN.afternoonShift} — خشتەی دەوامی ٤:٠٠ بۆ کارمەند (بیرخستنەوە ٣:٥٥)`,
    `11) ${BTN.latenessChart} — خشتەی دواکەوتنی هەفتەیی (وێنە + خشتە)`,
    `12) ${BTN.absenteesHistory} — مێژووی غایبان، یەک مانگ لە جارێک (یەکەم ماوە ${ABSENT_TRACKING_START} تا ١ی مانگی داهاتوو)`,
    `13) ${BTN.adjustAttendance} — ڕێکخستنی کاتی ئامادەبوون (سێڵفی لەبیرچوو)`,
    `14) ${BTN.features} — کردنەوە/کوژاندنەوەی ئەرکەکانی پۆینت بۆ کارمەندان (پێشوەخت کوژاوە)`,
    '',
    `جۆرەکان: ${BTN.taskTypeMandatory} پێش ئارەزوومەندانە دەردەکەوێت لە پۆینت.`,
    'لە پۆینت: وەرگرتن → وێنەی پێش (قبوڵ) → تەواوبوونی ئەرک → وێنەی دوای (داخستن)',
    'خاڵ: ئارەزوومەندانە = +خاڵ کاتێک تەواو بێت؛ پێویست = -خاڵ ئەگەر تا کۆتایی ڕۆژ تەواونەکرێت.',
  ].join('\n');
}

const LEGACY_TYPE_BUTTONS = new Set(['زیادکردنی جۆر', 'سڕینەوەی جۆر']);

function branchNamesText(): string {
  const branches = listBranches();
  if (branches.length === 0) return 'هیچ لقێک نییە. سەرەتا لق زیاد بکە.';
  return branches.map((branch) => `• ${branch.name}`).join('\n');
}

function onlyBranchName(): string | null {
  const branches = listBranches();
  return branches.length === 1 ? branches[0]!.name : null;
}

export class ControlTelegramBot {
  constructor(
    private readonly api: TelegramApi,
    private readonly profile: BotProfile,
    private readonly mainBotUsername: string | null,
    /** Point bot API — used to DM employees when an in-progress task is revoked. */
    private readonly mainApi: TelegramApi | null = null
  ) {}

  async handleUpdate(update: TelegramUpdate): Promise<void> {
    if (update.callback_query) {
      await this.handleCallback(update);
      return;
    }

    const message = update.message;
    if (!message?.text || !message.from) return;

    if (message.chat.type !== 'private') {
      await this.api.sendMessage(
        message.chat.id,
        'ئەم بۆتە تەنها چاتی تایبەتی قبوڵ دەکات. چاتێکی تایبەتی بکەرەوە.'
      );
      return;
    }

    const access = ensureControlOwner(message.from.id, message.from.username);
    if (!access.allowed) {
      await this.api.sendMessage(message.chat.id, 'تەنها خاوەنی کۆنتڕۆڵ دەتوانێت ئەرکەکان بەڕێوەببات.');
      return;
    }

    const chatId = message.chat.id;
    const text = message.text.trim();
    const userId = message.from.id;
    const session = getControlSession(userId);

    if (text === '/start' || text === '/help' || text === BTN.help) {
      const claimed = access.claimedNow ? '\n\nئێستا تۆ خاوەنی کۆنتڕۆڵی ئەم بۆتەیت.' : '';
      clearControlSession(userId);
      await this.api.sendMessage(
        chatId,
        `${controlHelp(this.profile.username, this.mainBotUsername)}${claimed}`,
        { reply_markup: controlHomeKeyboard() }
      );
      return;
    }

    if (text === '/status') {
      const linked = readLinkedGroup();
      const stats = countStats();
      await this.api.sendMessage(
        chatId,
        [
          this.mainBotUsername ? `بۆتی پۆینت: @${this.mainBotUsername}` : 'بۆتی پۆینت: دانەنراوە',
          linked ? `گرووپی بەستراو: ${linked.title}` : 'گرووپی بەستراو: نییە',
          `لقەکان: ${stats.branches}`,
          `ئەرکەکان: ${stats.works}`,
          `نەنێردراو: ${stats.listed}`,
          `کراوە بۆ پۆینت: ${stats.open}`,
          `چالاک: ${stats.active}`,
          `تەواوکراو: ${stats.completed}`,
          stats.revoked ? `هەڵوەشێنراو: ${stats.revoked}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        { reply_markup: controlHomeKeyboard() }
      );
      return;
    }

    if (text === BTN.back) {
      if (session.kind === 'await_point_member_name') {
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          session.purpose === 'approve'
            ? 'قبوڵکردن هەڵوەشایەوە — داواکاری هێشتا چاوەڕوانە.'
            : 'گۆڕینی ناو هەڵوەشایەوە.',
          { reply_markup: controlHomeKeyboard() }
        );
        return;
      }
      clearControlSession(userId);
      await this.api.sendMessage(chatId, 'گەڕایتەوە بۆ مێنووی سەرەکی.', {
        reply_markup: controlHomeKeyboard(),
      });
      return;
    }

    if (text === BTN.branches || text === '/branches' || text === '/لقەکان') {
      clearControlSession(userId);
      await this.api.sendMessage(
        chatId,
        `${formatBranchesSection()}\n\nلق زیاد بکە، پاشان ئەرکەکان لەژێر ئەو لقە دابنێ.`,
        { reply_markup: controlBranchesKeyboard() }
      );
      return;
    }

    if (text === BTN.listBranches) {
      clearControlSession(userId);
      await this.api.sendMessage(chatId, formatBranchesSection(), {
        reply_markup: controlBranchesKeyboard(),
      });
      return;
    }

    if (text === BTN.addBranch) {
      setControlSession(userId, { kind: 'await_branch_name' });
      await this.api.sendMessage(chatId, 'ناوی لقەکە بنووسە (نموونە: A، B، سلێمانی):', {
        reply_markup: controlBranchesKeyboard(),
      });
      return;
    }

    if (text === BTN.removeBranch) {
      setControlSession(userId, { kind: 'await_remove_branch_name' });
      await this.api.sendMessage(chatId, `ناوی لقەکە بنووسە بۆ سڕینەوە:\n${branchNamesText()}`, {
        reply_markup: controlBranchesKeyboard(),
      });
      return;
    }

    if (text === BTN.erakekan || text === '/erakekan' || text === '/ئەرکەکان') {
      clearControlSession(userId);
      await this.sendErakekanListing(chatId, {
        footer: `ئەرک زیاد بکە، پاشان «${BTN.assign}» بۆ ناردن بۆ پۆینت.`,
      });
      return;
    }

    if (text === BTN.list || text === '/list') {
      clearControlSession(userId);
      await this.sendErakekanListing(chatId);
      return;
    }

    if (text === BTN.assign || text === '/assign') {
      await this.startAssignFlow(chatId, userId);
      return;
    }

    if (text === BTN.revoke || text === '/revoke') {
      await this.startRevokeFlow(chatId, userId);
      return;
    }

    if (text === BTN.renewAttendance || text === '/renew_attendance') {
      clearControlSession(userId);
      await this.startRenewAttendanceFlow(chatId);
      return;
    }

    if (text === BTN.sendAttendanceReminder || text === '/send_attendance_reminder') {
      clearControlSession(userId);
      await this.startSendReminderFlow(chatId, userId);
      return;
    }

    if (text === BTN.pointMembers || text === '/point_members' || text === '/members') {
      clearControlSession(userId);
      await this.showPointMembersHome(chatId);
      return;
    }

    if (
      text === BTN.afternoonShift ||
      text === '/afternoon_shift' ||
      text === '/shift' ||
      text === '/دەوامی٤'
    ) {
      clearControlSession(userId);
      await this.showShiftScheduleHome(chatId);
      return;
    }

    if (
      text === BTN.latenessChart ||
      text === '/lateness' ||
      text === '/late_chart' ||
      text === '/دواکەوتن'
    ) {
      clearControlSession(userId);
      await this.showLatenessChart(chatId);
      return;
    }

    if (
      text === BTN.absenteesHistory ||
      text === '/absentees' ||
      text === '/absent_history' ||
      text === '/غایبان'
    ) {
      clearControlSession(userId);
      await this.showAbsenteesHistory(chatId);
      return;
    }

    if (
      text === BTN.adjustAttendance ||
      text === '/adjust_attendance' ||
      text === '/fix_time' ||
      text === '/ڕێکخستنی_کات'
    ) {
      clearControlSession(userId);
      await this.showAdjustAttendanceHome(chatId);
      return;
    }

    if (text === BTN.features || text === '/features' || text === '/tasks_flag') {
      clearControlSession(userId);
      ensureTasksFeature();
      ensureTasksTestersDefaults();
      await this.api.sendMessage(chatId, formatTasksFeatureStatus(), {
        reply_markup: controlTasksFeatureInlineKeyboard(isTasksEnabled()),
      });
      return;
    }

    if (text === BTN.points || text === '/points') {
      clearControlSession(userId);
      await this.api.sendMessage(
        chatId,
        [
          'حسابی خاڵەکان',
          `• ${BTN.pointsSet} — پێویست یان ئارەزوومەندانە هەڵبژێرە، ئەرک هەڵبژێرە، ژمارە بنووسە`,
          `• ${BTN.pointsEmployees} — کۆی خاڵ و جووڵەکانی هەر کارمەند`,
          '',
          'ئارەزوومەندانە: +خاڵ کاتێک ئەرک تەواو بێت.',
          'پێویست: -خاڵ ئەگەر تا ٢٣:٠٠ (کاتی بەغدا) تەواونەکرێت.',
        ].join('\n'),
        { reply_markup: controlPointsKeyboard() }
      );
      return;
    }

    if (text === BTN.pointsSet) {
      clearControlSession(userId);
      await this.api.sendMessage(chatId, 'جۆری ئەرک هەڵبژێرە بۆ دانانی خاڵ:', {
        reply_markup: controlPointsTypeInlineKeyboard(),
      });
      return;
    }

    if (text === BTN.pointsEmployees) {
      clearControlSession(userId);
      await this.showPointsEmployees(chatId);
      return;
    }

    if (session.kind === 'await_adjust_attendance_time') {
      if (text === BTN.back || text === '/cancel') {
        clearControlSession(userId);
        await this.api.sendMessage(chatId, 'ڕێکخستنی کات هەڵوەشایەوە.', {
          reply_markup: controlHomeKeyboard(),
        });
        return;
      }
      const parsedTime = parseHhMmSs(text);
      if (!parsedTime) {
        await this.api.sendMessage(
          chatId,
          'کات نادروستە. نموونە بنووسە: `09:16:11` یان `08:55` (کاتی بەغدا).',
          { reply_markup: controlHomeKeyboard() }
        );
        return;
      }
      await this.applyAdjustAttendanceTime(chatId, userId, session, parsedTime);
      return;
    }

    if (session.kind === 'await_point_member_name') {
      if (
        text === BTN.back ||
        text === BTN.cancelRevoke ||
        text === '/cancel' ||
        text === 'cancel'
      ) {
        clearControlSession(userId);
        const pendingNote =
          session.purpose === 'approve'
            ? 'قبوڵکردن هەڵوەشایەوە — داواکاری هێشتا چاوەڕوانە.'
            : 'گۆڕینی ناو هەڵوەشایەوە.';
        await this.api.sendMessage(chatId, pendingNote, {
          reply_markup: controlHomeKeyboard(),
        });
        if (session.purpose === 'rename') {
          await this.showPointMembersHome(chatId);
        }
        return;
      }
      const parsedName = parseOwnerAssignedName(text);
      if (!parsedName.ok) {
        await this.api.sendMessage(chatId, parsedName.error);
        return;
      }
      const summary = await this.finishPointMemberNameEntry(
        chatId,
        userId,
        session.userId,
        parsedName.name,
        session.purpose
      );
      await this.api.sendMessage(chatId, summary, {
        reply_markup: controlHomeKeyboard(),
      });
      if (session.purpose === 'rename' || session.purpose === 'approve') {
        await this.showPointMembersHome(chatId);
      }
      return;
    }

    if (session.kind === 'await_points_value') {
      if (text === BTN.pointsClear || text === '0' || text === '٠') {
        clearTaskPointsRule(session.branchId, session.workId);
        clearControlSession(userId);
        await this.api.sendMessage(chatId, 'خاڵی ئەرک سڕایەوە.', {
          reply_markup: controlPointsKeyboard(),
        });
        return;
      }
      const amount = parsePointsAmount(text);
      if (amount == null || amount < 1) {
        await this.api.sendMessage(
          chatId,
          'ژمارەیەکی دروست بنووسە (١–٩٩٩٩٩)، یان ٠ بۆ سڕینەوە.',
          { reply_markup: controlPointsKeyboard() }
        );
        return;
      }
      try {
        const rule = setTaskPointsRule(session.branchId, session.workId, amount, userId);
        const found = findBranch(session.branchId);
        const work = found?.works.find((entry) => entry.id === session.workId);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          [
            '✅ خاڵ پاشەکەوت کرا',
            work ? `ئەرک: ${work.title}` : '',
            found ? `لق: ${found.name}` : '',
            work ? formatPointsRuleHint(work.taskType, rule.points) : `خاڵ: ${rule.points}`,
          ]
            .filter(Boolean)
            .join('\n'),
          { reply_markup: controlPointsKeyboard() }
        );
      } catch (error: any) {
        clearControlSession(userId);
        await this.api.sendMessage(chatId, error.message || 'دانانی خاڵ سەرنەکەوت', {
          reply_markup: controlPointsKeyboard(),
        });
      }
      return;
    }

    if (LEGACY_TYPE_BUTTONS.has(text)) {
      clearControlSession(userId);
      await this.api.sendMessage(
        chatId,
        'دوگمەی جۆر لابرا.\n/start بنێرە بۆ نوێکردنەوەی مێنوو، پاشان زیادکردنی ئەرک بەکاربهێنە.',
        { reply_markup: controlHomeKeyboard() }
      );
      return;
    }

    if (text === BTN.addWork) {
      if (listBranches().length === 0) {
        await this.api.sendMessage(chatId, 'سەرەتا لقێک زیاد بکە لە بەشی لقەکان.', {
          reply_markup: controlHomeKeyboard(),
        });
        return;
      }
      const single = onlyBranchName();
      if (single) {
        setControlSession(userId, { kind: 'await_work_title', branchName: single });
        await this.api.sendMessage(
          chatId,
          `ئێستا لە دۆخی زیادکردنی ئەرکیت بۆ لقی "${single}".\nناوی ئەرک بنووسە.\nدەتوانیت چەند ئەرک لە دوای یەک بنووسیت.\nدوای زیادکردن، «${BTN.assign}» بەکاربهێنە بۆ ناردن بۆ پۆینت.`,
          { reply_markup: controlErakekanKeyboard() }
        );
        return;
      }
      setControlSession(userId, { kind: 'await_work_branch' });
      await this.api.sendMessage(chatId, `ئەرکەکە بۆ کام لقە؟ ناوی لق بنووسە:\n${branchNamesText()}`, {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (text === BTN.removeWork) {
      const single = onlyBranchName();
      if (single) {
        const branch = findBranch(single);
        setControlSession(userId, { kind: 'await_remove_work_title', branchName: single });
        await this.api.sendMessage(
          chatId,
          branch?.works.length
            ? `ناوی ئەرکەکە بنووسە بۆ سڕینەوە لە لقی "${single}":\n${branch.works
                .map((work) => `• ${work.title}`)
                .join('\n')}`
            : `لقی "${single}" ئەرکی نییە.`,
          { reply_markup: controlErakekanKeyboard() }
        );
        return;
      }
      setControlSession(userId, { kind: 'await_remove_work_branch' });
      await this.api.sendMessage(chatId, `ئەرک لە کام لق بسڕدرێتەوە؟\n${branchNamesText()}`, {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (text === BTN.taskDuration) {
      if (listBranches().every((branch) => branch.works.length === 0)) {
        await this.api.sendMessage(chatId, 'سەرەتا ئەرک زیاد بکە.', {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      const single = onlyBranchName();
      if (single) {
        const branch = findBranch(single);
        if (!branch?.works.length) {
          await this.api.sendMessage(chatId, `لقی "${single}" ئەرکی نییە.`, {
            reply_markup: controlErakekanKeyboard(),
          });
          return;
        }
        clearControlSession(userId);
        await this.api.sendMessage(chatId, `ئەرکێک هەڵبژێرە بۆ دانانی ماوە (لق: ${single}):`, {
          reply_markup: controlDurationWorksInlineKeyboard(branch),
        });
        return;
      }
      setControlSession(userId, { kind: 'await_duration_branch' });
      await this.api.sendMessage(chatId, 'ماوەی ئەرک لە کام لق دابنرێت؟', {
        reply_markup: controlDurationBranchesInlineKeyboard(listBranches()),
      });
      return;
    }

    if (text === BTN.changeTaskType) {
      if (listBranches().length === 0) {
        await this.api.sendMessage(chatId, 'سەرەتا لق و ئەرک زیاد بکە.', {
          reply_markup: controlHomeKeyboard(),
        });
        return;
      }
      const single = onlyBranchName();
      if (single) {
        const branch = findBranch(single);
        if (!branch?.works.length) {
          await this.api.sendMessage(chatId, `لقی "${single}" ئەرکی نییە.`, {
            reply_markup: controlErakekanKeyboard(),
          });
          return;
        }
        clearControlSession(userId);
        await this.api.sendMessage(chatId, `ئەرکێک هەڵبژێرە بۆ گۆڕینی جۆر (لق: ${single}):`, {
          reply_markup: controlChangeTaskTypeInlineKeyboard(branch),
        });
        return;
      }
      setControlSession(userId, { kind: 'await_change_type_branch' });
      await this.api.sendMessage(chatId, `جۆری ئەرک لە کام لق بگۆڕدرێت؟\n${branchNamesText()}`, {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (session.kind === 'await_assign_branch') {
      const branch = findBranch(text);
      if (!branch) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      await this.openAssignPicker(chatId, userId, branch.id);
      return;
    }

    if (session.kind === 'await_branch_name') {
      try {
        const branch = addBranch(text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `لقی "${branch.name}" زیاد کرا.\nئێستا دەتوانیت ئەرکی لەژێر ئەم لقە زیاد بکەیت.`,
          { reply_markup: controlBranchesKeyboard() }
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'زیادکردنی لق سەرنەکەوت');
      }
      return;
    }

    if (session.kind === 'await_remove_branch_name') {
      try {
        const removed = removeBranch(text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `لقی "${removed.name}" و هەموو ئەرکەکانی سڕانەوە.`,
          { reply_markup: controlBranchesKeyboard() }
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'سڕینەوە سەرنەکەوت');
      }
      return;
    }

    if (session.kind === 'await_work_branch') {
      if (!findBranch(text)) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      setControlSession(userId, { kind: 'await_work_title', branchName: text });
      await this.api.sendMessage(
        chatId,
        `ناوی ئەرکەکە بنووسە بۆ لقی "${text}" (نموونە: بڕینی قوماش A):`
      );
      return;
    }

    if (session.kind === 'await_work_title') {
      const title = text.trim();
      if (!title) {
        await this.api.sendMessage(chatId, 'ناوی ئەرک پێویستە — دووبارە بنووسە.');
        return;
      }
      setControlSession(userId, {
        kind: 'await_work_type',
        branchName: session.branchName,
        title,
      });
      try {
        await this.api.sendMessage(
          chatId,
          [
            `ناو: ${title}`,
            `لق: ${session.branchName}`,
            '',
            'جۆری ئەرک هەڵبژێرە:',
            `• ${BTN.taskTypeMandatory} — لە پۆینت پێش ئارەزوومەندانە دەردەکەوێت`,
            `• ${BTN.taskTypeOptional} — ئارەزوومەندانە`,
          ].join('\n'),
          { reply_markup: controlTaskTypeKeyboard() }
        );
      } catch (error) {
        // Don't leave the user stuck in await_work_type without the chooser keyboard.
        setControlSession(userId, {
          kind: 'await_work_title',
          branchName: session.branchName,
        });
        console.error('[control] type-chooser send failed; rolled back to await_work_title', error);
        await this.api.sendMessage(
          chatId,
          'نەتوانرا مێنووی جۆر بنێردرێت (هەڵەی تۆڕ). دووبارە ناوی ئەرک بنووسە، یان «گەڕانەوە».',
          { reply_markup: controlErakekanKeyboard() }
        );
      }
      return;
    }

    if (session.kind === 'await_work_type') {
      // If the type chooser never arrived (network blip), accept a new title as re-entry.
      if (
        text !== BTN.taskTypeMandatory &&
        text !== BTN.taskTypeOptional &&
        text !== BTN.back &&
        text !== BTN.addWork &&
        text !== BTN.list &&
        text !== BTN.assign
      ) {
        setControlSession(userId, {
          kind: 'await_work_type',
          branchName: session.branchName,
          title: text.trim(),
        });
        try {
          await this.api.sendMessage(
            chatId,
            [
              `ناو: ${text.trim()}`,
              `لق: ${session.branchName}`,
              '',
              'جۆری ئەرک هەڵبژێرە:',
              `• ${BTN.taskTypeMandatory}`,
              `• ${BTN.taskTypeOptional}`,
            ].join('\n'),
            { reply_markup: controlTaskTypeKeyboard() }
          );
        } catch (error) {
          setControlSession(userId, {
            kind: 'await_work_title',
            branchName: session.branchName,
          });
          console.error('[control] type-chooser resend failed', error);
          await this.api.sendMessage(
            chatId,
            'نەتوانرا مێنووی جۆر بنێردرێت. دووبارە ناوی ئەرک بنووسە، یان «گەڕانەوە».',
            { reply_markup: controlErakekanKeyboard() }
          );
        }
        return;
      }
      if (text !== BTN.taskTypeMandatory && text !== BTN.taskTypeOptional) {
        await this.api.sendMessage(
          chatId,
          `تکایە ${BTN.taskTypeMandatory} یان ${BTN.taskTypeOptional} هەڵبژێرە.`,
          { reply_markup: controlTaskTypeKeyboard() }
        );
        return;
      }
      const taskType = parseTaskType(text);
      setControlSession(userId, {
        kind: 'await_work_duration',
        branchName: session.branchName,
        title: session.title,
        taskType,
      });
      await this.api.sendMessage(
        chatId,
        [
          `ناو: ${session.title}`,
          `لق: ${session.branchName}`,
          `جۆر: ${taskTypeLabel(taskType)}`,
          '',
          TASK_DURATION_PROMPT,
        ].join('\n'),
        { reply_markup: controlErakekanKeyboard() }
      );
      return;
    }

    if (session.kind === 'await_work_duration') {
      const seconds = parseTaskDuration(text);
      if (seconds == null) {
        await this.api.sendMessage(
          chatId,
          `ماوەکە تێنەگەیشتم.\n\n${TASK_DURATION_PROMPT}`,
          { reply_markup: controlErakekanKeyboard() }
        );
        return;
      }
      try {
        const result = addWork(session.branchName, session.title, '', session.taskType, seconds);
        setControlSession(userId, {
          kind: 'await_work_title',
          branchName: session.branchName,
        });
        const duration = formatTaskDurationLabel(result.work.durationSeconds);
        await this.api.sendMessage(
          chatId,
          [
            '✅ ئەرک زیاد کرا (هێشتا لە پۆینت دەرناکەوێت)',
            `لق: ${result.branch.name}`,
            `ئەرک: ${result.work.title}`,
            `جۆر: ${taskTypeLabel(result.work.taskType)}`,
            duration || 'ماوە: دانەنراوە',
            '',
            'ئەرکی داهاتوو بنووسە، یان «گەڕانەوە».',
            `بۆ دەرکەوتن لە پۆینت: «${BTN.assign}» → لق → هەڵبژاردنی چەند ئەرک.`,
          ].join('\n'),
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        setControlSession(userId, {
          kind: 'await_work_title',
          branchName: session.branchName,
        });
        await this.api.sendMessage(
          chatId,
          `${error.message || 'زیادکردنی ئەرک سەرنەکەوت'}\n\nدووبارە ناوی ئەرک بنووسە، یان «گەڕانەوە» دابگرە.`,
          { reply_markup: controlErakekanKeyboard() }
        );
      }
      return;
    }

    if (session.kind === 'await_duration_branch') {
      const branch = findBranch(text);
      if (!branch) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      if (branch.works.length === 0) {
        await this.api.sendMessage(chatId, `لقی "${branch.name}" ئەرکی نییە.`, {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      clearControlSession(userId);
      await this.api.sendMessage(chatId, `ئەرکێک هەڵبژێرە بۆ دانانی ماوە (لق: ${branch.name}):`, {
        reply_markup: controlDurationWorksInlineKeyboard(branch),
      });
      return;
    }

    if (session.kind === 'await_work_duration_edit') {
      const seconds = parseTaskDuration(text);
      if (seconds == null) {
        await this.api.sendMessage(chatId, `ماوەکە تێنەگەیشتم.\n\n${TASK_DURATION_PROMPT}`);
        return;
      }
      try {
        const result = setWorkDuration(session.branchId, session.workId, seconds);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          [
            '✅ ماوەی ئەرک نوێکرایەوە',
            `لق: ${result.branch.name}`,
            `ئەرک: ${result.work.title}`,
            formatTaskDurationLabel(result.work.durationSeconds) || 'ماوە: دانەنراوە',
          ].join('\n'),
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'دانانی ماوە سەرنەکەوت', {
          reply_markup: controlErakekanKeyboard(),
        });
      }
      return;
    }

    if (session.kind === 'await_change_type_branch') {
      const branch = findBranch(text);
      if (!branch) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      if (branch.works.length === 0) {
        clearControlSession(userId);
        await this.api.sendMessage(chatId, `لقی "${branch.name}" ئەرکی نییە.`, {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      clearControlSession(userId);
      await this.api.sendMessage(chatId, `ئەرکێک هەڵبژێرە بۆ گۆڕینی جۆر (لق: ${branch.name}):`, {
        reply_markup: controlChangeTaskTypeInlineKeyboard(branch),
      });
      return;
    }

    if (session.kind === 'await_remove_work_branch') {
      const branch = findBranch(text);
      if (!branch) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      setControlSession(userId, { kind: 'await_remove_work_title', branchName: text });
      await this.api.sendMessage(
        chatId,
        branch.works.length
          ? `ناوی ئەرکەکە بنووسە:\n${branch.works.map((work) => `• ${work.title}`).join('\n')}`
          : `لقی "${branch.name}" ئەرکی نییە.`
      );
      return;
    }

    if (session.kind === 'await_remove_work_title') {
      try {
        const result = removeWork(session.branchName, text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `ئەرکی "${result.work.title}" لە لقی "${result.branch.name}" سڕایەوە.`,
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        clearControlSession(userId);
        await this.api.sendMessage(chatId, error.message || 'سڕینەوە سەرنەکەوت', {
          reply_markup: controlErakekanKeyboard(),
        });
      }
      return;
    }

    const waiting =
      session.kind === 'idle'
        ? 'هیچ هەنگاوێکی چاوەڕوانکراو نییە.'
        : `چاوەڕوانی تۆم: ${session.kind}`;
    await this.api.sendMessage(
      chatId,
      `نەزانرا.\n${waiting}\n\n/start بنێرە، یان دوگمەی "${BTN.erakekan}" دابگرە.`,
      { reply_markup: controlHomeKeyboard() }
    );
  }

  private async startRenewAttendanceFlow(chatId: number) {
    const employees = listEmployees().slice().sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
    if (employees.length === 0) {
      await this.api.sendMessage(
        chatId,
        'هیچ کارمەندێک تۆمار نەکراوە — سەرەتا لە بۆتی پۆینت /start بکەن.',
        { reply_markup: controlErakekanKeyboard() }
      );
      return;
    }
    const { localDate } = getZonedParts();
    const rows = employees.slice(0, 40).map((employee) => ({
      userId: employee.userId,
      name: employee.name,
      doneToday: hasCompletedAttendanceToday(employee.userId),
    }));
    await this.api.sendMessage(
      chatId,
      [
        'نوێکردنەوەی ئامادەبوون (سێڵفی ئەمڕۆ)',
        `ڕۆژ (کاتی بەغدا): ${localDate}`,
        'کارمەندێک هەڵبژێرە — سێڵفی ئەمڕۆ و لقی ئەمڕۆی دەسڕێتەوە تا دووبارە بنێرێت.',
      ].join('\n'),
      { reply_markup: controlRenewAttendanceEmployeesInlineKeyboard(rows) }
    );
  }

  private async renewAttendanceForEmployee(targetUserId: number): Promise<string> {
    const employee = getEmployee(targetUserId);
    const cleared = clearTodayAttendanceForUser(targetUserId);
    const points = reverseAttendancePointsForDay(targetUserId, cleared.localDate);
    let dmOk = false;
    if (this.mainApi) {
      try {
        await this.mainApi.sendMessage(
          targetUserId,
          [
            '🔄 ئامادەبوونی ئەمڕۆت نوێکرایەوە لەلایەن بەڕێوەبەرەوە.',
            'دەتوانیت دووبارە سێڵفی بنێریت (دوگمەی ئامادەبوون / کامێرا).',
          ].join('\n')
        );
        dmOk = true;
      } catch (error) {
        console.error('[control] renew-attendance employee DM failed', error);
      }
    }
    return [
      `✅ ئامادەبوونی ئەمڕۆ نوێکرایەوە`,
      `کارمەند: ${employee?.name || targetUserId}`,
      `ڕۆژ: ${cleared.localDate}`,
      cleared.clearedCompletion
        ? '· سێڵفی ئەمڕۆ سڕایەوە (لەگەڵ هەڵبژاردنی لق).'
        : '· سێڵفی ئەمڕۆ نەبوو — هیچ تۆمارێک نەسڕایەوە.',
      cleared.clearedPending > 0 ? `· ${cleared.clearedPending} پۆستی چاوەڕوان سڕایەوە.` : null,
      points.removed > 0
        ? `· ${points.removed} خاڵی ئامادەبوون گەڕێنرایەوە (Δ ${points.balanceDelta}).`
        : '· هیچ خاڵی ئامادەبوون بۆ ئەمڕۆ نەبوو.',
      this.mainApi
        ? dmOk
          ? '· کارمەند ئاگادار کرا.'
          : '· ئاگادارکردنەوەی کارمەند سەرنەکەوت (چات نەدۆزرایەوە / بلۆک).'
        : '· بۆتی پۆینت بەردەست نییە بۆ ئاگادارکردنەوە.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private reminderSchedulerOptions() {
    const botToken = loadEnvKey('TELEGRAM_BOT_TOKEN');
    if (!this.mainApi || !botToken) return null;
    return {
      api: this.mainApi,
      botToken,
      resolvePublicCameraUrl: () => resolveCameraPublicUrlForAttendance(),
    };
  }

  private async showShiftScheduleHome(chatId: number, messageId?: number) {
    const approved = listPointMembers('approved');
    const rows = approved.map((member) => {
      const schedule = getShiftSchedule(member.userId);
      return {
        userId: member.userId,
        name: pointMemberDisplayLabel(member),
        hasSchedule: Boolean(schedule),
        daysLabel: schedule
          ? `${schedule.daysPerWeek}ڕ · ${formatWeekdaysKu(schedule.weekdays)}`
          : undefined,
      };
    });
    const text = [
      'دەوامی ٤:٠٠ ی دوای نیوەڕۆ',
      'کارمەندێک هەڵبژێرە بۆ دانان / بینین / گۆڕین / سڕینەوەی خشتە.',
      '',
      'لەو ڕۆژانەی هەڵدەبژێردرێن: بیرخستنەوە ٣:٥٥، دەوام ٤:٠٠ (کاتی بەغدا).',
      'لەو ڕۆژانە بیرخستنەوەی بەیانی (٨:٥٥ / هەینی ٩:٢٥) نانێردرێت.',
      'ڕۆژەکانی تر وەک خۆیان دەمێننەوە.',
      '',
      approved.length === 0
        ? 'هیچ ئەندامێکی قبوڵکراو لە بۆتی پۆینت نییە.'
        : `ژمارەی ئەندامان: ${approved.length}`,
    ].join('\n');
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, {
        reply_markup: controlShiftEmployeesInlineKeyboard(rows),
      });
      return;
    }
    await this.api.sendMessage(chatId, text, {
      reply_markup: controlShiftEmployeesInlineKeyboard(rows),
    });
  }

  private async showShiftEmployeeCard(chatId: number, targetUserId: number, messageId?: number) {
    const member = getPointMember(targetUserId);
    if (!member || member.status !== 'approved') {
      const msg = 'ئەندام نەدۆزرایەوە یان قبوڵ نەکراوە.';
      if (messageId != null) await this.api.editMessageText(chatId, messageId, msg);
      else await this.api.sendMessage(chatId, msg, { reply_markup: controlHomeKeyboard() });
      return;
    }
    const schedule = getShiftSchedule(targetUserId);
    const name = pointMemberDisplayLabel(member);
    const lines = [
      `کارمەند: ${name}`,
      `ناسنامە: ${targetUserId}`,
      '',
      schedule
        ? ['خشتەی ئێستا:', formatShiftScheduleSummary(schedule)].join('\n')
        : 'خشتە دانەنراوە — هێشتا دەوامی بەیانیی ئاسایی.',
    ];
    const text = lines.join('\n');
    const markup = controlShiftEmployeeActionsInlineKeyboard(targetUserId, Boolean(schedule));
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      return;
    }
    await this.api.sendMessage(chatId, text, { reply_markup: markup });
  }

  private shiftWeekdayPickerText(opts: {
    name: string;
    daysPerWeek: number;
    selected: number[];
  }): string {
    return [
      'هەڵبژاردنی ڕۆژەکانی دەوامی ٤:٠٠',
      `کارمەند: ${opts.name}`,
      `پێویستە ${opts.daysPerWeek} ڕۆژ هەڵبژێریت (ئێستا ${opts.selected.length}).`,
      opts.selected.length
        ? `هەڵبژێردراو: ${formatWeekdaysKu(opts.selected)}`
        : 'هەڵبژێردراو: هیچ',
      '',
      'ڕۆژەکان دابگرە بۆ هەڵبژاردن/لابردن، پاشان پاشەکەوت بکە.',
    ].join('\n');
  }

  private absentHistoryNav(window: AbsentHistoryWindow, today: string) {
    const first = firstAbsentHistoryWindow();
    const next = shiftAbsentHistoryWindow(window, 1);
    return {
      canGoPrev: window.startDate > first.startDate,
      canGoNext: Boolean(next && next.startDate <= today),
    };
  }

  private async showAbsenteesHistory(
    chatId: number,
    opts?: { startDate?: string; messageId?: number }
  ) {
    const today = getZonedParts().localDate;
    const current = currentAbsentHistoryWindow(today);
    const requested = opts?.startDate
      ? absentHistoryWindowByStart(opts.startDate)
      : current;
    const window = requested || current;
    if (window.startDate > current.startDate) {
      await this.api.sendMessage(chatId, 'ناتوانیت بچیتە مانگی داهاتوو.', {
        reply_markup: controlHomeKeyboard(),
      });
      return;
    }
    const reports = listAbsentReportsForWindow(window);
    const messages = formatAbsentHistoryMessages(reports, window);
    const nav = this.absentHistoryNav(window, today);
    const markup = controlAbsentHistoryInlineKeyboard({
      startDate: window.startDate,
      canGoPrev: nav.canGoPrev,
      canGoNext: nav.canGoNext,
    });

    if (opts?.messageId != null && messages.length === 1) {
      try {
        await this.api.editMessageText(chatId, opts.messageId, messages[0]!, {
          reply_markup: markup,
        });
        return;
      } catch {
        // fall through to a fresh message
      }
    }

    for (let i = 0; i < messages.length; i += 1) {
      const isLast = i === messages.length - 1;
      await this.api.sendMessage(chatId, messages[i]!, {
        reply_markup: isLast ? markup : undefined,
      });
    }
  }

  private async showLatenessChart(chatId: number, weekStart?: string) {
    const current = currentWeekRange();
    const week = weekStart ? weekRangeContaining(weekStart) : current;
    const chart = buildLatenessChart(buildWeeklyLatenessReport({ week }));
    const canGoNext = week.startDate < current.startDate;
    const markup = controlLatenessWeekInlineKeyboard({
      weekStart: week.startDate,
      canGoNext,
    });

    if (chart.imagePng) {
      try {
        await this.api.sendPhoto(chatId, chart.imagePng, {
          caption: chart.caption,
          filename: `lateness-${week.startDate}.png`,
          reply_markup: markup,
        });
        const historyNote = formatAbsentReportsList(
          listAbsentReports({ sinceDate: ABSENT_TRACKING_START, limit: 7 })
        );
        await this.api.sendMessage(chatId, [chart.text, '', historyNote].join('\n'), {
          reply_markup: controlHomeKeyboard(),
        });
        return;
      } catch (error) {
        console.error('[control] lateness chart photo failed', error);
      }
    } else if (chart.imageError) {
      console.warn('[control] lateness chart image unavailable:', chart.imageError);
    }

    const historyNote = formatAbsentReportsList(
      listAbsentReports({ sinceDate: ABSENT_TRACKING_START, limit: 7 })
    );
    await this.api.sendMessage(
      chatId,
      [
        chart.text,
        '',
        chart.imageError
          ? `(وێنە بەردەست نەبوو — خشتەی دەقی نیشان درا: ${chart.imageError})`
          : '',
        historyNote,
      ]
        .filter(Boolean)
        .join('\n'),
      { reply_markup: markup }
    );
  }

  private async showAdjustAttendanceHome(chatId: number, messageId?: number) {
    const approved = listPointMembers('approved');
    const rows = approved.map((member) => ({
      userId: member.userId,
      name: pointMemberDisplayLabel(member),
    }));
    const text = [
      'ڕێکخستنی کاتی ئامادەبوون',
      'بۆ کاتێک کارمەند لە کاتدا بووە بەڵام سێڵفی لەبیرچووە.',
      '',
      'کارمەندێک هەڵبژێرە → ڕۆژ → کاتی دروست (HH:MM، کاتی بەغدا).',
      'دواکەوتن دووبارە دەژمێردرێت (بەیانی / هەینی / ٤:٠٠).',
      approved.length === 0 ? 'هیچ ئەندامێکی قبوڵکراو نییە.' : `ژمارە: ${approved.length}`,
    ].join('\n');
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, {
        reply_markup: controlAdjustEmployeesInlineKeyboard(rows),
      });
      return;
    }
    await this.api.sendMessage(chatId, text, {
      reply_markup: controlAdjustEmployeesInlineKeyboard(rows),
    });
  }

  private async showAdjustAttendanceDates(
    chatId: number,
    targetUserId: number,
    messageId?: number
  ) {
    const member = getPointMember(targetUserId);
    const name = member ? pointMemberDisplayLabel(member) : String(targetUserId);
    const today = getZonedParts().localDate;
    const dates = recentLocalDates(8).map((localDate) => {
      const done = getCompletionForDate(targetUserId, localDate);
      const mark = done ? (done.late ? '⏱' : '✅') : '○';
      const time = done ? ` ${done.localTime.slice(0, 5)}` : '';
      const branch = done?.workBranchName ? ` · ${done.workBranchName}` : '';
      const todayTag = localDate === today ? ' (ئەمڕۆ)' : '';
      return {
        localDate,
        label: `${mark} ${localDate}${todayTag}${time}${branch}`,
      };
    });
    const text = [
      `ڕێکخستنی کات — ${name}`,
      'ڕۆژێک هەڵبژێرە (پێشوەخت ئەمڕۆ لە لیستدایە):',
    ].join('\n');
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, {
        reply_markup: controlAdjustDatesInlineKeyboard(targetUserId, dates),
      });
      return;
    }
    await this.api.sendMessage(chatId, text, {
      reply_markup: controlAdjustDatesInlineKeyboard(targetUserId, dates),
    });
  }

  private async promptAdjustAttendanceTime(
    chatId: number,
    ownerUserId: number,
    targetUserId: number,
    localDate: string,
    opts?: { branchId?: string; branchName?: string; creating?: boolean; messageId?: number }
  ) {
    const member = getPointMember(targetUserId);
    const name = member ? pointMemberDisplayLabel(member) : String(targetUserId);
    const existing = getCompletionForDate(targetUserId, localDate);
    setControlSession(ownerUserId, {
      kind: 'await_adjust_attendance_time',
      targetUserId,
      localDate,
      branchId: opts?.branchId || existing?.workBranchId || undefined,
      branchName: opts?.branchName || existing?.workBranchName || undefined,
      creating: Boolean(opts?.creating || !existing),
    });
    const isAbsent = Boolean(existing?.absent);
    const photoTakenLabel =
      existing && !isAbsent
        ? existing.originalLocalTime || existing.localTime
        : null;
    const lines = [
      existing
        ? isAbsent
          ? 'تۆماری ئێستا: غایب (دەتوانیت بیکەیتە ئامادەبوون).'
          : 'تۆماری ئێستا:'
        : 'هیچ تۆمارێک نییە — تۆماری نوێ دروست دەکرێت.',
      `کارمەند: ${name}`,
      `ڕۆژ: ${localDate}`,
      photoTakenLabel ? `📷 وێنە گیراوە لە: ${photoTakenLabel}` : null,
      existing && !isAbsent
        ? `🕒 کاتی تۆمارکراوی ئامادەبوون: ${existing.localTime} — ${existing.late ? 'دواکەوتوو' : 'لە کاتدا'}`
        : null,
      existing?.workBranchName || opts?.branchName
        ? `لق: ${existing?.workBranchName || opts?.branchName}`
        : null,
      existing?.photoPath && !isAbsent
        ? 'وێنەی سێڵفی دەمێنێتەوە (تەنها کات دەگۆڕدرێت).'
        : null,
      '',
      'کاتی دروستی ئامادەبوون بنووسە (HH:MM:SS یان HH:MM، کاتی بەغدا).',
      'نموونە: 09:16:11 یان 08:55 — دەکرێت پێش کاتی وێنەکە بێت.',
      'هەڵوەشاندنەوە: گەڕانەوە یان /cancel',
    ].filter(Boolean) as string[];
    const text = lines.join('\n');
    if (opts?.messageId != null) {
      await this.api.editMessageText(chatId, opts.messageId, text);
      await this.api.sendMessage(chatId, 'کاتەکە بنووسە:', {
        reply_markup: controlHomeKeyboard(),
      });
      return;
    }
    await this.api.sendMessage(chatId, text, { reply_markup: controlHomeKeyboard() });
  }

  private async applyAdjustAttendanceTime(
    chatId: number,
    ownerUserId: number,
    session: {
      targetUserId: number;
      localDate: string;
      branchId?: string;
      branchName?: string;
      creating?: boolean;
    },
    time: { hour: number; minute: number; second: number }
  ) {
    try {
      const result = adjustAttendanceCheckIn({
        targetUserId: session.targetUserId,
        localDate: session.localDate,
        hour: time.hour,
        minute: time.minute,
        second: time.second,
        ownerUserId,
        branchId: session.branchId,
        branchName: session.branchName,
      });
      clearControlSession(ownerUserId);

      let pointsNote = 'هیچ خاڵی ئامادەبوون نەگۆڕدرا.';
      if (result.previous?.late && !result.completion.late) {
        const points = reverseAttendancePointsForDay(
          session.targetUserId,
          session.localDate
        );
        pointsNote =
          points.removed > 0
            ? `خاڵی دواکەوتن گەڕێنرایەوە (${points.removed} جووڵە، Δ ${points.balanceDelta}).`
            : 'هیچ خاڵی دواکەوتن بۆ ئەم ڕۆژە نەبوو.';
      } else if (!result.previous?.late && result.completion.late) {
        pointsNote =
          'ئێستا دواکەوتووە — خاڵی پێویست لە کۆتایی ڕۆژ (ئەگەر چالاک بێت) دەژمێردرێت.';
      }

      let groupNote = 'گرووپی ئامادەبوون: نەگۆڕدرا.';
      try {
        const groupApi = this.mainApi;
        if (!groupApi) {
          groupNote = 'بۆتی پۆینت بەردەست نییە بۆ نوێکردنەوەی گرووپ.';
        } else {
          const sync = await syncAttendanceGroupAfterAdjust(groupApi, result.completion);
          if (sync.edited) groupNote = 'سەردێڕی گرووپ نوێکرایەوە (edit caption؛ وێنە هەر خۆی).';
          else if (sync.posted) groupNote = `پۆستی نوێ نێردرا (mid=${sync.messageId}).`;
          else groupNote = 'گرووپ بەردەست نەبوو — چاوەڕوان کرا / هەڵە.';
        }
      } catch (error) {
        console.error('[control] adjust group sync failed', error);
        groupNote = 'نوێکردنەوەی گرووپ سەرنەکەوت.';
      }

      const who =
        getPointMember(session.targetUserId)
          ? pointMemberDisplayLabel(getPointMember(session.targetUserId)!)
          : String(session.targetUserId);
      await this.api.sendMessage(
        chatId,
        [
          result.created ? '✅ تۆماری ئامادەبوون دروستکرا' : '✅ کاتی ئامادەبوون ڕێکخرا',
          `کارمەند: ${who}`,
          `ڕۆژ: ${result.completion.localDate}`,
          result.completion.originalLocalTime
            ? `📷 وێنە گیراوە لە: ${result.completion.originalLocalTime}`
            : null,
          result.previous
            ? `پێشتر (تۆمار): ${result.previous.localTime} (${result.previous.late ? 'دواکەوتوو' : 'لە کاتدا'})`
            : 'پێشتر: تۆمار نەبوو',
          `ئێستا (تۆمار): ${result.completion.localTime} (${result.completion.late ? 'دواکەوتوو' : 'لە کاتدا'})`,
          result.completion.workBranchName
            ? `لق: ${result.completion.workBranchName}`
            : null,
          result.completion.photoPath ? 'وێنەی سێڵفی پارێزراوە.' : null,
          pointsNote,
          groupNote,
          'تۆماری گۆڕانکاری پاشەکەوتکرا (attendance-adjustments.json).',
        ]
          .filter(Boolean)
          .join('\n'),
        { reply_markup: controlHomeKeyboard() }
      );
    } catch (error: any) {
      await this.api.sendMessage(chatId, error?.message || 'ڕێکخستن سەرنەکەوت', {
        reply_markup: controlHomeKeyboard(),
      });
    }
  }

  private async startSendReminderFlow(chatId: number, ownerUserId: number) {
    if (!this.reminderSchedulerOptions()) {
      await this.api.sendMessage(
        chatId,
        'بۆتی پۆینت بەردەست نییە — TELEGRAM_BOT_TOKEN دابنێ.',
        { reply_markup: controlErakekanKeyboard() }
      );
      return;
    }
    const { localDate } = getZonedParts();
    const employees = listEmployees().slice().sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
    const rows = employees.slice(0, 40).map((employee) => ({
      userId: employee.userId,
      name: employee.name,
      doneToday: hasCompletedAttendanceToday(employee.userId),
    }));
    await this.api.sendMessage(
      chatId,
      [
        'ناردنی بیرخستنەوەی ئامادەبوون',
        `ڕۆژ (کاتی بەغدا): ${localDate}`,
        '',
        'پێشگر: تەنها خۆت (تاقیکردنەوە) — هەموو کارمەندان تەنها دوای دڵنیایی.',
        'هەمان دەق و دوگمەی ٨:٥٥ (هەینی ٩:٢٥).',
      ].join('\n'),
      {
        reply_markup: controlSendReminderPickerInlineKeyboard(rows, ownerUserId),
      }
    );
  }

  private async sendReminderToOne(
    targetUserId: number,
    opts?: { markSent?: boolean; force?: boolean }
  ): Promise<string> {
    const options = this.reminderSchedulerOptions();
    if (!options) return 'بۆتی پۆینت بەردەست نییە.';
    const employee = getEmployee(targetUserId) || getPointMember(targetUserId);
    const result = await sendAttendanceReminderToUser(options, targetUserId, {
      force: opts?.force !== false,
      markSent: opts?.markSent === true,
      requireApproved: false,
    });
    const who = employee?.name || String(targetUserId);
    if (result.sent) return `✅ بیرخستنەوە نێردرا بۆ: ${who}`;
    if (result.reason === 'already_completed') return `ℹ️ ${who} ئەمڕۆ سێڵفی تۆمار کردووە — نەنێردرا.`;
    if (result.reason === 'already_sent') return `ℹ️ پێشتر بیرخستنەوە بۆ ${who} نێردراوە.`;
    if (result.reason === 'chat_unavailable') {
      return `❌ ${who}: چات نەدۆزرایەوە / بۆت بلۆک کراوە (هێشتا /start نەکردووە؟).\n${result.error || ''}`;
    }
    return `❌ نەنێردرا بۆ ${who}: ${result.reason || 'هەڵە'}${result.error ? `\n${result.error}` : ''}`;
  }

  private async sendReminderToAll(): Promise<string> {
    const options = this.reminderSchedulerOptions();
    if (!options) return 'بۆتی پۆینت بەردەست نییە.';
    const pass = await runAttendanceReminderPass(options, { force: true, markSent: true });
    const lines = [
      `ناردنی بیرخستنەوە بۆ هەموو`,
      `هەوڵ: ${pass.attempted} · نێردرا: ${pass.sent}`,
      '',
    ];
    for (const row of pass.results) {
      if (row.result.sent) {
        lines.push(`✅ ${row.name}`);
        continue;
      }
      lines.push(
        `· ${row.name}: ${row.result.reason || 'failed'}${
          row.result.error ? ` (${row.result.error})` : ''
        }`
      );
    }
    return lines.join('\n');
  }

  private formatPointMemberCard(userId: number): string {
    const member = getPointMember(userId);
    if (!member) return 'ئەندام نەدۆزرایەوە.';
    const { localDate } = getZonedParts();
    const done = hasCompletedAttendanceToday(userId);
    const branch = getTodayWorkBranch(userId);
    const active = getUserActiveWork(userId);
    const statusLabel =
      member.status === 'approved'
        ? 'قبوڵکراو'
        : member.status === 'pending'
          ? 'چاوەڕوان'
          : member.status === 'rejected'
            ? 'ڕەتکراو'
            : 'لابراو';
    const label = pointMemberDisplayLabel(member);
    const profileBits = [member.firstName, member.lastName]
      .map((part) => String(part || '').trim())
      .filter(Boolean)
      .join(' ');
    return [
      `ئەندام: ${label}`,
      profileBits && profileBits !== label ? `پرۆفایل: ${profileBits}` : null,
      member.username ? `یوزەرنەیم: @${member.username}` : 'یوزەرنەیم: نییە',
      `ناسنامە: ${member.userId}`,
      `دۆخ: ${statusLabel}`,
      `ڕۆژ: ${localDate}`,
      done ? 'ئامادەبوونی ئەمڕۆ: ✅ تۆمارکراوە' : 'ئامادەبوونی ئەمڕۆ: ○ نەکراوە',
      branch ? `لقی ئەمڕۆ: ${branch.branchName}` : 'لقی ئەمڕۆ: هەڵنەبژێردراوە',
      active
        ? `ئەرکی چالاک: ${active.work.title} (لق ${active.branch.name})`
        : 'ئەرکی چالاک: نییە',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private async beginPointMemberNamePrompt(
    chatId: number,
    ownerUserId: number,
    targetUserId: number,
    purpose: 'approve' | 'rename',
    messageId?: number
  ) {
    const member = getPointMember(targetUserId);
    if (!member) {
      const msg = 'ئەندام نەدۆزرایەوە.';
      if (messageId != null) await this.api.editMessageText(chatId, messageId, msg);
      else await this.api.sendMessage(chatId, msg);
      return;
    }
    setControlSession(ownerUserId, {
      kind: 'await_point_member_name',
      userId: targetUserId,
      purpose,
    });
    const current = pointMemberDisplayLabel(member);
    const lines =
      purpose === 'approve'
        ? [
            'قبوڵکردنی ئەندام — ناوی پیشاندان',
            `ناسنامە: ${targetUserId}`,
            member.username ? `یوزەرنەیم: @${member.username}` : 'یوزەرنەیم: نییە',
            `ئێستا لە تێلێگرام: ${current}`,
            '',
            'تکایە ناوی کارمەند بنووسە (بە کوردی یان ئینگلیزی).',
            'دوای ناردنی ناو، قبوڵ دەکرێت و لە بۆتی پۆینت ئاگادار دەکرێت.',
            'هەڵوەشاندنەوە: «گەڕانەوە» یان /cancel',
          ]
        : [
            'گۆڕینی ناوی ئەندام',
            `ناسنامە: ${targetUserId}`,
            `ئێستا: ${current}`,
            '',
            'ناوی نوێ بنووسە.',
            'هەڵوەشاندنەوە: «گەڕانەوە» یان /cancel',
          ];
    const body = lines.join('\n');
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, body);
      } catch {
        await this.api.sendMessage(chatId, body, { reply_markup: controlHomeKeyboard() });
        return;
      }
      await this.api.sendMessage(chatId, 'ناو بنووسە:', {
        reply_markup: controlHomeKeyboard(),
      });
    } else {
      await this.api.sendMessage(chatId, body, { reply_markup: controlHomeKeyboard() });
    }
  }

  private async finishPointMemberNameEntry(
    _chatId: number,
    ownerUserId: number,
    targetUserId: number,
    displayName: string,
    purpose: 'approve' | 'rename'
  ): Promise<string> {
    clearControlSession(ownerUserId);
    const named = applyOwnerAssignedDisplayName(targetUserId, displayName);
    if (!named) {
      return 'نەتوانرا ناو پاشەکەوت بکرێت.';
    }
    if (purpose === 'rename') {
      return [
        '✅ ناو نوێکرایەوە',
        `ئەندام: ${named.name}`,
        `ناسنامە: ${named.userId}`,
        'لە لیستی ئەندامان، ئامادەبوون، و ڕاپۆرتەکاندا دەردەکەوێت.',
      ].join('\n');
    }
    const member = acceptPointMember(targetUserId, ownerUserId);
    if (!member) {
      return `ناو پاشەکەوت کرا (${named.name}) بەڵام قبوڵکردن سەرنەکەوت — داواکاری نەدۆزرایەوە.`;
    }
    const again = applyOwnerAssignedDisplayName(targetUserId, displayName) || member;
    await this.notifyPointUserApproved(again);
    return [
      '✅ داواکاری قبوڵ کرا',
      `ناو: ${again.name}`,
      again.username ? `یوزەرنەیم: @${again.username}` : 'یوزەرنەیم: نییە',
      `ناسنامە: ${again.userId}`,
      'کارمەند لە بۆتی پۆینت ئاگادار کرا.',
    ].join('\n');
  }

  private async showPointMembersHome(chatId: number, messageId?: number) {
    if (this.mainApi) {
      try {
        const n = await backfillPointMemberNames(this.mainApi);
        if (n > 0) console.log(`[control] backfilled ${n} point-member name(s)`);
      } catch (error) {
        console.error('[control] point-member name backfill failed', error);
      }
    }
    const approved = listPointMembers('approved');
    const pending = listPointMembers('pending');
    const other = [
      ...listPointMembers('rejected'),
      ...listPointMembers('removed'),
    ];
    const rows = [
      ...pending.map((m) => ({
        userId: m.userId,
        label: `⏳ ${pointMemberDisplayLabel(m)}`,
      })),
      ...approved.map((m) => ({
        userId: m.userId,
        label: `✅ ${pointMemberDisplayLabel(m)}${
          hasCompletedAttendanceToday(m.userId) ? ' · ئامادە' : ''
        }`,
      })),
      ...other.map((m) => ({
        userId: m.userId,
        label: `${m.status === 'rejected' ? '❌' : '🚫'} ${pointMemberDisplayLabel(m)}`,
      })),
    ];
    const text = [
      'ئەندامانی بۆتی پۆینت',
      `قبوڵکراو: ${approved.length} · چاوەڕوان: ${pending.length} · تر: ${other.length}`,
      '',
      'کارمەندێک هەڵبژێرە بۆ بینین / لابردن / قبوڵکردنەوە.',
    ].join('\n');
    const markup = controlPointMembersListInlineKeyboard(rows);
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } catch {
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async notifyPointUserApproved(member: { userId: number; name: string }) {
    if (!this.mainApi) return;
    try {
      await this.mainApi.sendMessage(
        member.userId,
        [
          '✅ داواکارییەکەت قبوڵ کرا.',
          'ئێستا دەتوانیت بۆتی پۆینت بەکاربهێنیت.',
          'مێنووی سەرەکی:',
        ].join('\n'),
        { reply_markup: pointHomeKeyboard({ userId: member.userId }) }
      );
    } catch (error) {
      console.error('[control] approve DM failed', error);
    }
  }

  private async notifyPointUserRejected(userId: number) {
    if (!this.mainApi) return;
    try {
      await this.mainApi.sendMessage(
        userId,
        [
          '❌ داواکارییەکەت ڕەتکرایەوە.',
          'دوای ٢٤ کاتژمێر دەتوانیت دووبارە /start بنێریت، یان خاوەن قبوڵت بکاتەوە.',
        ].join('\n')
      );
    } catch (error) {
      console.error('[control] reject DM failed', error);
    }
  }

  private async removePointMemberAccess(targetUserId: number, decidedBy: number): Promise<string> {
    const member = removePointMember(targetUserId, decidedBy);
    if (!member) return 'ئەندام نەدۆزرایەوە.';
    const released = releaseUserActiveWorks(targetUserId);
    clearPointSession(targetUserId);
    if (this.mainApi) {
      try {
        await this.mainApi.sendMessage(
          targetUserId,
          [
            '🚫 دەستگەیشتنت بۆ بۆتی پۆینت لابرا لەلایەن بەڕێوەبەرەوە.',
            released.length
              ? `قفڵی ${released.length} ئەرکی چالاک کرایەوە.`
              : null,
            'بۆ داواکاریی دووبارە /start بنێرە.',
          ]
            .filter(Boolean)
            .join('\n')
        );
      } catch (error) {
        console.error('[control] remove-member DM failed', error);
      }
    }
    return [
      `🚫 دەستگەیشتن لابرا: ${member.name}`,
      `ناسنامە: ${member.userId}`,
      released.length ? `· ${released.length} قفڵی ئەرک کرایەوە.` : '· هیچ ئەرکی چالاک نەبوو.',
      '· کارمەند ئاگادار کرا (ئەگەر چات هەبوو).',
    ].join('\n');
  }

  /** Send ئەرکەکان listing as one or more Telegram-safe messages (≤4096). */
  private async sendErakekanListing(chatId: number, opts?: { footer?: string }) {
    const messages = formatErakekanMessages(undefined, undefined, {
      footer: opts?.footer,
    });
    for (let i = 0; i < messages.length; i += 1) {
      const isLast = i === messages.length - 1;
      await this.api.sendMessage(chatId, messages[i]!, {
        reply_markup: isLast ? controlErakekanKeyboard() : undefined,
      });
    }
  }

  private async showPointsEmployees(chatId: number, messageId?: number) {
    const rows = listEmployeeBalances();
    if (rows.length === 0) {
      const text = 'هیچ کارمەندێک تۆمار نەکراوە — سەرەتا لە بۆتی پۆینت /start بکەن.';
      if (messageId != null) await this.api.editMessageText(chatId, messageId, text);
      else await this.api.sendMessage(chatId, text, { reply_markup: controlPointsKeyboard() });
      return;
    }
    const text = [
      'خاڵی کارمەندان — یەکێک هەڵبژێرە بۆ بینینی جووڵەکان:',
      ...rows.slice(0, 30).map((row, i) => `${i + 1}) ${row.name}: ${row.balance}`),
    ].join('\n');
    const markup = controlPointsEmployeesInlineKeyboard(rows.slice(0, 30));
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } catch {
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async openPointsBranchPicker(
    chatId: number,
    userId: number,
    taskType: WorkTaskType,
    messageId?: number
  ) {
    const rows = listPointsBranchesForType(taskType);
    if (rows.length === 0) {
      clearControlSession(userId);
      const label = taskTypeLabel(taskType);
      const text = `هیچ ئەرکی "${label}" نییە بۆ دانانی خاڵ.`;
      if (messageId != null) {
        try {
          await this.api.editMessageText(chatId, messageId, text);
        } catch {
          await this.api.sendMessage(chatId, text, { reply_markup: controlPointsKeyboard() });
        }
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: controlPointsKeyboard() });
      }
      return;
    }
    clearControlSession(userId);
    const text = [
      `دانانی خاڵ — ${taskTypeLabel(taskType)}`,
      taskType === 'optional'
        ? 'ئەم ژمارەیە +خاڵ دەدات کاتێک ئەرک تەواو بێت.'
        : 'ئەم ژمارەیە -خاڵ دەکات ئەگەر تا ٢٣:٠٠ تەواونەکرێت.',
      'لقێک هەڵبژێرە:',
    ].join('\n');
    const markup = controlPointsBranchesInlineKeyboard(taskType, rows);
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } catch {
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async openPointsTaskPicker(
    chatId: number,
    userId: number,
    taskType: WorkTaskType,
    branchId: string,
    messageId?: number
  ) {
    const rows = listPointsWorksForBranch(branchId, taskType);
    if (rows.length === 0) {
      clearControlSession(userId);
      const label = taskTypeLabel(taskType);
      const text = `هیچ ئەرکی "${label}" لەم لقەدا نییە.`;
      if (messageId != null) {
        try {
          await this.api.editMessageText(chatId, messageId, text);
        } catch {
          await this.api.sendMessage(chatId, text, { reply_markup: controlPointsKeyboard() });
        }
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: controlPointsKeyboard() });
      }
      return;
    }
    clearControlSession(userId);
    const branchName = rows[0]?.branchName || branchId;
    const text = [
      `دانانی خاڵ — ${taskTypeLabel(taskType)}`,
      `لق: ${branchName}`,
      `ژمارە: ${rows.length} ئەرک (هەموو دۆخەکان، لەوانە هەڵوەشێنراو)`,
      'ئەرکێک هەڵبژێرە (ژمارەی ئێستا لە دوگمەدا دەردەکەوێت ئەگەر هەبێت):',
    ].join('\n');
    const markup = controlPointsTasksInlineKeyboard(
      rows.map((row) => ({
        branchId: row.branchId,
        work: row.work,
        points: row.points,
      })),
      { backTaskType: taskType }
    );
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } catch {
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async startRevokeFlow(chatId: number, userId: number, messageId?: number) {
    const revocable = listRevocableWorks();
    if (revocable.length === 0) {
      clearControlSession(userId);
      const text = [
        'هیچ ئەرکێکی نێردراو نییە بۆ هەڵوەشاندنەوە.',
        'تەنها ئەرکە کراوە / وەرگیراو / تەواوکراوەکان لە پۆینت دەتوانرێن بهێڵدرێنەوە.',
      ].join('\n');
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text);
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: controlErakekanKeyboard() });
      }
      return;
    }

    const byBranch = new Map<string, { branch: (typeof revocable)[0]['branch']; count: number }>();
    for (const row of revocable) {
      const existing = byBranch.get(row.branch.id);
      if (existing) existing.count += 1;
      else byBranch.set(row.branch.id, { branch: row.branch, count: 1 });
    }
    const branchRows = [...byBranch.values()];

    clearControlSession(userId);
    if (branchRows.length === 1) {
      await this.openRevokePicker(chatId, userId, branchRows[0]!.branch.id, messageId);
      return;
    }

    const text = [
      'هەڵوەشاندنەوەی ناردنی بەهەڵە',
      'لقێک هەڵبژێرە — پاشان ئەرکێکی نێردراو هەڵبژێرە.',
      'دوای پشتڕاستکردنەوە لە پۆینت دەسڕێتەوە و لە کۆی ئەرکەکان ناژمێردرێت.',
    ].join('\n');
    const markup = controlRevokeBranchesInlineKeyboard(branchRows);
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } catch {
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async openRevokePicker(
    chatId: number,
    userId: number,
    branchId: string,
    messageId?: number
  ) {
    const branch = findBranch(branchId);
    if (!branch) {
      clearControlSession(userId);
      await this.api.sendMessage(chatId, 'لق نەدۆزرایەوە.', {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    const rows = listRevocableWorks(branch.id);
    if (rows.length === 0) {
      clearControlSession(userId);
      const text = `لقی "${branch.name}" ئەرکی نێردراوی ئامادەی هەڵوەشاندنەوەی نییە.`;
      if (messageId != null) await this.api.editMessageText(chatId, messageId, text);
      else await this.api.sendMessage(chatId, text, { reply_markup: controlErakekanKeyboard() });
      return;
    }

    clearControlSession(userId);
    const text = [
      `هەڵوەشاندنەوە — لقی "${branch.name}"`,
      'ئەرکێک هەڵبژێرە (نوێترینەکان لە سەرەوە):',
      'ئەگەر کارمەند وەریگرتبێت، ئاگادار دەکرێتەوە و قفڵەکە دەکرێتەوە.',
    ].join('\n');
    const markup = controlRevokeWorksInlineKeyboard(rows);
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } catch {
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async startAssignFlow(chatId: number, userId: number) {
    // Master list stays; every stored work is always (re)sendable regardless of status.
    const assignable = listAssignableWorks();
    if (assignable.length === 0) {
      clearControlSession(userId);
      await this.api.sendMessage(
        chatId,
        [
          'هیچ ئەرکێک لە لیستدا نییە.',
          'سەرەتا لە «زیادکردنی ئەرک» ئەرک زیاد بکە.',
          'دوای زیادکردن هەموو ئەرکەکان هەمیشە دەتوانرێن بنێردرێنەوە بۆ پۆینت.',
        ].join('\n'),
        { reply_markup: controlErakekanKeyboard() }
      );
      return;
    }

    const branches = listBranches().filter((branch) =>
      branch.works.some((work) => isAssignableWork(work))
    );

    // One branch with assignable tasks → show each task as a button immediately.
    if (branches.length === 1) {
      await this.openAssignPicker(chatId, userId, branches[0]!.id);
      return;
    }

    setControlSession(userId, { kind: 'await_assign_branch' });
    await this.api.sendMessage(
      chatId,
      'لقێک هەڵبژێرە — پاشان ئەرکەکان وەک دوگمە دەردەکەون بۆ هەڵبژاردن (دەتوانیت دووبارە بنێریتەوە):',
      { reply_markup: controlAssignBranchesInlineKeyboard(branches) }
    );
  }

  private async openAssignPicker(chatId: number, userId: number, branchId: string, messageId?: number) {
    const branch = findBranch(branchId);
    if (!branch) {
      clearControlSession(userId);
      await this.api.sendMessage(chatId, 'لق نەدۆزرایەوە.', {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    const assignable = branch.works.filter((work) => isAssignableWork(work));
    if (assignable.length === 0) {
      clearControlSession(userId);
      const text = [
        `لقی "${branch.name}" ئەرکی تێدا نییە.`,
        'سەرەتا ئەرک زیاد بکە، پاشان هەموویان دەتوانرێن بنێردرێنەوە بۆ پۆینت.',
      ].join('\n');
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text);
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: controlErakekanKeyboard() });
      }
      return;
    }

    const session = getControlSession(userId);
    const selected =
      session.kind === 'assign_pick' && session.branchId === branch.id ? session.selected : [];

    setControlSession(userId, {
      kind: 'assign_pick',
      branchId: branch.id,
      selected,
    });

    const text = [
      `هەڵبژاردنی ئەرک — لقی "${branch.name}"`,
      `${assignable.length} ئەرک ئامادە — هەر دانەیەک دوگمەیەکە (دەتوانیت دووبارە بنێریتەوە).`,
      'دابگرە بۆ هەڵبژاردن (✅)، دووبارە دابگرە بۆ لابردن.',
      'پاشان «ناردنی هەڵبژێردراوەکان» یان «ناردنی هەموو».',
      'لیستی ئەرکەکان هەموو ئەرکەکان دەهێڵێتەوە.',
    ].join('\n');
    const markup = controlAssignWorksInlineKeyboard(branch, assignable, selected);

    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } catch {
        // Telegram rejects "message is not modified" on no-op edits.
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async handleCallback(update: TelegramUpdate): Promise<void> {
    const query = update.callback_query!;
    const user = query.from;
    const chatId = query.message?.chat.id;
    const messageId = query.message?.message_id;
    const data = query.data || '';
    const parsed = parseControlCallback(data);

    const access = ensureControlOwner(user.id, user.username);
    const answer = async (text?: string) => {
      try {
        await this.api.answerCallbackQuery(query.id, text);
      } catch {
        // ignore stale callbacks
      }
    };

    if (!access.allowed) {
      await answer('دەسەڵات نییە');
      return;
    }
    if (!parsed || chatId == null || messageId == null) {
      await answer();
      return;
    }

    if (parsed.kind === 'cancel') {
      await answer();
      clearControlSession(user.id);
      await this.api.editMessageText(chatId, messageId, 'هەڵوەشایەوە.');
      await this.api.sendMessage(chatId, 'مێنووی ئەرکەکان:', {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (parsed.kind === 'revoke_branches') {
      await answer();
      await this.startRevokeFlow(chatId, user.id, messageId);
      return;
    }

    if (parsed.kind === 'revoke_branch') {
      await answer();
      await this.openRevokePicker(chatId, user.id, parsed.branchId, messageId);
      return;
    }

    if (parsed.kind === 'revoke_pick') {
      await answer();
      const branch = findBranch(parsed.branchId);
      const work = branch?.works.find((entry) => entry.id === parsed.workId);
      if (!branch || !work) {
        await this.api.sendMessage(chatId, 'ئەرک نەدۆزرایەوە.', {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      const who = work.takenBy
        ? `\nکارمەند: ${work.takenBy.name}${work.takenBy.username ? ` (@${work.takenBy.username})` : ''}`
        : '';
      const warn =
        work.status === 'completed'
          ? '\n⚠️ ئەم ئەرکە تەواوکراوە — هەڵوەشاندنەوە دۆخی تەواوبوون دەسڕێتەوە.'
          : work.takenBy
            ? '\n⚠️ ئەرک وەرگیراوە / لە کارکردندایە — قفڵ دەکرێتەوە و کارمەند ئاگادار دەکرێتەوە.'
            : '';
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'دڵنیایت لە هەڵوەشاندنەوەی ناردن؟',
          `لق: ${branch.name}`,
          `ئەرک: ${work.title}`,
          formatTaskDurationLabel(work.durationSeconds) || 'ماوە: دانەنراوە',
          `دۆخ: ${statusLabel(work.status)}`,
          who.trim(),
          warn.trim(),
          '',
          'لە پۆینت دەسڕێتەوە و لە کۆی ئەرکەکان ناژمێردرێت.',
        ]
          .filter(Boolean)
          .join('\n'),
        { reply_markup: controlRevokeConfirmInlineKeyboard(branch.id, work.id) }
      );
      return;
    }

    if (parsed.kind === 'revoke_confirm') {
      await answer();
      try {
        const result = revokeWork(parsed.branchId, parsed.workId);
        clearControlSession(user.id);
        if (result.releasedTaker) {
          clearPointSession(result.releasedTaker.userId);
          // Only DM employees who may use tasks (global ON or allowlisted tester).
          if (this.mainApi && canUseTasks(result.releasedTaker.userId)) {
            try {
              await this.mainApi.sendMessage(
                result.releasedTaker.userId,
                [
                  '⚠️ ئەرکەکەت لەلایەن بەڕێوەبەرەوە هەڵوەشێنرایەوە.',
                  `ئەرک: ${result.work.title}`,
                  `لق: ${result.branch.name}`,
                  'ئیتر لە «ئەرکەکانی من» دەرناکەوێت — دەتوانیت ئەرکێکی تر وەربگریت.',
                ].join('\n')
              );
            } catch (error) {
              console.error('[control] revoke notify employee failed', error);
            }
          }
        }
        const lines = [
          '✅ ناردن هەڵوەشێنرایەوە',
          `لق: ${result.branch.name}`,
          `ئەرک: ${result.work.title}`,
          `پێشتر: ${statusLabel(result.previousStatus)}`,
          'ئێستا لە بۆتی پۆینت دەرناکەوێت و لە کۆی ئەرکەکان ناژمێردرێت.',
        ];
        if (result.releasedTaker) {
          lines.push(
            `قفڵی کارمەند (${result.releasedTaker.name}) کرایەوە${this.mainApi ? ' و ئاگادار کرا.' : '.'}`
          );
        }
        await this.api.editMessageText(chatId, messageId, lines.join('\n'));
        await this.api.sendMessage(chatId, 'مێنووی ئەرکەکان:', {
          reply_markup: controlErakekanKeyboard(),
        });
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'هەڵوەشاندنەوە سەرنەکەوت', {
          reply_markup: controlErakekanKeyboard(),
        });
      }
      return;
    }

    if (parsed.kind === 'renew_attendance_pick') {
      await answer();
      const employee = getEmployee(parsed.userId);
      if (!employee) {
        await this.api.sendMessage(chatId, 'کارمەند نەدۆزرایەوە.', {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      const done = hasCompletedAttendanceToday(employee.userId);
      const { localDate } = getZonedParts();
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'نوێکردنەوەی ئامادەبوونی ئەمڕۆ',
          `کارمەند: ${employee.name}`,
          `ڕۆژ: ${localDate}`,
          done ? 'ئێستا: سێڵفی تۆمارکراوە (سڕینەوەی دەکات بۆ دووبارە ناردن).' : 'ئێستا: هێشتا سێڵفی نییە.',
          '',
          'دڵنیایت؟',
        ].join('\n'),
        { reply_markup: controlRenewAttendanceConfirmInlineKeyboard(employee.userId) }
      );
      return;
    }

    if (parsed.kind === 'renew_attendance_confirm') {
      await answer('نوێکرایەوە');
      const summary = await this.renewAttendanceForEmployee(parsed.userId);
      await this.api.editMessageText(chatId, messageId, summary);
      await this.api.sendMessage(chatId, 'مێنووی ئەرکەکان:', {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (parsed.kind === 'send_reminder_self') {
      await answer();
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'ناردنی بیرخستنەوە (تاقیکردنەوە)',
          `بۆ: خۆت (${user.id})`,
          'هەمان دەق/دوگمەی بیرخستنەوەی ڕۆژانە — بەبێ تۆمارکردنی «نێردرا» بۆ ڕۆژەکە.',
          '',
          'دڵنیایت؟',
        ].join('\n'),
        { reply_markup: controlSendReminderConfirmInlineKeyboard(user.id) }
      );
      return;
    }

    if (parsed.kind === 'send_reminder_pick') {
      await answer();
      const employee = getEmployee(parsed.userId) || getPointMember(parsed.userId);
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'ناردنی بیرخستنەوە (تاقیکردنەوە)',
          `بۆ: ${employee?.name || parsed.userId}`,
          'بەبێ تۆمارکردنی «نێردرا» بۆ ڕۆژەکە (تاقیکردنەوە).',
          '',
          'دڵنیایت؟',
        ].join('\n'),
        { reply_markup: controlSendReminderConfirmInlineKeyboard(parsed.userId) }
      );
      return;
    }

    if (parsed.kind === 'send_reminder_confirm') {
      await answer('نێردرا');
      const summary = await this.sendReminderToOne(parsed.userId, {
        force: true,
        markSent: false,
      });
      await this.api.editMessageText(chatId, messageId, summary);
      await this.api.sendMessage(chatId, 'مێنووی ئەرکەکان:', {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (parsed.kind === 'send_reminder_all_ask') {
      await answer();
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          '⚠️ ناردنی بیرخستنەوە بۆ هەموو کارمەندانی قبوڵکراو',
          'هەمان نامەی ٨:٥٥ — تۆمار دەکرێت تا دووبارە نەنێردرێتەوە.',
          'تەنها کەسانی تەواونەکراو دەگرێتەوە.',
          '',
          'دڵنیایت؟',
        ].join('\n'),
        { reply_markup: controlSendReminderAllConfirmInlineKeyboard() }
      );
      return;
    }

    if (parsed.kind === 'send_reminder_all_confirm') {
      await answer('نێردرا');
      const summary = await this.sendReminderToAll();
      await this.api.editMessageText(chatId, messageId, summary);
      await this.api.sendMessage(chatId, 'مێنووی ئەرکەکان:', {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (parsed.kind === 'point_members_home') {
      await answer();
      await this.showPointMembersHome(chatId, messageId);
      return;
    }

    if (parsed.kind === 'point_member_view') {
      await answer();
      const member = getPointMember(parsed.userId);
      if (!member) {
        await this.api.editMessageText(chatId, messageId, 'ئەندام نەدۆزرایەوە.');
        return;
      }
      await this.api.editMessageText(chatId, messageId, this.formatPointMemberCard(parsed.userId), {
        reply_markup: controlPointMemberActionsInlineKeyboard(parsed.userId, {
          canRename: true,
          canRemove: member.status === 'approved' || member.status === 'pending',
          canReapprove:
            member.status === 'rejected' ||
            member.status === 'removed' ||
            member.status === 'pending',
        }),
      });
      return;
    }

    if (parsed.kind === 'point_member_remove_ask') {
      await answer();
      const member = getPointMember(parsed.userId);
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'لابردنی دەستگەیشتن',
          `ئەندام: ${member?.name || parsed.userId}`,
          'دەستبەجێ بۆتی پۆینت لێ دەبەسترێت و قفڵی ئەرکی چالاک دەکرێتەوە.',
          '',
          'دڵنیایت؟',
        ].join('\n'),
        { reply_markup: controlPointMemberRemoveConfirmInlineKeyboard(parsed.userId) }
      );
      return;
    }

    if (parsed.kind === 'point_member_remove_confirm') {
      await answer('لابرا');
      const summary = await this.removePointMemberAccess(parsed.userId, user.id);
      await this.api.editMessageText(chatId, messageId, summary);
      await this.showPointMembersHome(chatId);
      return;
    }

    if (parsed.kind === 'point_member_rename') {
      await answer();
      const member = getPointMember(parsed.userId);
      if (!member) {
        await this.api.editMessageText(chatId, messageId, 'ئەندام نەدۆزرایەوە.');
        return;
      }
      await this.beginPointMemberNamePrompt(chatId, user.id, parsed.userId, 'rename', messageId);
      return;
    }

    if (parsed.kind === 'point_member_reapprove') {
      await answer();
      const member = getPointMember(parsed.userId);
      if (!member) {
        await this.api.editMessageText(chatId, messageId, 'ئەندام نەدۆزرایەوە.');
        return;
      }
      await this.beginPointMemberNamePrompt(chatId, user.id, parsed.userId, 'approve', messageId);
      return;
    }

    if (parsed.kind === 'point_join_accept') {
      await answer();
      const member = getPointMember(parsed.userId);
      if (!member) {
        await this.api.editMessageText(chatId, messageId, 'داواکاری نەدۆزرایەوە.');
        return;
      }
      await this.beginPointMemberNamePrompt(chatId, user.id, parsed.userId, 'approve', messageId);
      return;
    }

    if (parsed.kind === 'point_join_reject') {
      await answer('ڕەتکرایەوە');
      const member = rejectPointMember(parsed.userId, user.id);
      if (!member) {
        await this.api.editMessageText(chatId, messageId, 'داواکاری نەدۆزرایەوە.');
        return;
      }
      await this.notifyPointUserRejected(member.userId);
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          '❌ داواکاری ڕەتکرایەوە',
          `ناو: ${member.name}`,
          `ناسنامە: ${member.userId}`,
          'دوای ٢٤ کاتژمێر دەتوانن دووبارە داوا بکەن.',
        ].join('\n')
      );
      return;
    }

    if (parsed.kind === 'points_type') {
      await answer();
      await this.openPointsBranchPicker(chatId, user.id, parsed.taskType, messageId);
      return;
    }

    if (parsed.kind === 'points_branch') {
      await answer();
      await this.openPointsTaskPicker(
        chatId,
        user.id,
        parsed.taskType,
        parsed.branchId,
        messageId
      );
      return;
    }

    if (parsed.kind === 'points_pick') {
      await answer();
      const branch = findBranch(parsed.branchId);
      const work = branch?.works.find((entry) => entry.id === parsed.workId);
      if (!branch || !work) {
        await this.api.sendMessage(chatId, 'ئەرک نەدۆزرایەوە.', {
          reply_markup: controlPointsKeyboard(),
        });
        return;
      }
      const current = getTaskPointsRule(branch.id, work.id);
      setControlSession(user.id, {
        kind: 'await_points_value',
        branchId: branch.id,
        workId: work.id,
      });
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'دانانی / گۆڕینی خاڵ',
          `لق: ${branch.name}`,
          `ئەرک: ${work.title}`,
          `جۆر: ${taskTypeLabel(work.taskType)}`,
          formatTaskDurationLabel(work.durationSeconds) || 'ماوە: دانەنراوە',
          current
            ? `ئێستا: ${formatPointsRuleHint(work.taskType, current.points)}`
            : 'ئێستا: خاڵ دانەنراوە',
          '',
          'ژمارەی خاڵ بنووسە (١–٩٩٩٩٩)، یان ٠ / «سڕینەوەی خاڵ» بۆ لابردن.',
        ].join('\n'),
        { reply_markup: controlPointsValueInlineKeyboard(branch.id, work.id) }
      );
      return;
    }

    if (parsed.kind === 'points_clear') {
      await answer('سڕایەوە');
      clearTaskPointsRule(parsed.branchId, parsed.workId);
      clearControlSession(user.id);
      await this.api.editMessageText(chatId, messageId, 'خاڵی ئەرک سڕایەوە.');
      await this.api.sendMessage(chatId, 'حسابی خاڵەکان:', {
        reply_markup: controlPointsKeyboard(),
      });
      return;
    }

    if (parsed.kind === 'points_employee') {
      await answer();
      const rows = listEmployeeBalances();
      const row = rows.find((entry) => entry.userId === parsed.userId);
      const ledger = listLedgerForUser(parsed.userId, 12);
      const text = [
        `خاڵی کارمەند: ${row?.name || parsed.userId}`,
        row?.username ? `@${row.username}` : '',
        `کۆ: ${row?.balance ?? 0}`,
        '',
        'دوایین جووڵەکان:',
        formatLedgerLines(ledger),
      ]
        .filter(Boolean)
        .join('\n');
      await this.api.editMessageText(chatId, messageId, text);
      await this.api.sendMessage(chatId, 'حسابی خاڵەکان:', {
        reply_markup: controlPointsKeyboard(),
      });
      return;
    }

    if (parsed.kind === 'adjust_home') {
      await answer();
      clearControlSession(user.id);
      await this.showAdjustAttendanceHome(chatId, messageId);
      return;
    }

    if (parsed.kind === 'adjust_employee') {
      await answer();
      clearControlSession(user.id);
      await this.showAdjustAttendanceDates(chatId, parsed.userId, messageId);
      return;
    }

    if (parsed.kind === 'adjust_date') {
      await answer();
      const existing = getCompletionForDate(parsed.userId, parsed.localDate);
      const needsBranch = !existing || (existing.absent && !existing.workBranchId);
      if (needsBranch) {
        const branches = listBranches();
        if (branches.length === 0) {
          await this.api.editMessageText(
            chatId,
            messageId,
            'هیچ لقێک نییە — سەرەتا لق زیاد بکە، پاشان تۆمار دروست بکە.'
          );
          return;
        }
        await this.api.editMessageText(
          chatId,
          messageId,
          [
            existing?.absent
              ? 'غایب تۆمارکراوە — گۆڕین بۆ ئامادەبوون.'
              : 'تۆمار نییە بۆ ئەم ڕۆژە — دروستکردن.',
            `کارمەند: ${getPointMember(parsed.userId) ? pointMemberDisplayLabel(getPointMember(parsed.userId)!) : parsed.userId}`,
            `ڕۆژ: ${parsed.localDate}`,
            '',
            'سەرەتا لق هەڵبژێرە:',
          ].join('\n'),
          {
            reply_markup: controlAdjustBranchesInlineKeyboard(
              parsed.userId,
              parsed.localDate,
              branches.map((b) => ({ id: b.id, name: b.name }))
            ),
          }
        );
        return;
      }
      await this.promptAdjustAttendanceTime(chatId, user.id, parsed.userId, parsed.localDate, {
        messageId,
      });
      return;
    }

    if (parsed.kind === 'adjust_branch') {
      await answer();
      const branch = findBranch(parsed.branchId);
      if (!branch) {
        await this.api.sendMessage(chatId, 'لق نەدۆزرایەوە.', {
          reply_markup: controlHomeKeyboard(),
        });
        return;
      }
      await this.promptAdjustAttendanceTime(chatId, user.id, parsed.userId, parsed.localDate, {
        branchId: branch.id,
        branchName: branch.name,
        creating: true,
        messageId,
      });
      return;
    }

    if (parsed.kind === 'absent_history_prev' || parsed.kind === 'absent_history_next') {
      await answer();
      clearControlSession(user.id);
      const base = absentHistoryWindowByStart(parsed.startDate) || currentAbsentHistoryWindow(getZonedParts().localDate);
      const next = shiftAbsentHistoryWindow(
        base,
        parsed.kind === 'absent_history_prev' ? -1 : 1
      );
      if (!next) {
        await this.showAbsenteesHistory(chatId, {
          startDate: base.startDate,
          messageId,
        });
        return;
      }
      await this.showAbsenteesHistory(chatId, {
        startDate: next.startDate,
        messageId,
      });
      return;
    }

    if (
      parsed.kind === 'lateness_week' ||
      parsed.kind === 'lateness_prev' ||
      parsed.kind === 'lateness_next'
    ) {
      await answer();
      clearControlSession(user.id);
      const base = weekRangeContaining(parsed.weekStart);
      const week =
        parsed.kind === 'lateness_prev'
          ? shiftWeek(base, -1)
          : parsed.kind === 'lateness_next'
            ? shiftWeek(base, 1)
            : base;
      const current = currentWeekRange();
      if (week.startDate > current.startDate) {
        await this.api.sendMessage(chatId, 'ناتوانیت بچیتە هەفتەی داهاتوو.', {
          reply_markup: controlHomeKeyboard(),
        });
        return;
      }
      try {
        await this.api.editMessageText(chatId, messageId, 'خشتە ئامادە دەکرێت…');
      } catch {
        // ignore — may be a photo message
      }
      await this.showLatenessChart(chatId, week.startDate);
      return;
    }

    if (parsed.kind === 'shift_home') {
      await answer();
      clearControlSession(user.id);
      await this.showShiftScheduleHome(chatId, messageId);
      return;
    }

    if (parsed.kind === 'shift_pick') {
      await answer();
      clearControlSession(user.id);
      await this.showShiftEmployeeCard(chatId, parsed.userId, messageId);
      return;
    }

    if (parsed.kind === 'shift_configure') {
      await answer();
      clearControlSession(user.id);
      const member = getPointMember(parsed.userId);
      if (!member || member.status !== 'approved') {
        await this.api.editMessageText(chatId, messageId, 'ئەندام نەدۆزرایەوە یان قبوڵ نەکراوە.');
        return;
      }
      const existing = getShiftSchedule(parsed.userId);
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'چەند ڕۆژ لە هەفتە دەبێت لە ٤:٠٠ بێت؟',
          `کارمەند: ${pointMemberDisplayLabel(member)}`,
          existing
            ? `ئێستا: ${existing.daysPerWeek} ڕۆژ — ${formatWeekdaysKu(existing.weekdays)}`
            : 'ئێستا: خشتە نییە',
          '',
          'ژمارەی ڕۆژەکان هەڵبژێرە (١–٧):',
        ].join('\n'),
        { reply_markup: controlShiftDaysCountInlineKeyboard(parsed.userId) }
      );
      return;
    }

    if (parsed.kind === 'shift_days') {
      await answer();
      const member = getPointMember(parsed.userId);
      if (!member || member.status !== 'approved') {
        await this.api.editMessageText(chatId, messageId, 'ئەندام نەدۆزرایەوە یان قبوڵ نەکراوە.');
        return;
      }
      if (!Number.isInteger(parsed.days) || parsed.days < 1 || parsed.days > 7) {
        await answer('ژمارە نادروستە');
        return;
      }
      const existing = getShiftSchedule(parsed.userId);
      const selected =
        existing && existing.daysPerWeek === parsed.days
          ? [...existing.weekdays]
          : existing
            ? existing.weekdays.slice(0, parsed.days)
            : [];
      setControlSession(user.id, {
        kind: 'shift_schedule_weekdays',
        userId: parsed.userId,
        daysPerWeek: parsed.days,
        selected,
      });
      const name = pointMemberDisplayLabel(member);
      await this.api.editMessageText(
        chatId,
        messageId,
        this.shiftWeekdayPickerText({ name, daysPerWeek: parsed.days, selected }),
        {
          reply_markup: controlShiftWeekdaysInlineKeyboard({
            userId: parsed.userId,
            selected,
            daysPerWeek: parsed.days,
            weekdayLabels: WEEKDAY_LABELS_KU,
          }),
        }
      );
      return;
    }

    if (parsed.kind === 'shift_toggle_day') {
      const session = getControlSession(user.id);
      if (session.kind !== 'shift_schedule_weekdays') {
        await answer('سەرەتا خشتە دەستپێبکە');
        return;
      }
      const weekday = parsed.weekday as WeekdayIndex;
      let selected = [...session.selected];
      if (selected.includes(weekday)) {
        selected = selected.filter((day) => day !== weekday);
      } else if (selected.length >= session.daysPerWeek) {
        await answer(`تەنها ${session.daysPerWeek} ڕۆژ`);
        return;
      } else {
        selected.push(weekday);
        selected.sort((a, b) => a - b);
      }
      setControlSession(user.id, {
        ...session,
        selected,
      });
      const member = getPointMember(session.userId);
      const name = member ? pointMemberDisplayLabel(member) : String(session.userId);
      await answer(selected.includes(weekday) ? 'هەڵبژێردرا' : 'لابرا');
      await this.api.editMessageText(
        chatId,
        messageId,
        this.shiftWeekdayPickerText({
          name,
          daysPerWeek: session.daysPerWeek,
          selected,
        }),
        {
          reply_markup: controlShiftWeekdaysInlineKeyboard({
            userId: session.userId,
            selected,
            daysPerWeek: session.daysPerWeek,
            weekdayLabels: WEEKDAY_LABELS_KU,
          }),
        }
      );
      return;
    }

    if (parsed.kind === 'shift_confirm') {
      const session = getControlSession(user.id);
      if (session.kind !== 'shift_schedule_weekdays') {
        await answer('سەرەتا خشتە دەستپێبکە');
        return;
      }
      try {
        const entry = setShiftSchedule({
          userId: session.userId,
          daysPerWeek: session.daysPerWeek,
          weekdays: session.selected,
        });
        clearControlSession(user.id);
        const member = getPointMember(session.userId);
        await answer('پاشەکەوتکرا');
        await this.api.editMessageText(
          chatId,
          messageId,
          [
            '✅ خشتەی دەوامی ٤:٠٠ پاشەکەوتکرا',
            `کارمەند: ${member ? pointMemberDisplayLabel(member) : session.userId}`,
            formatShiftScheduleSummary(entry),
          ].join('\n'),
          {
            reply_markup: controlShiftEmployeeActionsInlineKeyboard(session.userId, true),
          }
        );
      } catch (error: any) {
        await answer(error?.message || 'هەڵە');
      }
      return;
    }

    if (parsed.kind === 'shift_clear_ask') {
      await answer();
      const member = getPointMember(parsed.userId);
      const schedule = getShiftSchedule(parsed.userId);
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'سڕینەوەی خشتەی دەوامی ٤:٠٠؟',
          `کارمەند: ${member ? pointMemberDisplayLabel(member) : parsed.userId}`,
          schedule ? formatShiftScheduleSummary(schedule) : 'خشتە نییە.',
          '',
          'دوای سڕینەوە، بیرخستنەوەی بەیانی ئاسایی دەگەڕێتەوە.',
        ].join('\n'),
        { reply_markup: controlShiftClearConfirmInlineKeyboard(parsed.userId) }
      );
      return;
    }

    if (parsed.kind === 'shift_clear_confirm') {
      await answer('سڕایەوە');
      clearControlSession(user.id);
      const cleared = clearShiftSchedule(parsed.userId);
      const member = getPointMember(parsed.userId);
      await this.api.editMessageText(
        chatId,
        messageId,
        cleared
          ? [
              '✅ خشتە سڕایەوە',
              `کارمەند: ${member ? pointMemberDisplayLabel(member) : parsed.userId}`,
              'ئێستا بیرخستنەوەی بەیانی ئاسایی بەکاردێت.',
            ].join('\n')
          : 'خشتە نەدۆزرایەوە (پێشتر سڕابووە).',
        {
          reply_markup: controlShiftEmployeeActionsInlineKeyboard(parsed.userId, false),
        }
      );
      return;
    }

    if (parsed.kind === 'tasks_feature_toggle') {
      ensureTasksFeature();
      ensureTasksTestersDefaults();
      const next = !isTasksEnabled();
      setTasksEnabled(next);
      await answer(next ? 'ئەرکەکان ON' : 'ئەرکەکان OFF');
      try {
        await this.api.editMessageText(chatId, messageId, formatTasksFeatureStatus(), {
          reply_markup: controlTasksFeatureInlineKeyboard(next),
        });
      } catch {
        await this.api.sendMessage(chatId, formatTasksFeatureStatus(), {
          reply_markup: controlTasksFeatureInlineKeyboard(next),
        });
      }
      return;
    }

    if (parsed.kind === 'assign_branches') {
      await answer();
      await this.startAssignFlow(chatId, user.id);
      return;
    }

    if (parsed.kind === 'assign_branch') {
      await answer();
      await this.openAssignPicker(chatId, user.id, parsed.branchId, messageId);
      return;
    }

    if (parsed.kind === 'toggle') {
      const session = getControlSession(user.id);
      const selected =
        session.kind === 'assign_pick' && session.branchId === parsed.branchId
          ? [...session.selected]
          : [];
      const index = selected.indexOf(parsed.workId);
      const nowSelected = index < 0;
      if (index >= 0) selected.splice(index, 1);
      else selected.push(parsed.workId);

      setControlSession(user.id, {
        kind: 'assign_pick',
        branchId: parsed.branchId,
        selected,
      });
      await answer(nowSelected ? 'هەڵبژێردرا ✅' : 'لابرا');
      await this.openAssignPicker(chatId, user.id, parsed.branchId, messageId);
      return;
    }

    if (parsed.kind === 'assign_selected') {
      await answer();
      const session = getControlSession(user.id);
      const selected =
        session.kind === 'assign_pick' && session.branchId === parsed.branchId
          ? session.selected
          : [];
      try {
        const result = assignWorksToPoint(parsed.branchId, selected);
        clearControlSession(user.id);
        const lines = [
          `✅ ${result.assigned.length} ئەرک نێردرا بۆ بۆتی پۆینت`,
          `لق: ${result.branch.name}`,
          ...result.assigned.map(
            (work, i) =>
              `${i + 1}. [${taskTypeLabel(work.taskType)}] ${work.title} · ${
                formatTaskDurationLabel(work.durationSeconds) || 'ماوە: دانەنراوە'
              }`
          ),
        ];
        if (result.recalled.length) {
          lines.push(
            '',
            `↩ ${result.recalled.length} ئەرکی کۆنی کراوە گەڕێنرایەوە (تێکەڵ نەبن).`
          );
        }
        await this.api.editMessageText(chatId, messageId, lines.join('\n'));
        await this.api.sendMessage(
          chatId,
          this.mainBotUsername
            ? `ئێستا تەنها ئەم ${result.assigned.length} ئەرکە لە @${this.mainBotUsername} دەرکەون.`
            : `ئێستا تەنها ئەم ${result.assigned.length} ئەرکە لە بۆتی پۆینت دەرکەون.`,
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'ناردن سەرنەکەوت', {
          reply_markup: controlErakekanKeyboard(),
        });
      }
      return;
    }

    if (parsed.kind === 'assign_all') {
      await answer();
      try {
        const result = assignAllListedInBranch(parsed.branchId);
        clearControlSession(user.id);
        const lines = [
          `✅ هەموو ${result.assigned.length} ئەرکی لقی "${result.branch.name}" نێردرا بۆ پۆینت`,
          ...result.assigned.map(
            (work, i) =>
              `${i + 1}. [${taskTypeLabel(work.taskType)}] ${work.title} · ${
                formatTaskDurationLabel(work.durationSeconds) || 'ماوە: دانەنراوە'
              }`
          ),
        ];
        if (result.recalled.length) {
          lines.push(
            '',
            `↩ ${result.recalled.length} ئەرکی کۆنی کراوە گەڕێنرایەوە (تێکەڵ نەبن).`
          );
        }
        await this.api.editMessageText(chatId, messageId, lines.join('\n'));
        await this.api.sendMessage(
          chatId,
          this.mainBotUsername
            ? `ئێستا تەنها ئەم ${result.assigned.length} ئەرکە لە @${this.mainBotUsername} دەرکەون.`
            : `ئێستا تەنها ئەم ${result.assigned.length} ئەرکە لە بۆتی پۆینت دەرکەون.`,
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'ناردن سەرنەکەوت', {
          reply_markup: controlErakekanKeyboard(),
        });
      }
      return;
    }

    if (parsed.kind === 'duration_branch') {
      await answer();
      const branch = findBranch(parsed.branchId);
      if (!branch || branch.works.length === 0) {
        await this.api.sendMessage(chatId, 'ئەرک نەدۆزرایەوە.', {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      await this.api.editMessageText(
        chatId,
        messageId,
        `ئەرکێک هەڵبژێرە بۆ دانانی ماوە (لق: ${branch.name}):`,
        { reply_markup: controlDurationWorksInlineKeyboard(branch) }
      );
      return;
    }

    if (parsed.kind === 'pick_duration_work' || parsed.kind === 'edit_duration') {
      await answer();
      const branch = findBranch(parsed.branchId);
      const work = branch?.works.find((entry) => entry.id === parsed.workId);
      if (!branch || !work) {
        await this.api.sendMessage(chatId, 'ئەرک نەدۆزرایەوە.', {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      setControlSession(user.id, {
        kind: 'await_work_duration_edit',
        branchId: branch.id,
        workId: work.id,
      });
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          'دانانی / گۆڕینی ماوە',
          `لق: ${branch.name}`,
          `ئەرک: ${work.title}`,
          formatTaskDurationLabel(work.durationSeconds) || 'ماوە: دانەنراوە',
          '',
          TASK_DURATION_PROMPT,
        ].join('\n')
      );
      return;
    }

    if (parsed.kind === 'pick_type_work') {
      await answer();
      const branch = findBranch(parsed.branchId);
      const work = branch?.works.find((entry) => entry.id === parsed.workId);
      if (!branch || !work) {
        await this.api.sendMessage(chatId, 'ئەرک نەدۆزرایەوە.', {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          `گۆڕینی جۆر`,
          `لق: ${branch.name}`,
          `ئەرک: ${work.title}`,
          `ئێستا: ${taskTypeLabel(work.taskType)}`,
          formatTaskDurationLabel(work.durationSeconds) || 'ماوە: دانەنراوە',
          '',
          'جۆری نوێ هەڵبژێرە، یان ماوە بگۆڕە:',
        ].join('\n'),
        { reply_markup: controlSetTaskTypeInlineKeyboard(branch.id, work.id) }
      );
      return;
    }

    if (parsed.kind === 'set_type') {
      try {
        const result = setWorkTaskType(parsed.branchId, parsed.workId, parsed.taskType);
        await answer(`جۆر: ${taskTypeLabel(result.work.taskType)}`);
        clearControlSession(user.id);
        await this.api.editMessageText(
          chatId,
          messageId,
          [
            '✅ جۆری ئەرک نوێکرایەوە',
            `لق: ${result.branch.name}`,
            `ئەرک: ${result.work.title}`,
            `جۆر: ${taskTypeLabel(result.work.taskType)}`,
            formatTaskDurationLabel(result.work.durationSeconds) || 'ماوە: دانەنراوە',
          ].join('\n')
        );
        await this.api.sendMessage(chatId, 'مێنووی ئەرکەکان:', {
          reply_markup: controlErakekanKeyboard(),
        });
      } catch (error: any) {
        await answer('سەرنەکەوت');
        await this.api.sendMessage(chatId, error.message || 'گۆڕینی جۆر سەرنەکەوت', {
          reply_markup: controlErakekanKeyboard(),
        });
      }
    }
  }
}
