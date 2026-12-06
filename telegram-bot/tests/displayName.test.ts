import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isGenericPlaceholderName, resolvePersonDisplayName } from '../src/displayName.js';
import { formatWorkerCaptionName } from '../src/groupNotify.js';

describe('display name resolution', () => {
  it('never returns generic user and prefers registered → first+last → @username', () => {
    assert.equal(isGenericPlaceholderName('user'), true);
    assert.equal(isGenericPlaceholderName('Employee'), true);
    assert.equal(
      resolvePersonDisplayName({
        registeredName: 'user',
        firstName: 'Mohammed',
        lastName: 'Ali',
        username: 'mo',
        fallbackId: 1,
      }),
      'Mohammed Ali'
    );
    assert.equal(
      resolvePersonDisplayName({
        registeredName: 'Sara',
        firstName: 'Ignored',
        username: 'x',
      }),
      'Sara'
    );
    assert.equal(
      resolvePersonDisplayName({
        registeredName: 'user',
        username: 'sara_tg',
        fallbackId: 9,
      }),
      '@sara_tg'
    );
    assert.equal(
      resolvePersonDisplayName({ registeredName: 'user', fallbackId: 42 }),
      'ID 42'
    );
    assert.doesNotMatch(
      resolvePersonDisplayName({ registeredName: null, fallbackId: 7 }),
      /^user$/i
    );
  });

  it('formats report-group worker captions without generic user', () => {
    assert.equal(
      formatWorkerCaptionName({ userId: 1, name: 'user', username: 'ali' }),
      '@ali'
    );
    assert.equal(
      formatWorkerCaptionName({ userId: 1, name: 'Ali', username: 'ali' }),
      '@ali (Ali)'
    );
    assert.equal(formatWorkerCaptionName(null), 'نەزانراو');
  });
});
