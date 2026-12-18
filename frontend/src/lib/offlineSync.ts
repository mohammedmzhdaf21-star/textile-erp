import axios, { type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import {
  buildLocalRecord,
  cachePath,
  isAuthHandshake,
  mergeIntoCachedPayload,
  mutationResponse,
  parseRequestBody,
  requestKey,
  requestPath,
  resourceRoot,
  targetIdFromPath,
  type OfflineWrite,
} from './offlineCache';
import {
  enqueueWrite,
  readAllCachedResponses,
  readCachedResponse,
  readQueuedWrites,
  removeQueuedWrite,
  saveCachedResponse,
} from './offlineDb';

export type OfflineStatus = {
  online: boolean;
  pending: number;
  syncing: boolean;
  lastError: string | null;
};

const listeners = new Set<(status: OfflineStatus) => void>();
let status: OfflineStatus = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  pending: 0,
  syncing: false,
  lastError: null,
};
let flushing = false;
let started = false;

const direct = axios.create({
  baseURL: '/api',
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

function authHeader() {
  const token = localStorage.getItem('accessToken');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function publish(patch: Partial<OfflineStatus> = {}) {
  let pending = status.pending;
  try {
    pending = (await readQueuedWrites()).length;
  } catch {
    pending = status.pending;
  }
  status = {
    ...status,
    ...patch,
    pending,
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
  };
  listeners.forEach((listener) => listener(status));
}

export function subscribeOfflineStatus(listener: (status: OfflineStatus) => void) {
  listeners.add(listener);
  listener(status);
  void publish();
  return () => {
    listeners.delete(listener);
  };
}

export function isNetworkFailure(error: unknown) {
  if (!axios.isAxiosError(error)) return false;
  return !error.response && (error.code === 'ERR_NETWORK' || !navigator.onLine || error.message === 'Network Error');
}

function configUrl(config: AxiosRequestConfig) {
  return requestPath(config.url ?? '/', config.baseURL);
}

export async function rememberSuccessfulRead(config: InternalAxiosRequestConfig, data: unknown) {
  const url = configUrl(config);
  if (isAuthHandshake(url)) return;
  await saveCachedResponse({
    key: requestKey((config.method ?? 'get').toUpperCase(), url, config.params as Record<string, unknown> | undefined),
    path: cachePath(url),
    data,
    savedAt: new Date().toISOString(),
  });
}

export async function readOfflineResponse(config: AxiosRequestConfig) {
  const url = configUrl(config);
  const key = requestKey('GET', url, config.params as Record<string, unknown> | undefined);
  const exact = await readCachedResponse(key);
  if (exact) return exact.data;
  const path = cachePath(url);
  const all = await readAllCachedResponses();
  const fallback = all
    .filter((entry) => entry.path === path)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0];
  return fallback?.data;
}

export async function saveOfflineWrite(config: AxiosRequestConfig) {
  const url = configUrl(config);
  if (isAuthHandshake(url)) return null;
  const method = (config.method ?? 'post').toLowerCase();
  const body = parseRequestBody(config.data);
  const pathId = targetIdFromPath(url);
  const uniqueId =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const localId = pathId && method !== 'post' ? pathId : `offline-${uniqueId}`;
  const record = buildLocalRecord(method === 'delete' ? { id: pathId } : body, localId);
  if (pathId && method !== 'post') record.id = pathId;

  const root = resourceRoot(url);
  if (root && root !== 'auth') {
    const caches = await readAllCachedResponses();
    for (const entry of caches) {
      const sameResource = entry.path === `/api/${root}` || entry.path.startsWith(`/api/${root}/`);
      if (!sameResource || entry.data instanceof Blob) continue;
      await saveCachedResponse({
        ...entry,
        data: mergeIntoCachedPayload(entry.data, method, record, method === 'post' ? null : pathId),
        savedAt: new Date().toISOString(),
      });
    }
  }

  const write: OfflineWrite = {
    id: `offline-${uniqueId}`,
    method,
    url,
    params: config.params,
    body,
    createdAt: new Date().toISOString(),
  };
  await enqueueWrite(write);
  await publish();
  return mutationResponse(record);
}

async function refreshAccessToken() {
  const refreshToken = localStorage.getItem('refreshToken');
  if (!refreshToken) return false;
  const response = await direct.post('/auth/refresh', { refreshToken });
  const accessToken = response.data?.accessToken;
  if (!accessToken || typeof accessToken !== 'string') return false;
  localStorage.setItem('accessToken', accessToken);
  return true;
}

async function sendQueued(entry: OfflineWrite) {
  const path = entry.url.replace(/^\/api/, '') || '/';
  await direct.request({
    method: entry.method,
    url: path,
    params: entry.params as Record<string, unknown> | undefined,
    data: entry.body,
    headers: authHeader(),
  });
}

export async function flushOfflineQueue() {
  if (!navigator.onLine || flushing) return;
  flushing = true;
  await publish({ syncing: true, lastError: null });
  try {
    const queued = (await readQueuedWrites()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const entry of queued) {
      try {
        await sendQueued(entry);
        await removeQueuedWrite(entry.id);
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          const refreshed = await refreshAccessToken().catch(() => false);
          if (refreshed) {
            await sendQueued(entry);
            await removeQueuedWrite(entry.id);
            continue;
          }
        }
        if (!axios.isAxiosError(error) || !error.response) {
          await publish({ syncing: false, lastError: null });
          return;
        }
        const data = error.response.data as { error?: string; message?: string } | undefined;
        await publish({
          syncing: false,
          lastError: data?.error || data?.message || error.message,
        });
        return;
      }
    }
    await publish({ syncing: false, lastError: null });
  } finally {
    flushing = false;
  }
}

const PREFETCH_PATHS = [
  '/auth/me',
  '/branches',
  '/inventory',
  '/inventory/branches',
  '/inventory/colors',
  '/inventory/stats/summary',
  '/sales',
  '/employees',
  '/employees/branches/list',
  '/tasks',
  '/tasks/open-count',
  '/branch-works',
  '/branch-works/open-count',
  '/tailor-measurements',
  '/tailor-measurements/sellers',
  '/tailor-measurements/next-code',
  '/attendance/records',
  '/plain-cloth',
  '/notifications',
  '/notifications/unread-count',
  '/greeting-queue/state',
  '/commissions/settings',
  '/trustees',
  '/sign-in-requests/pending',
];

export async function prefetchShopData() {
  if (!navigator.onLine || !localStorage.getItem('accessToken')) return;
  const { default: api } = await import('./api');
  await Promise.all(
    PREFETCH_PATHS.map((path) => api.get(path).catch(() => undefined))
  );
}

export function startOfflineSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('online', () => {
    void publish({ online: true });
    void flushOfflineQueue();
    void prefetchShopData();
  });
  window.addEventListener('offline', () => {
    void publish({ online: false, syncing: false });
  });
  window.setInterval(() => {
    if (navigator.onLine) void flushOfflineQueue();
  }, 15000);
  void publish();
  if (navigator.onLine) {
    void flushOfflineQueue();
    void prefetchShopData();
  }
}
