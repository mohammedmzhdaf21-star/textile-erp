import { TelegramApi } from './api.js';
import { loadEnvKey } from './env.js';
import { readControlOwner } from './owner.js';

/**
 * Owner-facing notices must go through the Info (control) bot only —
 * never the Point bot. Point bot talks to employees; Info bot talks to the owner.
 */
export function resolveOwnerChatId(): string | null {
  return (
    loadEnvKey('TELEGRAM_CONTROL_OWNER_ID') ||
    process.env.TELEGRAM_CONTROL_OWNER_ID?.trim() ||
    readControlOwner()?.telegramUserId ||
    null
  );
}

export function createControlBotApi(): TelegramApi | null {
  const token =
    loadEnvKey('TELEGRAM_CONTROL_BOT_TOKEN') || process.env.TELEGRAM_CONTROL_BOT_TOKEN || null;
  if (!token) return null;
  return new TelegramApi(token);
}

/**
 * DM the control owner via the Info bot. Returns false if token/owner missing or send failed.
 */
export async function notifyOwnerViaInfoBot(
  text: string,
  opts?: { api?: TelegramApi | null; replyMarkup?: unknown }
): Promise<{ sent: boolean; reason?: string }> {
  const ownerId = resolveOwnerChatId();
  if (!ownerId) return { sent: false, reason: 'no_owner' };
  const api = opts?.api || createControlBotApi();
  if (!api) return { sent: false, reason: 'no_control_token' };
  try {
    await api.sendMessage(ownerId, text, opts?.replyMarkup ? { reply_markup: opts.replyMarkup } : undefined);
    return { sent: true };
  } catch (error) {
    console.error('[owner-notify] Info-bot DM failed', error);
    return {
      sent: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
