import type { TelegramApi } from './api.js';
import { TelegramApiError } from './api.js';
import {
  bindTaskCountdownMessage,
  listActiveTaskCountdowns,
} from './erakekan.js';
import { formatTaskCountdownMessage } from './taskCountdown.js';
import { pointBeforeProgressKeyboard } from './keyboards.js';

/** Private-chat edits share Telegram's ~1 message/second limit. */
export const COUNTDOWN_CHAT_GAP_MS = 1100;

const lastText = new Map<string, string>();
const pausedUntil = new Map<number, number>();
const lastMutationAt = new Map<number, number>();
const loggedPause = new Set<number>();

function keyFor(branchId: string, workId: string): string {
  return `${branchId}:${workId}`;
}

function errorText(error: unknown): string {
  return String((error as Error)?.message || error || '');
}

export function countdownRetryAfterSeconds(error: unknown): number | null {
  if (error instanceof TelegramApiError && error.errorCode === 429) {
    const retry = Number(error.parameters?.retry_after);
    return Number.isFinite(retry) && retry > 0 ? retry : 5;
  }
  const match = /retry after (\d+)/i.exec(errorText(error));
  if (match) return Number(match[1]);
  if (/too many requests/i.test(errorText(error))) return 5;
  return null;
}

function pauseChat(chatId: number, retryAfterSeconds: number, nowMs: number): void {
  const until = nowMs + retryAfterSeconds * 1000;
  const previous = pausedUntil.get(chatId) ?? 0;
  if (until > previous) pausedUntil.set(chatId, until);
  if (!loggedPause.has(chatId)) {
    loggedPause.add(chatId);
    console.error(
      `[countdown] chat ${chatId} rate-limited, pausing edits for ${retryAfterSeconds}s`
    );
  }
}

function chatReady(chatId: number, nowMs: number): boolean {
  const pause = pausedUntil.get(chatId) ?? 0;
  if (nowMs < pause) return false;
  if (pause > 0) {
    pausedUntil.delete(chatId);
    loggedPause.delete(chatId);
    console.log(`[countdown] chat ${chatId} rate limit ended, resuming edits`);
  }
  const last = lastMutationAt.get(chatId) ?? 0;
  return nowMs - last >= COUNTDOWN_CHAT_GAP_MS;
}

function messageGone(detail: string): boolean {
  return /message to edit not found|message can't be edited|message_id_invalid|message identifier is not specified/i.test(
    detail
  );
}

async function editBoundMessage(
  api: TelegramApi,
  chatId: number,
  messageId: number,
  text: string,
  markup: Record<string, unknown>,
  usesCaption: boolean
): Promise<'caption' | 'text'> {
  if (usesCaption) {
    await api.editMessageCaption(chatId, messageId, text, { reply_markup: markup });
    return 'caption';
  }
  try {
    await api.editMessageText(chatId, messageId, text, { reply_markup: markup });
    return 'text';
  } catch (error) {
    const detail = errorText(error);
    if (/message is not modified/i.test(detail)) return 'text';
    if (/no text in the message|there is no text/i.test(detail)) {
      await api.editMessageCaption(chatId, messageId, text, { reply_markup: markup });
      return 'caption';
    }
    throw error;
  }
}

export async function refreshTaskCountdowns(api: TelegramApi, now = new Date()): Promise<number> {
  let edited = 0;
  const nowMs = now.getTime();
  for (const { branch, work } of listActiveTaskCountdowns()) {
    const chatId = work.countdownChatId;
    const messageId = work.countdownMessageId;
    if (chatId == null || messageId == null) continue;
    const text = formatTaskCountdownMessage(work, now);
    const key = keyFor(branch.id, work.id);
    if (lastText.get(key) === text) continue;
    if (!chatReady(chatId, nowMs)) continue;
    const markup = pointBeforeProgressKeyboard(work, branch.id);
    lastMutationAt.set(chatId, nowMs);
    try {
      const mode = await editBoundMessage(
        api,
        chatId,
        messageId,
        text,
        markup,
        work.countdownUsesCaption === true
      );
      if (mode === 'caption' && work.countdownUsesCaption !== true) {
        bindTaskCountdownMessage(branch.id, work.id, chatId, messageId, true);
      }
      lastText.set(key, text);
      edited += 1;
      if (!lastText.has(`${key}:logged`)) {
        console.log(`[countdown] edited ${branch.id} ${work.id} message ${messageId}`);
        lastText.set(`${key}:logged`, '1');
      }
    } catch (error) {
      const detail = errorText(error);
      if (/message is not modified/i.test(detail)) {
        lastText.set(key, text);
        continue;
      }
      const retryAfter = countdownRetryAfterSeconds(error);
      if (retryAfter != null) {
        pauseChat(chatId, retryAfter, nowMs);
        continue;
      }
      if (!messageGone(detail)) {
        console.error('[countdown] edit failed', branch.id, work.id, detail);
        continue;
      }
      try {
        const sent = await api.sendMessage(chatId, text, { reply_markup: markup });
        bindTaskCountdownMessage(branch.id, work.id, chatId, sent.message_id, false);
        lastText.set(key, text);
        edited += 1;
        console.log(`[countdown] rebound ${branch.id} ${work.id} to message ${sent.message_id}`);
      } catch (sendError) {
        const sendRetry = countdownRetryAfterSeconds(sendError);
        if (sendRetry != null) {
          pauseChat(chatId, sendRetry, nowMs);
          continue;
        }
        console.error('[countdown] refresh failed', branch.id, work.id, sendError);
      }
    }
  }
  return edited;
}

export function resetTaskCountdownSchedulerForTests(): void {
  lastText.clear();
  pausedUntil.clear();
  lastMutationAt.clear();
  loggedPause.clear();
}

export function startTaskCountdownScheduler(api: TelegramApi): NodeJS.Timeout {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await refreshTaskCountdowns(api);
    } catch (error) {
      console.error('[countdown] tick failed', error);
    } finally {
      running = false;
    }
  };
  console.log('[countdown] scheduler started (every 1000ms, one edit per chat per tick)');
  void tick();
  return setInterval(() => {
    void tick();
  }, 1000);
}
