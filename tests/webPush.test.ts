import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parsePushSubscription, tailorCallPushPayload } from '../src/lib/webPush';
import { parseTailorCallSound } from '../src/lib/tailorCallSound';
import { acceptedTailorIds, hasAcceptedTailorCall, withAcceptedTailorCall } from '../src/lib/tailorCallConsent';
import { parseOpenTailorCalls } from '../src/lib/tailorCallStore';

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
    assert.equal(payload.tag, 'tailor-call-call-1-1');
    assert.equal(payload.callId, 'call-1');
    assert.equal(payload.url, '/incoming-call.html');
    assert.equal(payload.image, '/incoming-call-screen.png');
    assert.match(payload.body, /Ava/);
    assert.match(payload.title, /Incoming call/);
    assert.equal(payload.sound, 'chime');
  });

  it('keeps a closed-phone call off until that tailor accepts', () => {
    assert.deepEqual(acceptedTailorIds({}), []);
    assert.equal(hasAcceptedTailorCall({}, 'tailor-1'), false);
    const accepted = withAcceptedTailorCall({}, 'tailor-1', '2026-12-19T00:00:00.000Z');
    assert.equal(hasAcceptedTailorCall(accepted, 'tailor-1'), true);
    assert.equal(hasAcceptedTailorCall(accepted, 'tailor-2'), false);
  });

  it('shows the incoming call on a closed phone even if a hidden shop window is still open', () => {
    const sw = readFileSync(new URL('../frontend/public/sw.js', import.meta.url), 'utf8');
    const callPage = readFileSync(new URL('../frontend/public/incoming-call.html', import.meta.url), 'utf8');
    assert.match(sw, /textile-erp-shell-v19/);
    assert.match(sw, /startsWith\(self.location.origin\)/);
    assert.match(sw, /openIncomingCallScreen/);
    assert.match(sw, /showIncomingCallNotification/);
    assert.match(sw, /if \(!shopInFront \|\| isApplePhone\(\)\)/);
    assert.match(sw, /iPhone\|iPad\|iPod/);
    assert.match(callPage, /closeCallNotes/);
    assert.doesNotMatch(callPage, /visibilityState !== 'visible'/);
    assert.match(sw, /notification.tag !== payload.tag/);
    const ring = readFileSync(new URL('../src/lib/tailorCallRing.ts', import.meta.url), 'utf8');
    assert.match(ring, /RING_EVERY_MS = 5000/);
    assert.doesNotMatch(ring, /unref/);
  });

  it('restores unanswered tailor calls so ringing can continue after a restart', () => {
    assert.deepEqual(
      parseOpenTailorCalls({
        calls: [
          {
            id: 'call-9',
            branchId: 'branch-a',
            saleId: null,
            calledById: 'emp-1',
            calledByName: 'Ava',
            createdAt: '2026-12-19T14:54:39.968Z',
          },
        ],
      }),
      [
        {
          id: 'call-9',
          branchId: 'branch-a',
          saleId: null,
          calledById: 'emp-1',
          calledByName: 'Ava',
          createdAt: '2026-12-19T14:54:39.968Z',
        },
      ]
    );
    assert.deepEqual(parseOpenTailorCalls({}), []);
  });

  it('keeps the admin sound choice on the tailor call notification', () => {
    assert.equal(parseTailorCallSound('bell'), 'bell');
    assert.equal(parseTailorCallSound('unknown'), null);
    assert.equal(tailorCallPushPayload({ id: 'call-2', calledByName: 'Ava' }, 'alert').sound, 'alert');
  });
});
