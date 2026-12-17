import fs from 'node:fs';
import { TelegramApi } from './api.js';
import { isGenericPlaceholderName, resolvePersonDisplayName } from './displayName.js';
import {
  type Branch,
  type WorkItem,
  type WorkPhoto,
  findWork,
  markGroupAlbumPosted,
  needsGroupAlbumPost,
  taskTypeLabel,
} from './erakekan.js';
import { withGroupChatMigration } from './chatMigration.js';
import { readLinkedGroup } from './store.js';
import { formatTaskElapsedLines, formatTaskPauseLines } from './taskCountdown.js';

const TELEGRAM_ALBUM_MAX = 10;

export function formatWorkerCaptionName(taker: {
  userId?: number;
  name?: string | null;
  username?: string | null;
} | null): string {
  if (!taker) return 'نەزانراو';
  const name = resolvePersonDisplayName({
    registeredName: taker.name,
    username: taker.username,
    fallbackId: taker.userId,
  });
  if (taker.username && !isGenericPlaceholderName(taker.name)) {
    return `@${String(taker.username).replace(/^@/, '')} (${name})`;
  }
  return name;
}

export function buildCompletionAlbumCaption(
  work: WorkItem,
  branch: Branch,
  groupTitle?: string | null,
  section?: 'before' | 'after' | 'all'
): string {
  const who = formatWorkerCaptionName(work.takenBy);
  const sectionLine =
    section === 'before'
      ? `📷 وێنەی پێش (${work.beforePhotos.length})`
      : section === 'after'
        ? `📷 وێنەی دوای (${work.afterPhotos.length})`
        : `📷 پێش ${work.beforePhotos.length} · دوای ${work.afterPhotos.length}`;
  const lines = [
    '🏁 ئەرک تەواوکرا',
    sectionLine,
    `ئەرک: ${work.title}`,
    `جۆر: ${taskTypeLabel(work.taskType || 'optional')}`,
    `کارمەند: ${who}`,
    `لق / خاڵ: ${branch.name}`,
    ...formatTaskElapsedLines(work),
    ...formatTaskPauseLines(work),
  ];
  if (groupTitle) {
    lines.push(`گرووپ: ${groupTitle}`);
  }
  const caption = lines.join('\n');
  if (caption.length <= 1024) return caption;
  return `${caption.slice(0, 1023)}…`;
}

export type GroupAlbumResult = 'posted' | 'skipped' | 'failed';

type AlbumPhoto = { buffer: Buffer; filename: string; caption?: string };

function loadAlbumPhotos(photos: WorkPhoto[], prefix: string): AlbumPhoto[] {
  const loaded: AlbumPhoto[] = [];
  for (let i = 0; i < photos.length; i += 1) {
    const photo = photos[i]!;
    if (!photo.localPath || !fs.existsSync(photo.localPath)) continue;
    loaded.push({
      buffer: fs.readFileSync(photo.localPath),
      filename: `${prefix}-${i + 1}.jpg`,
    });
  }
  return loaded;
}

/** Split into Telegram-sized albums (max 10). Caption on first item of each chunk. */
export function chunkAlbumPhotos(photos: AlbumPhoto[], caption: string): AlbumPhoto[][] {
  if (photos.length === 0) return [];
  const chunks: AlbumPhoto[][] = [];
  for (let i = 0; i < photos.length; i += TELEGRAM_ALBUM_MAX) {
    const slice = photos.slice(i, i + TELEGRAM_ALBUM_MAX).map((photo) => ({ ...photo }));
    const part = Math.floor(i / TELEGRAM_ALBUM_MAX) + 1;
    const totalParts = Math.ceil(photos.length / TELEGRAM_ALBUM_MAX);
    slice[0] = {
      ...slice[0]!,
      caption: totalParts > 1 ? `${caption}\n(بەشی ${part}/${totalParts})` : caption,
    };
    chunks.push(slice);
  }
  return chunks;
}

async function sendPhotoChunks(
  api: TelegramApi,
  chatId: string,
  chunks: AlbumPhoto[][]
): Promise<void> {
  for (const chunk of chunks) {
    if (chunk.length === 1) {
      const only = chunk[0]!;
      await api.sendPhoto(chatId, only.buffer, {
        filename: only.filename,
        caption: only.caption,
      });
    } else {
      await api.sendMediaGroup(chatId, chunk);
    }
  }
}

/**
 * Post all before + after photos to the linked Telegram group as albums.
 * Prefer one album for before and one for after (captions stay clear).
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

  const fresh = findWork(branch.id, work.id);
  if (!fresh || !needsGroupAlbumPost(fresh.work)) {
    return 'skipped';
  }

  const before = loadAlbumPhotos(fresh.work.beforePhotos, `${fresh.work.id}-before`);
  const after = loadAlbumPhotos(fresh.work.afterPhotos, `${fresh.work.id}-after`);
  if (before.length === 0 || after.length === 0) {
    console.error('[group-notify] Missing local photo files for album', {
      workId: fresh.work.id,
      before: before.length,
      after: after.length,
    });
    return 'failed';
  }

  try {
    const beforeCaption = buildCompletionAlbumCaption(
      fresh.work,
      fresh.branch,
      linked.title,
      'before'
    );
    const afterCaption = buildCompletionAlbumCaption(
      fresh.work,
      fresh.branch,
      linked.title,
      'after'
    );

    await withGroupChatMigration(linked.chatId, async (chatId) => {
      await sendPhotoChunks(api, chatId, chunkAlbumPhotos(before, beforeCaption));
      await sendPhotoChunks(api, chatId, chunkAlbumPhotos(after, afterCaption));
    });

    markGroupAlbumPosted(fresh.branch.id, fresh.work.id);
    console.log(
      `[group-notify] Posted completion albums for "${fresh.work.title}" to ${linked.title} (${linked.chatId}) before=${before.length} after=${after.length}`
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
