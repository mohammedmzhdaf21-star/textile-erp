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
  sendUrl,
  targetIdFromPath,
  type OfflineWrite,
} from './offlineCache';
import { announceDelivered, announceLocalActions, onPeerData, setPeerSource, startDeviceLink } from './deviceLink';
import { sanitizeRemoteWrite } from './peerActions';
import { publishLocalShopAction } from './shopEvents';
import {
  enqueueWrite,
  readAllCachedResponses,
  readCachedResponse,
  readQueuedWrites,
  removeQueuedWrite,
  saveCachedResponse,
  saveMeta,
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
const delivered = new Set<string>();

async function publish(patch: Partial<OfflineStatus> = {}) {
  let pending = status.pending;
  try {
    pending = (await readQueuedWrites()).filter((entry) => !entry.error).length;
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

function rememberDelivered(id: string) {
  delivered.add(id);
  if (delivered.size > 500) {
    const oldest = delivered.values().next().value;
    if (oldest) delivered.delete(oldest);
  }
  try {
    sessionStorage.setItem('textile-erp-delivered', JSON.stringify([...delivered]));
  } catch {
    // The in-memory set still blocks a duplicate on this screen.
  }
}

function loadDelivered() {
  try {
    const raw = sessionStorage.getItem('textile-erp-delivered');
    const ids = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(ids)) return;
    ids.forEach((id) => {
      if (typeof id === 'string') delivered.add(id);
    });
  } catch {
    // A missing list just means nothing has been delivered in this tab.
  }
}

async function applyWriteToCaches(write: OfflineWrite) {
  const root = resourceRoot(write.url);
  if (!root || root === 'auth' || root === 'devices') return;
  const pathId = targetIdFromPath(write.url);
  const record = buildLocalRecord(write.method === 'delete' ? { id: pathId } : write.body, write.id);
  if (pathId && write.method !== 'post') record.id = pathId;
  const caches = await readAllCachedResponses();
  for (const entry of caches) {
    const sameResource = entry.path === `/api/${root}` || entry.path.startsWith(`/api/${root}/`);
    if (!sameResource || entry.data instanceof Blob) continue;
    await saveCachedResponse({
      ...entry,
      data: mergeIntoCachedPayload(entry.data, write.method, record, write.method === 'post' ? null : pathId),
      savedAt: new Date().toISOString(),
    });
  }
}

export async function acceptPeerMessage(message: unknown) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return;
  const row = message as { type?: string; writes?: unknown; ids?: unknown };
  if (row.type === 'done' && Array.isArray(row.ids)) {
    for (const id of row.ids) {
      if (typeof id !== 'string') continue;
      rememberDelivered(id);
      await removeQueuedWrite(id);
    }
    await publish();
    publishLocalShopAction();
    return;
  }
  if (row.type !== 'actions' || !Array.isArray(row.writes)) return;
  const existing = new Set((await readQueuedWrites()).map((entry) => entry.id));
  let changed = false;
  for (const raw of row.writes) {
    const write = sanitizeRemoteWrite(raw);
    if (!write || delivered.has(write.id) || existing.has(write.id)) continue;
    await enqueueWrite(write);
    await applyWriteToCaches(write);
    existing.add(write.id);
    changed = true;
  }
  if (!changed) return;
  await publish();
  publishLocalShopAction();
  void announceLocalActions();
}

export async function withQueuedActions(urlPath: string, data: unknown) {
  const path = cachePath(urlPath);
  const queued = (await readQueuedWrites())
    .filter((entry) => !entry.error)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const related = queued.filter((entry) => {
    const root = resourceRoot(entry.url);
    return path === `/api/${root}` || path.startsWith(`/api/${root}/`);
  });
  if (related.length === 0) return data;
  let next = data;
  if (next == null) {
    next = { sales: [], items: [], records: [], works: [], tasks: [], payments: [] };
  }
  for (const entry of related) {
    const pathId = targetIdFromPath(entry.url);
    const record = buildLocalRecord(entry.method === 'delete' ? { id: pathId } : entry.body, entry.id);
    if (pathId && entry.method !== 'post') record.id = pathId;
    next = mergeIntoCachedPayload(next, entry.method, record, entry.method === 'post' ? null : pathId);
  }
  return next;
}

export async function readOfflineResponse(config: AxiosRequestConfig) {
  const url = configUrl(config);
  const key = requestKey('GET', url, config.params as Record<string, unknown> | undefined);
  const exact = await readCachedResponse(key);
  if (exact) return withQueuedActions(url, exact.data);
  const path = cachePath(url);
  const all = await readAllCachedResponses();
  const fallback = all
    .filter((entry) => entry.path === path)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0];
  return withQueuedActions(url, fallback?.data);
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

  const write: OfflineWrite = {
    id: `offline-${uniqueId}`,
    method,
    url,
    params: config.params,
    body,
    createdAt: new Date().toISOString(),
    accessToken: localStorage.getItem('accessToken') || undefined,
    refreshToken: localStorage.getItem('refreshToken') || undefined,
  };
  await applyWriteToCaches(write);
  await enqueueWrite(write);
  await rememberAuth();
  await publish();
  publishLocalShopAction();
  void announceLocalActions();
  window.setTimeout(() => {
    void flushOfflineQueue();
    askServiceWorkerToSend();
  }, 0);
  return { ...mutationResponse(record), offlineQueueId: write.id };
}

