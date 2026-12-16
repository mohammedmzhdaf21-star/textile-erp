import { TelegramApi } from './api.js';
import { formatTaskDurationLabel } from './taskDuration.js';
import {
  formatTaskCountdownMessage,
  missingDurationActivateMessage,
} from './taskCountdown.js';
import {
  attendanceCameraBranchId,
  attendanceCameraWorkId,
  attendanceDayClosedMessage,
  getTodayCompletion,
  getTodayWorkBranch,
  getZonedParts,
  hasCompletedAttendanceToday,
  isAbsentCompletion,
  isAttendanceDayClosed,
  recordAttendanceSelfie,
  registerEmployee,
  resolveAttendanceChatId,
  resolveEmployeeDisplayName,
  setAttendanceWorkBranch,
  todayAttendanceTitle,
} from './attendance.js';
import {
  askAttendanceWorkBranch,
  deliverAttendanceSelfie,
  refreshAttendanceGroupBranchCaption,
} from './attendanceNotify.js';
import { sendAttendanceReminderToUser } from './attendanceScheduler.js';
import {
  TASK_PHOTO_MAX,
  TASK_PHOTO_MIN,
  activeTaskBlockMessage,
  canConfirmBeforePhotos,
  activateWork,
  bindTaskCountdownMessage,
  pauseWork,
  resumeWork,
  checkWorkDone,
  confirmAfterPhotos,
  findBranch,
  findWork,
  getUserActiveWork,
  isAttendanceWorkTitle,
  listBranches,
  listOpenWorks,
  listUserActiveWorks,
  photoProgressLabel,
  statusLabel,
  taskTypeLabel,
  takeWork,
} from './erakekan.js';
import { buildCameraUrl, resolveCameraPublicUrl } from './cameraServer.js';
import { loadEnvKey } from './env.js';
import { postCompletionAlbumToLinkedGroup } from './groupNotify.js';
import {
  BTN,
  controlPointJoinRequestInlineKeyboard,
  parsePointCallback,
  pointAfterCameraKeyboard,
  pointAfterProgressKeyboard,
  pointAttendanceActionsKeyboard,
  pointAttendanceWorkBranchInlineKeyboard,
  pointAwaitAfterKeyboard,
  pointBeforeCameraKeyboard,
  pointBeforeProgressKeyboard,
  pointBranchesInlineKeyboard,
  pointCameraKeyboard,
  pointCameraWebAppInline,
  pointCompletedKeyboard,
  pointHomeKeyboard,
  pointMyWorksInlineKeyboard,
  pointOpenWorkActionsKeyboard,
  pointOpenWorkBlockedKeyboard,
  pointWorksInlineKeyboard,
} from './keyboards.js';
import {
  attendanceChatPhotoDisabledMessage,
  isAttendanceChatPhotoEnabled,
} from './features.js';
import { downloadWorkPhoto, pickLargestPhoto } from './photos.js';
import {
  LINK_PAYLOAD,
  extractCommandPayload,
  helpText,
  isGroupChat,
  toLinkedGroup,
} from './link.js';
import { isControlOwner, readControlOwner } from './owner.js';
import {
  awardOptionalCompletion,
  formatBalanceLine,
  formatLedgerLines,
  listLedgerForUser,
} from './points.js';
import {
  canReRequestAccess,
  getPointMember,
  isApprovedPointMember,
  markOwnerNotified,
  markUserWaitingNotified,
  pointAccessBlockedMessage,
  shouldTellUserWaiting,
  upsertPendingAccessRequest,
} from './pointMembers.js';
import {
  clearPointSession,
  getPointSession,
  setPointSession,
} from './sessions.js';
import {
  clearAttendanceGroup,
  clearLinkedGroup,
  readAttendanceGroup,
  readLinkedGroup,
  writeAttendanceGroup,
  writeLinkedGroup,
} from './store.js';
import { resolvePersonDisplayName } from './displayName.js';
import {
  canUseTasks,
  tasksDisabledEmployeeMessage,
} from './features.js';
import {
  migrateStoredGroupChatId,
  notifyOwnerGroupMigrated,
} from './chatMigration.js';
import { recordOutboundMessage } from './outboundMessages.js';
import type { BotProfile, TelegramUpdate, TelegramUser } from './types.js';

function takerFromUser(user: TelegramUser) {
  return {
    userId: user.id,
    username: user.username || null,
    name: resolvePersonDisplayName({
      firstName: user.first_name,
      lastName: user.last_name,
      username: user.username,
      fallbackId: user.id,
    }),
  };
}

export class StandaloneTelegramBot {
  private controlApi: TelegramApi | null = null;

  constructor(
    private readonly api: TelegramApi,
    private readonly profile: BotProfile,
    private readonly cameraPublicUrl: string | null = null,
    private readonly botToken: string = ''
  ) {}

  /** Wire Info bot API after startup so join requests notify the owner. */
  setControlApi(api: TelegramApi | null) {
    this.controlApi = api;
  }

  /** Always re-read .env so tunnel rotations from the HTTPS guard apply without a restart race. */
  private liveCameraPublicUrl(): string | null {
    return resolveCameraPublicUrl(loadEnvKey) || this.cameraPublicUrl;
  }

  private buildLiveCameraUrl(
    branchId: string,
    workId: string,
    kind: 'before' | 'after' | 'attendance',
    userId: number
  ): string | null {
    const base = this.liveCameraPublicUrl();
    if (!base) return null;
    return buildCameraUrl(base, branchId, workId, kind, {
      userId,
      botToken: this.botToken,
    });
  }

  private registerPointUser(user: TelegramUser | undefined | null) {
    if (!user?.id) return;
    if (!isApprovedPointMember(user.id)) return;
    registerEmployee({
      userId: user.id,
      username: user.username || null,
      firstName: user.first_name,
      lastName: user.last_name,
      name: resolvePersonDisplayName({
        firstName: user.first_name,
        lastName: user.last_name,
        username: user.username,
        fallbackId: user.id,
      }),
    });
  }

  /**
   * Gate private Point-bot usage behind owner approval.
   * Group link/status commands stay available without membership.
   */
  private async ensurePointAccess(
    chatId: number,
    user: TelegramUser
  ): Promise<{ allowed: boolean }> {
    if (isApprovedPointMember(user.id)) {
      this.registerPointUser(user);
      return { allowed: true };
    }

    if (!canReRequestAccess(user.id)) {
      if (shouldTellUserWaiting(user.id)) {
        await this.api.sendMessage(chatId, pointAccessBlockedMessage(getPointMember(user.id)));
        markUserWaitingNotified(user.id);
      }
      return { allowed: false };
    }

    const { member, shouldNotifyOwner } = upsertPendingAccessRequest({
      userId: user.id,
      username: user.username || null,
      firstName: user.first_name || null,
      lastName: user.last_name || null,
      name: resolvePersonDisplayName({
        firstName: user.first_name,
        lastName: user.last_name,
        username: user.username,
        fallbackId: user.id,
      }),
    });

    if (shouldNotifyOwner) {
      await this.notifyOwnerJoinRequest(member);
      markOwnerNotified(member.userId);
    }

    if (shouldTellUserWaiting(user.id)) {
      await this.api.sendMessage(chatId, pointAccessBlockedMessage(member));
      markUserWaitingNotified(user.id);
    }
    return { allowed: false };
  }

  private async notifyOwnerJoinRequest(member: {
    userId: number;
    name: string;
    username: string | null;
    firstName?: string | null;
    lastName?: string | null;
  }) {
    const ownerId =
      process.env.TELEGRAM_CONTROL_OWNER_ID?.trim() ||
      readControlOwner()?.telegramUserId ||
      null;
    if (!ownerId || !this.controlApi) {
      console.error(
        '[point] join request pending but control API/owner missing',
        member.userId
      );
      return;
    }
    const label = resolvePersonDisplayName({
      registeredName: member.name,
      firstName: member.firstName,
      lastName: member.lastName,
      username: member.username,
      fallbackId: member.userId,
    });
    const profileBits = [member.firstName, member.lastName]
      .map((part) => String(part || '').trim())
      .filter(Boolean)
      .join(' ');
    try {
      await this.controlApi.sendMessage(
        ownerId,
        [
          '🆕 داواکاریی نوێ بۆ بۆتی پۆینت',
          `ناو: ${label}`,
          profileBits && profileBits !== label ? `پرۆفایل: ${profileBits}` : null,
          member.username ? `یوزەرنەیم: @${member.username}` : 'یوزەرنەیم: نییە',
          `ناسنامە: ${member.userId}`,
          '',
          'قبوڵ بکە یان ڕەتی بکەرەوە:',
        ]
          .filter(Boolean)
          .join('\n'),
        { reply_markup: controlPointJoinRequestInlineKeyboard(member.userId) }
      );
    } catch (error) {
      console.error('[point] owner join-notify failed', error);
    }
  }


