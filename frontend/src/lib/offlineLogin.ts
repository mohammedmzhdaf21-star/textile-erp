import { readStoredLogin, saveStoredLogin, type StoredLogin } from './offlineDb';

export class OfflineLoginError extends Error {
  code = 'OFFLINE_LOGIN_UNAVAILABLE';

  constructor() {
    super('Offline sign-in is not available for this email and password');
  }
}

export function loginEmailKey(email: string) {
  return email.trim().toLowerCase();
}

export async function passwordVerifier(email: string, password: string) {
  const material = new TextEncoder().encode(`${loginEmailKey(email)}\0${password}`);
  const digest = await crypto.subtle.digest('SHA-256', material);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function rememberOfflineLogin(email: string, password: string, session: Omit<StoredLogin, 'email' | 'verifier' | 'savedAt'>) {
  const key = loginEmailKey(email);
  await saveStoredLogin({
    email: key,
    verifier: await passwordVerifier(email, password),
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    user: session.user,
    savedAt: new Date().toISOString(),
  });
}

export async function restoreOfflineLogin(email: string, password: string) {
  const saved = await readStoredLogin(loginEmailKey(email));
  if (!saved) throw new OfflineLoginError();
  const verifier = await passwordVerifier(email, password);
  if (verifier !== saved.verifier) throw new OfflineLoginError();
  return saved;
}
