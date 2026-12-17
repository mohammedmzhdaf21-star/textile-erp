import { TelegramApi } from './api.js';
import {
  checkWorkDone,
  findBranch,
  findWork,
  listBranches,
  listLiveTimers,
  listOpenWorks,
  listUserActiveWorks,
  rememberTimerMessage,
  setWorkTimer,
  statusLabel,
  takeWork,
  workTimerText,
} from './erakekan.js';
import { buildCameraUrl } from './cameraServer.js';
import {
  BTN,
  parsePointCallback,
  pointAfterCameraKeyboard,
  pointAwaitAfterKeyboard,
  pointBeforeCameraKeyboard,
  pointBranchesInlineKeyboard,
  pointCheckDoneKeyboard,
  pointCompletedKeyboard,
  pointHomeKeyboard,
  pointMyWorksInlineKeyboard,
  pointOpenWorkActionsKeyboard,
  pointWorksInlineKeyboard,
} from './keyboards.js';
import {
  LINK_PAYLOAD,
  extractCommandPayload,
  helpText,
  isGroupChat,
  toLinkedGroup,
} from './link.js';
import {
  clearPointSession,
  getPointSession,
  setPointSession,
} from './sessions.js';
import { clearLinkedGroup, readLinkedGroup, writeLinkedGroup } from './store.js';
import type { BotProfile, TelegramUpdate, TelegramUser } from './types.js';

function takerFromUser(user: TelegramUser) {
  return {
    userId: user.id,
    username: user.username || null,
    name: user.first_name || 'user',
  };
}

export class StandaloneTelegramBot {
  private lastClockText = new Map<string, string>();

  constructor(
    private readonly api: TelegramApi,
    private readonly profile: BotProfile,
    private readonly cameraPublicUrl: string | null = null,
    private readonly botToken: string = ''
  ) {}

  startLiveClock() {
    setInterval(() => {
      void this.refreshLiveClocks();
    }, 1000);
  }

  private progressText(branchName: string, title: string, note: string, status: string, who: string, clock: string) {
    return [`ئەرک`, '', `لق: ${branchName}`, `ناو: ${title}${note}`, `دۆخ: ${status}${who}`, '', clock].join('\n');
  }

