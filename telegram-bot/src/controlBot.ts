import { TelegramApi } from './api.js';
import {
  addFeature,
  formatFeatures,
  getFeature,
  listFeatures,
  removeFeature,
  setFeatureEnabled,
  setFeatureInfo,
} from './features.js';
import { ensureControlOwner } from './owner.js';
import { readLinkedGroup } from './store.js';
import type { BotProfile, TelegramUpdate } from './types.js';

function parseControlCommand(text: string | undefined, botUsername: string) {
  if (!text) return null;
  const username = botUsername.replace(/^@/, '') || '[\\w]+';
  const match = text
    .trim()
    .match(
      new RegExp(
        `^/(start|help|list|add|remove|enable|disable|info|get|status)(?:@${username})?(?:\\s+([\\s\\S]+))?$`,
        'i'
      )
    );
  if (!match) return null;
  return {
    command: match[1]!.toLowerCase(),
    rest: (match[2] || '').trim(),
  };
}

function controlHelp(controlUsername: string, mainUsername: string | null): string {
  return [
    `Control bot @${controlUsername}`,
    'Use this private chat to add/remove features and input information for the main group bot.',
    mainUsername ? `Main bot: @${mainUsername}` : 'Main bot: (not configured)',
    '',
    'Commands:',
    '/list — show features',
    '/add <name> — add a feature',
    '/remove <name> — remove a feature',
    '/enable <name> — turn a feature on',
    '/disable <name> — turn a feature off',
    '/info <name> <text> — set input information for a feature',
    '/get <name> — show one feature',
    '/status — linked group + feature count',
    '',
    'Example:',
    '/add welcome',
    '/info welcome Welcome to the shop group',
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
        'This control bot only accepts private chats. Open a direct chat with me to manage features.'
      );
      return;
    }

    const access = ensureControlOwner(message.from.id, message.from.username);
    if (!access.allowed) {
      await this.api.sendMessage(message.chat.id, 'Only the control owner can manage features.');
      return;
    }

    const parsed = parseControlCommand(message.text, this.profile.username);
    if (!parsed) {
      await this.api.sendMessage(
        message.chat.id,
        'Unknown input. Send /help for feature commands.'
      );
      return;
    }

    const chatId = message.chat.id;

    if (parsed.command === 'start' || parsed.command === 'help') {
      const claimed = access.claimedNow ? '\n\nYou are now the control owner for this bot.' : '';
      await this.api.sendMessage(
        chatId,
        `${controlHelp(this.profile.username, this.mainBotUsername)}${claimed}`
      );
      return;
    }

    if (parsed.command === 'list') {
      await this.api.sendMessage(chatId, formatFeatures(listFeatures()));
      return;
    }

    if (parsed.command === 'status') {
      const linked = readLinkedGroup();
      const features = listFeatures();
      await this.api.sendMessage(
        chatId,
        [
          this.mainBotUsername ? `Main bot: @${this.mainBotUsername}` : 'Main bot: not set',
          linked
            ? `Linked group: ${linked.title} (${linked.chatId})`
            : 'Linked group: none yet',
          `Features: ${features.length} total, ${features.filter((f) => f.enabled).length} enabled`,
        ].join('\n')
      );
      return;
    }

    if (parsed.command === 'add') {
      if (!parsed.rest) {
        await this.api.sendMessage(chatId, 'Usage: /add <name>');
        return;
      }
      try {
        const feature = addFeature(parsed.rest);
        await this.api.sendMessage(
          chatId,
          `Added feature "${feature.name}".\nSet its information with:\n/info ${feature.name} <text>`
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'Could not add feature');
      }
      return;
    }

    if (parsed.command === 'remove') {
      if (!parsed.rest) {
        await this.api.sendMessage(chatId, 'Usage: /remove <name>');
        return;
      }
      try {
        const removed = removeFeature(parsed.rest);
        await this.api.sendMessage(chatId, `Removed feature "${removed.name}".`);
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'Could not remove feature');
      }
      return;
    }

    if (parsed.command === 'enable' || parsed.command === 'disable') {
      if (!parsed.rest) {
        await this.api.sendMessage(chatId, `Usage: /${parsed.command} <name>`);
        return;
      }
      try {
        const feature = setFeatureEnabled(parsed.rest, parsed.command === 'enable');
        await this.api.sendMessage(
          chatId,
          `Feature "${feature.name}" is now ${feature.enabled ? 'ON' : 'OFF'}.`
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'Could not update feature');
      }
      return;
    }

    if (parsed.command === 'get') {
      if (!parsed.rest) {
        await this.api.sendMessage(chatId, 'Usage: /get <name>');
        return;
      }
      const feature = getFeature(parsed.rest);
      if (!feature) {
        await this.api.sendMessage(chatId, `Feature "${parsed.rest}" not found.`);
        return;
      }
      await this.api.sendMessage(chatId, formatFeatures([feature]));
      return;
    }

    if (parsed.command === 'info') {
      const parts = parsed.rest.split(/\s+/);
      const name = parts.shift();
      const info = parts.join(' ').trim();
      if (!name || !info) {
        await this.api.sendMessage(chatId, 'Usage: /info <name> <text>');
        return;
      }
      try {
        const feature = setFeatureInfo(name, info);
        await this.api.sendMessage(
          chatId,
          `Updated info for "${feature.name}".\n${feature.info}`
        );
      } catch (error: any) {
        await this.api.sendMessage(chatId, error.message || 'Could not update feature info');
      }
    }
  }
}
