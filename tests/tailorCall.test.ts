import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import {
  isTailorCallOpen,
  listRecentTailorCalls,
  markTailorCallHandled,
  recordTailorCall,
  resetTailorCalls,
  tailorCallsForViewer,
} from '../src/lib/tailorCall';
import { normalizeTailorPhone, tailorPhoneDialUrl } from '../src/lib/tailorPhone';

describe('tailor call', () => {
  beforeEach(() => {
    resetTailorCalls();
  });

  it('calls a tailor when no sale exists', () => {
    const call = recordTailorCall({
      branchId: 'branch-a',
      calledById: 'emp-1',
      calledByName: 'Ava',
    });
    assert.equal(call.saleId, null);
    assert.equal(listRecentTailorCalls()[0]?.id, call.id);
  });

  it('calls a tailor when the sale is already finished', () => {
    const call = recordTailorCall({
      branchId: 'branch-a',
      saleId: 'sale-9',
      calledById: 'emp-1',
      calledByName: 'Ava',
    });
    assert.equal(call.saleId, 'sale-9');
    assert.equal(listRecentTailorCalls().some((item) => item.saleId === 'sale-9'), true);
  });

  it('sends the call only to a tailor account', () => {
    const call = recordTailorCall({
      branchId: 'branch-a',
      calledById: 'emp-1',
      calledByName: 'Ava',
    });
    assert.deepEqual(tailorCallsForViewer([call], false), []);
    assert.equal(tailorCallsForViewer([call], true)[0]?.id, call.id);
  });

  it('drops a call after the announcement window', () => {
    recordTailorCall({
      branchId: 'branch-a',
      calledById: 'emp-1',
      calledByName: 'Ava',
      createdAt: new Date(Date.now() - 240_000).toISOString(),
    });
    assert.equal(listRecentTailorCalls().length, 0);
  });

  it('stops a closed-phone ring after the tailor answers', () => {
    const call = recordTailorCall({
      branchId: 'branch-a',
      calledById: 'emp-1',
      calledByName: 'Ava',
    });
    assert.equal(isTailorCallOpen(call.id), true);
    markTailorCallHandled(call.id);
    assert.equal(isTailorCallOpen(call.id), false);
    assert.equal(listRecentTailorCalls().length, 0);
  });

  it('rings the saved tailor phone number', () => {
    assert.equal(normalizeTailorPhone('0750 123 4567'), '+9647501234567');
    assert.equal(tailorPhoneDialUrl('0750 123 4567'), 'tel:+9647501234567');
    assert.equal(normalizeTailorPhone(''), null);
  });
});
