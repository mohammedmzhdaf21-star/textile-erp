import { TelegramApi } from './api.js';
import {
  addWork,
  addWorkType,
  formatErakekanSection,
  listWorkTypes,
  removeWork,
  removeWorkType,
} from './erakekan.js';
import { BTN, controlErakekanKeyboard, controlHomeKeyboard } from './keyboards.js';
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
    'لێرە بەشی ئەرکەکان بەڕێوەدەبەیت: جۆر و ئەرکی تایبەت زیاد/سڕینەوە.',
    mainUsername ? `بۆتی پۆینت: @${mainUsername}` : 'بۆتی پۆینت: دانەنراوە',
    '',
    'بەشی ئەرکەکان:',
    `• ${BTN.addType} — جۆرێکی نوێ زیاد بکە`,
    `• ${BTN.addWork} — ئەرکێکی تایبەت بۆ جۆرێک زیاد بکە`,
    `• ${BTN.list} — هەموو جۆر و ئەرکەکان ببینە`,
    `• ${BTN.removeType} / ${BTN.removeWork} — سڕینەوە`,
    '',
    'دوای زیادکردن، لە بۆتی پۆینت بەشی ئەرکەکان دەردەکەوێت.',
  ].join('\n');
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
      const types = listWorkTypes();
      const works = types.reduce((sum, type) => sum + type.works.length, 0);
      await this.api.sendMessage(
        chatId,
        [
          this.mainBotUsername ? `بۆتی پۆینت: @${this.mainBotUsername}` : 'بۆتی پۆینت: دانەنراوە',
          linked ? `گرووپی بەستراو: ${linked.title}` : 'گرووپی بەستراو: نییە',
          `جۆرەکان: ${types.length}`,
          `ئەرکە تایبەتەکان: ${works}`,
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

    if (text === BTN.erakekan || text === '/erakekan' || text === '/ئەرکەکان') {
      clearControlSession(userId);
      await this.api.sendMessage(
        chatId,
        `${formatErakekanSection()}\n\nجۆر یان ئەرک زیاد بکە لە دوگمەکان.`,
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
      setControlSession(userId, { kind: 'await_type_name' });
      await this.api.sendMessage(chatId, 'ناوی جۆرەکە بنووسە (نموونە: بڕین، فرۆشتن، پاککردنەوە):', {
        reply_markup: controlErakekanKeyboard(),
      });
      return;
    }

    if (text === BTN.addWork) {
      const types = listWorkTypes();
      if (types.length === 0) {
        await this.api.sendMessage(chatId, 'سەرەتا جۆرێک زیاد بکە، پاشان ئەرکی تایبەت.', {
          reply_markup: controlErakekanKeyboard(),
        });
        return;
      }
      setControlSession(userId, { kind: 'await_work_type' });
      await this.api.sendMessage(
        chatId,
        `جۆرەکە هەڵبژێرە یان ناوی بنووسە:\n${types.map((type) => `• ${type.name}`).join('\n')}`,
        { reply_markup: controlErakekanKeyboard() }
      );
      return;
    }

    if (text === BTN.removeType) {
      setControlSession(userId, { kind: 'await_remove_type_name' });
      const types = listWorkTypes();
      await this.api.sendMessage(
        chatId,
        types.length
          ? `ناوی جۆرەکە بنووسە بۆ سڕینەوە:\n${types.map((type) => `• ${type.name}`).join('\n')}`
          : 'هیچ جۆرێک نییە.',
        { reply_markup: controlErakekanKeyboard() }
      );
      return;
    }

    if (text === BTN.removeWork) {
      setControlSession(userId, { kind: 'await_remove_work_type' });
      const types = listWorkTypes();
      await this.api.sendMessage(
        chatId,
        types.length
          ? `سەرەتا جۆرەکە بنووسە:\n${types.map((type) => `• ${type.name}`).join('\n')}`
          : 'هیچ جۆرێک نییە.',
        { reply_markup: controlErakekanKeyboard() }
      );
      return;
    }

    if (session.kind === 'await_type_name') {
      try {
        const type = addWorkType(text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `جۆری "${type.name}" زیاد کرا.\nئێستا دەتوانیت ئەرکی تایبەتی بۆ زیاد بکەیت.`,
          { reply_markup: controlErakekanKeyboard() }
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'زیادکردنی جۆر سەرنەکەوت');
      }
      return;
    }

    if (session.kind === 'await_work_type') {
      setControlSession(userId, { kind: 'await_work_title', typeName: text });
      await this.api.sendMessage(
        chatId,
        `ناوی ئەرکە تایبەتەکە بنووسە بۆ جۆری "${text}" (نموونە: بڕینی قوماش A):`
      );
      return;
    }

    if (session.kind === 'await_work_title') {
      try {
        const result = addWork(session.typeName, text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `ئەرکی "${result.work.title}" زیاد کرا بۆ جۆری "${result.type.name}".`,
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

    if (session.kind === 'await_remove_type_name') {
      try {
        const removed = removeWorkType(text);
        clearControlSession(userId);
        await this.api.sendMessage(chatId, `جۆری "${removed.name}" سڕایەوە.`, {
          reply_markup: controlErakekanKeyboard(),
        });
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'سڕینەوە سەرنەکەوت');
      }
      return;
    }

    if (session.kind === 'await_remove_work_type') {
      setControlSession(userId, { kind: 'await_remove_work_title', typeName: text });
      const type = listWorkTypes().find(
        (entry) => entry.name.toLowerCase() === text.toLowerCase() || entry.id === text
      );
      const works = type?.works || [];
      await this.api.sendMessage(
        chatId,
        works.length
          ? `ناوی ئەرکەکە بنووسە بۆ سڕینەوە:\n${works.map((work) => `• ${work.title}`).join('\n')}`
          : `هیچ ئەرکێک لە جۆری "${text}" نییە. ناوی ئەرک بنووسە یان گەڕانەوە.`
      );
      return;
    }

    if (session.kind === 'await_remove_work_title') {
      try {
        const result = removeWork(session.typeName, text);
        clearControlSession(userId);
        await this.api.sendMessage(
          chatId,
          `ئەرکی "${result.work.title}" لە جۆری "${result.type.name}" سڕایەوە.`,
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
      `نەناسرا. دوگمەی "${BTN.erakekan}" دابگرە یان /help بنێرە.`,
      { reply_markup: controlHomeKeyboard() }
    );
  }
}
