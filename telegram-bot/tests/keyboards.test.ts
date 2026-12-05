import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  POINT_CB,
  parsePointCallback,
  pointBranchesInlineKeyboard,
  pointWorksInlineKeyboard,
  truncateButtonText,
} from '../src/keyboards.js';
import type { Branch } from '../src/erakekan.js';

describe('point bot inline keyboards', () => {
  it('truncates long button labels under Telegram limit', () => {
    const long = 'گ'.repeat(80);
    const truncated = truncateButtonText(long);
    assert.ok(truncated.length <= 64);
    assert.equal(truncated.endsWith('…'), true);
  });

  it('parses point callback payloads', () => {
    assert.deepEqual(parsePointCallback(POINT_CB.home), { kind: 'home' });
    assert.deepEqual(parsePointCallback(POINT_CB.branches), { kind: 'branches' });
    assert.deepEqual(parsePointCallback(POINT_CB.branch('abc123')), {
      kind: 'branch',
      branchId: 'abc123',
    });
    assert.deepEqual(parsePointCallback(POINT_CB.work('abc123', 'def456')), {
      kind: 'work',
      branchId: 'abc123',
      workId: 'def456',
    });
    assert.equal(parsePointCallback('nope'), null);
  });

  it('builds branch and work inline buttons instead of a text list', () => {
    const branch: Branch = {
      id: 'b1',
      name: 'C',
      createdAt: new Date().toISOString(),
      works: [
        { id: 'w1', title: 'Work A', note: '', createdAt: new Date().toISOString() },
        { id: 'w2', title: 'Work B', note: '', createdAt: new Date().toISOString() },
      ],
    };

    const branchesKb = pointBranchesInlineKeyboard([branch]);
    assert.equal(branchesKb.inline_keyboard[0]![0]!.callback_data, POINT_CB.branch('b1'));
    assert.match(branchesKb.inline_keyboard[0]![0]!.text, /C/);

    const worksKb = pointWorksInlineKeyboard(branch);
    assert.equal(worksKb.inline_keyboard.length, 3); // 2 works + nav row
    assert.equal(worksKb.inline_keyboard[0]![0]!.callback_data, POINT_CB.work('b1', 'w1'));
    assert.equal(worksKb.inline_keyboard[1]![0]!.text, 'Work B');
  });
});
