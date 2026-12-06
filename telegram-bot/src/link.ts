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
    .match(
      new RegExp(
        `^/(start|link|status|unlink|help|features|erakekan|tasks|branches|my|mine)(?:@${username})?(?:\\s+(.+))?$`,
        'i'
      )
    );
  if (!match) return null;
  return {
    command: match[1]!.toLowerCase(),
    payload: match[2] ? match[2].trim() : null,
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
    ? `گرووپی بەستراو: ${linked.title}`
    : 'هێشتا گرووپێک نەبەستراوە.';

  return [
    `بۆتی پۆینت @${botUsername}`,
    'ئەرکەکان لە بۆتی زانیاری دادەنرێن و لێرە وەردەگیرێن.',
    '',
    '• ئەرکەکان — ئەرکە کراوەکان وەربگرە',
    '• ئەرکەکانی من — ئەرکەکانی خۆت بەردەوام بکە',
    '• لقەکان — بەپێی لق بگەڕێ',
    '',
    'ڕێگا:',
    '1) ئەرک وەربگرە (تەنها یەک ئەرکی چالاک لە یەک کاتدا)',
    '2) وێنەی پێش بنێرە — ئەرک قبوڵ دەبێت',
    '3) «تەواوبوونی ئەرک» دابگرە',
    '4) وێنەی دوای بنێرە — ئەرک دادەخرێت / تەواوکرا',
    'تا ئەرکی چالاک تەواو نەبێت ناتوانیت ئەرکێکی تر وەربگریت.',
    '',
    'بەستنی گرووپ:',
    url,
    '',
    'فەرمانەکان: /erakekan /my /branches /status /link /unlink /help',
    linkedLine,
  ].join('\n');
}
