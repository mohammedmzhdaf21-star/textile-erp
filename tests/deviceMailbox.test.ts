import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pushSignal, readInbox, registerDevice, resetDeviceMailbox } from '../src/lib/deviceMailbox';

describe('shop phones', () => {
  it('introduces two phones and passes the connection details', () => {
    resetDeviceMailbox();
    const now = 1_000_000;
    assert.deepEqual(registerDevice('phone-a', 'admin', now), []);
    assert.deepEqual(registerDevice('phone-b', 'employee', now + 1000), ['phone-a']);
    const id = pushSignal({ from: 'phone-a', to: 'phone-b', kind: 'offer', data: { type: 'offer', sdp: 'v=0' } });
    assert.equal(id > 0, true);
    assert.equal(pushSignal({ from: 'phone-a', to: 'phone-b', kind: 'nope', data: {} }), 0);
    const inbox = readInbox('phone-b', 0);
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].kind, 'offer');
    assert.equal(readInbox('phone-b', inbox[0].id).length, 0);
    assert.deepEqual(registerDevice('phone-a', 'admin', now + 20000), []);
  });
});
