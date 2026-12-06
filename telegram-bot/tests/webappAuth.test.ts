import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  signCameraToken,
  validateCameraToken,
  validateWebAppInitData,
} from '../src/webappAuth.js';
import { buildBeforeCameraUrl, buildCameraUrl } from '../src/cameraServer.js';

function signInitData(botToken: string, fields: Record<string, string>): string {
  const params = new URLSearchParams(fields);
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

describe('camera webapp auth', () => {
  it('validates signed Telegram initData', () => {
    const token = '123456:ABC-DEF';
    const initData = signInitData(token, {
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id: 42, username: 'worker', first_name: 'W' }),
    });
    const result = validateWebAppInitData(initData, token);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.userId, 42);
      assert.equal(result.username, 'worker');
    }
  });

  it('rejects tampered initData', () => {
    const token = '123456:ABC-DEF';
    const initData = signInitData(token, {
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id: 42, first_name: 'W' }),
    });
    const bad = initData.replace('42', '99');
    const result = validateWebAppInitData(bad, token);
    assert.equal(result.ok, false);
  });

  it('validates signed camera URL token without initData', () => {
    const token = '123456:ABC-DEF';
    const cam = signCameraToken(
      { userId: 8122970338, branchId: 'b1', workId: 'w1', kind: 'before' },
      token
    );
    const result = validateCameraToken(cam, token, {
      branchId: 'b1',
      workId: 'w1',
      kind: 'before',
    });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.userId, 8122970338);
  });

  it('rejects camera token for the wrong work', () => {
    const token = '123456:ABC-DEF';
    const cam = signCameraToken(
      { userId: 1, branchId: 'b1', workId: 'w1', kind: 'after' },
      token
    );
    const result = validateCameraToken(cam, token, {
      branchId: 'b1',
      workId: 'w2',
      kind: 'after',
    });
    assert.equal(result.ok, false);
  });

  it('builds before-camera URL with branch and work ids', () => {
    const url = buildBeforeCameraUrl('https://erp.example.com/telegram-camera', 'b1', 'w1', {
      userId: 9,
      botToken: '123456:ABC-DEF',
    });
    const parsed = new URL(url);
    // Trailing slash keeps Mini App relative uploads under /telegram-camera/
    assert.equal(parsed.pathname, '/telegram-camera/');
    assert.equal(parsed.searchParams.get('branchId'), 'b1');
    assert.equal(parsed.searchParams.get('workId'), 'w1');
    assert.equal(parsed.searchParams.get('kind'), 'before');
    assert.ok(parsed.searchParams.get('cam'));
  });

  it('builds after-camera URL with kind=after', () => {
    const url = buildCameraUrl('https://erp.example.com/telegram-camera', 'b1', 'w1', 'after', {
      userId: 9,
      botToken: '123456:ABC-DEF',
    });
    const parsed = new URL(url);
    assert.equal(parsed.pathname, '/telegram-camera/');
    assert.equal(parsed.searchParams.get('kind'), 'after');
    assert.equal(parsed.searchParams.get('workId'), 'w1');
    assert.ok(parsed.searchParams.get('cam'));
  });
});

