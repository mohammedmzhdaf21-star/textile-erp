import { TelegramApi } from './api.js';
import {
  checkWorkDone,
  findBranch,
  findWork,
  listBranches,
  listOpenWorks,
  listUserActiveWorks,
  setAfterPhoto,
  statusLabel,
  takeWork,
} from './erakekan.js';
import { buildBeforeCameraUrl } from './cameraServer.js';
import {
  BTN,
  parsePointCallback,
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
import { downloadWorkPhoto, pickLargestPhoto } from './photos.js';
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
  constructor(
    private readonly api: TelegramApi,
    private readonly profile: BotProfile,
    private readonly cameraPublicUrl: string | null = null
  ) {}

  private beforeCameraPrompt(branchId: string, workId: string): {
    text: string;
    reply_markup: Record<string, unknown>;
  } {
    if (!this.cameraPublicUrl) {
      return {
        text: [
          'وێنەی پێش تەنها لە کامێرا قبوڵە (گەلەری/فایل قەدەغەیە).',
          'CAMERA_WEBAPP_URL دانەنراوە — لە .env دایبنێ و بۆت ڕیستارت بکە.',
        ].join('\n'),
        reply_markup: pointHomeKeyboard(),
      };
    }
    const url = buildBeforeCameraUrl(this.cameraPublicUrl, branchId, workId);
    return {
      text: [
        'وێنەی پێش: تەنها وێنەی ئێستا لە کامێرا.',
        'گەلەری، فایل، و وێنەی کۆن قبوڵ نین.',
        '',
        'دوگمەی «📷 وێنەی ئێستا (تەنها کامێرا)» دابگرە،',
        'پاشان لەناو ئەپەکە «📷 گرتن و ناردن» — وێنەکە پیشان دەدرێت و دەنێردرێت بۆ چات.',
      ].join('\n'),
      reply_markup: pointBeforeCameraKeyboard(url),
    };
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
            '١) وێنەی پێش تەنها لە کامێرا (گەلەری قەدەغەیە).',
            '٢) پاشان «پشکنینی تەواو» دابگرە.',
            '٣) دوای تەواو، وێنەی دوای بنێرە.',
          ].join('\n'),
          { reply_markup: { inline_keyboard: [[{ text: 'ئەرکەکانی من', callback_data: 'p:m' }]] } }
        );
        const prompt = this.beforeCameraPrompt(result.branch.id, result.work.id);
        await this.api.sendMessage(chatId, prompt.text, { reply_markup: prompt.reply_markup });
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'وەرگرتن سەرنەکەوت', {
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
        await this.api.editMessageText(
          chatId,
          messageId,
          [
            `پشکنینی تەواو تۆمارکرا: ${result.work.title}`,
            '',
            'ئێستا وێنەی دوای تەواوبوون (after) بنێرە.',
            'ئەم وێنەیە نیشانەی تەواوبوونی ئەرکەکەیە.',
          ].join('\n'),
          { reply_markup: pointAwaitAfterKeyboard(result.branch.id, result.work.id) }
        );
        await this.api.sendMessage(chatId, 'وێنەی دوای تەواوبوون بنێرە.', {
          reply_markup: pointHomeKeyboard(),
        });
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'پشکنینی تەواو سەرنەکەوت', {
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
      const prompt = this.beforeCameraPrompt(branch.id, work.id);
      await this.api.sendMessage(chatId, prompt.text, { reply_markup: prompt.reply_markup });
      return;
    }

    if (work.takenBy?.userId === userId && work.status === 'before') {
      await this.api.editMessageText(
        chatId,
        messageId,
        `${header}\n\nوێنەی پێش تۆمارکرا.\nئێستا «پشکنینی تەواو» دابگرە (پێش وێنەی دوای).`,
        { reply_markup: pointCheckDoneKeyboard(branch.id, work.id) }
      );
      return;
    }

    if (work.takenBy?.userId === userId && work.status === 'done_checked') {
      setPointSession(userId, { kind: 'await_after', branchId: branch.id, workId: work.id });
      await this.api.editMessageText(
        chatId,
        messageId,
        `${header}\n\nوێنەی دوای تەواوبوون (after) بنێرە.`,
        { reply_markup: pointAwaitAfterKeyboard(branch.id, work.id) }
      );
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
        'هیچ ئەرکێکی کراوە نییە.\nلە بۆتی زانیاری ئەرک زیاد بکە (خۆکارانە دەنێردرێت بۆ پۆینت).',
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

  private async rejectBeforeChatMedia(chatId: number, branchId: string, workId: string) {
    const prompt = this.beforeCameraPrompt(branchId, workId);
    await this.api.sendMessage(
      chatId,
      [
        '❌ وێنەی پێش لە گەلەری/فایل/چات قبوڵ نییە.',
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

    // Before photo: block gallery/chat/file uploads — camera Mini App only.
    if (session.kind === 'await_before') {
      if (message.photo?.length || (message as { document?: unknown }).document) {
        await this.rejectBeforeChatMedia(message.chat.id, session.branchId, session.workId);
        return true;
      }
      return false;
    }

    if (session.kind !== 'await_after') return false;
    if (!message.photo?.length) return false;

    const largest = pickLargestPhoto(message.photo);
    if (!largest) {
      await this.api.sendMessage(message.chat.id, 'وێنەکە نەخوێندرایەوە. دووبارە بنێرە.');
      return true;
    }

    try {
      const saved = await downloadWorkPhoto(
        this.api,
        largest.file_id,
        session.workId,
        'after'
      );

      const result = setAfterPhoto(session.branchId, session.workId, user.id, saved);
      clearPointSession(user.id);
      await this.api.sendMessage(
        message.chat.id,
        [
          '🏁 ئەرک تەواوکرا.',
          `ئەرک: ${result.work.title}`,
          `لق: ${result.branch.name}`,
          '',
          'وێنەی دوای وەک نیشانەی تەواوبوون تۆمارکرا.',
        ].join('\n'),
        { reply_markup: pointHomeKeyboard() }
      );
      return true;
    } catch (error: any) {
      await this.api.sendMessage(message.chat.id, error.message || 'پاشەکەوتکردنی وێنە سەرنەکەوت', {
        reply_markup: pointHomeKeyboard(),
      });
      return true;
    }
  }

  private async handleMessage(update: TelegramUpdate): Promise<void> {
    if (await this.handlePhotoMessage(update)) return;

    const message = update.message!;
    const user = message.from;
    const session = user ? getPointSession(user.id) : { kind: 'idle' as const };

    // Reject non-photo media while waiting for before camera capture.
    if (
      session.kind === 'await_before' &&
      user &&
      ((message as { document?: unknown }).document ||
        (message as { video?: unknown }).video ||
        (message as { animation?: unknown }).animation ||
        (message as { sticker?: unknown }).sticker)
    ) {
      await this.rejectBeforeChatMedia(message.chat.id, session.branchId, session.workId);
      return;
    }

    const text = message.text?.trim() || '';
    if (!text) {
      if (session.kind === 'await_before') {
        const prompt = this.beforeCameraPrompt(session.branchId, session.workId);
        await this.api.sendMessage(message.chat.id, prompt.text, {
          reply_markup: prompt.reply_markup,
        });
      } else if (session.kind === 'await_after') {
        await this.api.sendMessage(
          message.chat.id,
          'تکایە وێنەی دوای تەواوبوون وەک فۆتۆ بنێرە.'
        );
      }
      return;
    }

    const chatId = message.chat.id;
    const userId = message.from?.id;
    const parsed = extractCommandPayload(text, this.profile.username);

    // Re-send camera Mini App button with the current HTTPS URL (after tunnel recovery).
    if (text === BTN.refreshCamera && userId && session.kind === 'await_before') {
      const prompt = this.beforeCameraPrompt(session.branchId, session.workId);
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
