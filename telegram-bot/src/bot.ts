import { TelegramApi } from './api.js';
import {
  LINK_PAYLOAD,
  extractCommandPayload,
  helpText,
  isGroupChat,
  toLinkedGroup,
} from './link.js';
import { formatFeatures, listFeatures } from './features.js';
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
          `This group is now linked with @${this.profile.username}.`,
          `Saved as: ${linked.title}`,
          '',
          'This bot is standalone — it is not connected to Textile ERP.',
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

  private async handleMessage(update: TelegramUpdate): Promise<void> {
    const message = update.message!;
    const parsed = extractCommandPayload(message.text, this.profile.username);
    if (!parsed) return;

    const chatId = message.chat.id;

    if (parsed.command === 'help' || parsed.command === 'start') {
      if (parsed.command === 'start' && parsed.payload === LINK_PAYLOAD && isGroupChat(message.chat.type)) {
        const linked = writeLinkedGroup(toLinkedGroup(message.chat));
        await this.api.sendMessage(
          chatId,
          `This group is now linked with @${this.profile.username}.\nSaved as: ${linked.title}`
        );
        return;
      }

      await this.api.sendMessage(chatId, helpText(this.profile.username, readLinkedGroup()));
      return;
    }

    if (parsed.command === 'status') {
      const linked = readLinkedGroup();
      const enabledCount = listFeatures().filter((feature) => feature.enabled).length;
      await this.api.sendMessage(
        chatId,
        linked
          ? `Linked group: ${linked.title}\nType: ${linked.type}\nChat id: ${linked.chatId}\nLinked at: ${linked.linkedAt}\nEnabled features: ${enabledCount}`
          : 'No group is linked yet. Use the Create / link group URL from the bot startup log, or send /link inside a group.'
      );
      return;
    }

    if (parsed.command === 'features') {
      const enabled = listFeatures().filter((feature) => feature.enabled);
      await this.api.sendMessage(
        chatId,
        enabled.length > 0
          ? `Enabled features for this bot:\n\n${formatFeatures(enabled)}`
          : 'No enabled features yet. Use the control bot private chat to /add and /info features.'
      );
      return;
    }

    if (parsed.command === 'unlink') {
      clearLinkedGroup();
      await this.api.sendMessage(chatId, 'Cleared the linked group on this bot.');
      return;
    }

    if (parsed.command === 'link') {
      if (!isGroupChat(message.chat.type)) {
        await this.api.sendMessage(
          chatId,
          `Add me to a group first, or open:\n${helpText(this.profile.username, readLinkedGroup()).split('\n')[3]}`
        );
        return;
      }
      const linked = writeLinkedGroup(toLinkedGroup(message.chat));
      await this.api.sendMessage(
        chatId,
        `This group is now linked with @${this.profile.username}.\nSaved as: ${linked.title}`
      );
    }
  }
}
