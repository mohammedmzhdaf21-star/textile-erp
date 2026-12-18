import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bumpShopRevision, currentShopRevision } from '../src/lib/shopLive';

describe('shop live revision', () => {
  it('moves forward when an action is saved', () => {
    const before = currentShopRevision();
    const next = bumpShopRevision();
    assert.equal(next, before + 1);
    assert.equal(currentShopRevision(), next);
  });
});
