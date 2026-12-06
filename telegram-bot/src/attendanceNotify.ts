import fs from 'node:fs';
import { TelegramApi } from './api.js';
import {
  enqueueAttendancePost,
  formatAttendanceCaption,
  listPendingAttendancePosts,
  removePendingAttendancePost,
  resolveAttendanceChatId,
  type AttendanceCompletion,
} from './attendance.js';

export async function deliverAttendanceSelfie(
  api: TelegramApi,
  completion: AttendanceCompletion
): Promise<{ delivered: boolean; queued: boolean; target: string | null }> {
  const { chatId, source } = resolveAttendanceChatId();
  if (!chatId) {
    enqueueAttendancePost(completion);
    console.error(
      '[attendance] No attendance chat linked — selfie queued. Add point bot to the attendance group and run /attendance_link there (or set ATTENDANCE_CHAT_ID).'
    );
    return { delivered: false, queued: true, target: null };
  }
  try {
    const caption = formatAttendanceCaption(completion);
    if (completion.photoPath && fs.existsSync(completion.photoPath)) {
      const buffer = fs.readFileSync(completion.photoPath);
      await api.sendPhoto(chatId, buffer, { caption, filename: 'attendance.jpg' });
    } else {
      await api.sendMessage(chatId, caption);
    }
    return { delivered: true, queued: false, target: `${source}:${chatId}` };
  } catch (error) {
    console.error('[attendance] deliver selfie failed, queueing', error);
    enqueueAttendancePost(completion);
    return { delivered: false, queued: true, target: `${source}:${chatId}` };
  }
}

export async function flushPendingAttendancePosts(api: TelegramApi): Promise<number> {
  const { chatId, source } = resolveAttendanceChatId();
  if (!chatId) return 0;
  const pending = listPendingAttendancePosts();
  let flushed = 0;
  for (const post of pending) {
    try {
      const caption = formatAttendanceCaption(post.completion);
      if (post.photoPath && fs.existsSync(post.photoPath)) {
        const buffer = fs.readFileSync(post.photoPath);
        await api.sendPhoto(chatId, buffer, { caption, filename: 'attendance.jpg' });
      } else {
        await api.sendMessage(chatId, caption);
      }
      removePendingAttendancePost(post.id);
      flushed += 1;
    } catch (error) {
      console.error('[attendance] pending post flush failed', post.id, error);
    }
  }
  if (flushed > 0) {
    console.log(`[attendance] flushed ${flushed} pending post(s) → ${source}:${chatId}`);
  }
  return flushed;
}
