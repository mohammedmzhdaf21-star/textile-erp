/**
 * Classify a private Point-bot DM for scrubbing.
 * Default is keep — only delete when clearly a task UI / take / photo / points / list message.
 */

export type ScrubVerdict = 'delete_task' | 'keep' | 'skip';

export type ClassifiedMessage = {
  verdict: ScrubVerdict;
  reason: string;
};

function normalize(text: string): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
}

const KEEP_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /بیرخستنەوەی ئامادەبوون/, reason: 'attendance_reminder' },
  { re: /سێڵفی ئامادەبوون|سێڵفی لەم چاتە|سێڵفی پێشەوە/, reason: 'attendance_selfie' },
  { re: /ئامادەبوونت تۆمار|ئامادەبوون وەرگیرا|هەمان سێڵفی نوێکرایەوە/, reason: 'attendance_ack' },
  { re: /پێشتر ئەمڕۆ ئامادەبوونت تۆمار/, reason: 'attendance_already' },
  { re: /لقی ئەمڕۆ|هەمان لق|هەڵبژاردنی لقی کار|لقی کار \(C\/E\/F\)|دوگمەی خوارەوە بۆ لقی/, reason: 'attendance_branch' },
  { re: /ئامادەبوون و لقی کار تۆمارکران/, reason: 'attendance_branch_done' },
  { re: /ئێستا تەنها ئامادەبوون کار دەکات|تەنها ئامادەبوون \(سێڵفی\)/, reason: 'attendance_only_help' },
  { re: /مێنووی سەرەکی نوێکرایەوە/, reason: 'menu_refresh' },
  { re: /ئەرکەکانی پۆینت ئێستا کوژاونەتەوە/, reason: 'tasks_disabled_notice' },
  { re: /داواکارییەکەت قبوڵ|داواکارییەکەت ڕەتکرا|دەستگەیشتنت بۆ بۆتی پۆینت|چاوەڕێی قبوڵکردن/, reason: 'access' },
  { re: /ئامادەبوونی ئەمڕۆت نوێکرایەوە/, reason: 'attendance_renew' },
  { re: /پشکنینی پاککردنەوە|cleanup.?scan|task.?scrub/i, reason: 'scrub_anchor' },
  { re: /ئەم ئەرکە «وەرگرتن» و ئەرکی چالاک ناگرێتەوە/, reason: 'attendance_camera' },
  { re: /دوگمەی کامێرا دابگرە \(سێڵفی/, reason: 'attendance_camera' },
  { re: /ئەمڕۆ کام لق کار دەکەیت/, reason: 'attendance_branch' },
  { re: /هیچ لقێک نییە بۆ هەڵبژاردن/, reason: 'attendance_branch' },
];

const DELETE_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /ئەرکت وەرگرت/, reason: 'task_taken' },
  { re: /وێنەی پێش|وێنەی دوای/, reason: 'task_photo_prompt' },
  { re: /تەواوبوونی ئەرک|ئەرک تەواوکرا|تەواوکردن سەرنەکەوت|وەرگرتن سەرنەکەوت/, reason: 'task_progress' },
  { re: /ئەرکەکانی من|هیچ ئەرکێکی چالاکت نییە|ئەرکە چالاکەکانت/, reason: 'my_tasks' },
  { re: /خاڵەکانم|دوایین جووڵەکان|formatBalance|خاڵ:/, reason: 'points' },
  { re: /بۆ وەرگرتن دوگمەکە|ئەرکە کراوەکان|هیچ ئەرکێکی کراوە نییە/, reason: 'task_picker' },
  { re: /تا ئەم ئەرکە تەواو نەبێت ناتوانیت ئەرکێکی تر/, reason: 'task_lock' },
  { re: /ئەرکەکان لە بۆتی زانیاری دادەنرێن|\/erakekan|ئەرک وەربگرە \(تەنها یەک ئەرکی چالاک/, reason: 'task_help' },
  { re: /بەستەری کامێرا نوێکرایەوە — دوگمەی خوارەوە/, reason: 'task_camera_refresh' },
  { re: /تەنها وێنەی ئێستا لە کامێرا \(\d+–\d+ دانە\)/, reason: 'task_camera' },
  { re: /گەلەری، فایل، و وێنەی کۆن قبوڵ نین/, reason: 'task_camera' },
  { re: /ئەرکەکانی پۆینت بۆ کارمەندان/, reason: 'skip_info' }, // shouldn't appear on point
];

/**
 * Decide whether a probed private message is a deletable task DM.
 * Photos without task text are kept (employee selfies / chat photos).
 */
export function classifyPointPrivateMessage(input: {
  text?: string | null;
  caption?: string | null;
  hasPhoto?: boolean;
  fromBot?: boolean | null;
}): ClassifiedMessage {
  const body = normalize([input.text, input.caption].filter(Boolean).join('\n'));

  // User-origin messages (selfies, taps as text) — never delete unless clearly bot task text.
  if (input.fromBot === false) {
    return { verdict: 'keep', reason: 'user_message' };
  }

  if (!body) {
    if (input.hasPhoto) return { verdict: 'keep', reason: 'photo_no_text' };
    return { verdict: 'skip', reason: 'empty' };
  }

  for (const rule of KEEP_PATTERNS) {
    if (rule.re.test(body)) return { verdict: 'keep', reason: rule.reason };
  }

  for (const rule of DELETE_PATTERNS) {
    if (rule.re.test(body)) return { verdict: 'delete_task', reason: rule.reason };
  }

  // Branch / works list headers commonly used by task pickers.
  if (/^لق: /.test(body) && /ئەرک|کراوە|وەرگرتن|پێویست|ئارەزوومەندانە/.test(body)) {
    return { verdict: 'delete_task', reason: 'task_branch_list' };
  }
  if (/هیچ لقێک نییە|لیستی لق|هەڵبژێرە.*لق/.test(body) && /ئەرک/.test(body)) {
    return { verdict: 'delete_task', reason: 'task_branches' };
  }

  // Generic home / help without task verbs — keep.
  if (/^مێنووی سەرەکی:?$/m.test(body) || body === 'مێنووی سەرەکی:') {
    return { verdict: 'keep', reason: 'home_label' };
  }
  if (/بۆتی پۆینت @/.test(body) && /ئامادەبوون/.test(body) && !/ئەرک وەربگرە/.test(body)) {
    return { verdict: 'keep', reason: 'help_attendanceish' };
  }

  return { verdict: 'keep', reason: 'default_keep' };
}
