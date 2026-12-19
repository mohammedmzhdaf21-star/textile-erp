import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePushSubscription, tailorCallPushPayload } from '../src/lib/webPush';

describe('web push subscriptions', () => {
  it('accepts a browser push subscription and rejects an incomplete one', () => {
    assert.deepEqual(
      parsePushSubscription({
        endpoint: 'https://fcm.googleapis.com/fcm/send/example',
        keys: { p256dh: 'public', auth: 'secret' },
      }),
      {
        endpoint: 'https://fcm.googleapis.com/fcm/send/example',
        p256dh: 'public',
        auth: 'secret',
      }
    );
    assert.equal(parsePushSubscription({ endpoint: 'http://example.test', keys: { p256dh: 'a', auth: 'b' } }), null);
    assert.equal(parsePushSubscription({ endpoint: 'https://example.test' }), null);
  });

  it('builds a tailor call notification that can ring a closed phone', () => {
    const payload = tailorCallPushPayload({ id: 'call-1', calledByName: 'Ava' });
    assert.equal(payload.tag, 'tailor-call-call-1');
    assert.equal(payload.callId, 'call-1');
    assert.match(payload.body, /Ava/);
    assert.match(payload.title, /بەرگدروو/);
  });
});
