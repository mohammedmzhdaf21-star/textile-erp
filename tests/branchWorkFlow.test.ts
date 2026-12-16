import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertUniqueTitle,
  assignListedWorks,
  blankWork,
  checkWorkDone,
  listedIds,
  setAfterPhoto,
  setBeforePhoto,
  takeWork,
  WorkFlowError,
  type WorkState,
} from '../src/lib/branchWorkFlow';

function listed(id: string, title: string): WorkState {
  return blankWork({ id, title, now: '2026-12-17T00:00:00.000Z' });
}

describe('branch work flow matches the textile bot', () => {
  it('creates a listed work and rejects a duplicate title', () => {
    const work = listed('w1', '  بڕینی   قوماش  ');
    assert.equal(work.title, 'بڕینی قوماش');
    assert.equal(work.status, 'listed');
    assert.equal(work.assignedAt, null);
    assert.throws(
      () => assertUniqueTitle([work.title], 'بڕینی قوماش'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'DUPLICATE'
    );
  });

  it('sends selected listed works to the point, then the rest', () => {
    const works = [listed('a', 'ئەرک ١'), listed('b', 'ئەرک ٢'), listed('c', 'ئەرک ٣')];
    const first = assignListedWorks(works, ['a', 'b'], '2026-12-17T01:00:00.000Z');
    assert.equal(first.assigned.length, 2);
    assert.equal(listedIds(first.works).length, 1);
    assert.equal(first.works.find((work) => work.id === 'a')?.status, 'open');
    assert.equal(first.works.find((work) => work.id === 'a')?.assignedAt, '2026-12-17T01:00:00.000Z');

    const rest = assignListedWorks(first.works, listedIds(first.works), '2026-12-17T01:05:00.000Z');
    assert.equal(rest.assigned.length, 1);
    assert.equal(listedIds(rest.works).length, 0);
    assert.equal(rest.works.filter((work) => work.status === 'open').length, 3);
  });

  it('refuses to send a work that is not listed', () => {
    const works = [listed('a', 'ئەرک')];
    const sent = assignListedWorks(works, ['a'], '2026-12-17T01:00:00.000Z');
    assert.throws(
      () => assignListedWorks(sent.works, ['a'], '2026-12-17T01:01:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_LISTED'
    );
    assert.throws(
      () => assignListedWorks(works, [], '2026-12-17T01:00:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NONE_SELECTED'
    );
  });

  it('take → before photo accepts → finished → after photo closes', () => {
    const created = listed('w', 'کارێکی تاقیکردنەوە');
    const open = assignListedWorks([created], ['w'], '2026-12-17T01:00:00.000Z').works[0]!;
    const taken = takeWork(open, '42', '2026-12-17T02:00:00.000Z');
    assert.equal(taken.status, 'taken');
    assert.equal(taken.takenById, '42');
    assert.equal(taken.beforePhoto, null);

    assert.throws(
      () => checkWorkDone(taken, '42', '2026-12-17T02:10:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NEED_BEFORE'
    );

    const before = setBeforePhoto(taken, '42', '2026-12-17T02:05:00.000Z');
    assert.equal(before.status, 'before');
    assert.equal(before.beforePhoto?.uploadedAt, '2026-12-17T02:05:00.000Z');

    const done = checkWorkDone(before, '42', '2026-12-17T03:00:00.000Z');
    assert.equal(done.status, 'done_checked');
    assert.equal(done.doneCheckedAt, '2026-12-17T03:00:00.000Z');

    assert.throws(
      () => setAfterPhoto(done, '99', '2026-12-17T03:10:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_TAKER_AFTER'
    );

    const after = setAfterPhoto(done, '42', '2026-12-17T03:10:00.000Z');
    assert.equal(after.status, 'completed');
    assert.equal(after.completedAt, '2026-12-17T03:10:00.000Z');

    assert.throws(
      () => setBeforePhoto(after, '42', '2026-12-17T04:00:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_BEFORE_TIME'
    );
  });

  it('lets the taker replace a before or after photo without moving the step backward', () => {
    const open = assignListedWorks([listed('w', 'دووبارە')], ['w'], '2026-12-17T01:00:00.000Z').works[0]!;
    const taken = takeWork(open, '7', '2026-12-17T02:00:00.000Z');
    const before = setBeforePhoto(taken, '7', '2026-12-17T02:01:00.000Z');
    const retry = setBeforePhoto(before, '7', '2026-12-17T02:02:00.000Z');
    assert.equal(retry.status, 'before');
    assert.equal(retry.beforePhoto?.uploadedAt, '2026-12-17T02:02:00.000Z');

    const done = checkWorkDone(retry, '7', '2026-12-17T03:00:00.000Z');
    const again = checkWorkDone(done, '7', '2026-12-17T03:30:00.000Z');
    assert.equal(again.doneCheckedAt, done.doneCheckedAt);

    const after = setAfterPhoto(done, '7', '2026-12-17T04:00:00.000Z');
    const afterRetry = setAfterPhoto(after, '7', '2026-12-17T04:05:00.000Z');
    assert.equal(afterRetry.status, 'completed');
    assert.equal(afterRetry.afterPhoto?.uploadedAt, '2026-12-17T04:05:00.000Z');
    assert.equal(afterRetry.completedAt, '2026-12-17T04:00:00.000Z');
  });

  it('only the person who took the work can send the before photo or mark it finished', () => {
    const open = assignListedWorks([listed('w', 'تاقیکردنەوە')], ['w'], '2026-12-17T01:00:00.000Z').works[0]!;
    const taken = takeWork(open, '7', '2026-12-17T02:00:00.000Z');
    assert.throws(
      () => takeWork(taken, '7', '2026-12-17T02:01:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'ALREADY_MINE'
    );
    assert.throws(
      () => setBeforePhoto(taken, '8', '2026-12-17T02:02:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_TAKER_BEFORE'
    );
    const before = setBeforePhoto(taken, '7', '2026-12-17T02:02:00.000Z');
    assert.throws(
      () => checkWorkDone(before, '8', '2026-12-17T03:00:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_TAKER_DONE'
    );
    assert.throws(
      () => setAfterPhoto(before, '7', '2026-12-17T03:00:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NEED_DONE'
    );
  });
});
