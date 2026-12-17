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
        `^/(start|link|status|unlink|help|features|erakekan|tasks|branches|my|mine|attendance_link|link_attendance|attendance_status|attendance_unlink|attendance_test|attendance)(?:@${username})?(?:\\s+(.+))?$`,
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

export function helpText(
  botUsername: string,
  linked: LinkedGroup | null,
  opts?: { tasksEnabled?: boolean }
): string {
  const url = buildStartGroupUrl(botUsername);
  const linkedLine = linked
    ? `گرووپی ڕاپۆرت (ئەلبومی تەواوبوون): ${linked.title}`
    : 'هێشتا گرووپی ڕاپۆرت نەبەستراوە — بۆتی پۆینت زیاد بکە بۆ گرووپەکە، پاشان /link بنێرە.';
  const tasksEnabled = opts?.tasksEnabled !== false;

  if (!tasksEnabled) {
    return [
      `بۆتی پۆینت @${botUsername}`,
      'ئێستا تەنها ئامادەبوون کار دەکات.',
      '',
      '• ئامادەبوون — سێڵفی ڕۆژانە',
      '• دوای سێڵفی — لقی کار (C/E/F) هەڵبژێرە',
      '',
      'ئەرکەکان و خاڵەکان هێشتا کوژاونەتەوە.',
      '',
      `فەرمانەکان: /status@${botUsername} /help`,
      linkedLine,
    ].join('\n');
  }

  return [
    `بۆتی پۆینت @${botUsername}`,
    'ئەرکەکان لە بۆتی زانیاری دادەنرێن و لێرە وەردەگیرێن.',
    '',
    '• ئامادەبوون — سێڵفی ڕۆژانە (جیا لە ئەرکی چالاک)',
    '• ئەرکەکان — ئەرکە کراوەکان وەربگرە',
    '• ئەرکەکانی من — ئەرکەکانی خۆت بەردەوام بکە',
    '• لقەکان — بەپێی لق بگەڕێ',
    '',
    'ڕێگا:',
    '1) ئەرک وەربگرە (تەنها یەک ئەرکی چالاک لە یەک کاتدا؛ ئامادەبوون ئەمە ناگرێتەوە)',
    '2) وێنەی پێش بنێرە (لانیکەم ٣، زۆرترین ٥) — ئەرک قبوڵ دەبێت',
    '3) «تەواوبوونی ئەرک» دابگرە (دوای لانیکەم ٣ وێنەی پێش)',
    '4) وێنەی دوای بنێرە (لانیکەم ٣، زۆرترین ٥) پاشان تەواوکردن',
    'تا ئەرکی چالاک تەواو نەبێت ناتوانیت ئەرکێکی تر وەربگریت.',
    '',
    'گرووپی ڕاپۆرت (وێنەی پێش+دوای دوای تەواوبوون):',
    `1) @${botUsername} زیاد بکە بۆ گرووپەکە (لینکی ئینڤایت بۆت ناکاتە ژوورەوە — Add members).`,
    `2) لەناو گرووپەکە /link@${botUsername} بنێرە — یان هەر زیادکردنەکە خۆکار دەبەستێت.`,
    `3) /status@${botUsername} بۆ پشتڕاستکردنەوە.`,
    url,
    '',
    `فەرمانەکان: /erakekan /my /branches /status@${botUsername} /link@${botUsername} /unlink /help`,
    linkedLine,
  ].join('\n');
}
