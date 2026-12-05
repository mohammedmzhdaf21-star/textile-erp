import { TelegramApi } from './api.js';
import {
  addBranch,
  addWork,
  countStats,
  findBranch,
  formatBranchesSection,
  formatErakekanSection,
  listBranches,
  removeBranch,
  removeWork,
} from './erakekan.js';
import {
  BTN,
  controlBranchesKeyboard,
  controlErakekanKeyboard,
  controlHomeKeyboard,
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
    'هەر ئەرکێک لەژێر لقی دیاریکراو دادەنرێت و خۆکارانە بۆ بۆتی پۆینت دەنێردرێت.',
    mainUsername ? `بۆتی پۆینت: @${mainUsername}` : 'بۆتی پۆینت: دانەنراوە',
    '',
    `1) ${BTN.branches} — زیادکردن/سڕینەوەی لق`,
    `2) ${BTN.erakekan} — زیادکردنی ئەرک (دەرکەوێت لە پۆینت بۆ وەرگرتن)`,
    '',
    'لە پۆینت: وەرگرتن → وێنەی پێش → پشکنینی تەواو → وێنەی دوای',
    'ڕێگا: لق → ئەرک',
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
        `${formatErakekanSection()}\n\nبۆ زیادکردن، سەرەتا لق هەڵدەبژێردرێت.`,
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
          `ئێستا لە دۆخی زیادکردنی ئەرکیت بۆ لقی "${single}".\nناوی ئەرک بنووسە.\nدەتوانیت چەند ئەرک لە دوای یەک بنووسیت.`,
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
      try {
        const result = addWork(session.branchName, text);
        // Keep accepting more works for the same branch until user taps گەڕانەوە / ئەرکەکان.
        setControlSession(userId, {
          kind: 'await_work_title',
          branchName: session.branchName,
        });
        await this.api.sendMessage(
          chatId,
          [
            '✅ ئەرک زیاد کرا و نێردرا بۆ بۆتی پۆینت',
            `لق: ${result.branch.name}`,
            `ئەرک: ${result.work.title}`,
            '',
            'ئەرکی داهاتوو بنووسە، یان «گەڕانەوە» دابگرە.',
          ].join('\n'),
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        // Stay in the same mode so a duplicate/typo can be retried immediately.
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
      `نەزانرا.\n${waiting}\n\n/start بنێرە، یان دوگمەی "${BTN.erakekan}" دابگرە و دووبارە زیادکردنی ئەرک تاقیبکەرەوە.`,
      { reply_markup: controlHomeKeyboard() }
    );
  }
}
