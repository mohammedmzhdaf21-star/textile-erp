export type CachedResponse = {
  key: string;
  path: string;
  data: unknown;
  savedAt: string;
};

export type OfflineWrite = {
  id: string;
  method: string;
  url: string;
  params?: unknown;
  body: unknown;
  createdAt: string;
  error?: string | null;
  accessToken?: string;
  refreshToken?: string;
};

const LIST_KEYS = [
  'tasks',
  'items',
  'works',
  'employees',
  'sales',
  'records',
  'branches',
  'payments',
  'assignments',
  'notifications',
  'colors',
  'types',
  'entries',
  'requests',
  'logs',
  'qr',
];

export function requestPath(url: string, baseURL?: string) {
  const raw = url || '/';
  if (raw.startsWith('http')) {
    const parsed = new URL(raw);
    return `${parsed.pathname}${parsed.search}`;
  }
  const base = (baseURL ?? '').replace(/\/$/, '');
  const path = raw.startsWith('/') ? raw : `/${raw}`;
  return `${base}${path}`;
}

export function requestKey(method: string, url: string, params?: Record<string, unknown> | null) {
  const [path, search = ''] = requestPath(url).split('?');
  const query = new URLSearchParams(search);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue;
      query.set(key, String(value));
    }
  }
  const pairs = [...query.entries()].sort(([a], [b]) => a.localeCompare(b));
  const serialized = pairs.map(([key, value]) => `${key}=${value}`).join('&');
  return `${method.toUpperCase()} ${path}${serialized ? `?${serialized}` : ''}`;
}

export function resourceRoot(url: string) {
  const path = url.split('?')[0];
  const parts = path.split('/').filter(Boolean);
  const segments = parts[0] === 'api' ? parts.slice(1) : parts;
  return segments[0] ?? '';
}

export function isAuthHandshake(url: string) {
  return /\/auth\/(login|register|refresh|logout)(?:\?|$)/.test(url);
}

export function parseRequestBody(data: unknown) {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as unknown;
    } catch {
      return data;
    }
  }
  return data ?? null;
}

export function buildLocalRecord(body: unknown, localId: string): Record<string, unknown> {
  const now = new Date().toISOString();
  const fields: Record<string, unknown> =
    body && typeof body === 'object' && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>) }
      : { value: body };
  return {
    ...fields,
    id: typeof fields.id === 'string' && fields.id ? fields.id : localId,
    offlinePending: true,
    createdAt: typeof fields.createdAt === 'string' ? fields.createdAt : now,
    updatedAt: now,
  };
}

export function mutationResponse(record: Record<string, unknown>) {
  return {
    ...record,
    sale: record,
    task: record,
    item: record,
    work: record,
    employee: record,
    branch: record,
    assignment: record,
    notification: record,
    payment: record,
    record,
    savedOffline: true,
    rollCutWorks: 0,
  };
}

export function sendUrl(storedUrl: string, params?: unknown) {
  const withApi = storedUrl.startsWith('/api')
    ? storedUrl
    : `/api${storedUrl.startsWith('/') ? storedUrl : `/${storedUrl}`}`;
  const [path] = withApi.split('?');
  if (!params || typeof params !== 'object' || Array.isArray(params)) return path;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
    if (value === undefined || value === null || value === '') continue;
    query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

function isObjectArray(value: unknown): value is Array<Record<string, unknown>> {
  return Array.isArray(value) && value.every((entry) => entry && typeof entry === 'object' && !Array.isArray(entry));
}

function sameId(entry: Record<string, unknown>, id: string) {
  return String(entry.id ?? '') === id;
}

function mergeArray(
  list: Array<Record<string, unknown>>,
  method: string,
  record: Record<string, unknown>,
  targetId: string | null
) {
  const verb = method.toLowerCase();
  if (verb === 'delete' && targetId) {
    return list.filter((entry) => !sameId(entry, targetId));
  }
  if ((verb === 'patch' || verb === 'put') && targetId) {
    let found = false;
    const next = list.map((entry) => {
      if (!sameId(entry, targetId)) return entry;
      found = true;
      return { ...entry, ...record, id: targetId };
    });
    return found ? next : [...list, { ...record, id: targetId }];
  }
  if (list.some((entry) => sameId(entry, String(record.id)))) return list;
  return [record, ...list];
}

export function mergeIntoCachedPayload(
  payload: unknown,
  method: string,
  record: Record<string, unknown>,
  targetId: string | null
) {
  if (isObjectArray(payload)) {
    return mergeArray(payload, method, record, targetId);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const copy: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
  for (const key of Object.keys(copy)) {
    if (!isObjectArray(copy[key])) continue;
    if (LIST_KEYS.includes(key) || key.endsWith('s')) {
      copy[key] = mergeArray(copy[key] as Array<Record<string, unknown>>, method, record, targetId);
    }
  }
  return copy;
}

export function targetIdFromPath(url: string) {
  const parts = url.split('?')[0].split('/').filter(Boolean);
  const segments = parts[0] === 'api' ? parts.slice(1) : parts;
  if (segments.length < 2) return null;
  const candidate = decodeURIComponent(segments[1]);
  if (['roll-cut', 'piece-cut', 'exchange', 'assignments', 'settings', 'pending', 'colors', 'branches'].includes(candidate)) {
    return null;
  }
  return candidate;
}

export function cachePath(url: string) {
  return requestPath(url).split('?')[0];
}
