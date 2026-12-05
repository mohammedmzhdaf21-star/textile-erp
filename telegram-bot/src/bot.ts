import { TelegramApi } from './api.js';
import { findBranch, listBranches } from './erakekan.js';
import {
  BTN,
  parsePointCallback,
  pointBranchesInlineKeyboard,
  pointHomeKeyboard,
  pointWorkDetailInlineKeyboard,
  pointWorksInlineKeyboard,
} from './keyboards.js';
import {
  LINK_PAYLOAD,
  extractCommandPayload,
  helpText,
  isGroupChat,
  toLinkedGroup,
} from './link.js';
import { clearLinkedGroup, readLinkedGroup, writeLinkedGroup } from './store.js';
import type { BotProfile, TelegramUpdate } from './types.js';

export class StandaloneTelegramBot {
  constructor(
    private readonly api: TelegramApi,
    private readonly profile: BotProfile
  ) {}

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
          'بەشەکان: لقەکان و ئەرکەکان — وەک دوگمە هەڵبژێرە.',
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

    try {
      await this.api.answerCallbackQuery(query.id);
    } catch {
      // Ignore stale callback answers.
    }

    if (!parsed || chatId == null || messageId == null) return;

    if (parsed.kind === 'home') {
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

    if (parsed.kind === 'branch') {
      await this.showWorksPicker(chatId, messageId, parsed.branchId);
      return;
    }

    if (parsed.kind === 'work') {
      const branch = findBranch(parsed.branchId);
      const work = branch?.works.find((item) => item.id === parsed.workId);
      if (!branch || !work) {
        await this.api.editMessageText(chatId, messageId, 'ئەم ئەرکە نەماوە.', {
          reply_markup: pointBranchesInlineKeyboard(listBranches()),
        });
        return;
      }
      const note = work.note ? `\nتێبینی: ${work.note}` : '';
      await this.api.editMessageText(
        chatId,
        messageId,
        `ئەرک\n\nلق: ${branch.name}\nناو: ${work.title}${note}`,
        { reply_markup: pointWorkDetailInlineKeyboard(branch.id) }
      );
    }
  }

  private async showBranchesPicker(chatId: number | string, messageId?: number) {
    const branches = listBranches();
    if (branches.length === 0) {
      const text = 'هیچ لقێک نییە.\nلە بۆتی زانیاری لق زیاد بکە.';
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text);
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: pointHomeKeyboard() });
      }
      return;
    }

    const text = 'لقێک هەڵبژێرە:';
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

    if (branch.works.length === 0) {
      const text = `لقی "${branch.name}" ئەرکی نییە.`;
      const markup = pointBranchesInlineKeyboard(listBranches());
      if (messageId != null) {
        await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      } else {
        await this.api.sendMessage(chatId, text, { reply_markup: markup });
      }
      return;
    }

    const text = `ئەرکەکانی لقی "${branch.name}" — دانەیەک هەڵبژێرە:`;
    const markup = pointWorksInlineKeyboard(branch);
    if (messageId != null) {
      await this.api.editMessageText(chatId, messageId, text, { reply_markup: markup });
    } else {
      await this.api.sendMessage(chatId, text, { reply_markup: markup });
    }
  }

  private async openErakekan(chatId: number | string, branchFilter?: string) {
    const branches = listBranches();
    if (branchFilter) {
      await this.showWorksPicker(chatId, undefined, branchFilter);
      return;
    }
    if (branches.length === 1) {
      await this.showWorksPicker(chatId, undefined, branches[0]!.id);
      return;
    }
    await this.showBranchesPicker(chatId);
  }

  private async handleMessage(update: TelegramUpdate): Promise<void> {
    const message = update.message!;
    const text = message.text?.trim() || '';
    if (!text) return;

    const chatId = message.chat.id;
    const parsed = extractCommandPayload(text, this.profile.username);

    if (text === BTN.branches || parsed?.command === 'branches') {
      await this.showBranchesPicker(chatId);
      return;
    }

    if (text === BTN.erakekan || parsed?.command === 'erakekan' || parsed?.command === 'tasks') {
      await this.openErakekan(chatId, parsed?.payload || undefined);
      return;
    }

    if (text === BTN.help || text === BTN.back) {
      await this.api.sendMessage(chatId, helpText(this.profile.username, readLinkedGroup()), {
        reply_markup: pointHomeKeyboard(),
      });
      return;
    }

    if (!parsed) {
      // If user typed a branch name, open its works as buttons (not a text dump).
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
