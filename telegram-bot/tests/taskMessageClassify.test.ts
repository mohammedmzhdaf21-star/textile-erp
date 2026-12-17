import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyPointPrivateMessage } from '../src/taskMessageClassify.js';

describe('task message classifier for scrub', () => {
  it('keeps attendance reminder / selfie / branch prompts', () => {
    assert.equal(
      classifyPointPrivateMessage({
        text: '⏰ بیرخستنەوەی ئامادەبوون\nئەرک: کاتژمێر 9:00',
        fromBot: true,
      }).verdict,
      'keep'
    );
    assert.equal(
      classifyPointPrivateMessage({
        text: '✅ سێڵفی ئامادەبوون وەرگیرا.\nلە کاتدا تۆمارکرا (on time).',
        fromBot: true,
      }).verdict,
      'keep'
    );
    assert.equal(
      classifyPointPrivateMessage({
        text: 'ئەمڕۆ کام لق کار دەکەیت؟\nلقێک هەڵبژێرە:',
        fromBot: true,
      }).verdict,
      'keep'
    );
    assert.equal(
      classifyPointPrivateMessage({
        text: 'مێنووی سەرەکی نوێکرایەوە — تەنها ئامادەبوون.',
        fromBot: true,
      }).verdict,
      'keep'
    );
  });

  it('deletes clear task take / picker / photo prompts', () => {
    assert.equal(
      classifyPointPrivateMessage({
        text: 'ئەرکت وەرگرت: گسکدان\nلق: C\n\n١) وێنەی پێش بنێرە',
        fromBot: true,
      }).verdict,
      'delete_task'
    );
    assert.equal(
      classifyPointPrivateMessage({
        text: 'ئەرکە کراوەکانی لقی "C" (3) — دانەیەک هەڵبژێرە:',
        fromBot: true,
      }).verdict,
      'delete_task'
    );
    assert.equal(
      classifyPointPrivateMessage({
        text: 'وێنەی پێش: تەنها وێنەی ئێستا لە کامێرا (3–5 دانە).\nگەلەری، فایل، و وێنەی کۆن قبوڵ نین.',
        fromBot: true,
      }).verdict,
      'delete_task'
    );
    assert.equal(
      classifyPointPrivateMessage({
        text: 'خاڵەکانم\n\nدوایین جووڵەکان:',
        fromBot: true,
      }).verdict,
      'delete_task'
    );
  });

  it('keeps user photos and defaults to keep when unsure', () => {
    assert.equal(
      classifyPointPrivateMessage({
        hasPhoto: true,
        fromBot: false,
      }).verdict,
      'keep'
    );
    assert.equal(
      classifyPointPrivateMessage({
        text: 'سڵاو',
        fromBot: true,
      }).verdict,
      'keep'
    );
  });
});
