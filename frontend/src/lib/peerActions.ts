import { isAuthHandshake, resourceRoot, type OfflineWrite } from './offlineCache';

const METHODS = new Set(['post', 'put', 'patch', 'delete']);

export function sanitizeRemoteWrite(value: unknown): OfflineWrite | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const method = typeof row.method === 'string' ? row.method.toLowerCase() : '';
  const url = typeof row.url === 'string' ? row.url.trim() : '';
  const createdAt = typeof row.createdAt === 'string' ? row.createdAt : '';
  if (!id || id.length > 80 || !METHODS.has(method) || !createdAt) return null;
  if (!url.startsWith('/') || url.startsWith('//') || url.includes('://')) return null;
  if (isAuthHandshake(url)) return null;
  const root = resourceRoot(url);
  if (!root || root === 'auth' || root === 'devices' || root === 'live') return null;
  return {
    id,
    method,
    url,
    params: row.params ?? undefined,
    body: row.body ?? null,
    createdAt,
    accessToken: typeof row.accessToken === 'string' ? row.accessToken : undefined,
    refreshToken: typeof row.refreshToken === 'string' ? row.refreshToken : undefined,
  };
}

let frameSeq = 0;

export function encodePeerFrames(message: unknown, limit = 12000) {
  const text = JSON.stringify(message);
  if (text.length <= limit) return [text];
  frameSeq += 1;
  const id = `f${frameSeq}`;
  const count = Math.ceil(text.length / limit);
  const frames: string[] = [];
  for (let index = 0; index < count; index += 1) {
    frames.push(
      JSON.stringify({
        type: 'part',
        id,
        index,
        parts: count,
        data: text.slice(index * limit, (index + 1) * limit),
      })
    );
  }
  return frames;
}

export function collectPeerFrame(pending: Map<string, string[]>, parsed: unknown): unknown | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const row = parsed as Record<string, unknown>;
  if (row.type !== 'part') return parsed;
  const id = typeof row.id === 'string' ? row.id : '';
  const index = Number(row.index);
  const count = Number(row.parts);
  const data = typeof row.data === 'string' ? row.data : '';
  if (!id || !Number.isInteger(index) || !Number.isInteger(count) || count < 1 || index < 0 || index >= count) {
    return null;
  }
  const slots = pending.get(id) ?? Array.from({ length: count }, () => '');
  if (slots.length !== count) return null;
  slots[index] = data;
  if (slots.some((slot) => slot === '')) {
    pending.set(id, slots);
    return null;
  }
  pending.delete(id);
  return JSON.parse(slots.join('')) as unknown;
}
