import fs from 'node:fs';
import { TelegramApi } from './api.js';
import {
  type Branch,
  type WorkItem,
  findWork,
  markGroupAlbumPosted,
  needsGroupAlbumPost,
} from './erakekan.js';
import { readLinkedGroup } from './store.js';

export function buildCompletionAlbumCaption(
  work: WorkItem,
  branch: Branch,
  groupTitle?: string | null
): string {
  const who = work.takenBy
    ? work.takenBy.username
      ? `@${work.takenBy.username} (${work.takenBy.name})`
      : work.takenBy.name
    : 'نەزانراو';
  const lines = [
    '🏁 ئەرک تەواوکرا',
    `ئەرک: ${work.title}`,
    `کارمەند: ${who}`,
    `لق / خاڵ: ${branch.name}`,
  ];
  if (groupTitle) {
    lines.push(`گرووپ: ${groupTitle}`);
  }
  lines.push('', '1️⃣ وێنەی پێش   2️⃣ وێنەی دوای');
  return lines.join('\n');
}

export type GroupAlbumResult = 'posted' | 'skipped' | 'failed';

/**
 * Post before+after photos to the linked Telegram group as an album.
 * Idempotent via work.groupAlbumPostedAt. Never throws — logs and returns 'failed'.
 */
export async function postCompletionAlbumToLinkedGroup(
  api: TelegramApi,
  branch: Branch,
  work: WorkItem
): Promise<GroupAlbumResult> {
  if (!needsGroupAlbumPost(work)) {
    return 'skipped';
  }

  const linked = readLinkedGroup();
  if (!linked) {
    console.warn('[group-notify] No linked group — skip completion album');
    return 'skipped';
  }

  const beforePath = work.beforePhoto!.localPath;
  const afterPath = work.afterPhoto!.localPath;
  if (!fs.existsSync(beforePath) || !fs.existsSync(afterPath)) {
    console.error('[group-notify] Missing local photo files for album', {
      workId: work.id,
      beforePath,
      afterPath,
    });
    return 'failed';
  }

  // Re-read store in case a concurrent retry already posted.
  const fresh = findWork(branch.id, work.id);
  if (!fresh || !needsGroupAlbumPost(fresh.work)) {
    return 'skipped';
  }

  try {
    const beforeBuf = fs.readFileSync(beforePath);
    const afterBuf = fs.readFileSync(afterPath);
    const caption = buildCompletionAlbumCaption(fresh.work, fresh.branch, linked.title);
    await api.sendMediaGroup(linked.chatId, [
      { buffer: beforeBuf, filename: `${fresh.work.id}-before.jpg`, caption },
      { buffer: afterBuf, filename: `${fresh.work.id}-after.jpg` },
    ]);
    markGroupAlbumPosted(fresh.branch.id, fresh.work.id);
    console.log(
      `[group-notify] Posted completion album for "${fresh.work.title}" to ${linked.title} (${linked.chatId})`
    );
    return 'posted';
  } catch (error: any) {
    console.error(
      '[group-notify] Failed to post completion album:',
      error?.message || error
    );
    return 'failed';
  }
}
