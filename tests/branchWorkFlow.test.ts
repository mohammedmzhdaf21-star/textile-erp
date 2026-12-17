import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertUniqueTitle,
  assignListedWorks,
  blankWork,
  catalogTemplates,
  planCatalogSend,
  checkWorkDone,
  listedIds,
  revokeWork,
  sendBackForAfterPhotos,
  acceptAfterPhotos,
  acceptBeforePhotos,
  addAfterPhoto,
  addBeforePhoto,
  ROLL_CUT_PHOTO_MIN,
  WORK_PHOTO_MAX,
  WORK_PHOTO_MIN,
  assertNoUnfinishedTask,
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
    assert.equal(listedIds(first.works).length, 3);
    assert.equal(first.works.find((work) => work.id === 'a')?.status, 'listed');
    assert.equal(first.assigned[0]?.status, 'open');
    assert.equal(first.assigned[0]?.assignedAt, '2026-12-17T01:00:00.000Z');
    assert.notEqual(first.assigned[0]?.id, 'a');

    const again = assignListedWorks(first.works, ['a'], '2026-12-17T01:02:00.000Z');
    assert.equal(again.assigned.length, 1);
    assert.equal(listedIds(again.works).length, 3);
    assert.equal(again.works.filter((work) => work.status === 'open').length, 3);

    const rest = assignListedWorks(first.works, listedIds(first.works), '2026-12-17T01:05:00.000Z');
    assert.equal(rest.assigned.length, 3);
    assert.equal(listedIds(rest.works).length, 3);
    assert.equal(rest.works.filter((work) => work.status === 'open').length, 5);
  });

  it('keeps every task title available to send, including ones already out on the floor', () => {
    const works = [
      listed('a', 'ئەرک ١'),
      { ...listed('b', 'ئەرک ٢'), status: 'taken' as const, createdAt: '2026-12-17T00:00:01.000Z' },
      { ...listed('c', 'ئەرک ٣'), status: 'completed' as const, createdAt: '2026-12-17T00:00:02.000Z' },
      { ...listed('d', 'ئەرک ٤'), status: 'open' as const, createdAt: '2026-12-17T00:00:03.000Z' },
    ];
    const catalog = catalogTemplates(works);
    assert.deepEqual(catalog.map((work) => work.title), ['ئەرک ١', 'ئەرک ٢', 'ئەرک ٣', 'ئەرک ٤']);
    assert.equal(catalog[0]?.id, 'a');
    assert.equal(catalog[1]?.id, 'b');

    const plans = planCatalogSend(works, catalog.map((work) => work.id), () => 'new');
    assert.equal(plans.length, 4);
    assert.equal(plans[0]?.listedId, null);
    assert.equal(plans[0]?.sourceId, 'a');
    assert.ok(plans[1]?.listedId);
    assert.equal(plans[1]?.sourceId, 'b');
    assert.equal(works.find((work) => work.id === 'b')?.status, 'taken');
  });

  it('refuses to send a work that is not listed', () => {
    const works = [listed('a', 'ئەرک')];
    const sent = assignListedWorks(works, ['a'], '2026-12-17T01:00:00.000Z');
    assert.throws(
      () => assignListedWorks(sent.works, [sent.assigned[0]!.id], '2026-12-17T01:01:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_LISTED'
    );
    assert.throws(
      () => assignListedWorks(works, [], '2026-12-17T01:00:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NONE_SELECTED'
    );
  });

  function addPhotos(work: ReturnType<typeof takeWork>, kind: 'before' | 'after', count: number, userId: string) {
    let next = work;
    for (let index = 0; index < count; index += 1) {
      next = kind === 'before' ? addBeforePhoto(next, userId) : addAfterPhoto(next, userId);
    }
    return next;
  }

  it('needs 3 photos and allows up to 10 before a step is accepted', () => {
    const created = listed('w', 'کارێکی تاقیکردنەوە');
    const open = assignListedWorks([created], ['w'], '2026-12-17T01:00:00.000Z').assigned[0]!;
    const taken = takeWork(open, '42', '2026-12-17T02:00:00.000Z');
    assert.equal(taken.beforeCount, 0);

    const two = addPhotos(taken, 'before', WORK_PHOTO_MIN - 1, '42');
    assert.equal(two.status, 'taken');
    assert.throws(
      () => acceptBeforePhotos(two, '42', '2026-12-17T02:05:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NEED_MORE_BEFORE'
    );

    const three = addBeforePhoto(two, '42');
    const before = acceptBeforePhotos(three, '42', '2026-12-17T02:05:00.000Z');
    assert.equal(before.status, 'before');
    assert.equal(before.beforeCount, WORK_PHOTO_MIN);
    const again = acceptBeforePhotos(before, '42', '2026-12-17T02:06:00.000Z');
    assert.equal(again.beforePhoto?.uploadedAt, before.beforePhoto?.uploadedAt);

    const done = checkWorkDone(before, '42', '2026-12-17T03:00:00.000Z');
    const shortAfter = addPhotos(done, 'after', 2, '42');
    assert.throws(
      () => acceptAfterPhotos(shortAfter, '42', '2026-12-17T03:10:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NEED_MORE_AFTER'
    );
    const enoughAfter = addAfterPhoto(shortAfter, '42');
    const closed = acceptAfterPhotos(enoughAfter, '42', '2026-12-17T03:10:00.000Z');
    assert.equal(closed.status, 'completed');
    assert.equal(closed.completedAt, '2026-12-17T03:10:00.000Z');
    const closedAgain = acceptAfterPhotos(closed, '42', '2026-12-17T03:20:00.000Z');
    assert.equal(closedAgain.completedAt, '2026-12-17T03:10:00.000Z');

    const rollTaken = takeWork(open, '42', '2026-12-17T02:00:00.000Z');
    assert.throws(
      () => acceptBeforePhotos(rollTaken, '42', '2026-12-17T02:01:00.000Z', ROLL_CUT_PHOTO_MIN),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NEED_ONE_BEFORE'
    );
    const rollBefore = acceptBeforePhotos(
      addBeforePhoto(rollTaken, '42'),
      '42',
      '2026-12-17T02:02:00.000Z',
      ROLL_CUT_PHOTO_MIN
    );
    assert.equal(rollBefore.status, 'before');
    assert.equal(rollBefore.beforeCount, 1);
    const rollDone = checkWorkDone(rollBefore, '42', '2026-12-17T02:03:00.000Z');
    assert.throws(
      () => acceptAfterPhotos(rollDone, '42', '2026-12-17T02:04:00.000Z', ROLL_CUT_PHOTO_MIN),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NEED_ONE_AFTER'
    );
    const rollClosed = acceptAfterPhotos(
      addAfterPhoto(rollDone, '42'),
      '42',
      '2026-12-17T02:05:00.000Z',
      ROLL_CUT_PHOTO_MIN
    );
    assert.equal(rollClosed.status, 'completed');

    let full = taken;
    for (let index = 0; index < WORK_PHOTO_MAX; index += 1) full = addBeforePhoto(full, '42');
    assert.throws(
      () => addBeforePhoto(full, '42'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'TOO_MANY_BEFORE'
    );
  });

  it('only the person who took the work can send the before photo or mark it finished', () => {
    const open = assignListedWorks([listed('w', 'تاقیکردنەوە')], ['w'], '2026-12-17T01:00:00.000Z').assigned[0]!;
    const taken = takeWork(open, '7', '2026-12-17T02:00:00.000Z');
    assert.throws(
      () => takeWork(taken, '7', '2026-12-17T02:01:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'ALREADY_MINE'
    );
    assert.throws(
      () => assertNoUnfinishedTask([taken], '7'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'BUSY_WITH_TASK'
    );
    assert.doesNotThrow(() => assertNoUnfinishedTask([{ ...taken, status: 'completed' }], '7'));
    assert.doesNotThrow(() => assertNoUnfinishedTask([taken], '8'));
    assert.throws(
      () => addBeforePhoto(taken, '8'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_TAKER_BEFORE'
    );
    const before = acceptBeforePhotos(addPhotos(taken, 'before', 3, '7'), '7', '2026-12-17T02:02:00.000Z');
    assert.throws(
      () => checkWorkDone(before, '8', '2026-12-17T03:00:00.000Z'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_TAKER_DONE'
    );
    assert.throws(
      () => addAfterPhoto(before, '7'),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NEED_DONE'
    );
  });

  it('sends a finished task back for after photos only, or counts a revoke as zero', () => {
    const open = assignListedWorks([listed('w', 'پێداچوونەوە')], ['w'], '2026-12-17T01:00:00.000Z').assigned[0]!;
    const taken = takeWork(open, '7', '2026-12-17T02:00:00.000Z');
    const before = acceptBeforePhotos(addPhotos(taken, 'before', 3, '7'), '7', '2026-12-17T02:05:00.000Z');
    const done = checkWorkDone(before, '7', '2026-12-17T03:00:00.000Z');
    const closed = acceptAfterPhotos(addPhotos(done, 'after', 3, '7'), '7', '2026-12-17T04:00:00.000Z');

    const changed = sendBackForAfterPhotos(closed);
    assert.equal(changed.status, 'done_checked');
    assert.equal(changed.afterCount, 0);
    assert.equal(changed.beforeCount, 3);
    assert.equal(changed.takenById, '7');
    assert.equal(changed.sentBackForChange, true);
    assert.equal(changed.completedAt, null);
    const redone = acceptAfterPhotos(addPhotos(changed, 'after', 3, '7'), '7', '2026-12-17T05:00:00.000Z');
    assert.equal(redone.status, 'completed');
    assert.equal(redone.sentBackForChange, false);

    const revoked = revokeWork(closed);
    assert.equal(revoked.status, 'open');
    assert.equal(revoked.takenById, null);
    assert.equal(revoked.beforeCount, 0);
    assert.equal(revoked.afterCount, 0);
    assert.equal(revoked.zeroCount, 1);
    assert.throws(
      () => sendBackForAfterPhotos(revoked),
      (error: unknown) => error instanceof WorkFlowError && error.code === 'NOT_COMPLETED'
    );
  });
});
