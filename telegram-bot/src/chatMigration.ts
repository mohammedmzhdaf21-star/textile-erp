import { loadEnvKey } from './env.js';
import { readControlOwner } from './owner.js';
import {
  readAttendanceGroup,
  readLinkedGroup,
  writeAttendanceGroup,
  writeLinkedGroup,
} from './store.js';
import type { LinkedGroup } from './types.js';

export type MigratedGroupKind = 'report' | 'attendance';

export type MigrateStoreResult = {
  kind: MigratedGroupKind;
  previous: LinkedGroup;
  next: LinkedGroup;
} | null;

/** Pull migrate_to_chat_id from a TelegramApiError or similar shape. */
export function extractMigrateToChatId(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const params = (error as { parameters?: { migrate_to_chat_id?: unknown } }).parameters;
  const raw = params?.migrate_to_chat_id;
  if (raw == null) return null;
  const id = String(raw).trim();
  return id.length > 0 ? id : null;
}

export function isGroupUpgradedError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return /group chat was upgraded to a supergroup chat/i.test(msg);
}

/**
 * If `oldChatId` matches the report or attendance store, rewrite it to the new
 * supergroup id. Also covers ATTENDANCE_CHAT_ID env when the attendance file
 * matches (or is empty and env matches).
 */
export function migrateStoredGroupChatId(
  oldChatId: string | number,
  newChatId: string | number
): MigrateStoreResult {
  const oldId = String(oldChatId).trim();
  const newId = String(newChatId).trim();
  if (!oldId || !newId || oldId === newId) return null;
  const now = new Date().toISOString();

  const linked = readLinkedGroup();
  if (linked && linked.chatId === oldId) {
    const next = writeLinkedGroup({
      ...linked,
      chatId: newId,
      type: 'supergroup',
      linkedAt: now,
    });
    return { kind: 'report', previous: linked, next };
  }

  const attendance = readAttendanceGroup();
  if (attendance && attendance.chatId === oldId) {
    const next = writeAttendanceGroup({
      ...attendance,
      chatId: newId,
      type: 'supergroup',
      linkedAt: now,
    });
    return { kind: 'attendance', previous: attendance, next };
  }

  // Env-only attendance binding (no file / mismatched file title).
  const envAttendance =
    loadEnvKey('ATTENDANCE_CHAT_ID') ||
    process.env.ATTENDANCE_CHAT_ID ||
    loadEnvKey('TELEGRAM_ATTENDANCE_CHAT_ID') ||
    process.env.TELEGRAM_ATTENDANCE_CHAT_ID;
  if (envAttendance && String(envAttendance).trim() === oldId) {
    const previous: LinkedGroup = attendance || {
      chatId: oldId,
      title: process.env.ATTENDANCE_CHAT_TITLE?.trim() || 'Attendance group',
      type: 'group',
      linkedAt: new Date(0).toISOString(),
    };
    const next = writeAttendanceGroup({
      ...previous,
      chatId: newId,
      type: 'supergroup',
      linkedAt: now,
    });
    return { kind: 'attendance', previous, next };
  }

  return null;
}

export async function notifyOwnerGroupMigrated(result: MigrateStoreResult): Promise<void> {
  if (!result) return;
  const ownerId =
    loadEnvKey('TELEGRAM_CONTROL_OWNER_ID') ||
    process.env.TELEGRAM_CONTROL_OWNER_ID ||
    readControlOwner()?.telegramUserId;
  const controlToken =
    loadEnvKey('TELEGRAM_CONTROL_BOT_TOKEN') || process.env.TELEGRAM_CONTROL_BOT_TOKEN;
  if (!ownerId || !controlToken) {
    console.warn('[chat-migration] cannot notify owner (missing control token or owner id)');
    return;
  }
  const label = result.kind === 'attendance' ? 'ئامادەبوون (سێڵفی)' : 'ڕاپۆرت (ئەلبومی ئەرک)';
  const text = [
    '♻️ گرووپ نوێکرایەوە (group → supergroup)',
    `جۆر: ${label}`,
    `ناو: ${result.next.title}`,
    `کۆن: ${result.previous.chatId}`,
    `نوێ: ${result.next.chatId}`,
    'خۆکار نوێکرایەوە و دووبارە هەوڵدرا.',
  ].join('\n');
  try {
    const { TelegramApi } = await import('./api.js');
    const api = new TelegramApi(controlToken);
    await api.sendMessage(ownerId, text);
  } catch (error) {
    console.error('[chat-migration] Info-bot owner notify failed', error);
  }
}

/**
 * Run a chat-targeted Telegram call; on migrate_to_chat_id, update stored ids,
 * notify the Info-bot owner, and retry once with the new id.
 */
export async function withGroupChatMigration<T>(
  chatId: string | number,
  run: (effectiveChatId: string) => Promise<T>
): Promise<T> {
  const initial = String(chatId).trim();
  try {
    return await run(initial);
  } catch (error) {
    const newId = extractMigrateToChatId(error);
    if (!newId || !isGroupUpgradedError(error)) throw error;
    const migrated = migrateStoredGroupChatId(initial, newId);
    console.warn(
      `[chat-migration] ${initial} → ${newId}` +
        (migrated ? ` (updated ${migrated.kind} store)` : ' (no matching store entry)')
    );
    if (migrated) {
      void notifyOwnerGroupMigrated(migrated);
    }
    return await run(newId);
  }
}
