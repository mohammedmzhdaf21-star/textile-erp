import type { LinkedGroup, TelegramChat } from './types.js';

export const LINK_PAYLOAD = 'link';

export function buildStartGroupUrl(botUsername: string): string {
  const username = botUsername.replace(/^@/, '');
  return `https://t.me/${username}?startgroup=${LINK_PAYLOAD}`;
}

export function isGroupChat(type: string | undefined): boolean {
  return type === 'group' || type === 'supergroup';
}

export function extractCommandPayload(
  text: string | undefined,
  botUsername?: string
): { command: string; payload: string | null } | null {
  if (!text) return null;
  const username = botUsername?.replace(/^@/, '') || '[\\w]+';
  const match = text
    .trim()
    .match(new RegExp(`^/(start|link|status|unlink|help|features)(?:@${username})?(?:\\s+(\\S+))?$`, 'i'));
  if (!match) return null;
  return {
    command: match[1]!.toLowerCase(),
    payload: match[2] ? match[2].toLowerCase() : null,
  };
}

export function toLinkedGroup(chat: TelegramChat): LinkedGroup {
  return {
    chatId: String(chat.id),
    title: chat.title?.trim() || `Chat ${chat.id}`,
    type: chat.type,
    linkedAt: new Date().toISOString(),
  };
}

export function helpText(botUsername: string, linked: LinkedGroup | null): string {
  const url = buildStartGroupUrl(botUsername);
  const linkedLine = linked
    ? `Linked group: ${linked.title} (${linked.type}, id ${linked.chatId})`
    : 'No group is linked yet.';

  return [
    'Standalone Telegram bot (not connected to Textile ERP).',
    '',
    'Link a group chat with this bot:',
    `1. Open ${url}`,
    '2. Create a new group or pick an existing one',
    '3. Add the bot — this group becomes the linked group',
    '',
    'Or add me to a group and send /link',
    '',
    'Commands: /help /status /features /link /unlink',
    linkedLine,
  ].join('\n');
}
