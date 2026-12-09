import fs from 'node:fs';
import { TelegramApi } from './api.js';
import {
  enqueueAttendancePost,
  formatAttendanceCaption,
  getTodayCompletion,
  getZonedParts,
  listPendingAttendancePosts,
  listTodayCompletions,
  markAttendanceGroupPosted,
  removePendingAttendancePost,
  resolveAttendanceChatId,
  resolveEmployeeDisplayName,
  updateCompletionDisplayName,
  updateEmployeeProfile,
  writeAttendancePendingPost,
  type AttendanceCompletion,
  type AttendancePendingPost,
} from './attendance.js';
import { withGroupChatMigration } from './chatMigration.js';
import { isGenericPlaceholderName, resolvePersonDisplayName } from './displayName.js';
import { listBranches } from './erakekan.js';
import { pointAttendanceWorkBranchInlineKeyboard } from './keyboards.js';
import { readControlOwner } from './owner.js';

const MAX_ATTEMPTS = 8;
const BASE_BACKOFF_MS = 15_000;

function ownerChatId(): string | null {
  return (
    process.env.TELEGRAM_CONTROL_OWNER_ID?.trim() ||
    readControlOwner()?.telegramUserId ||
    null
  );
}

function backoffMs(attempts: number): number {
  const exp = Math.min(6, Math.max(0, attempts - 1));
  return BASE_BACKOFF_MS * 2 ** exp;
}

async function notifyOwnerDeliveryFailure(
  api: TelegramApi,
  post: AttendancePendingPost,
  error: unknown
): Promise<void> {
  const owner = ownerChatId();
  if (!owner || post.ownerNotifiedAt) return;
  const detail = error instanceof Error ? error.message : String(error || 'unknown');
  const who = post.completion.name || `ID ${post.completion.userId}`;
  try {
    await api.sendMessage(
      owner,
      [
        '⚠️ سێڵفی ئامادەبوون نەگەیشتە گرووپی «هاتن بۆ دەوام».',
        `کارمەند: ${who}`,
        `هەوڵ: ${post.attempts || 1}/${MAX_ATTEMPTS}`,
        `هەڵە: ${detail}`,
        'دووبارە هەوڵدەدرێتەوە خۆکارانە. ئەگەر گرووپ گۆڕدرا بێت /attendance_link بکەرەوە.',
      ].join('\n')
    );
    writeAttendancePendingPost({
      ...post,
      ownerNotifiedAt: new Date().toISOString(),
    });
  } catch (notifyError) {
    console.error('[attendance] owner failure DM failed', notifyError);
  }
}

async function sendSelfieToGroup(
  api: TelegramApi,
  chatId: string,
  completion: AttendanceCompletion
): Promise<{ messageId: number | null }> {
  const caption = formatAttendanceCaption(completion);
  return withGroupChatMigration(chatId, async (effectiveChatId) => {
    if (completion.photoPath && fs.existsSync(completion.photoPath)) {
      const buffer = fs.readFileSync(completion.photoPath);
      const result = (await api.sendPhoto(effectiveChatId, buffer, {
        caption,
        filename: 'attendance.jpg',
      })) as { message_id?: number } | undefined;
      return { messageId: result?.message_id ?? null };
    }
    const result = (await api.sendMessage(effectiveChatId, caption)) as
      | { message_id?: number }
      | undefined;
    return { messageId: result?.message_id ?? null };
  });
}

/** Prompt the employee to pick today's work branch (C/E/F). */
export async function askAttendanceWorkBranch(
  api: TelegramApi,
  userId: number,
  opts?: { completion?: AttendanceCompletion | null }
): Promise<boolean> {
  const branches = listBranches();
  if (branches.length === 0) {
    try {
      await api.sendMessage(
        userId,
        'هیچ لقێک نییە بۆ هەڵبژاردن — لە بۆتی زانیاری لق زیاد بکە.',
        { track: { kind: 'attendance' } }
      );
    } catch (error) {
      console.error('[attendance] work-branch empty DM failed', error);
    }
    return false;
  }
  const completion = opts?.completion ?? getTodayCompletion(userId);
  const { localDate } = getZonedParts();
  const date = completion?.localDate || localDate;
  const selected = completion?.workBranchId || null;
  const lines = selected
    ? [
        'ئەمڕۆ کام لق کار دەکەیت؟',
        `ئێستا: ${completion?.workBranchName || selected}`,
        'دەتوانیت بگۆڕیت — لقێک هەڵبژێرە:',
      ]
    : ['ئەمڕۆ کام لق کار دەکەیت؟', 'لقێک هەڵبژێرە:'];
  try {
    await api.sendMessage(userId, lines.join('\n'), {
      reply_markup: pointAttendanceWorkBranchInlineKeyboard(branches, date, selected),
      track: { kind: 'attendance' },
    });
    return true;
  } catch (error) {
    console.error('[attendance] work-branch prompt failed', error);
    return false;
  }
}

