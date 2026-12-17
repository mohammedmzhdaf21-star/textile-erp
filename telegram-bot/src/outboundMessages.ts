import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Why we sent a DM — used for future scrub + audits. */
export type OutboundKind =
  | 'task'
  | 'attendance'
  | 'access'
  | 'system'
  | 'other';

export type OutboundRecord = {
  userId: number;
  messageId: number;
  kind: OutboundKind;
  at: string;
  preview: string;
};

type OutboundStore = {
  messages: OutboundRecord[];
};

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultStorePath = path.join(rootDir, 'data', 'outbound-messages.json');
const MAX_RECORDS = 5000;

let storePathOverride: string | null = null;

export function setOutboundStorePathForTests(next: string | null): void {
  storePathOverride = next;
}

function storePath(): string {
  return storePathOverride || defaultStorePath;
}

function ensureDir(filePath: string) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readStore(): OutboundStore {
  try {
    if (!fs.existsSync(storePath())) return { messages: [] };
    const parsed = JSON.parse(fs.readFileSync(storePath(), 'utf8')) as Partial<OutboundStore>;
    const messages = Array.isArray(parsed.messages)
      ? parsed.messages.filter(
          (row): row is OutboundRecord =>
            Boolean(row) &&
            Number.isFinite(Number(row.userId)) &&
            Number.isFinite(Number(row.messageId))
        )
      : [];
    return { messages };
  } catch {
    return { messages: [] };
  }
}

function writeStore(store: OutboundStore) {
  ensureDir(storePath());
  const trimmed =
    store.messages.length > MAX_RECORDS
      ? store.messages.slice(store.messages.length - MAX_RECORDS)
      : store.messages;
  fs.writeFileSync(
    storePath(),
    `${JSON.stringify({ messages: trimmed }, null, 2)}\n`,
    'utf8'
  );
}

export function getOutboundMessagesPath() {
  return storePath();
}

export function listOutboundMessages(opts?: {
  userId?: number;
  kind?: OutboundKind | OutboundKind[];
}): OutboundRecord[] {
  const kinds = opts?.kind
    ? new Set(Array.isArray(opts.kind) ? opts.kind : [opts.kind])
    : null;
  return readStore().messages.filter((row) => {
    if (opts?.userId != null && row.userId !== opts.userId) return false;
    if (kinds && !kinds.has(row.kind)) return false;
    return true;
  });
}

export function recordOutboundMessage(input: {
  userId: number;
  messageId: number;
  kind: OutboundKind;
  preview?: string;
  at?: string;
}): OutboundRecord {
  const store = readStore();
  const record: OutboundRecord = {
    userId: Math.trunc(input.userId),
    messageId: Math.trunc(input.messageId),
    kind: input.kind,
    at: input.at || new Date().toISOString(),
    preview: String(input.preview || '').replace(/\s+/g, ' ').trim().slice(0, 160),
  };
  // Replace same chat+id if re-recorded.
  store.messages = store.messages.filter(
    (row) => !(row.userId === record.userId && row.messageId === record.messageId)
  );
  store.messages.push(record);
  writeStore(store);
  return record;
}

/** Extract message_id from a Telegram send* API result. */
export function messageIdFromSendResult(result: unknown): number | null {
  if (!result || typeof result !== 'object') return null;
  const id = Number((result as { message_id?: unknown }).message_id);
  return Number.isFinite(id) && id > 0 ? Math.trunc(id) : null;
}

export function recordOutboundFromSendResult(
  userId: number | string | null | undefined,
  result: unknown,
  kind: OutboundKind,
  preview?: string
): OutboundRecord | null {
  const uid = Number(userId);
  if (!Number.isFinite(uid) || uid <= 0) return null;
  // Only private user chats (positive ids). Skip groups/channels.
  if (uid < 0) return null;
  const messageId = messageIdFromSendResult(result);
  if (messageId == null) return null;
  return recordOutboundMessage({ userId: uid, messageId, kind, preview });
}
