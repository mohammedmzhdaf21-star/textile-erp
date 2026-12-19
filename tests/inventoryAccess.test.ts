import test from 'node:test';
import assert from 'node:assert/strict';
import { canEditInventoryStock } from '../src/lib/inventoryAccess';

test('an admin or manager can edit inventory without the extra grant', () => {
  assert.equal(canEditInventoryStock('ADMIN', false), true);
  assert.equal(canEditInventoryStock('MANAGER', false), true);
  assert.equal(canEditInventoryStock('OWNER', false), true);
});

test('an employee edits inventory only when the account was given that ability', () => {
  assert.equal(canEditInventoryStock('EMPLOYEE', false), false);
  assert.equal(canEditInventoryStock('EMPLOYEE', true), true);
  assert.equal(canEditInventoryStock('TRUSTEE', true), true);
});