/** Update attendance-group caption (or send a follow-up) after branch choice. */
export async function refreshAttendanceGroupBranchCaption(
  api: TelegramApi,
  completion: AttendanceCompletion
): Promise<void> {
  const { chatId } = resolveAttendanceChatId();
  if (!chatId) return;
  const caption = formatAttendanceCaption(completion);
  if (completion.groupMessageId != null) {
    try {
      await withGroupChatMigration(chatId, async (effectiveChatId) => {
        await api.editMessageCaption(effectiveChatId, completion.groupMessageId!, caption);
      });
      return;
    } catch (error) {
      console.error('[attendance] edit group caption failed, sending follow-up', error);
    }
  }
  if (!completion.workBranchName && !completion.workBranchId) return;
  try {
    await withGroupChatMigration(chatId, async (effectiveChatId) => {
      await api.sendMessage(
        effectiveChatId,
        `🏪 ${completion.name}: ئەمڕۆ لە لقی ${completion.workBranchName || completion.workBranchId}`
      );
    });
  } catch (error) {
    console.error('[attendance] branch follow-up to group failed', error);
  }
}

/**
 * After owner adjusts check-in time: edit existing group caption when possible,
 * otherwise send a (photo or text) post and store the new message id.
 */
export async function syncAttendanceGroupAfterAdjust(
  api: TelegramApi,
  completion: AttendanceCompletion
): Promise<{ edited: boolean; posted: boolean; messageId: number | null }> {
  const { chatId } = resolveAttendanceChatId();
  if (!chatId) {
    enqueueAttendancePost(completion);
    return { edited: false, posted: false, messageId: null };
  }
  const caption = formatAttendanceCaption(completion);
  if (completion.groupMessageId != null) {
    try {
      await withGroupChatMigration(chatId, async (effectiveChatId) => {
        await api.editMessageCaption(effectiveChatId, completion.groupMessageId!, caption);
      });
      return { edited: true, posted: false, messageId: completion.groupMessageId };
    } catch (error) {
      console.error('[attendance] adjust: edit caption failed, will re-post', error);
    }
  }
  try {
    const { messageId } = await sendSelfieToGroup(api, chatId, completion);
    if (messageId != null) {
      markAttendanceGroupPosted(completion.userId, completion.localDate, {
        messageId,
      });
    }
    return { edited: false, posted: true, messageId };
  } catch (error) {
    console.error('[attendance] adjust: group re-post failed', error);
    enqueueAttendancePost(completion);
    return { edited: false, posted: false, messageId: null };
  }
}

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
    const { messageId } = await sendSelfieToGroup(api, chatId, completion);
    markAttendanceGroupPosted(completion.userId, completion.localDate, {
      messageId,
    });
    return { delivered: true, queued: false, target: `${source}:${chatId}` };
  } catch (error) {
    console.error('[attendance] deliver selfie failed, queueing', error);
    const post = enqueueAttendancePost(completion, {
      attempts: 1,
      nextAttemptAt: new Date(Date.now() + backoffMs(1)).toISOString(),
      lastError: error instanceof Error ? error.message : String(error),
    });
    await notifyOwnerDeliveryFailure(api, post, error);
    return { delivered: false, queued: true, target: `${source}:${chatId}` };
  }
}

