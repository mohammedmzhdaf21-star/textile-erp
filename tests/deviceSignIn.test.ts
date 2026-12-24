import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashDeviceKey,
  readDeviceId,
  roleRequiresDeviceSignInApproval,
} from '../src/lib/deviceSignIn';

test('only the system admin can stay signed in without device approval', () => {
  assert.equal(roleRequiresDeviceSignInApproval('ADMIN'), false);
  assert.equal(roleRequiresDeviceSignInApproval('MANAGER'), true);
  assert.equal(roleRequiresDeviceSignInApproval('EMPLOYEE'), true);
  assert.equal(roleRequiresDeviceSignInApproval('TRUSTEE'), true);
  assert.equal(roleRequiresDeviceSignInApproval('OWNER'), true);
  assert.equal(roleRequiresDeviceSignInApproval('TAILOR'), true);
});

test('device ids hash to a stable key and blank ids are ignored', () => {
  assert.equal(hashDeviceKey('phone-1'), hashDeviceKey(' phone-1 '));
  assert.notEqual(hashDeviceKey('phone-1'), hashDeviceKey('phone-2'));
  assert.equal(readDeviceId('  abc  '), 'abc');
  assert.equal(readDeviceId(''), undefined);
  assert.equal(readDeviceId(12), undefined);
});
