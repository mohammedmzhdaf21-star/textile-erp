import { createHmac, timingSafeEqual } from 'node:crypto';

/** Validate Telegram Mini App initData (HMAC-SHA256). */
export function validateWebAppInitData(
  initData: string,
  botToken: string,
  maxAgeSec = 86400
): { ok: true; userId: number; username: string | null; name: string } | { ok: false; error: string } {
  if (!initData || !botToken) {
    return { ok: false, error: 'initData یان تۆکن ونە' };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return { ok: false, error: 'hash ونە' };
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computed = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const a = Buffer.from(computed, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, error: 'initData نادروستە' };
  }

  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Math.abs(Date.now() / 1000 - authDate) > maxAgeSec) {
    return { ok: false, error: 'initData بەسەرچووە' };
  }

  let userId = 0;
  let username: string | null = null;
  let name = 'user';
  try {
    const user = JSON.parse(params.get('user') || '{}') as {
      id?: number;
      username?: string;
      first_name?: string;
    };
    userId = Number(user.id || 0);
    username = user.username || null;
    name = user.first_name || 'user';
  } catch {
    return { ok: false, error: 'user ونە' };
  }

  if (!userId) return { ok: false, error: 'user id ونە' };
  return { ok: true, userId, username, name };
}
