import fs from 'node:fs';
import path from 'node:path';
import { ensurePhotosDir } from './erakekan.js';
import type { TelegramApi } from './api.js';
import type { TelegramPhotoSize } from './types.js';

export function pickLargestPhoto(photos: TelegramPhotoSize[]): TelegramPhotoSize | null {
  if (!photos.length) return null;
  return photos.slice().sort((a, b) => (b.file_size || 0) - (a.file_size || 0) || b.width - a.width)[0]!;
}

export async function downloadWorkPhoto(
  api: TelegramApi,
  fileId: string,
  workId: string,
  kind: 'before' | 'after'
): Promise<{ fileId: string; localPath: string; uploadedAt: string }> {
  const file = await api.getFile(fileId);
  if (!file.file_path) {
    throw new Error('نەتوانرا وێنەکە لە تێلێگرام وەربگیرێت.');
  }

  const dir = ensurePhotosDir();
  const ext = path.extname(file.file_path) || '.jpg';
  const filename = `${workId}-${kind}${ext}`;
  const localPath = path.join(dir, filename);
  const buffer = await api.downloadFile(file.file_path);
  fs.writeFileSync(localPath, buffer);

  return {
    fileId,
    localPath,
    uploadedAt: new Date().toISOString(),
  };
}
