import { createHmac, timingSafeEqual } from 'node:crypto';

export type CameraPhotoKind = 'before' | 'after' | 'attendance';

export type CameraTokenPayload = {
  userId: number;
  branchId: string;
  workId: string;
  kind: CameraPhotoKind;
  exp: number;
};

type AuthOk = { ok: true; userId: number; username: string | null; name: string };
type AuthFail = { ok: false; error: string };

/** Validate Telegram Mini App initData (HMAC-SHA256). */
export function validateWebAppInitData(
  initData: string,
  botToken: string,
  maxAgeSec = 86400
): AuthOk | AuthFail {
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
  let name = '';
  try {
    const user = JSON.parse(params.get('user') || '{}') as {
      id?: number;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
    userId = Number(user.id || 0);
    username = user.username || null;
    name = [user.first_name, user.last_name]
      .map((part) => String(part || '').trim())
      .filter(Boolean)
      .join(' ')
      .trim();
  } catch {
    return { ok: false, error: 'user ونە' };
  }

  if (!userId) return { ok: false, error: 'user id ونە' };
  // Name may be empty — callers must resolve from the employee store by userId.
  return { ok: true, userId, username, name: name || '' };
}

/** Short-lived signed token embedded in the camera Mini App URL (works when initData is empty). */
export function signCameraToken(
  payload: Omit<CameraTokenPayload, 'exp'> & { exp?: number },
  botToken: string,
  ttlSec = 6 * 60 * 60
): string {
  const body: CameraTokenPayload = {
    userId: payload.userId,
    branchId: payload.branchId,
    workId: payload.workId,
    kind: payload.kind,
    exp: payload.exp ?? Math.floor(Date.now() / 1000) + ttlSec,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = createHmac('sha256', botToken).update(`cam:${encoded}`).digest('base64url');
  return `${encoded}.${sig}`;
}

export function validateCameraToken(
  token: string,
  botToken: string,
  expected?: {
    branchId?: string;
    workId?: string;
    kind?: CameraPhotoKind;
  }
): AuthOk | AuthFail {
  if (!token || !botToken) {
    return { ok: false, error: 'تۆکنی کامێرا ونە' };
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, error: 'تۆکنی کامێرا نادروستە' };
  }

  const [encoded, sig] = parts;
  const expectedSig = createHmac('sha256', botToken).update(`cam:${encoded}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, error: 'تۆکنی کامێرا نادروستە' };
  }

  let payload: CameraTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as CameraTokenPayload;
  } catch {
    return { ok: false, error: 'تۆکنی کامێرا نادروستە' };
  }

  if (!payload?.userId || !payload.branchId || !payload.workId) {
    return { ok: false, error: 'تۆکنی کامێرا ناتەواوە' };
  }
  if (payload.kind !== 'before' && payload.kind !== 'after' && payload.kind !== 'attendance') {
    return { ok: false, error: 'جۆری تۆکن نادروستە' };
  }
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    return { ok: false, error: 'تۆکنی کامێرا بەسەرچووە — دوگمەی نوێکردنەوە دابگرە' };
  }
  if (expected?.branchId && expected.branchId !== payload.branchId) {
    return { ok: false, error: 'تۆکنی کامێرا بۆ ئەم ئەرکە نییە' };
  }
  if (expected?.workId && expected.workId !== payload.workId) {
    return { ok: false, error: 'تۆکنی کامێرا بۆ ئەم ئەرکە نییە' };
  }
  if (expected?.kind && expected.kind !== payload.kind) {
    return { ok: false, error: 'تۆکنی کامێرا بۆ ئەم جۆرە وێنەیە نییە' };
  }

  // Camera URL tokens intentionally carry no display name — resolve from the
  // registered employee / Telegram profile keyed by userId at upload time.
  return {
    ok: true,
    userId: Number(payload.userId),
    username: null,
    name: '',
  };
}
