/** Branch C tasks, word for word from the textile bot list. */
export type BranchWorkRequirement = 'required' | 'optional';

export type BranchCWork = {
  requirement: BranchWorkRequirement;
  title: string;
};

export const BRANCH_C_WORKS: BranchCWork[] = [
  { requirement: 'required', title: 'گۆڕینی بوکی دەرەوە' },
  { requirement: 'required', title: 'گۆڕینی قوماشی هەڵواسراو دەرەوە' },
  { requirement: 'required', title: 'تەکاندن' },
  { requirement: 'required', title: 'سڕین' },
  { requirement: 'required', title: 'گسکدان' },
  { requirement: 'required', title: 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت.' },
  { requirement: 'required', title: 'کاتژمێر 9:30 ی بەیانی لە دەوام بیت' },
  { requirement: 'required', title: 'کاتژمێر 4:00 ی دوا نیوەڕۆ لە دەوام بیت' },
  { requirement: 'required', title: 'چاک کردن و ڕێکردنەوەی سەرەپارچەکان' },
  { requirement: 'required', title: 'چاک کردن و ڕێکردنەوەی فەڕەنسیەکان و خاویار' },
  { requirement: 'required', title: 'چاک کردن و ڕێکردنەوەی حەریر و ئەطڵەص و سورمەکان' },
  { requirement: 'required', title: 'چاک کردن و ڕێکردنەوەی قەیفەکان و کرێبەکان' },
  { requirement: 'required', title: 'پاک کردنەوە و ڕکخستنی (ناو ئۆفیسەکە) + (پشتەوەی ئۆفیسەکە)' },
  { requirement: 'optional', title: 'گۆڕینی دیواری دەستە چەپ (سەرەوەی)' },
  { requirement: 'optional', title: 'گۆڕینی دیواری دەستە چەپ (خوارەوەی)' },
  { requirement: 'optional', title: 'گۆڕینی دیواری دەستە ڕاست پێشەوەی (سەرەوە و خوارەوەی)' },
  { requirement: 'optional', title: 'گۆڕینی دیواری دەستە ڕاست ناوەڕاستی (خوارەوە)' },
  { requirement: 'optional', title: 'گۆڕینی دیواری پشتەوە دەستە چەپ (سەرەوە و خوارەوە)' },
  { requirement: 'optional', title: 'گۆڕینی دیواری پشتەوە دەستە ڕاست (سەرەوە و خوارەوە)' },
  { requirement: 'optional', title: 'گۆڕینی دیواری دەستە ڕاست ناوەڕاستی (سەرەوە)' },
  { requirement: 'optional', title: 'گۆڕینی قوماشە هەڵواسراوەکان دەستە ڕاست' },
  { requirement: 'optional', title: 'گۆڕینی قوماشە هەڵواسراوەکان دەستە چەپ' },
  { requirement: 'optional', title: 'گۆڕینی قوماشی پێشەوە ناو چاوەکە (سەرەوە)' },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی ڕەفەی ١،٢،٣،٤،٥ دەستە چەپ' },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی ڕەفەی ١،٢ دواوە دەستە چەپ' },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی ناو ڕەفەی دەستە ڕاست' },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی سەر ڕەفەی دەستە ڕاست' },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی سەر ڕەفەی دەستە چەپ' },
  { requirement: 'optional', title: 'گۆڕینی بوکی دەستە چەپ ٥ دانە' },
  { requirement: 'optional', title: 'گۆڕینی بوکی دواوە دەستە چەپ ٥ دانە' },
  {
    requirement: 'optional',
    title:
      'گۆڕینی بوکی دواوە دەستە ڕاست (١ دانە) بوکی پایەکان (٣ دانە) بوکی ئۆفیسەکە (١ دانە)، ٥ بووک کۆی گشتی',
  },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی عەرزی پێشەوە بەردەم ئۆفیسەکە' },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی عەرزی پێشەوە بەردەم جامخانە گەورەکە' },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی عەرزی دەستە چەپ' },
  { requirement: 'optional', title: 'چاک کردن و ڕکخستنەوەی عەرزی دواوە' },
  {
    requirement: 'optional',
    title: 'چاک کردن و ڕکخستنەوەی پایەی ١ (ڕووی پێشەوە و دواوە) ناو ڕەفەکان و هەڵواسراوەکانی',
  },
];
