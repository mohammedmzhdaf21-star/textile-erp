import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { beginIdempotent, resetIdempotency } from '../src/lib/idempotency';

describe('shop action delivery', () => {
  it('returns the first result when two phones send the same action', async () => {
    resetIdempotency();
    const first = beginIdempotent('offline-1');
    const second = beginIdempotent('offline-1');
    assert.equal(first.state, 'fresh');
    assert.equal(second.state, 'wait');
    if (first.state !== 'fresh' || second.state !== 'wait') return;
    const waiting = second.promise.then((result) => result.body);
    first.finish({ status: 200, body: { id: 'sale-1' } });
    assert.deepEqual(await waiting, { id: 'sale-1' });
    const third = beginIdempotent('offline-1');
    assert.equal(third.state, 'done');
    if (third.state === 'done') assert.equal(third.saved.status, 200);
  });
});