export async function rememberAuth() {
  const accessToken = localStorage.getItem('accessToken');
  if (!accessToken) return;
  await saveMeta({
    key: 'auth',
    accessToken,
    refreshToken: localStorage.getItem('refreshToken'),
  });
}

function reportSent(entry: OfflineWrite) {
  window.dispatchEvent(new CustomEvent('textile-erp-offline-sent', { detail: { id: entry.id, url: entry.url } }));
}

async function requestAccessToken(refreshToken: string) {
  const response = await fetch('/api/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!response.ok) return null;
  const data = (await response.json()) as { accessToken?: string };
  return data.accessToken || null;
}

export async function refreshAccessToken() {
  const refreshToken = localStorage.getItem('refreshToken');
  if (!refreshToken) return false;
  const accessToken = await requestAccessToken(refreshToken);
  if (!accessToken) return false;
  localStorage.setItem('accessToken', accessToken);
  await rememberAuth();
  return true;
}

async function sendQueued(entry: OfflineWrite) {
  const method = entry.method.toUpperCase();
  const body = method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(entry.body ?? {});
  const foreign = Boolean(entry.accessToken);
  let accessToken = entry.accessToken || localStorage.getItem('accessToken') || '';
  const refreshToken = entry.refreshToken || localStorage.getItem('refreshToken') || '';
  const send = (token: string) =>
    fetch(sendUrl(entry.url, entry.params), {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Idempotency-Key': entry.id,
      },
      body,
    });
  let response = await send(accessToken);
  if (response.status === 401 && refreshToken) {
    const nextToken = await requestAccessToken(refreshToken).catch(() => null);
    if (!nextToken) throw new Error('Sign-in expired');
    accessToken = nextToken;
    if (foreign) {
      await enqueueWrite({ ...entry, accessToken: nextToken });
    } else {
      localStorage.setItem('accessToken', nextToken);
      await rememberAuth();
    }
    response = await send(nextToken);
  }
  if (!response.ok) throw new Error(await readError(response));
}

async function readError(response: Response) {
  const data = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
  return data?.error || data?.message || `Request failed (${response.status})`;
}

async function flushBody() {
  const queued = (await readQueuedWrites()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const waiting = queued.filter((entry) => !entry.error);
  if (waiting.length === 0) {
    await publish({ syncing: false, lastError: queued.find((entry) => entry.error)?.error ?? null });
    return;
  }
  await rememberAuth();
  await publish({ syncing: true, lastError: null });
  let rejected: string | null = null;
  for (const entry of waiting) {
    try {
      await sendQueued(entry);
      rememberDelivered(entry.id);
      await removeQueuedWrite(entry.id);
      announceDelivered([entry.id]);
      reportSent(entry);
    } catch (error) {
      if (error instanceof TypeError) {
        await publish({ syncing: false, lastError: rejected });
        return;
      }
      const message = error instanceof Error ? error.message : 'Send failed';
      rejected = message;
      await enqueueWrite({ ...entry, error: message });
    }
  }
  await publish({ syncing: false, lastError: rejected });
}

export async function flushOfflineQueue() {
  if (flushing) return;
  flushing = true;
  try {
    if (navigator.locks?.request) {
      await navigator.locks.request('textile-erp-flush', { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        await flushBody();
      });
      return;
    }
    await flushBody();
  } finally {
    flushing = false;
  }
}

function askServiceWorkerToSend() {
  const worker = navigator.serviceWorker;
  if (!worker) return;
  void worker.ready.then((registration) => {
    registration.active?.postMessage({ type: 'flush' });
    const sync = (registration as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }).sync;
    void sync?.register('textile-erp-flush').catch(() => undefined);
  });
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
  '/push/sound',
  '/greeting-queue/state',
  '/commissions/settings',
  '/tailor-calls/phones',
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
  loadDelivered();
  setPeerSource(async () => ({
    type: 'actions',
    writes: (await readQueuedWrites()).filter((entry) => !entry.error && !delivered.has(entry.id)),
  }));
  onPeerData((message) => {
    void acceptPeerMessage(message);
  });
  startDeviceLink();
  const send = () => {
    void flushOfflineQueue();
  };
  window.addEventListener('online', () => {
    void publish({ online: true });
    send();
    void prefetchShopData();
  });
  window.addEventListener('offline', () => {
    void publish({ online: false });
    send();
  });
  window.setInterval(send, 3000);
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'sent') {
      if (typeof event.data.id === 'string') {
        rememberDelivered(event.data.id);
        announceDelivered([event.data.id]);
      }
      window.dispatchEvent(new CustomEvent('textile-erp-offline-sent', { detail: event.data }));
      void publish();
    }
  });
  void rememberAuth();
  void publish();
  send();
  if (navigator.onLine) void prefetchShopData();
}
