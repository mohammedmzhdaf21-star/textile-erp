import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BRANCH_C_WORKS } from '../src/lib/branchCWorks';

describe('branch C task wording', () => {
  it('keeps every pasted title and its mandatory or optional mark', () => {
    assert.equal(BRANCH_C_WORKS.length, 36);
    assert.equal(BRANCH_C_WORKS.filter((work) => work.requirement === 'required').length, 13);
    assert.equal(BRANCH_C_WORKS.filter((work) => work.requirement === 'optional').length, 23);
    assert.equal(BRANCH_C_WORKS[0]?.title, 'گۆڕینی بوکی دەرەوە');
    assert.equal(BRANCH_C_WORKS[5]?.title, 'کاتژمێر 9:00 ی بەیانی لە دەوام بیت.');
    assert.equal(
      BRANCH_C_WORKS[30]?.title,
      'گۆڕینی بوکی دواوە دەستە ڕاست (١ دانە) بوکی پایەکان (٣ دانە) بوکی ئۆفیسەکە (١ دانە)، ٥ بووک کۆی گشتی'
    );
    assert.equal(
      BRANCH_C_WORKS[35]?.title,
      'چاک کردن و ڕکخستنەوەی پایەی ١ (ڕووی پێشەوە و دواوە) ناو ڕەفەکان و هەڵواسراوەکانی'
    );
    for (const work of BRANCH_C_WORKS) {
      assert.equal(work.title.includes('·'), false);
      assert.equal(work.title.startsWith('['), false);
    }
  });
});
