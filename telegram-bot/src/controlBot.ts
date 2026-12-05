import { TelegramApi } from './api.js';
import {
  addBranch,
  addWork,
  addWorkType,
  countStats,
  findBranch,
  formatBranchesSection,
  formatErakekanSection,
  listBranches,
  removeBranch,
  removeWork,
  removeWorkType,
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
    'هەر ئەرکێک لەژێر لقی دیاریکراو دادەنرێت.',
    mainUsername ? `بۆتی پۆینت: @${mainUsername}` : 'بۆتی پۆینت: دانەنراوە',
    '',
    `1) ${BTN.branches} — زیادکردن/سڕینەوەی لق`,
    `2) ${BTN.erakekan} — زیادکردنی جۆر و ئەرک لەژێر لق`,
    '',
    'ڕێگا: لق → جۆر → ئەرکی تایبەت',
  ].join('\n');
}

function branchNamesText(): string {
  const branches = listBranches();
  if (branches.length === 0) return 'هیچ لقێک نییە. سەرەتا لق زیاد بکە.';
  return branches.map((branch) => `• ${branch.name}`).join('\n');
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
          `جۆرەکان: ${stats.types}`,
          `ئەرکە تایبەتەکان: ${stats.works}`,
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

    if (text === BTN.addType) {
      if (listBranches().length === 0) {
        await this.api.sendMessage(chatId, 'سەرەتا لقێک زیاد بکە لە بەشی لقەکان.', {
          reply_markup: controlHomeKeyboard(),
        });
        return;
      }
      setControlSession(userId, { kind: 'await_type_branch' });
      await this.api.sendMessage(chatId, `جۆرەکە بۆ کام لقە؟ ناوی لق بنووسە:\n${branchNamesText()}`, {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (text === BTN.addWork) {
      if (listBranches().length === 0) {
        await this.api.sendMessage(chatId, 'سەرەتا لقێک زیاد بکە لە بەشی لقەکان.', {
          reply_markup: controlHomeKeyboard(),
        });
        return;
      }
      setControlSession(userId, { kind: 'await_work_branch' });
      await this.api.sendMessage(chatId, `ئەرکەکە بۆ کام لقە؟ ناوی لق بنووسە:\n${branchNamesText()}`, {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (text === BTN.removeType) {
      setControlSession(userId, { kind: 'await_remove_type_branch' });
      await this.api.sendMessage(chatId, `جۆر لە کام لق بسڕدرێتەوە؟\n${branchNamesText()}`, {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (text === BTN.removeWork) {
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
          `لقی "${branch.name}" زیاد کرا.\nئێستا دەتوانیت جۆر و ئەرکی لەژێر ئەم لقە زیاد بکەیت.`,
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
          `لقی "${removed.name}" و هەموو جۆر/ئەرکەکانی سڕانەوە.`,
          { reply_markup: controlBranchesKeyboard() }
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'سڕینەوە سەرنەکەوت');
      }
      return;
    }

    if (session.kind === 'await_type_branch') {
      if (!findBranch(text)) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      setControlSession(userId, { kind: 'await_type_name', branchName: text });
      await this.api.sendMessage(chatId, `ناوی جۆرەکە بنووسە بۆ لقی "${text}" (نموونە: بڕین):`);
      return;
    }

    if (session.kind === 'await_type_name') {
      try {
        const result = addWorkType(session.branchName, text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `جۆری "${result.type.name}" زیاد کرا لەژێر لقی "${result.branch.name}".`,
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        clearControlSession(userId);
        await this.api.sendMessage(chatId, error.message || 'زیادکردنی جۆر سەرنەکەوت', {
          reply_markup: controlErakekanKeyboard(),
        });
      }
      return;
    }

    if (session.kind === 'await_work_branch') {
      const branch = findBranch(text);
      if (!branch) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      if (branch.types.length === 0) {
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `لقی "${branch.name}" جۆری نییە. سەرەتا جۆر زیاد بکە.`,
          { reply_markup: controlErakekanKeyboard() }
        );
        return;
      }
      setControlSession(userId, { kind: 'await_work_type', branchName: text });
      await this.api.sendMessage(
        chatId,
        `جۆرەکە هەڵبژێرە لە لقی "${branch.name}":\n${branch.types.map((type) => `• ${type.name}`).join('\n')}`
      );
      return;
    }

    if (session.kind === 'await_work_type') {
      setControlSession(userId, {
        kind: 'await_work_title',
        branchName: session.branchName,
        typeName: text,
      });
      await this.api.sendMessage(
        chatId,
        `ناوی ئەرکە تایبەتەکە بنووسە بۆ جۆری "${text}" لە لقی "${session.branchName}":`
      );
      return;
    }

    if (session.kind === 'await_work_title') {
      try {
        const result = addWork(session.branchName, session.typeName, text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `ئەرکی "${result.work.title}" زیاد کرا\nلق: ${result.branch.name}\nجۆر: ${result.type.name}`,
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        clearControlSession(userId);
        await this.api.sendMessage(chatId, error.message || 'زیادکردنی ئەرک سەرنەکەوت', {
          reply_markup: controlErakekanKeyboard(),
        });
      }
      return;
    }

    if (session.kind === 'await_remove_type_branch') {
      const branch = findBranch(text);
      if (!branch) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      setControlSession(userId, { kind: 'await_remove_type_name', branchName: text });
      await this.api.sendMessage(
        chatId,
        branch.types.length
          ? `ناوی جۆرەکە بنووسە:\n${branch.types.map((type) => `• ${type.name}`).join('\n')}`
          : `لقی "${branch.name}" جۆری نییە.`
      );
      return;
    }

    if (session.kind === 'await_remove_type_name') {
      try {
        const result = removeWorkType(session.branchName, text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `جۆری "${result.type.name}" لە لقی "${result.branch.name}" سڕایەوە.`,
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

    if (session.kind === 'await_remove_work_branch') {
      const branch = findBranch(text);
      if (!branch) {
        await this.api.sendMessage(chatId, `لقی "${text}" نەدۆزرایەوە.\n${branchNamesText()}`);
        return;
      }
      setControlSession(userId, { kind: 'await_remove_work_type', branchName: text });
      await this.api.sendMessage(
        chatId,
        branch.types.length
          ? `جۆرەکە بنووسە:\n${branch.types.map((type) => `• ${type.name}`).join('\n')}`
          : `لقی "${branch.name}" جۆری نییە.`
      );
      return;
    }

    if (session.kind === 'await_remove_work_type') {
      const branch = findBranch(session.branchName);
      const type = branch?.types.find(
        (entry) => entry.name.toLowerCase() === text.toLowerCase() || entry.id === text
      );
      setControlSession(userId, {
        kind: 'await_remove_work_title',
        branchName: session.branchName,
        typeName: text,
      });
      const works = type?.works || [];
      await this.api.sendMessage(
        chatId,
        works.length
          ? `ناوی ئەرکەکە بنووسە:\n${works.map((work) => `• ${work.title}`).join('\n')}`
          : `هیچ ئەرکێک لە جۆری "${text}" نییە.`
      );
      return;
    }

    if (session.kind === 'await_remove_work_title') {
      try {
        const result = removeWork(session.branchName, session.typeName, text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `ئەرکی "${result.work.title}" سڕایەوە\nلق: ${result.branch.name} / جۆر: ${result.type.name}`,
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

    await this.api.sendMessage(
      chatId,
      `نەناسرا. دوگمەی "${BTN.branches}" یان "${BTN.erakekan}" دابگرە.`,
      { reply_markup: controlHomeKeyboard() }
    );
  }
}
