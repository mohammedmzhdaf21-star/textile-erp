import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectPeerFrame, encodePeerFrames, sanitizeRemoteWrite } from '../frontend/src/lib/peerActions';

describe('actions passed between phones', () => {
  it('keeps a sale and drops a sign-in request', () => {
    const sale = sanitizeRemoteWrite({
      id: 'offline-1',
      method: 'post',
      url: '/api/sales',
      body: { customerName: 'Awa' },
      createdAt: '2026-12-18T00:00:00.000Z',
      accessToken: 'token-a',
    });
    assert.equal(sale?.url, '/api/sales');
    assert.equal(sale?.accessToken, 'token-a');
    assert.equal(
      sanitizeRemoteWrite({
        id: 'offline-2',
        method: 'post',
        url: '/api/auth/login',
        body: {},
        createdAt: '2026-12-18T00:00:00.000Z',
      }),
      null
    );
  });

  it('rejoins a large action that was split across messages', () => {
    const frames = encodePeerFrames({ type: 'actions', writes: [{ id: 'offline-1', note: 'x'.repeat(50) }] }, 40);
    assert.equal(frames.length > 1, true);
    const pending = new Map<string, string[]>();
    let done: unknown = null;
    for (const frame of frames) {
      done = collectPeerFrame(pending, JSON.parse(frame) as unknown);
    }
    assert.equal((done as { type: string }).type, 'actions');
  });
});