  private homeKb(userId?: number | null) {
    return pointHomeKeyboard(userId != null ? { userId } : undefined);
  }

  /** Returns true when the user must not see/use task flows. */
  private async refuseTasksIfDisabled(
    chatId: number | string,
    userId: number,
    messageId?: number
  ): Promise<boolean> {
    if (canUseTasks(userId)) return false;
    const text = tasksDisabledEmployeeMessage();
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, text);
        return true;
      } catch {
        // fall through to send
      }
    }
    await this.api.sendMessage(chatId, text, {
      reply_markup: this.homeKb(userId),
      track: { kind: 'attendance' },
    });
    return true;
  }

  private async openAttendanceSelfie(chatId: number, userId: number, note?: string) {
    const { localDate } = getZonedParts();
    const title = todayAttendanceTitle(undefined, undefined, userId);
    if (isAttendanceDayClosed(localDate)) {
      await this.api.sendMessage(chatId, attendanceDayClosedMessage(localDate), {
        reply_markup: this.homeKb(userId),
        track: { kind: 'attendance' },
      });
      return;
    }
    if (hasCompletedAttendanceToday(userId)) {
      const done = getTodayCompletion(userId);
      if (isAbsentCompletion(done)) {
        await this.api.sendMessage(chatId, attendanceDayClosedMessage(localDate), {
          reply_markup: this.homeKb(userId),
          track: { kind: 'attendance' },
        });
        return;
      }
      await this.api.sendMessage(
        chatId,
        [
          '✅ ئەمڕۆ ئامادەبوونت تۆمار کراوە.',
          `ئەرک: ${done?.title || title}`,
          done ? `کات: ${done.localTime} — ${done.late ? 'دواکەوتوو' : 'لە کاتدا'}` : '',
          done?.workBranchName ? `لقی ئەمڕۆ: ${done.workBranchName}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        { reply_markup: this.homeKb(userId), track: { kind: 'attendance' } }
      );
      await askAttendanceWorkBranch(this.api, userId, { completion: done });
      return;
    }
    setPointSession(userId, { kind: 'await_attendance', localDate });
    const url = this.buildLiveCameraUrl(
      attendanceCameraBranchId(),
      attendanceCameraWorkId(localDate),
      'attendance',
      userId
    );
    const intro = note || `ئامادەبوونی ئەمڕۆ: ${title}`;
    const helpLines = [
      'ئەگەر کامێرا نەکرایەوە:',
      '→ Settings → Telegram → Camera بکەرەوە، بۆت دابخە و دووبارە بکەرەوە',
      '→ لە ناو پەڕەکە دوگمەی «کردنەوەی کامێرای ئایفۆن» دابگرە (سێڵفی ڕاستەوخۆ)',
      '→ وێنەی ئاسایی/گەلەری لە چات قبوڵ نییە',
    ];
    if (!url) {
      await this.api.sendMessage(
        chatId,
        [intro, '', 'بەستەری کامێرا ئامادە نییە.', ...helpLines].join('\n'),
        {
          reply_markup: pointCameraKeyboard('attendance', { userId }),
          track: { kind: 'attendance' },
        }
      );
      return;
    }
    await this.api.sendMessage(
      chatId,
      [
        intro,
        '',
        '١) دوگمەی کامێرا دابگرە (سێڵفی پێشەوە).',
        '٢) ئەگەر getUserMedia کار نەکات — لە ناو پەڕەکە «کردنەوەی کامێرای ئایفۆن» دابگرە.',
        '٣) وێنەی چات/گەلەری قبوڵ نییە — تەنها کامێرا.',
        'ئەم ئەرکە «وەرگرتن» و ئەرکی چالاک ناگرێتەوە.',
      ].join('\n'),
      {
        reply_markup: pointCameraWebAppInline(url, 'attendance'),
        track: { kind: 'attendance' },
      }
    );
    await this.api.sendMessage(chatId, helpLines.join('\n'), {
      reply_markup: pointCameraKeyboard('attendance', { userId }),
      track: { kind: 'attendance' },
    });
  }

  private async acceptAttendanceChatPhoto(
    chatId: number,
    user: TelegramUser,
    fileId: string
  ): Promise<void> {
    const { localDate } = getZonedParts();
    if (isAttendanceDayClosed(localDate)) {
      clearPointSession(user.id);
      await this.api.sendMessage(chatId, attendanceDayClosedMessage(localDate), {
        reply_markup: this.homeKb(user.id),
        track: { kind: 'attendance' },
      });
      return;
    }
    const identity = resolveEmployeeDisplayName(user.id, {
      username: user.username || null,
      name: resolvePersonDisplayName({
        firstName: user.first_name,
        lastName: user.last_name,
        username: user.username,
        fallbackId: user.id,
      }),
    });
    const saved = await downloadWorkPhoto(
      this.api,
      fileId,
      `att-${user.id}-${Date.now()}`,
      'before'
    );
    let recorded;
    try {
      recorded = recordAttendanceSelfie({
        userId: user.id,
        username: identity.username,
        name: identity.name,
        photoPath: saved.localPath,
        clientUploadId: `chat:${saved.fileId}`,
      });
    } catch (error: any) {
      clearPointSession(user.id);
      await this.api.sendMessage(
        chatId,
        error?.message || attendanceDayClosedMessage(localDate),
        { reply_markup: this.homeKb(user.id), track: { kind: 'attendance' } }
      );
      return;
    }
    clearPointSession(user.id);
    if (recorded.created || recorded.replaced) {
      try {
        await deliverAttendanceSelfie(this.api, recorded.completion);
      } catch (error) {
        console.error('[attendance] chat-photo group deliver failed', error);
      }
    }
    const statusLine = recorded.completion.late
      ? 'دواکەوتوو تۆمارکرا (late).'
      : 'لە کاتدا تۆمارکرا (on time).';
    const msg = recorded.created
      ? `✅ سێڵفی ئامادەبوون وەرگیرا (لە چات).\n${statusLine}`
      : recorded.replaced
        ? `✅ هەمان سێڵفی نوێکرایەوە (لە چات).\n${statusLine}`
        : `ℹ️ پێشتر ئەمڕۆ ئامادەبوونت تۆمار کراوە.\n${statusLine}`;
    await this.api.sendMessage(chatId, msg, {
      reply_markup: this.homeKb(user.id),
      track: { kind: 'attendance' },
    });
    await askAttendanceWorkBranch(this.api, user.id, { completion: recorded.completion });
  }

  private cameraPrompt(
    branchId: string,
    workId: string,
    kind: 'before' | 'after',
    userId: number
  ): {
    text: string;
    reply_markup: Record<string, unknown>;
  } {
    const label = kind === 'after' ? 'وێنەی دوای' : 'وێنەی پێش';
    if (!this.liveCameraPublicUrl()) {
      return {
        text: [
          `${label} تەنها لە کامێرا قبوڵە (گەلەری/فایل قەدەغەیە).`,
          'CAMERA_WEBAPP_URL دانەنراوە — لە .env دایبنێ و بۆت ڕیستارت بکە.',
        ].join('\n'),
        reply_markup: this.homeKb(userId),
      };
    }
    return {
      text: [
        `${label}: تەنها وێنەی ئێستا لە کامێرا (${TASK_PHOTO_MIN}–${TASK_PHOTO_MAX} دانە).`,
        'گەلەری، فایل، و وێنەی کۆن قبوڵ نین.',
        '',
        '«📷 کردنەوەی کامێرا» دابگرە (بەستەر هەمیشە نوێ دەبێتەوە)، پاشان: ١) گرتن  ٢) ناردن بۆ چات.',
        `دووبارە بکەرەوە تا لانیکەم ${TASK_PHOTO_MIN} وێنە (زۆرترین ${TASK_PHOTO_MAX}).`,
        'ئەگەر بەستەر کۆن بوو: «🔄 نوێکردنەوەی کامێرا».',
      ].join('\n'),
      // Reply keyboard never embeds web_app — URL is issued at click time.
      reply_markup:
        kind === 'after' ? pointAfterCameraKeyboard() : pointBeforeCameraKeyboard(),
    };
  }

  /** Send a fresh Mini App button using the current CAMERA_WEBAPP_URL (click-time). */
  private async sendLiveCameraOpen(
    chatId: number,
    branchId: string,
    workId: string,
    kind: 'before' | 'after',
    userId: number,
    note?: string
  ) {
    const url = this.buildLiveCameraUrl(branchId, workId, kind, userId);
    const prompt = this.cameraPrompt(branchId, workId, kind, userId);
    if (!url) {
      await this.api.sendMessage(chatId, prompt.text, {
        reply_markup: prompt.reply_markup,
        track: { kind: 'task' },
      });
      return;
    }
    const intro = note || 'دوگمەی خوارەوە دابگرە بۆ کردنەوەی کامێرا (بەستەری ئێستا):';
    const ngrokFreeHint = /ngrok-free\.(dev|app)|\.ngrok\.(io|app|dev)/i.test(url)
      ? [
          '',
          '⚠️ ئەگەر پەڕەی ئاگاداری ngrok («You are about to visit…») دەرکەوت: دوگمەی Visit دابگرە جارێک — پاشان کامێرا دەکرێتەوە. (پلانی خۆڕایی ngrok؛ لە ئایڤۆن/تێلێگرام پێویستە.)',
        ].join('\n')
      : '';
    await this.api.sendMessage(chatId, [intro, '', prompt.text, ngrokFreeHint].filter(Boolean).join('\n'), {
      reply_markup: pointCameraWebAppInline(url, kind),
      track: { kind: 'task' },
    });
    await this.api.sendMessage(chatId, 'بۆ کردنەوەی دووبارە یان نوێکردنەوە:', {
      reply_markup: prompt.reply_markup,
      track: { kind: 'task' },
    });
  }

  private beforeCameraPrompt(branchId: string, workId: string, userId: number) {
    return this.cameraPrompt(branchId, workId, 'before', userId);
  }

  private afterCameraPrompt(branchId: string, workId: string, userId: number) {
    return this.cameraPrompt(branchId, workId, 'after', userId);
  }

  async handleUpdate(update: TelegramUpdate): Promise<void> {
    if (update.callback_query) {
      await this.handleCallback(update);
      return;
    }
    if (update.my_chat_member) {
      await this.handleMembership(update);
      return;
    }
    if (update.message) {
      await this.handleMessage(update);
    }
  }

  private async handleMembership(update: TelegramUpdate): Promise<void> {
    const event = update.my_chat_member!;
    if (event.new_chat_member.user.id !== this.profile.id) return;
    if (!isGroupChat(event.chat.type)) return;

    const status = event.new_chat_member.status;
    if (status === 'member' || status === 'administrator') {
      const linked = writeLinkedGroup(toLinkedGroup(event.chat));
      await this.api.sendMessage(
        event.chat.id,
        [
          `ئەم گرووپە وەک گرووپی ڕاپۆرت بە @${this.profile.username} بەسترا.`,
          `ناو: ${linked.title}`,
          '',
          'دوای تەواوبوونی ئەرک، وێنەی پێش+دوای لێرە وەک ئەلبوم دەنێردرێت.',
          `ئەگەر پێویست بوو دووبارە /link@${this.profile.username} بنێرە یان /status@${this.profile.username}.`,
        ].join('\n')
      );
      return;
    }

    if (status === 'left' || status === 'kicked') {
      const current = readLinkedGroup();
      if (current && current.chatId === String(event.chat.id)) {
        clearLinkedGroup();
      }
    }
  }

  /** Keep report + attendance group stores valid after Telegram upgrades group → supergroup. */
  private handleChatMigration(message: NonNullable<TelegramUpdate['message']>): boolean {
    if (message.migrate_to_chat_id == null) return false;
    const migrated = migrateStoredGroupChatId(message.chat.id, message.migrate_to_chat_id);
    if (!migrated) return false;
    console.log(
      `[link] migrated ${migrated.kind} group ${migrated.previous.chatId} → ${migrated.next.chatId}`
    );
    void notifyOwnerGroupMigrated(migrated);
    return true;
  }

  private async handleCallback(update: TelegramUpdate): Promise<void> {
    const query = update.callback_query!;
    const data = query.data || '';
    const parsed = parsePointCallback(data);
    const chatId = query.message?.chat.id;
    const messageId = query.message?.message_id;
    const user = query.from;
    const userId = user.id;

    // Attendance work-branch answers inside its handler (with feedback text).
    const deferAnswer = parsed?.kind === 'attendance_work_branch';
    if (!deferAnswer) {
      try {
        await this.api.answerCallbackQuery(query.id);
      } catch {
        // Ignore stale callback answers.
      }
    }

    if (!parsed || chatId == null || messageId == null) {
      if (deferAnswer) {
        try {
          await this.api.answerCallbackQuery(query.id);
        } catch {
          // ignore
        }
      }
      return;
    }

    if (query.message?.chat.type === 'private') {
      const access = await this.ensurePointAccess(chatId, user);
      if (!access.allowed) {
        if (deferAnswer) {
          try {
            await this.api.answerCallbackQuery(query.id, 'چاوەڕێی قبوڵکردن');
          } catch {
            // ignore
          }
        }
        return;
      }
    }

    const taskKinds = new Set([
      'branches',
      'mine',
      'branch',
      'work',
      'take',
      'activate',
      'pause',
      'resume',
      'done',
      'complete_after',
    ]);
    if (taskKinds.has(parsed.kind)) {
      // Attendance titles still route into selfie via take/done/complete_after handlers.
      if (
        parsed.kind === 'take' ||
        parsed.kind === 'activate' ||
        parsed.kind === 'pause' ||
        parsed.kind === 'resume' ||
        parsed.kind === 'done' ||
        parsed.kind === 'complete_after'
      ) {
        const existing = findWork(parsed.branchId, parsed.workId);
        if (existing && isAttendanceWorkTitle(existing.work.title)) {
          // fall through to attendance selfie path
        } else if (await this.refuseTasksIfDisabled(chatId, userId, messageId)) {
          return;
        }
      } else if (await this.refuseTasksIfDisabled(chatId, userId, messageId)) {
        return;
      }
    }

    if (parsed.kind === 'home') {
      clearPointSession(user.id);
      await this.api.editMessageText(
        chatId,
        messageId,
        helpText(this.profile.username, readLinkedGroup(), {
          tasksEnabled: canUseTasks(userId),
        }),
        { reply_markup: { inline_keyboard: [] } }
      );
      await this.api.sendMessage(chatId, 'مێنووی سەرەکی:', {
        reply_markup: this.homeKb(userId),
      });
      return;
    }

    if (parsed.kind === 'branches') {
      await this.showBranchesPicker(chatId, messageId, userId);
      return;
    }

    if (parsed.kind === 'mine') {
      await this.showMyTasks(chatId, user.id, messageId);
      return;
    }

    if (parsed.kind === 'attendance') {
      this.registerPointUser(user);
      await this.openAttendanceSelfie(chatId, user.id);
      return;
    }

    if (parsed.kind === 'attendance_work_branch') {
      this.registerPointUser(user);
      const answer = async (text?: string) => {
        try {
          await this.api.answerCallbackQuery(query.id, text);
        } catch {
          // Already answered / stale — ignore.
        }
      };
      try {
        await this.handleAttendanceWorkBranch(
          chatId,
          messageId,
          user.id,
          parsed.localDate,
          parsed.branchId,
          answer
        );
      } catch (error: any) {
        console.error('[point] attendance work-branch handler failed', error);
        await answer('هەڵە');
        await this.api.sendMessage(
          chatId,
          `نەتوانرا لقی کار تۆمار بکرێت.\n${error?.message || 'هەڵەی نەزانراو'}`,
          { reply_markup: this.homeKb(userId) }
        );
      }
      return;
    }

    if (parsed.kind === 'branch') {
      await this.showWorksPicker(chatId, messageId, parsed.branchId, user.id);
      return;
    }

    if (parsed.kind === 'work') {
      await this.showWorkDetail(chatId, messageId, parsed.branchId, parsed.workId, user.id);
      return;
    }

    if (parsed.kind === 'take') {
      try {
        const existing = findWork(parsed.branchId, parsed.workId);
        if (existing && isAttendanceWorkTitle(existing.work.title)) {
          this.registerPointUser(user);
          await this.openAttendanceSelfie(
            chatId,
            user.id,
            `ئامادەبوون: ${existing.work.title} (بەبێ وەرگرتنی ئەرک)`
          );
          return;
        }
        const result = takeWork(parsed.branchId, parsed.workId, takerFromUser(user));
        setPointSession(user.id, {
          kind: 'await_before',
          branchId: result.branch.id,
          workId: result.work.id,
        });
        // edit keeps same message_id; record for scrub when this was a fresh path later.
        await this.api.editMessageText(
          chatId,
          messageId,
          [
            `ئەرکت وەرگرت: ${result.work.title}`,
            `لق: ${result.branch.name}`,
            ...(canUseTasks(user.id) && formatTaskDurationLabel(result.work.durationSeconds)
              ? [formatTaskDurationLabel(result.work.durationSeconds)!]
              : []),
            '',
            `١) وێنەی پێش بنێرە (کامێرا) — لانیکەم ${TASK_PHOTO_MIN}، زۆرترین ${TASK_PHOTO_MAX}.`,
            '٢) کاتێک لانیکەم ٣ وێنەت هەبوو «چالاککردن» دابگرە.',
            '٣) ژمێریاری ماوە دەست پێ دەکات و لەم چاتەدا نوێ دەبێتەوە.',
            '٤) کاتێک کار تەواو بوو «تەواوبوونی ئەرک» دابگرە.',
            `٥) وێنەی دوای بنێرە (هەمان ${TASK_PHOTO_MIN}–${TASK_PHOTO_MAX}) بۆ داخستن.`,
            '',
            'تا ئەم ئەرکە تەواو نەبێت ناتوانیت ئەرکێکی تر وەربگریت.',
          ].join('\n'),
          { reply_markup: { inline_keyboard: [[{ text: 'ئەرکەکانی من', callback_data: 'p:m' }]] } }
        );
        recordOutboundMessage({
          userId: user.id,
          messageId,
          kind: 'task',
          preview: `ئەرکت وەرگرت: ${result.work.title}`,
        });
        await this.sendLiveCameraOpen(
          chatId,
          result.branch.id,
          result.work.id,
          'before',
          user.id
        );
      } catch (error: any) {
        const active = getUserActiveWork(user.id);
        await this.api.sendMessage(chatId, error.message || 'وەرگرتن سەرنەکەوت', {
          reply_markup: active
            ? pointOpenWorkBlockedKeyboard(active.branch.id)
            : this.homeKb(userId),
        });
      }
      return;
    }

    if (parsed.kind === 'activate') {
      try {
        const existing = findWork(parsed.branchId, parsed.workId);
        if (existing && isAttendanceWorkTitle(existing.work.title)) {
          await this.openAttendanceSelfie(chatId, user.id, `ئامادەبوون: ${existing.work.title}`);
          return;
        }
        if (!canUseTasks(user.id)) {
          await this.refuseTasksIfDisabled(chatId, user.id, messageId);
          return;
        }
        if (!existing?.work.durationSeconds) {
          await this.api.sendMessage(chatId, missingDurationActivateMessage(), {
            reply_markup: this.homeKb(user.id),
          });
          return;
        }
        const result = activateWork(parsed.branchId, parsed.workId, user.id);
        const text = formatTaskCountdownMessage(result.work);
        const delivered = await this.api.editCallbackMessage(chatId, messageId, text, {
          reply_markup: pointBeforeProgressKeyboard(result.work, result.branch.id),
          sourceMessage: query.message,
        });
        const boundId =
          delivered &&
          typeof delivered === 'object' &&
          'message_id' in delivered &&
          Number.isFinite(Number((delivered as { message_id: number }).message_id))
            ? Number((delivered as { message_id: number }).message_id)
            : messageId;
        const source = query.message;
        const activatedOnPhoto = Boolean(
          boundId === messageId &&
            (source?.photo?.length || (!source?.text && source?.caption != null))
        );
        bindTaskCountdownMessage(
          result.branch.id,
          result.work.id,
          Number(chatId),
          boundId,
          activatedOnPhoto
        );
      } catch (error: any) {
        const detail = error?.message || 'چالاککردن سەرنەکەوت';
        await this.api.sendMessage(
          chatId,
          /ماوەی ئەم ئەرکە دانەنراوە/.test(detail) ? missingDurationActivateMessage() : detail,
          { reply_markup: this.homeKb(user.id) }
        );
      }
      return;
    }

    if (parsed.kind === 'pause' || parsed.kind === 'resume') {
      try {
        const existing = findWork(parsed.branchId, parsed.workId);
        if (existing && isAttendanceWorkTitle(existing.work.title)) {
          await this.openAttendanceSelfie(chatId, user.id, `ئامادەبوون: ${existing.work.title}`);
          return;
        }
        if (!canUseTasks(user.id)) {
          await this.refuseTasksIfDisabled(chatId, user.id, messageId);
          return;
        }
        const result =
          parsed.kind === 'pause'
            ? pauseWork(parsed.branchId, parsed.workId, user.id)
            : resumeWork(parsed.branchId, parsed.workId, user.id);
        const text = formatTaskCountdownMessage(result.work);
        const delivered = await this.api.editCallbackMessage(chatId, messageId, text, {
          reply_markup: pointBeforeProgressKeyboard(result.work, result.branch.id),
          sourceMessage: query.message,
        });
        const boundId =
          delivered &&
          typeof delivered === 'object' &&
          'message_id' in delivered &&
          Number.isFinite(Number((delivered as { message_id: number }).message_id))
            ? Number((delivered as { message_id: number }).message_id)
            : messageId;
        const source = query.message;
        const onPhoto = Boolean(
          boundId === messageId &&
            (source?.photo?.length || (!source?.text && source?.caption != null))
        );
        bindTaskCountdownMessage(
          result.branch.id,
          result.work.id,
          Number(chatId),
          boundId,
          onPhoto || result.work.countdownUsesCaption
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error?.message || 'گۆڕینی ژمێریار سەرنەکەوت', {
          reply_markup: this.homeKb(user.id),
        });
      }
      return;
    }

    if (parsed.kind === 'done') {
      try {
        const existing = findWork(parsed.branchId, parsed.workId);
        if (existing && isAttendanceWorkTitle(existing.work.title)) {
          await this.openAttendanceSelfie(chatId, user.id, `ئامادەبوون: ${existing.work.title}`);
          return;
        }
        const result = checkWorkDone(parsed.branchId, parsed.workId, user.id);
        setPointSession(user.id, {
          kind: 'await_after',
          branchId: result.branch.id,
          workId: result.work.id,
        });
        const doneText = [
          `تەواوبوون تۆمارکرا: ${result.work.title}`,
          `وێنەی پێش: ${photoProgressLabel(result.work.beforePhotos.length)}`,
          '',
          `ئێستا وێنەی دوای بنێرە (لانیکەم ${TASK_PHOTO_MIN}، زۆرترین ${TASK_PHOTO_MAX}).`,
          'دوای لانیکەم ٣ وێنە «تەواوکردن / داخستن» دابگرە (یان تا ٥ زیاد بکە).',
        ].join('\n');
        // Before-photo confirmation is often a photo message — edit caption, not text.
        await this.api.editCallbackMessage(chatId, messageId, doneText, {
          reply_markup: pointAwaitAfterKeyboard(result.branch.id, result.work.id),
          sourceMessage: query.message,
        });
        await this.sendLiveCameraOpen(
          chatId,
          result.branch.id,
          result.work.id,
          'after',
          user.id
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'تەواوبوون سەرنەکەوت', {
          reply_markup: this.homeKb(userId),
        });
      }
      return;
    }

    if (parsed.kind === 'complete_after') {
      try {
        const existing = findWork(parsed.branchId, parsed.workId);
        if (existing && isAttendanceWorkTitle(existing.work.title)) {
          await this.openAttendanceSelfie(chatId, user.id, `ئامادەبوون: ${existing.work.title}`);
          return;
        }
        const result = confirmAfterPhotos(parsed.branchId, parsed.workId, user.id);
        clearPointSession(user.id);
        let pointsLine = '';
        try {
          // Optional awards only for users who may use tasks (testers OK; does not touch others).
          if (canUseTasks(user.id)) {
            const awarded = awardOptionalCompletion({
              branchId: result.branch.id,
              workId: result.work.id,
              userId: user.id,
              work: result.work,
            });
            if (awarded) {
              pointsLine = `\n+${awarded.delta} خاڵ (کۆ: ${awarded.balanceAfter})`;
            }
          }
        } catch (error) {
          console.error('[points] optional award failed', error);
        }
        const text = [
          `🏁 ئەرک تەواوکرا: ${result.work.title}`,
          `وێنەی پێش: ${result.work.beforePhotos.length}`,
          `وێنەی دوای: ${result.work.afterPhotos.length}`,
          `لق: ${result.branch.name}`,
          pointsLine.trim(),
        ]
          .filter(Boolean)
          .join('\n');
        await this.api.editCallbackMessage(chatId, messageId, text, {
          reply_markup: pointCompletedKeyboard(result.branch.id),
          sourceMessage: query.message,
        });
        try {
          await postCompletionAlbumToLinkedGroup(this.api, result.branch, result.work);
        } catch (error: any) {
          console.error('[point] group album notify crashed:', error?.message || error);
        }
        await this.api.sendMessage(
          chatId,
          pointsLine ? `ئەرک تەواوکرا.${pointsLine}` : 'ئەرک تەواوکرا.',
          { reply_markup: this.homeKb(userId) }
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'تەواوکردن سەرنەکەوت', {
          reply_markup: this.homeKb(userId),
        });
      }
    }
  }

  private async handleAttendanceWorkBranch(
    chatId: number | string,
    messageId: number | undefined,
    userId: number,
    localDate: string,
    branchIdOrName: string,
    answer: (text?: string) => Promise<void>
  ) {
    const branch = findBranch(branchIdOrName);
    if (!branch) {
      await answer('لق نەدۆزرایەوە');
      if (messageId != null) {
        try {
          await this.api.editMessageText(
            chatId,
            messageId,
            'ئەم لقە نەدۆزرایەوە — دوگمەیەکی نوێ هەڵبژێرە.'
          );
        } catch {
          // ignore
        }
      }
      return;
    }

    const result = setAttendanceWorkBranch({
      userId,
      branchId: branch.id,
      branchName: branch.name,
      expectedLocalDate: localDate,
    });

    if (result.stale) {
      await answer('بەسەرچوو');
      const text =
        'ئەم هەڵبژاردنە بۆ ڕۆژی پێشووە.\nدووبارە سێڵفی بنێرە یان دوگمەی نوێ بەکاربهێنە.';
      if (messageId != null) {
        try {
          await this.api.editMessageText(chatId, messageId, text);
        } catch {
          await this.api.sendMessage(chatId, text, { reply_markup: this.homeKb(userId) });
        }
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: this.homeKb(userId) });
      }
      return;
    }

    if (result.missingSelfie) {
      await answer('سەرەتا سێڵفی');
      await this.openAttendanceSelfie(Number(chatId), userId);
      return;
    }

    await answer(result.changed ? `لق: ${branch.name}` : 'هەمان لق');
    const { localDate: today } = getZonedParts();
    const confirm = result.changed
      ? `✅ لقی ئەمڕۆ: ${branch.name}`
      : `ℹ️ هەمان لق: ${branch.name}`;
    // Keep change-branch buttons on the confirm message; task buttons follow separately.
    const markup = pointAttendanceWorkBranchInlineKeyboard(
      listBranches(),
      today,
      branch.id
    );
    if (messageId != null) {
      try {
        await this.api.editMessageText(chatId, messageId, confirm, { reply_markup: markup });
      } catch {
        await this.api.sendMessage(chatId, confirm, { reply_markup: markup });
      }
    } else {
      await this.api.sendMessage(chatId, confirm, { reply_markup: markup });
    }

    // Tasks/pickers only when globally on or user is an allowlisted tester.
    if (canUseTasks(userId)) {
      await this.showWorksPicker(chatId, undefined, branch.id, userId, {
        fromAttendanceBranchPick: true,
      });
    } else {
      await this.api.sendMessage(chatId, '✅ ئامادەبوون و لقی کار تۆمارکران.', {
        reply_markup: this.homeKb(userId),
      });
    }

    if (result.changed || !result.completion.groupMessageId) {
      void refreshAttendanceGroupBranchCaption(this.api, result.completion).catch((error) => {
        console.error('[attendance] group branch caption refresh failed', error);
      });
    }
  }

  private async showBranchesPicker(
    chatId: number | string,
    messageId?: number,
    userId?: number
  ) {
    const branches = listBranches();
    if (branches.length === 0) {
      const text = 'هیچ لقێک نییە.\nلە بۆتی زانیاری لق و ئەرک زیاد بکە.';
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text);
      } else {
        await this.api.sendMessage(chatId, text, {
          reply_markup: this.homeKb(userId),
          track: { kind: 'task' },
        });
      }
      return;
    }

    const text = 'لقێک هەڵبژێرە بۆ ئەرکە کراوەکان:';
    const markup = pointBranchesInlineKeyboard(branches);
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
    } else {
      await this.api.sendMessage(chatId, text, {
        reply_markup: markup,
        track: { kind: 'task' },
      });
    }
  }

  private async showWorksPicker(
    chatId: number | string,
    messageId: number | undefined,
    branchIdOrName: string,
    userId?: number,
    opts?: { fromAttendanceBranchPick?: boolean }
  ) {
    if (userId != null && (await this.refuseTasksIfDisabled(chatId, userId, messageId))) {
      return;
    }
    const branch = findBranch(branchIdOrName);
    if (!branch) {
      const text = 'ئەم لقە نەدۆزرایەوە.';
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text, {
          reply_markup: pointBranchesInlineKeyboard(listBranches()),
        });
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: this.homeKb(userId) });
      }
      return;
    }

    // Assigned-to-Point = status `open` (not listed / revoked / completed).
    const openWorks = listOpenWorks(branch.id).map((row) => row.work);
    if (openWorks.length === 0) {
      const listed = branch.works.filter((work) => work.status === 'listed').length;
      const revoked = branch.works.filter((work) => work.status === 'revoked').length;
      const active =
        userId != null ? getUserActiveWork(userId) : null;
      const lines = [
        opts?.fromAttendanceBranchPick
          ? `لقی "${branch.name}" هەڵبژێردرا.`
          : `لقی "${branch.name}"`,
        'ئێستا هیچ ئەرکێکی نێردراو (کراوە) بۆ وەرگرتن نییە.',
        listed > 0
          ? `· ${listed} ئەرک لە زانیاری ماون (هێشتا «ناردن بۆ پۆینت» نەکراون).`
          : null,
        revoked > 0 ? `· ${revoked} ئەرک هەڵوەشێنراون.` : null,
        active ? `\n${activeTaskBlockMessage(active)}` : null,
        'لە بۆتی زانیاری ئەرک بنێرە بۆ پۆینت، پاشان دووبارە لق هەڵبژێرە.',
      ].filter(Boolean) as string[];
      const text = lines.join('\n');
      // Prefer a fresh message after attendance pick so the branch confirm stays visible.
      if (messageId != null && !opts?.fromAttendanceBranchPick) {
        await this.api.editMessageText(chatId, messageId, text, {
          reply_markup: pointBranchesInlineKeyboard(listBranches()),
        });
      } else {
        await this.api.sendMessage(chatId, text, {
          reply_markup: pointBranchesInlineKeyboard(listBranches()),
          track: { kind: 'task' },
        });
      }
      return;
    }

    const lines = [
      `ئەرکە کراوەکانی لقی "${branch.name}" (${openWorks.length}) — دانەیەک هەڵبژێرە:`,
      'تێبینی: ئامادەبوون (سێڵفی) بەبێ وەرگرتنی ئەرکە — ئەرکی چالاک ناگرێتەوە.',
    ];
    if (userId != null) {
      const active = getUserActiveWork(userId);
      if (active) {
        lines.push('', activeTaskBlockMessage(active));
      }
    }
    const text = lines.join('\n');
    const markup = pointWorksInlineKeyboard(branch, openWorks);
    try {
      if (messageId != null && !opts?.fromAttendanceBranchPick) {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } else {
        await this.api.sendMessage(chatId, text, {
          reply_markup: markup,
          track: { kind: 'task' },
        });
      }
    } catch (error: any) {
      // Fallback if edit fails or payload is too large for Telegram.
      console.error('[point] showWorksPicker send failed', error);
      await this.api.sendMessage(
        chatId,
        [
          `ئەرکە کراوەکانی لقی "${branch.name}" (${openWorks.length}):`,
          ...openWorks.slice(0, 40).map(
            (work, i) => `${i + 1}. ${work.title}`
          ),
          openWorks.length > 40 ? `… و ${openWorks.length - 40} ی تر` : '',
          error?.message ? `\n(ناردنی دوگمە سەرنەکەوت: ${error.message})` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        { reply_markup: this.homeKb(userId), track: { kind: 'task' } }
      );
    }
  }

  private async showMyTasks(chatId: number | string, userId: number, messageId?: number) {
    if (await this.refuseTasksIfDisabled(chatId, userId, messageId)) return;
    const rows = listUserActiveWorks(userId);
    if (rows.length === 0) {
      const text = 'هیچ ئەرکێکی چالاکت نییە.\nلە «ئەرکەکان» ئەرکێکی کراوە وەربگرە.';
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text);
      } else {
        await this.api.sendMessage(chatId, text, {
          reply_markup: this.homeKb(userId),
          track: { kind: 'task' },
        });
      }
      return;
    }

    const text = 'ئەرکەکانی من — دانەیەک هەڵبژێرە:';
    const markup = pointMyWorksInlineKeyboard(rows);
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
    } else {
      await this.api.sendMessage(chatId, text, {
        reply_markup: markup,
        track: { kind: 'task' },
      });
    }
  }

  private async showWorkDetail(
    chatId: number | string,
    messageId: number,
    branchId: string,
    workId: string,
    userId: number
  ) {
    const found = findWork(branchId, workId);
    if (!found) {
      await this.api.editMessageText(chatId, messageId, 'ئەم ئەرکە نەماوە.', {
        reply_markup: pointBranchesInlineKeyboard(listBranches()),
      });
      return;
    }

    const { branch, work } = found;
    const note = work.note ? `\nتێبینی: ${work.note}` : '';
    const who = work.takenBy
      ? `\nوەرگر: ${work.takenBy.username ? `@${work.takenBy.username}` : work.takenBy.name}`
      : '';
    const durationLabel = formatTaskDurationLabel(work.durationSeconds);
    const duration =
      canUseTasks(userId) && !isAttendanceWorkTitle(work.title) && durationLabel
        ? `\n${durationLabel}`
        : '';
    const header = `ئەرک\n\nلق: ${branch.name}\nناو: ${work.title}${note}\nجۆر: ${taskTypeLabel(work.taskType)}${duration}\nدۆخ: ${statusLabel(work.status)}${who}`;

    // Attendance = exactly one selfie. Never before/after, take, or 3–5 photos.
    if (isAttendanceWorkTitle(work.title)) {
      const done = hasCompletedAttendanceToday(userId);
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          header,
          '',
          '📷 ئامادەبوون: تەنها یەک سێڵفی (کامێرای پێشەوە).',
          'هیچ وێنەی پێش/دوای، وەرگرتن، یان ٣–٥ وێنە نییە.',
          'ئەرکی چالاک ناگرێتەوە.',
          done ? '✅ ئەمڕۆ تۆمارکراوە.' : 'هێشتا ئەمڕۆ تۆمار نەکراوە — دوگمەی سێڵفی دابگرە.',
        ].join('\n'),
        { reply_markup: pointAttendanceActionsKeyboard() }
      );
      if (!done) {
        await this.openAttendanceSelfie(Number(chatId), userId, `ئامادەبوون: ${work.title}`);
      }
      return;
    }

    if (work.status === 'open') {
      const active = getUserActiveWork(userId);
      if (active) {
        await this.api.editMessageText(
          chatId,
          messageId,
          [
            header,
            '',
            activeTaskBlockMessage(active),
            '',
            'لە «ئەرکەکانی من» بەردەوام بە تا تەواو دەبێت.',
          ].join('\n'),
          { reply_markup: pointOpenWorkBlockedKeyboard(branch.id) }
        );
        return;
      }
      await this.api.editMessageText(chatId, messageId, `${header}\n\nبۆ وەرگرتن دوگمەکە دابگرە.`, {
        reply_markup: pointOpenWorkActionsKeyboard(branch.id, work.id),
      });
      return;
    }

    if (work.takenBy?.userId === userId && work.status === 'taken') {
      setPointSession(userId, { kind: 'await_before', branchId: branch.id, workId: work.id });
      await this.api.editMessageText(
        chatId,
        messageId,
        `${header}\n\nوێنەی پێش تەنها لە کامێرا (${TASK_PHOTO_MIN}–${TASK_PHOTO_MAX}).\nپێشڕەوی: ${photoProgressLabel(0)}`,
        { reply_markup: { inline_keyboard: [[{ text: 'ئەرکەکانی من', callback_data: 'p:m' }]] } }
      );
      await this.sendLiveCameraOpen(chatId, branch.id, work.id, 'before', userId);
      return;
    }

    if (work.takenBy?.userId === userId && work.status === 'before') {
      setPointSession(userId, { kind: 'await_before', branchId: branch.id, workId: work.id });
      const ready = canConfirmBeforePhotos(work);
      const countdownText = work.activatedAt ? formatTaskCountdownMessage(work) : null;
      await this.api.editMessageText(
        chatId,
        messageId,
        countdownText ||
          [
            header,
            '',
            `وێنەی پێش: ${photoProgressLabel(work.beforePhotos.length)}`,
            ready
              ? 'دەتوانیت وێنەی تر زیاد بکەیت، یان «چالاککردن» دابگرە.'
              : `هێشتا لانیکەم ${TASK_PHOTO_MIN} وێنەی پێش پێویستە.`,
          ].join('\n'),
        { reply_markup: pointBeforeProgressKeyboard(work, branch.id) }
      );
      if (work.activatedAt) {
        bindTaskCountdownMessage(branch.id, work.id, Number(chatId), messageId, false);
      }
      if (work.beforePhotos.length < TASK_PHOTO_MAX) {
        await this.sendLiveCameraOpen(chatId, branch.id, work.id, 'before', userId);
      }
      return;
    }

    if (work.takenBy?.userId === userId && work.status === 'done_checked') {
      setPointSession(userId, { kind: 'await_after', branchId: branch.id, workId: work.id });
      await this.api.editMessageText(
        chatId,
        messageId,
        [
          header,
          '',
          `وێنەی دوای: ${photoProgressLabel(work.afterPhotos.length)}`,
          work.afterPhotos.length >= TASK_PHOTO_MIN
            ? 'دەتوانیت وێنەی تر زیاد بکەیت، یان «تەواوکردن / داخستن» دابگرە.'
            : `وێنەی دوای تەنها لە کامێرا — لانیکەم ${TASK_PHOTO_MIN}.`,
        ].join('\n'),
        { reply_markup: pointAfterProgressKeyboard(work, branch.id) }
      );
      if (work.afterPhotos.length < TASK_PHOTO_MAX) {
        await this.sendLiveCameraOpen(chatId, branch.id, work.id, 'after', userId);
      }
      return;
    }

    if (work.status === 'completed') {
      await this.api.editMessageText(
        chatId,
        messageId,
        `${header}\n\nئەم ئەرکە تەواوکراوە.`,
        { reply_markup: pointCompletedKeyboard(branch.id) }
      );
      return;
    }

    if (work.status === 'revoked') {
      await this.api.editMessageText(
        chatId,
        messageId,
        `${header}\n\nئەم ئەرکە هەڵوەشێنراوە و لە پۆینت لابراوە.`,
        { reply_markup: pointCompletedKeyboard(branch.id) }
      );
      return;
    }

    await this.api.editMessageText(
      chatId,
      messageId,
      `${header}\n\nئەم ئەرکە لەلایەن کەسێکی ترەوە گیراوە.`,
      { reply_markup: pointBranchesInlineKeyboard(listBranches()) }
    );
  }

  private async openErakekan(
    chatId: number | string,
    branchFilter?: string,
    userId?: number
  ) {
    if (userId != null && (await this.refuseTasksIfDisabled(chatId, userId))) return;
    const open = listOpenWorks(branchFilter);
    if (branchFilter) {
      await this.showWorksPicker(chatId, undefined, branchFilter, userId);
      return;
    }
    if (open.length === 0) {
      await this.api.sendMessage(
        chatId,
        'هیچ ئەرکێکی کراوە نییە.\nلە بۆتی زانیاری ئەرک زیاد بکە، پاشان «ناردن بۆ پۆینت».',
        { reply_markup: this.homeKb(userId) }
      );
      return;
    }
    // Prefer today's attendance work-branch when the employee already chose one.
    if (userId != null) {
      const todayBranch = getTodayWorkBranch(userId);
      if (todayBranch && findBranch(todayBranch.branchId)) {
        await this.api.sendMessage(
          chatId,
          `لقی ئەمڕۆت: ${todayBranch.branchName}\nئەرکە کراوەکانی ئەم لقە:`
        );
        await this.showWorksPicker(chatId, undefined, todayBranch.branchId, userId);
        return;
      }
    }
    const branches = listBranches().filter((branch) =>
      branch.works.some((work) => work.status === 'open')
    );
    if (branches.length === 1) {
      await this.showWorksPicker(chatId, undefined, branches[0]!.id, userId);
      return;
    }
    await this.showBranchesPicker(chatId);
  }

  private async rejectCameraChatMedia(
    chatId: number,
    userId: number,
    branchId: string,
    workId: string,
    kind: 'before' | 'after'
  ) {
    const label = kind === 'after' ? 'وێنەی دوای' : 'وێنەی پێش';
    await this.sendLiveCameraOpen(
      chatId,
      branchId,
      workId,
      kind,
      userId,
      `❌ ${label} لە گەلەری/فایل/چات قبوڵ نییە — تەنها کامێرا:`
    );
  }

  private async handlePhotoMessage(update: TelegramUpdate): Promise<boolean> {
    const message = update.message!;
    const user = message.from;
    if (!user) return false;

    const session = getPointSession(user.id);

    // Attendance chat Photo/Document: gated by attendance_chat_photo (default OFF).
    if (session.kind === 'await_attendance') {
      const doc = (
        message as {
          document?: { file_id?: string; mime_type?: string; file_name?: string };
        }
      ).document;
      const photoFileId = message.photo?.length
        ? pickLargestPhoto(message.photo)?.file_id
        : null;
      const docLooksLikeImage =
        Boolean(doc?.file_id) &&
        ((doc?.mime_type ? /^image\//i.test(doc.mime_type) : false) ||
          (doc?.file_name ? /\.(jpe?g|png|webp|heic|heif)$/i.test(doc.file_name) : false));
      const docFileId = docLooksLikeImage ? doc!.file_id! : null;
      const fileId = photoFileId || docFileId;
      const looksLikeMedia =
        Boolean(fileId) || Boolean(doc) || Boolean((message as { video?: unknown }).video);

      if (looksLikeMedia && !isAttendanceChatPhotoEnabled()) {
        await this.api.sendMessage(message.chat.id, attendanceChatPhotoDisabledMessage(), {
          reply_markup: pointCameraKeyboard('attendance', { userId: user.id }),
          track: { kind: 'attendance' },
        });
        return true;
      }

      if (fileId && isAttendanceChatPhotoEnabled()) {
        try {
          await this.acceptAttendanceChatPhoto(message.chat.id, user, fileId);
        } catch (error: any) {
          console.error('[attendance] chat photo fallback failed', error);
          await this.api.sendMessage(
            message.chat.id,
            `نەتوانرا سێڵفی لە چات وەربگیرێت.\n${error?.message || ''}\nدوگمەی کامێرا تاقی بکەرەوە.`,
            { reply_markup: this.homeKb(user.id), track: { kind: 'attendance' } }
          );
        }
        return true;
      }
      if (doc || (message as { video?: unknown }).video) {
        await this.api.sendMessage(
          message.chat.id,
          isAttendanceChatPhotoEnabled()
            ? 'بۆ ئامادەبوون تەنها وێنە (📷 Photo) بنێرە — ڤیدیۆ/فایلی تر قبوڵ نییە.'
            : attendanceChatPhotoDisabledMessage(),
          {
            reply_markup: pointCameraKeyboard('attendance', { userId: user.id }),
            track: { kind: 'attendance' },
          }
        );
        return true;
      }
    }

    // Before/after photos: block gallery/chat/file uploads — camera Mini App only.
    if (session.kind === 'await_before' || session.kind === 'await_after') {
      if (message.photo?.length || (message as { document?: unknown }).document) {
        await this.rejectCameraChatMedia(
          message.chat.id,
          user.id,
          session.branchId,
          session.workId,
          session.kind === 'await_after' ? 'after' : 'before'
        );
        return true;
      }
      return false;
    }

    return false;
  }

  private async handleMessage(update: TelegramUpdate): Promise<void> {
    const earlyMessage = update.message!;
    if (
      earlyMessage.from &&
      !isGroupChat(earlyMessage.chat.type) &&
      (earlyMessage as { photo?: unknown }).photo
    ) {
      const access = await this.ensurePointAccess(earlyMessage.chat.id, earlyMessage.from);
      if (!access.allowed) return;
    }

    if (await this.handlePhotoMessage(update)) return;

    const message = update.message!;
    if (this.handleChatMigration(message)) return;
    const user = message.from;
    const session = user ? getPointSession(user.id) : { kind: 'idle' as const };

    // Reject non-photo media while waiting for camera capture (before or after).
    if (
      (session.kind === 'await_before' || session.kind === 'await_after') &&
      user &&
      ((message as { document?: unknown }).document ||
        (message as { video?: unknown }).video ||
        (message as { animation?: unknown }).animation ||
        (message as { sticker?: unknown }).sticker)
    ) {
      await this.rejectCameraChatMedia(
        message.chat.id,
        user.id,
        session.branchId,
        session.workId,
        session.kind === 'await_after' ? 'after' : 'before'
      );
      return;
    }

    const text = message.text?.trim() || '';
    if (!text) {
      if (
        (session.kind === 'await_before' || session.kind === 'await_after') &&
        user
      ) {
        await this.sendLiveCameraOpen(
          message.chat.id,
          session.branchId,
          session.workId,
          session.kind === 'await_after' ? 'after' : 'before',
          user.id
        );
      }
      return;
    }

    const chatId = message.chat.id;
    const userId = message.from?.id;
    const parsed = extractCommandPayload(text, this.profile.username);
    const isPrivate = !isGroupChat(message.chat.type);

    // Group admin/link commands stay open; private Point features need approval.
    const privateCommand = parsed?.command || '';
    const groupOnlyOk =
      privateCommand === 'link' ||
      privateCommand === 'unlink' ||
      privateCommand === 'status' ||
      privateCommand === 'attendance_link' ||
      privateCommand === 'link_attendance' ||
      privateCommand === 'attendance_unlink' ||
      privateCommand === 'unlink_attendance';

    if (isPrivate && message.from && !groupOnlyOk) {
      const access = await this.ensurePointAccess(chatId, message.from);
      if (!access.allowed) return;
    }

    // Open / refresh camera at click time with the current HTTPS URL (survives tunnel rotates).
    // Attendance uses await_attendance — must handle it here or «کردنەوەی کامێرا» is a silent no-op.
    if ((text === BTN.openCamera || text === BTN.refreshCamera) && userId) {
      if (session.kind === 'await_attendance') {
        await this.openAttendanceSelfie(
          chatId,
          userId,
          text === BTN.refreshCamera
            ? 'بەستەری سێڵفی ئامادەبوون نوێکرایەوە:'
            : undefined
        );
        return;
      }
      if (session.kind === 'await_before' || session.kind === 'await_after') {
        const sessionWork = findWork(session.branchId, session.workId);
        if (sessionWork && isAttendanceWorkTitle(sessionWork.work.title)) {
          clearPointSession(userId);
          await this.openAttendanceSelfie(
            chatId,
            userId,
            text === BTN.refreshCamera
              ? 'بەستەری سێڵفی ئامادەبوون نوێکرایەوە:'
              : `ئامادەبوون: ${sessionWork.work.title}`
          );
          return;
        }
        if (await this.refuseTasksIfDisabled(chatId, userId)) return;
        await this.sendLiveCameraOpen(
          chatId,
          session.branchId,
          session.workId,
          session.kind === 'await_after' ? 'after' : 'before',
          userId,
          text === BTN.refreshCamera
            ? 'بەستەری کامێرا نوێکرایەوە — دوگمەی خوارەوە دابگرە:'
            : undefined
        );
        return;
      }
    }

    if (text === BTN.branches || parsed?.command === 'branches') {
      if (!userId || (await this.refuseTasksIfDisabled(chatId, userId))) return;
      await this.showBranchesPicker(chatId, undefined, userId);
      return;
    }

    if (text === BTN.erakekan || parsed?.command === 'erakekan' || parsed?.command === 'tasks') {
      if (!userId || (await this.refuseTasksIfDisabled(chatId, userId))) return;
      await this.openErakekan(chatId, parsed?.payload || undefined, userId);
      return;
    }

    if (text === BTN.myPoints || parsed?.command === 'points' || parsed?.command === 'خاڵ') {
      if (!userId || (await this.refuseTasksIfDisabled(chatId, userId))) return;
      const ledger = listLedgerForUser(user.id, 8);
      await this.api.sendMessage(
        chatId,
        [formatBalanceLine(user.id), '', 'دوایین جووڵەکان:', formatLedgerLines(ledger)].join('\n'),
        { reply_markup: this.homeKb(userId), track: { kind: 'task' } }
      );
      return;
    }

    if (text === BTN.myTasks || parsed?.command === 'my' || parsed?.command === 'mine') {
      if (!userId || (await this.refuseTasksIfDisabled(chatId, userId))) return;
      await this.showMyTasks(chatId, userId);
      return;
    }

    if (text === BTN.attendance) {
      if (!userId) return;
      await this.openAttendanceSelfie(chatId, userId);
      return;
    }

    if (text === BTN.help || text === BTN.back) {
      if (userId) clearPointSession(userId);
      await this.api.sendMessage(
        chatId,
        helpText(this.profile.username, readLinkedGroup(), {
          tasksEnabled: userId != null ? canUseTasks(userId) : false,
        }),
        {
          reply_markup: this.homeKb(userId),
        }
      );
      return;
    }

    if (!parsed) {
      const branch = findBranch(text);
      if (branch) {
        if (!userId || (await this.refuseTasksIfDisabled(chatId, userId))) return;
        await this.showWorksPicker(chatId, undefined, branch.id, userId);
      }
      return;
    }

    if (parsed.command === 'help' || parsed.command === 'start') {
      if (parsed.command === 'start' && parsed.payload === LINK_PAYLOAD && isGroupChat(message.chat.type)) {
        const linked = writeLinkedGroup(toLinkedGroup(message.chat));
        await this.api.sendMessage(
          chatId,
          [
            `ئەم گرووپە وەک گرووپی ڕاپۆرت بە @${this.profile.username} بەسترا.`,
            `ناو: ${linked.title}`,
            'دوای تەواوبوونی ئەرک، وێنەی پێش+دوای لێرە وەک ئەلبوم دەنێردرێت.',
            `پشتڕاستکردنەوە: /status@${this.profile.username}`,
          ].join('\n')
        );
        return;
      }

      if (userId) clearPointSession(userId);
      await this.api.sendMessage(
        chatId,
        helpText(this.profile.username, readLinkedGroup(), {
          tasksEnabled: userId != null ? canUseTasks(userId) : false,
        }),
        {
          ...(isGroupChat(message.chat.type) ? {} : { reply_markup: this.homeKb(userId) }),
        }
      );
      return;
    }

    if (parsed.command === 'status') {
      const linked = readLinkedGroup();
      const inGroup = isGroupChat(message.chat.type);
      await this.api.sendMessage(
        chatId,
        linked
          ? [
              'گرووپی ڕاپۆرت (ئەلبومی تەواوبوون):',
              `ناو: ${linked.title}`,
              `جۆر: ${linked.type}`,
              `ناسنامە: ${linked.chatId}`,
              inGroup && linked.chatId === String(chatId)
                ? '✅ ئەم چاتە هەمان گرووپی بەستراوە.'
                : inGroup
                  ? '⚠️ ئەم چاتە جیاوازە لە گرووپی بەستراو — /link@' +
                    this.profile.username +
                    ' لێرە بنێرە بۆ گۆڕین.'
                  : '',
            ]
              .filter(Boolean)
              .join('\n')
          : [
              'هێشتا گرووپی ڕاپۆرت نەبەستراوە.',
              `سەرەتا @${this.profile.username} زیاد بکە بۆ گرووپەکە، پاشان /link@${this.profile.username} بنێرە.`,
            ].join('\n'),
        inGroup ? undefined : { reply_markup: this.homeKb(userId) }
      );
      return;
    }

    if (parsed.command === 'unlink') {
      clearLinkedGroup();
      await this.api.sendMessage(
        chatId,
        'گرووپی ڕاپۆرت پاککرایەوە — ئەلبومی تەواوبوون ناچێتە هیچ گرووپێک تا دووبارە /link بکەیت.',
        isGroupChat(message.chat.type) ? undefined : { reply_markup: this.homeKb(userId) }
      );
      return;
    }

    if (
      parsed.command === 'attendance_link' ||
      parsed.command === 'link_attendance'
    ) {
      if (!isGroupChat(message.chat.type)) {
        await this.api.sendMessage(
          chatId,
          [
            'بۆ بەستنی گرووپی ئامادەبوون (سێڵفی — جیا لە گرووپی ڕاپۆرت):',
            `1) @${this.profile.username} زیاد بکە بۆ گرووپی «هاتن بۆ دەوام» (ئینڤایت بۆت ناکاتە ژوورەوە).`,
            `2) لەناو هەمان گرووپ بنێرە: /attendance_link@${this.profile.username}`,
            `3) پشتڕاستکردنەوە: /attendance_status@${this.profile.username}`,
            '',
            '⚠️ /link تەنها بۆ گرووپی ڕاپۆرتە — بۆ ئامادەبوون /attendance_link بەکاربهێنە.',
          ].join('\n'),
          { reply_markup: this.homeKb(userId) }
        );
        return;
      }
      const report = readLinkedGroup();
      if (report && report.chatId === String(message.chat.id)) {
        await this.api.sendMessage(
          chatId,
          '⚠️ ئەم چاتە هەمان گرووپی ڕاپۆرتە. گرووپێکی جیاواز بۆ سێڵفی ئامادەبوون بەکاربهێنە، یان سەرەتا /unlinkی ڕاپۆرت بکە.'
        );
        return;
      }
      const linked = writeAttendanceGroup(toLinkedGroup(message.chat));
      await this.api.sendMessage(
        chatId,
        [
          `✅ ئەم گرووپە وەک گرووپی ئامادەبوون (سێڵفی) بەسترا.`,
          `ناو: ${linked.title}`,
          `ناسنامە: ${linked.chatId}`,
          'سێڵفیەکانی هاتن بۆ دەوام لێرە دەنێردرێن — نەک گرووپی ڕاپۆرت.',
          `پشتڕاستکردنەوە: /attendance_status@${this.profile.username}`,
        ].join('\n')
      );
      return;
    }

    if (parsed.command === 'attendance_status') {
      const att = readAttendanceGroup();
      const resolved = resolveAttendanceChatId();
      const inGroup = isGroupChat(message.chat.type);
      await this.api.sendMessage(
        chatId,
        att
          ? [
              'گرووپی ئامادەبوون (سێڵفی):',
              `ناو: ${att.title}`,
              `جۆر: ${att.type}`,
              `ناسنامە: ${att.chatId}`,
              `سەرچاوە: ${resolved.source}`,
              inGroup && att.chatId === String(chatId)
                ? '✅ ئەم چاتە هەمان گرووپی ئامادەبوونە.'
                : '',
              `گرووپی ڕاپۆرت جیاواز بێت: /status@${this.profile.username}`,
            ]
              .filter(Boolean)
              .join('\n')
          : [
              'هێشتا گرووپی ئامادەبوون نەبەستراوە.',
              `لە گرووپی سێڵفی: /attendance_link@${this.profile.username}`,
            ].join('\n'),
        inGroup ? undefined : { reply_markup: this.homeKb(userId) }
      );
      return;
    }

    if (parsed.command === 'attendance_unlink') {
      if (!isControlOwner(userId)) {
        await this.api.sendMessage(chatId, 'تەنها خاوەن دەتوانێت گرووپی ئامادەبوون لابدات.');
        return;
      }
      clearAttendanceGroup();
      await this.api.sendMessage(
        chatId,
        'گرووپی ئامادەبوون پاککرایەوە — سێڵفیەکان دەچنە سەریەک تا دووبارە /attendance_link بکەیت.',
        isGroupChat(message.chat.type) ? undefined : { reply_markup: this.homeKb(userId) }
      );
      return;
    }

    if (parsed.command === 'attendance_test') {
      if (!userId || !isControlOwner(userId)) {
        await this.api.sendMessage(chatId, 'تەنها خاوەن دەتوانێت تاقیکردنەوەی ئامادەبوون بکات.');
        return;
      }
      this.registerPointUser(message.from);
      const result = await sendAttendanceReminderToUser(
        {
          api: this.api,
          botToken: this.botToken,
          resolvePublicCameraUrl: () => this.liveCameraPublicUrl(),
        },
        userId,
        { force: true }
      );
      await this.api.sendMessage(
        chatId,
        result.sent
          ? '✅ بیرخستنەوەی تاقیکردنەوە نێردرا (DM).'
          : `ℹ️ نەنێردرا: ${result.reason || 'نەزانراو'}`,
        { reply_markup: this.homeKb(userId) }
      );
      return;
    }

    if (parsed.command === 'attendance') {
      if (!userId) return;
      this.registerPointUser(message.from);
      await this.openAttendanceSelfie(chatId, userId);
      return;
    }

    if (parsed.command === 'link') {
      if (!isGroupChat(message.chat.type)) {
        await this.api.sendMessage(
          chatId,
          [
            'بۆ بەستنی گرووپی ڕاپۆرت:',
            `1) @${this.profile.username} زیاد بکە بۆ گرووپەکە (لینکی ئینڤایت بۆت ناکاتە ژوورەوە — بە Add members زیاد بکە).`,
            `2) لەناو هەمان گرووپ /link@${this.profile.username} بنێرە.`,
            `3) /status@${this.profile.username} بۆ پشتڕاستکردنەوە.`,
            '',
            `بۆ گرووپی ئامادەبوون (سێڵفی) بەکاریانمەهێنە — /attendance_link@${this.profile.username}`,
          ].join('\n'),
          { reply_markup: this.homeKb(userId) }
        );
        return;
      }
      const att = readAttendanceGroup();
      if (att && att.chatId === String(message.chat.id)) {
        await this.api.sendMessage(
          chatId,
          [
            '⚠️ ئەم چاتە گرووپی ئامادەبوونە.',
            `بۆ سێڵفی: /attendance_link@${this.profile.username} (پێشتر بەستراوە ئەگەر پێویست بێت).`,
            `بۆ ڕاپۆرت گرووپێکی تر بەکاربهێنە و /link@${this.profile.username} لەوێ بنێرە.`,
          ].join('\n')
        );
        return;
      }
      const linked = writeLinkedGroup(toLinkedGroup(message.chat));
      await this.api.sendMessage(
        chatId,
        [
          `ئەم گرووپە وەک گرووپی ڕاپۆرت بە @${this.profile.username} بەسترا.`,
          `ناو: ${linked.title}`,
          `ناسنامە: ${linked.chatId}`,
          'دوای تەواوبوونی ئەرک، وێنەی پێش+دوای لێرە وەک ئەلبوم دەنێردرێت.',
          `پشتڕاستکردنەوە: /status@${this.profile.username}`,
        ].join('\n')
      );
    }
  }
}
