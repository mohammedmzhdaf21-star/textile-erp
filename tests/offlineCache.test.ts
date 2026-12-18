import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildLocalRecord,
  isAuthHandshake,
  mergeIntoCachedPayload,
  mutationResponse,
  requestKey,
  resourceRoot,
  sendUrl,
  targetIdFromPath,
} from '../frontend/src/lib/offlineCache';

describe('offline cache', () => {
  it('keeps a stable key for the same request', () => {
    const first = requestKey('get', '/api/sales', { branch: 'A', q: '1' });
    const second = requestKey('GET', '/api/sales', { q: '1', branch: 'A' });
    assert.equal(first, second);
    assert.equal(resourceRoot('/api/tailor-measurements/next-code'), 'tailor-measurements');
    assert.equal(targetIdFromPath('/api/tasks/task-1/complete'), 'task-1');
    assert.equal(isAuthHandshake('/api/auth/login'), true);
    assert.equal(isAuthHandshake('/api/auth/logout'), true);
    assert.equal(isAuthHandshake('/api/auth/me'), false);
    assert.equal(sendUrl('/api/tailor-calls'), '/api/tailor-calls');
    assert.equal(sendUrl('/tailor-measurements', { q: 'Amina' }), '/api/tailor-measurements?q=Amina');
  });

  it('saves a new sale into the cached list and returns it to the screen', () => {
    const record = buildLocalRecord({ customerName: 'Awa', items: [{ id: 'item-1' }] }, 'offline-1');
    const cached = { sales: [{ id: 'sale-old', customerName: 'Old' }] };
    const next = mergeIntoCachedPayload(cached, 'post', record, null) as {
      sales: Array<{ id: string; customerName: string }>;
    };
    assert.equal(next.sales[0].id, 'offline-1');
    assert.equal(next.sales[1].id, 'sale-old');
    const response = mutationResponse(record);
    assert.equal(response.sale.customerName, 'Awa');
    assert.equal(response.savedOffline, true);
  });

  it('updates and removes a cached task by id', () => {
    const cached = { tasks: [{ id: 'task-1', title: 'Cut', status: 'open' }] };
    const updated = mergeIntoCachedPayload(
      cached,
      'patch',
      buildLocalRecord({ title: 'Cut', status: 'done' }, 'task-1'),
      'task-1'
    ) as { tasks: Array<{ id: string; status: string }> };
    assert.equal(updated.tasks[0].status, 'done');
    const removed = mergeIntoCachedPayload(updated, 'delete', { id: 'task-1' }, 'task-1') as {
      tasks: unknown[];
    };
    assert.equal(removed.tasks.length, 0);
  });
});
