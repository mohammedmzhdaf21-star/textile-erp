import { TelegramApi } from './api.js';
import {
  addBranch,
  addWork,
  assignAllListedInBranch,
  assignWorksToPoint,
  countStats,
  findBranch,
  formatBranchesSection,
  formatErakekanSection,
  isAssignableWork,
  listAssignableWorks,
  listBranches,
  parseTaskType,
  removeBranch,
  removeWork,
  setWorkTaskType,
  taskTypeLabel,
} from './erakekan.js';
import {
  BTN,
  controlAssignBranchesInlineKeyboard,
  controlAssignWorksInlineKeyboard,
  controlBranchesKeyboard,
  controlChangeTaskTypeInlineKeyboard,
  controlErakekanKeyboard,
  controlHomeKeyboard,
  controlSetTaskTypeInlineKeyboard,
  controlTaskTypeKeyboard,
  parseControlCallback,
} from './keyboards.js';
import { ensureControlOwner } from './owner.js';
import {
  clearControlSession,
  getControlSession,
  setControlSession,
} from './sessions.js';
import { readLinkedGroup } from './store.js';
import type { BotProfile, TelegramUpdate } from './types.js';

function controlHelp(controlUsername: string, mainUsername: string | null): string {
  return [
    `بۆتی زانیاری @${controlUsername}`,
    'ئەرک زیاد بکە، پاشان چەند دانە هەڵبژێرە و بنێرە بۆ بۆتی پۆینت.',
    mainUsername ? `بۆتی پۆینت: @${mainUsername}` : 'بۆتی پۆینت: دانەنراوە',
    '',
    `1) ${BTN.branches} — زیادکردن/سڕینەوەی لق`,
    `2) ${BTN.erakekan} — زیادکردنی ئەرک (پاش ناونان: ${BTN.taskTypeMandatory} یان ${BTN.taskTypeOptional})`,
    `3) ${BTN.changeTaskType} — گۆڕینی جۆری ئەرکی هەبوو`,
    `4) ${BTN.assign} — ناردنی چەند ئەرک بۆ پۆینت (بەپێی لق)`,
    '',
    `جۆرەکان: ${BTN.taskTypeMandatory} پێش ئارەزوومەندانە دەردەکەوێت لە پۆینت.`,
    'لە پۆینت: وەرگرتن → وێنەی پێش (قبوڵ) → تەواوبوونی ئەرک → وێنەی دوای (داخستن)',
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
    private readonly mainBotUsername: string | null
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
        ].join('\n'),
        { reply_markup: controlHomeKeyboard() }
      );
      return;
    }

    if (text === BTN.back) {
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
      await this.api.sendMessage(
        chatId,
        `${formatErakekanSection()}\n\nئەرک زیاد بکە، پاشان «${BTN.assign}» بۆ ناردن بۆ پۆینت.`,
        { reply_markup: controlErakekanKeyboard() }
      );
      return;
    }

    if (text === BTN.list || text === '/list') {
      clearControlSession(userId);
      await this.api.sendMessage(chatId, formatErakekanSection(), {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (text === BTN.assign || text === '/assign') {
      await this.startAssignFlow(chatId, userId);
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
      try {
        const result = addWork(session.branchName, session.title, '', taskType);
        setControlSession(userId, {
          kind: 'await_work_title',
          branchName: session.branchName,
        });
        await this.api.sendMessage(
          chatId,
          [
            '✅ ئەرک زیاد کرا (هێشتا لە پۆینت دەرناکەوێت)',
            `لق: ${result.branch.name}`,
            `ئەرک: ${result.work.title}`,
            `جۆر: ${taskTypeLabel(result.work.taskType)}`,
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
      await this.api.editMessageText(chatId, messageId, 'ناردن هەڵوەشایەوە.');
      await this.api.sendMessage(chatId, 'مێنووی ئەرکەکان:', {
        reply_markup: controlErakekanKeyboard(),
      });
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
            (work, i) => `${i + 1}. [${taskTypeLabel(work.taskType)}] ${work.title}`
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
            (work, i) => `${i + 1}. [${taskTypeLabel(work.taskType)}] ${work.title}`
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
          '',
          'جۆری نوێ هەڵبژێرە:',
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