  private async refreshLiveClocks() {
    for (const { branch, work } of listLiveTimers()) {
      if (!work.timerChatId || work.timerMessageId == null) continue;
      const clock = workTimerText(work);
      const note = work.note ? `\nتێبینی: ${work.note}` : '';
      const who = work.takenBy ? `\nوەرگر: ${work.takenBy.name}` : '';
      const text = `${this.progressText(branch.name, work.title, note, statusLabel(work.status), who, clock)}\n\nکاتێک تەواو بوویت «تەواوبوونی ئەرک» دابگرە.`;
      if (this.lastClockText.get(work.id) === text) continue;
      try {
        await this.api.editMessageText(work.timerChatId, work.timerMessageId, text, {
          reply_markup: pointCheckDoneKeyboard(branch.id, work.id, true),
        });
        this.lastClockText.set(work.id, text);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.toLowerCase().includes('not modified')) {
          this.lastClockText.set(work.id, text);
        }
      }
    }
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
    if (!this.cameraPublicUrl) {
      return {
        text: [
          `${label} تەنها لە کامێرا قبوڵە (گەلەری/فایل قەدەغەیە).`,
          'CAMERA_WEBAPP_URL دانەنراوە — لە .env دایبنێ و بۆت ڕیستارت بکە.',
        ].join('\n'),
        reply_markup: pointHomeKeyboard(),
      };
    }
    const url = buildCameraUrl(this.cameraPublicUrl, branchId, workId, kind, {
      userId,
      botToken: this.botToken,
    });
    const button =
      kind === 'after' ? '📷 وێنەی دوای — گرتن و ناردن' : '📷 وێنەی پێش — گرتن و ناردن';
    return {
      text: [
        `${label}: تەنها وێنەی ئێستا لە کامێرا.`,
        'گەلەری، فایل، و وێنەی کۆن قبوڵ نین.',
        '',
        `دوگمەی «${button}» دابگرە،`,
        'پاشان: ١) گرتنی وێنە  ٢) ناردن بۆ چات — وێنەکە لە تێلێگرام دەبینیت.',
        'ئەگەر بەستەر کۆن بوو: «🔄 نوێکردنەوەی کامێرا».',
      ].join('\n'),
      reply_markup:
        kind === 'after' ? pointAfterCameraKeyboard(url) : pointBeforeCameraKeyboard(url),
    };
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
          `ئەم گرووپە بە @${this.profile.username} بەسترا.`,
          `ناو: ${linked.title}`,
          '',
          'ئەرکەکان لە بۆتی زانیاری دادەنرێن و لێرە وەردەگیرێن.',
        ].join('\n'),
        { reply_markup: pointHomeKeyboard() }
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

  private async handleCallback(update: TelegramUpdate): Promise<void> {
    const query = update.callback_query!;
    const data = query.data || '';
    const parsed = parsePointCallback(data);
    const chatId = query.message?.chat.id;
    const messageId = query.message?.message_id;
    const user = query.from;

    try {
      await this.api.answerCallbackQuery(query.id);
    } catch {
      // Ignore stale callback answers.
    }

    if (!parsed || chatId == null || messageId == null) return;

    if (parsed.kind === 'home') {
      clearPointSession(user.id);
      await this.api.editMessageText(
        chatId,
        messageId,
        helpText(this.profile.username, readLinkedGroup()),
        { reply_markup: { inline_keyboard: [] } }
      );
      await this.api.sendMessage(chatId, 'مێنووی سەرەکی:', {
        reply_markup: pointHomeKeyboard(),
      });
      return;
    }

    if (parsed.kind === 'branches') {
      await this.showBranchesPicker(chatId, messageId);
      return;
    }

    if (parsed.kind === 'mine') {
      await this.showMyTasks(chatId, user.id, messageId);
      return;
    }

    if (parsed.kind === 'branch') {
      await this.showWorksPicker(chatId, messageId, parsed.branchId);
      return;
    }

    if (parsed.kind === 'work') {
      await this.showWorkDetail(chatId, messageId, parsed.branchId, parsed.workId, user.id);
      return;
    }

    if (parsed.kind === 'take') {
      try {
        const result = takeWork(parsed.branchId, parsed.workId, takerFromUser(user));
        setPointSession(user.id, {
          kind: 'await_before',
          branchId: result.branch.id,
          workId: result.work.id,
        });
        await this.api.editMessageText(
          chatId,
          messageId,
          [
            `ئەرکت وەرگرت: ${result.work.title}`,
            `لق: ${result.branch.name}`,
            '',
            '١) وێنەی پێش بنێرە (کامێرا) — ئەرک قبوڵ دەبێت.',
            '٢) کاتێک تەواو بوویت «تەواوبوونی ئەرک» دابگرە.',
            '٣) وێنەی دوای بنێرە بۆ داخستن — ئەرک دەبێتە تەواوکرا.',
          ].join('\n'),
          { reply_markup: { inline_keyboard: [[{ text: 'ئەرکەکانی من', callback_data: 'p:m' }]] } }
        );
        const prompt = this.beforeCameraPrompt(result.branch.id, result.work.id, user.id);
        await this.api.sendMessage(chatId, prompt.text, { reply_markup: prompt.reply_markup });
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'وەرگرتن سەرنەکەوت', {
          reply_markup: pointHomeKeyboard(),
        });
      }
      return;
    }

    if (parsed.kind === 'pause' || parsed.kind === 'play') {
      try {
        const result = setWorkTimer(
          parsed.branchId,
          parsed.workId,
          user.id,
          parsed.kind === 'pause' ? 'pause' : 'play'
        );
        const clock = workTimerText(result.work);
        const text = [
          `ئەرک: ${result.work.title}`,
          `لق: ${result.branch.name}`,
          '',
          clock,
          '',
          parsed.kind === 'pause' ? 'کاتەکە وەستا.' : 'کاتەکە دەستی پێکردەوە.',
        ].join('\n');
        rememberTimerMessage(result.branch.id, result.work.id, String(chatId), messageId);
        this.lastClockText.set(result.work.id, text);
        await this.api.editMessageText(chatId, messageId, text, {
          reply_markup: pointCheckDoneKeyboard(result.branch.id, result.work.id, Boolean(result.work.timerRunningSince)),
        });
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'کاتەکە نەگۆڕدرا', {
          reply_markup: pointHomeKeyboard(),
        });
      }
      return;
    }

    if (parsed.kind === 'done') {
      try {
        const result = checkWorkDone(parsed.branchId, parsed.workId, user.id);
        setPointSession(user.id, {
          kind: 'await_after',
          branchId: result.branch.id,
          workId: result.work.id,
        });
        const clock = workTimerText(result.work);
        await this.api.editMessageText(
          chatId,
          messageId,
          [
            `تەواوبوون تۆمارکرا: ${result.work.title}`,
            '',
            clock,
            '',
            'ئێستا وێنەی دوای بنێرە (کامێرا) بۆ داخستنی ئەرک.',
            'دوای وێنەی دوای، ئەرک دەبێتە تەواوکرا.',
          ].join('\n'),
          { reply_markup: pointAwaitAfterKeyboard(result.branch.id, result.work.id) }
        );
        this.lastClockText.delete(result.work.id);
        const prompt = this.afterCameraPrompt(result.branch.id, result.work.id, user.id);
        await this.api.sendMessage(chatId, prompt.text, {
          reply_markup: prompt.reply_markup,
        });
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'تەواوبوون سەرنەکەوت', {
          reply_markup: pointHomeKeyboard(),
        });
      }
    }
  }

  private async showBranchesPicker(chatId: number | string, messageId?: number) {
    const branches = listBranches();
    if (branches.length === 0) {
      const text = 'هیچ لقێک نییە.\nلە بۆتی زانیاری لق و ئەرک زیاد بکە.';
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text);
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: pointHomeKeyboard() });
      }
      return;
    }

    const text = 'لقێک هەڵبژێرە بۆ ئەرکە کراوەکان:';
    const markup = pointBranchesInlineKeyboard(branches);
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async showWorksPicker(
    chatId: number | string,
    messageId: number | undefined,
    branchIdOrName: string
  ) {
    const branch = findBranch(branchIdOrName);
    if (!branch) {
      const text = 'ئەم لقە نەدۆزرایەوە.';
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text, {
          reply_markup: pointBranchesInlineKeyboard(listBranches()),
        });
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: pointHomeKeyboard() });
      }
      return;
    }

    const openWorks = branch.works.filter((work) => work.status === 'open');
    if (openWorks.length === 0) {
      const text = `لقی "${branch.name}" ئەرکی کراوەی نییە بۆ وەرگرتن.`;
      const markup = pointBranchesInlineKeyboard(listBranches());
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
      return;
    }

    const text = `ئەرکە کراوەکانی لقی "${branch.name}" — دانەیەک هەڵبژێرە:`;
    const markup = pointWorksInlineKeyboard(branch, openWorks);
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async showMyTasks(chatId: number | string, userId: number, messageId?: number) {
    const rows = listUserActiveWorks(userId);
    if (rows.length === 0) {
      const text = 'هیچ ئەرکێکی چالاکت نییە.\nلە «ئەرکەکان» ئەرکێکی کراوە وەربگرە.';
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text);
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: pointHomeKeyboard() });
      }
      return;
    }

    const text = 'ئەرکەکانی من — دانەیەک هەڵبژێرە:';
    const markup = pointMyWorksInlineKeyboard(rows);
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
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
    const header = `ئەرک\n\nلق: ${branch.name}\nناو: ${work.title}${note}\nدۆخ: ${statusLabel(work.status)}${who}`;

    if (work.status === 'open') {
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
        `${header}\n\nوێنەی پێش تەنها لە کامێرا.`,
        { reply_markup: { inline_keyboard: [[{ text: 'ئەرکەکانی من', callback_data: 'p:m' }]] } }
      );
      const prompt = this.beforeCameraPrompt(branch.id, work.id, userId);
      await this.api.sendMessage(chatId, prompt.text, { reply_markup: prompt.reply_markup });
      return;
    }

    if (work.takenBy?.userId === userId && work.status === 'before') {
      const clock = workTimerText(work);
      const text = `${header}\n\n${clock}\n\nوێنەی پێش تۆمارکرا — ئەرک قبوڵکرا.\nکاتێک تەواو بوویت «تەواوبوونی ئەرک» دابگرە، پاشان وێنەی دوای.`;
      rememberTimerMessage(branch.id, work.id, String(chatId), messageId);
      this.lastClockText.set(work.id, text);
      await this.api.editMessageText(chatId, messageId, text, {
        reply_markup: pointCheckDoneKeyboard(branch.id, work.id, Boolean(work.timerRunningSince)),
      });
      return;
    }

    if (work.takenBy?.userId === userId && work.status === 'done_checked') {
      setPointSession(userId, { kind: 'await_after', branchId: branch.id, workId: work.id });
      await this.api.editMessageText(
        chatId,
        messageId,
        `${header}\n\nوێنەی دوای تەنها لە کامێرا.`,
        { reply_markup: pointAwaitAfterKeyboard(branch.id, work.id) }
      );
      const prompt = this.afterCameraPrompt(branch.id, work.id, userId);
      await this.api.sendMessage(chatId, prompt.text, { reply_markup: prompt.reply_markup });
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

    await this.api.editMessageText(
      chatId,
      messageId,
      `${header}\n\nئەم ئەرکە لەلایەن کەسێکی ترەوە گیراوە.`,
      { reply_markup: pointBranchesInlineKeyboard(listBranches()) }
    );
  }

  private async openErakekan(chatId: number | string, branchFilter?: string) {
    const open = listOpenWorks(branchFilter);
    if (branchFilter) {
      await this.showWorksPicker(chatId, undefined, branchFilter);
      return;
    }
    if (open.length === 0) {
      await this.api.sendMessage(
        chatId,
        'هیچ ئەرکێکی کراوە نییە.\nلە بۆتی زانیاری ئەرک زیاد بکە، پاشان «ناردن بۆ پۆینت».',
        { reply_markup: pointHomeKeyboard() }
      );
      return;
    }
    const branches = listBranches().filter((branch) =>
      branch.works.some((work) => work.status === 'open')
    );
    if (branches.length === 1) {
      await this.showWorksPicker(chatId, undefined, branches[0]!.id);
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
    const prompt = this.cameraPrompt(branchId, workId, kind, userId);
    const label = kind === 'after' ? 'وێنەی دوای' : 'وێنەی پێش';
    await this.api.sendMessage(
      chatId,
      [
        `❌ ${label} لە گەلەری/فایل/چات قبوڵ نییە.`,
        'تەنها وێنەی ئێستا لە کامێرا لە ڕێگەی دوگمەی خوارەوە.',
        '',
        prompt.text,
      ].join('\n'),
      { reply_markup: prompt.reply_markup }
    );
  }

  private async handlePhotoMessage(update: TelegramUpdate): Promise<boolean> {
    const message = update.message!;
    const user = message.from;
    if (!user) return false;

    const session = getPointSession(user.id);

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
    if (await this.handlePhotoMessage(update)) return;

    const message = update.message!;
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
        const prompt = this.cameraPrompt(
          session.branchId,
          session.workId,
          session.kind === 'await_after' ? 'after' : 'before',
          user.id
        );
        await this.api.sendMessage(message.chat.id, prompt.text, {
          reply_markup: prompt.reply_markup,
        });
      }
      return;
    }

    const chatId = message.chat.id;
    const userId = message.from?.id;
    const parsed = extractCommandPayload(text, this.profile.username);

    // Re-send camera Mini App button with the current HTTPS URL (after tunnel recovery).
    if (
      text === BTN.refreshCamera &&
      userId &&
      (session.kind === 'await_before' || session.kind === 'await_after')
    ) {
      const prompt = this.cameraPrompt(
        session.branchId,
        session.workId,
        session.kind === 'await_after' ? 'after' : 'before',
        userId
      );
      await this.api.sendMessage(
        chatId,
        ['بەستەری کامێرا نوێکرایەوە.', '', prompt.text].join('\n'),
        { reply_markup: prompt.reply_markup }
      );
      return;
    }

    if (text === BTN.branches || parsed?.command === 'branches') {
      await this.showBranchesPicker(chatId);
      return;
    }

    if (text === BTN.erakekan || parsed?.command === 'erakekan' || parsed?.command === 'tasks') {
      await this.openErakekan(chatId, parsed?.payload || undefined);
      return;
    }

    if (text === BTN.myTasks || parsed?.command === 'my' || parsed?.command === 'mine') {
      if (!userId) return;
      await this.showMyTasks(chatId, userId);
      return;
    }

    if (text === BTN.help || text === BTN.back) {
      if (userId) clearPointSession(userId);
      await this.api.sendMessage(chatId, helpText(this.profile.username, readLinkedGroup()), {
        reply_markup: pointHomeKeyboard(),
      });
      return;
    }

    if (!parsed) {
      const branch = findBranch(text);
      if (branch) {
        await this.showWorksPicker(chatId, undefined, branch.id);
      }
      return;
    }

    if (parsed.command === 'help' || parsed.command === 'start') {
      if (parsed.command === 'start' && parsed.payload === LINK_PAYLOAD && isGroupChat(message.chat.type)) {
        const linked = writeLinkedGroup(toLinkedGroup(message.chat));
        await this.api.sendMessage(
          chatId,
          `ئەم گرووپە بە @${this.profile.username} بەسترا.\nناو: ${linked.title}`,
          { reply_markup: pointHomeKeyboard() }
        );
        return;
      }

      if (userId) clearPointSession(userId);
      await this.api.sendMessage(chatId, helpText(this.profile.username, readLinkedGroup()), {
        reply_markup: pointHomeKeyboard(),
      });
      return;
    }

    if (parsed.command === 'status') {
      const linked = readLinkedGroup();
      await this.api.sendMessage(
        chatId,
        linked
          ? `گرووپی بەستراو: ${linked.title}\nجۆر: ${linked.type}\nناسنامە: ${linked.chatId}`
          : 'هێشتا گرووپێک نەبەستراوە. لینکی startgroup بەکاربهێنە یان /link بنێرە.',
        { reply_markup: pointHomeKeyboard() }
      );
      return;
    }

    if (parsed.command === 'unlink') {
      clearLinkedGroup();
      await this.api.sendMessage(chatId, 'گرووپی بەستراو پاککرایەوە.', {
        reply_markup: pointHomeKeyboard(),
      });
      return;
    }

    if (parsed.command === 'link') {
      if (!isGroupChat(message.chat.type)) {
        await this.api.sendMessage(
          chatId,
          'سەرەتا من زیاد بکە بۆ گرووپێک، یان لینکی Create / link group بەکاربهێنە.',
          { reply_markup: pointHomeKeyboard() }
        );
        return;
      }
      const linked = writeLinkedGroup(toLinkedGroup(message.chat));
      await this.api.sendMessage(
        chatId,
        `ئەم گرووپە بە @${this.profile.username} بەسترا.\nناو: ${linked.title}`,
        { reply_markup: pointHomeKeyboard() }
      );
    }
  }
}