export async function flushPendingAttendancePosts(api: TelegramApi): Promise<number> {
  const { chatId, source } = resolveAttendanceChatId();
  if (!chatId) return 0;
  const pending = listPendingAttendancePosts();
  const now = Date.now();
  let flushed = 0;
  for (const post of pending) {
    const attempts = post.attempts || 0;
    if (post.nextAttemptAt && Date.parse(post.nextAttemptAt) > now) continue;
    if (attempts >= MAX_ATTEMPTS) {
      await notifyOwnerDeliveryFailure(api, post, post.lastError || 'max attempts');
      continue;
    }
    try {
      const identity = resolveEmployeeDisplayName(post.completion.userId);
      const completion: AttendanceCompletion = {
        ...post.completion,
        name: identity.name,
        username: identity.username,
      };
      const { messageId } = await sendSelfieToGroup(api, chatId, completion);
      markAttendanceGroupPosted(completion.userId, completion.localDate, { messageId });
      removePendingAttendancePost(post.id);
      flushed += 1;
    } catch (error) {
      const nextAttempts = attempts + 1;
      const updated: AttendancePendingPost = {
        ...post,
        attempts: nextAttempts,
        nextAttemptAt: new Date(Date.now() + backoffMs(nextAttempts)).toISOString(),
        lastError: error instanceof Error ? error.message : String(error),
      };
      writeAttendancePendingPost(updated);
      console.error('[attendance] pending post flush failed', post.id, error);
      if (nextAttempts === 1 || nextAttempts >= MAX_ATTEMPTS) {
        await notifyOwnerDeliveryFailure(api, updated, error);
      }
    }
  }
  if (flushed > 0) {
    console.log(`[attendance] flushed ${flushed} pending post(s) → ${source}:${chatId}`);
  }
  return flushed;
}

/** Enrich placeholder employee names via Telegram getChat, then rewrite today's completions. */
export async function backfillAttendanceNames(api: TelegramApi): Promise<number> {
  let updated = 0;
  for (const completion of listTodayCompletions()) {
    let firstName: string | null = null;
    let lastName: string | null = null;
    let username: string | null = completion.username;
    try {
      const chat = await api.getChat(completion.userId);
      firstName = chat.first_name || null;
      lastName = chat.last_name || null;
      username = chat.username || username;
    } catch (error) {
      console.error('[attendance] getChat for name backfill failed', completion.userId, error);
    }
    const name = resolvePersonDisplayName({
      registeredName: isGenericPlaceholderName(completion.name) ? null : completion.name,
      firstName,
      lastName,
      username,
      fallbackId: completion.userId,
    });
    updateEmployeeProfile(completion.userId, { name, username });
    updateCompletionDisplayName(completion.userId, completion.localDate, name, username);
    updated += 1;
  }
  return updated;
}

/** Repost today's completions missing groupPostedAt (after sendPhoto / name fixes). */
export async function repostTodayAttendanceSelfies(
  api: TelegramApi
): Promise<{ posted: number; skipped: number; failed: number }> {
  const { chatId, source } = resolveAttendanceChatId();
  if (!chatId) return { posted: 0, skipped: 0, failed: 0 };
  let posted = 0;
  let skipped = 0;
  let failed = 0;
  for (const completion of listTodayCompletions()) {
    if (completion.groupPostedAt) {
      skipped += 1;
      continue;
    }
    // Skip known-bad synthetic verify-script uploads.
    if (
      completion.photoPath &&
      fs.existsSync(completion.photoPath) &&
      fs.statSync(completion.photoPath).size < 5000 &&
      completion.userId >= 900000 &&
      completion.userId < 901000
    ) {
      for (const post of listPendingAttendancePosts()) {
        if (post.completion.userId === completion.userId) removePendingAttendancePost(post.id);
      }
      skipped += 1;
      continue;
    }
    if (!completion.photoPath || !fs.existsSync(completion.photoPath)) {
      failed += 1;
      continue;
    }
    try {
      const identity = resolveEmployeeDisplayName(completion.userId);
      const withName: AttendanceCompletion = {
        ...completion,
        name: identity.name,
        username: identity.username,
      };
      updateCompletionDisplayName(
        completion.userId,
        completion.localDate,
        identity.name,
        identity.username
      );
      const { messageId } = await sendSelfieToGroup(api, chatId, withName);
      markAttendanceGroupPosted(completion.userId, completion.localDate, { messageId });
      for (const post of listPendingAttendancePosts()) {
        if (
          post.completion.userId === completion.userId &&
          post.completion.localDate === completion.localDate
        ) {
          removePendingAttendancePost(post.id);
        }
      }
      posted += 1;
      console.log(
        `[attendance] reposted selfie for ${identity.name} (${completion.userId}) → ${source}:${chatId}`
      );
    } catch (error) {
      failed += 1;
      console.error('[attendance] repost failed for', completion.userId, error);
      enqueueAttendancePost(completion, {
        attempts: 1,
        nextAttemptAt: new Date(Date.now() + backoffMs(1)).toISOString(),
        lastError: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { posted, skipped, failed };
}
