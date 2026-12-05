import { TelegramApi } from './api.js';
import { formatBranchesSection, formatErakekanSection } from './erakekan.js';
import { BTN, pointHomeKeyboard } from './keyboards.js';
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
          'بەشەکان: لقەکان و ئەرکەکان',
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

  private async handleMessage(update: TelegramUpdate): Promise<void> {
    const message = update.message!;
    const text = message.text?.trim() || '';
    if (!text) return;

    const chatId = message.chat.id;
    const parsed = extractCommandPayload(text, this.profile.username);

    if (text === BTN.branches || parsed?.command === 'branches') {
      await this.api.sendMessage(chatId, formatBranchesSection(), {
        reply_markup: pointHomeKeyboard(),
      });
      return;
    }

    if (text === BTN.erakekan || parsed?.command === 'erakekan' || parsed?.command === 'tasks') {
      // Optional: /erakekan BranchName filters one branch
      const branchFilter = parsed?.payload || undefined;
      await this.api.sendMessage(chatId, formatErakekanSection(undefined, branchFilter), {
        reply_markup: pointHomeKeyboard(),
      });
      return;
    }

    if (text === BTN.help) {
      await this.api.sendMessage(chatId, helpText(this.profile.username, readLinkedGroup()), {
        reply_markup: pointHomeKeyboard(),
      });
      return;
    }

    if (!parsed) return;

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
