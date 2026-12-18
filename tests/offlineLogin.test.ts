import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loginEmailKey, passwordVerifier } from '../frontend/src/lib/offlineLogin';

describe('offline sign-in', () => {
  it('matches the same email and password and rejects a different password', async () => {
    const saved = await passwordVerifier(' Admin@Textile.com ', 'admin123');
    const again = await passwordVerifier('admin@textile.com', 'admin123');
    const other = await passwordVerifier('admin@textile.com', 'wrong');
    assert.equal(loginEmailKey(' Admin@Textile.com '), 'admin@textile.com');
    assert.equal(saved, again);
    assert.notEqual(saved, other);
  });
});
