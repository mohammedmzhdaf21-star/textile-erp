import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatTaskDuration,
  formatTaskDurationLabel,
  parseTaskDuration,
} from '../src/taskDuration.js';
import { parseControlCallback } from '../src/keyboards.js';

describe('task duration input', () => {
  it('accepts minutes alone and H:MM / H:MM:SS', () => {
    assert.equal(parseTaskDuration('10'), 10 * 60);
    assert.equal(parseTaskDuration('2:30'), 2 * 3600 + 30 * 60);
    assert.equal(parseTaskDuration('2:30:00'), 2 * 3600 + 30 * 60);
    assert.equal(parseTaskDuration('۰'), null);
    assert.equal(parseTaskDuration('١٠'), 10 * 60);
    assert.equal(parseTaskDuration('2:30:99'), null);
    assert.equal(parseTaskDuration('abc'), null);
  });

  it('formats stored seconds for owner lists', () => {
    assert.equal(formatTaskDuration(10 * 60), '10 خولەک');
    assert.equal(formatTaskDuration(2 * 3600 + 30 * 60), '2:30:00');
    assert.equal(formatTaskDurationLabel(600), 'ماوە: 10 خولەک');
    assert.equal(formatTaskDuration(null), null);
  });

  it('parses duration edit callbacks', () => {
    assert.deepEqual(parseControlCallback('c:db:branch1'), {
      kind: 'duration_branch',
      branchId: 'branch1',
    });
    assert.deepEqual(parseControlCallback('c:dw:branch1:work9'), {
      kind: 'pick_duration_work',
      branchId: 'branch1',
      workId: 'work9',
    });
    assert.deepEqual(parseControlCallback('c:de:branch1:work9'), {
      kind: 'edit_duration',
      branchId: 'branch1',
      workId: 'work9',
    });
  });
});
