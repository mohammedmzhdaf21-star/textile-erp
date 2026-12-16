import type { TelegramApi } from './api.js';
import {
  bindTaskCountdownMessage,
  listActiveTaskCountdowns,
} from './erakekan.js';
import { formatTaskCountdownMessage, remainingCountdownSeconds } from './taskCountdown.js';
import { pointBeforeProgressKeyboard } from './keyboards.js';

const lastText = new Map<string, string>();

function keyFor(branchId: string, workId: string): string {
  return `${branchId}:${workId}`;
}

export async function refreshTaskCountdowns(api: TelegramApi, now = new Date()): Promise<number> {
  let edited = 0;
  for (const { branch, work } of listActiveTaskCountdowns()) {
    const chatId = work.countdownChatId;
    const messageId = work.countdownMessageId;
    if (chatId == null || messageId == null) continue;
    const text = formatTaskCountdownMessage(work, now);
    const key = keyFor(branch.id, work.id);
    if (lastText.get(key) === text) continue;
    const markup = pointBeforeProgressKeyboard(work, branch.id);
    try {
      await api.editMessageText(chatId, messageId, text, { reply_markup: markup });
      lastText.set(key, text);
      edited += 1;
    } catch (error) {
      const detail = String((error as Error)?.message || error || '');
      if (/message is not modified/i.test(detail)) {
        lastText.set(key, text);
        continue;
      }
      // Activate often sits on a before-photo message, which has a caption and no text.
      if (/no text in the message|there is no text/i.test(detail)) {
        try {
          await api.editMessageCaption(chatId, messageId, text, { reply_markup: markup });
          lastText.set(key, text);
          edited += 1;
          continue;
        } catch (captionError) {
          const captionDetail = String((captionError as Error)?.message || captionError || '');
          if (/message is not modified/i.test(captionDetail)) {
            lastText.set(key, text);
            continue;
          }
        }
      }
      try {
        const sent = await api.sendMessage(chatId, text, { reply_markup: markup });
        bindTaskCountdownMessage(branch.id, work.id, chatId, sent.message_id);
        lastText.set(key, text);
        edited += 1;
      } catch (sendError) {
        console.error('[countdown] refresh failed', branch.id, work.id, sendError);
      }
    }
    if (remainingCountdownSeconds(work, now) === 0) {
      // Final 00:00 frame is stored in lastText; further ticks stay quiet.
    }
  }
  return edited;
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
  console.log('[countdown] scheduler started (every 1000ms)');
  void tick();
  return setInterval(() => {
    void tick();
  }, 1000);
}
