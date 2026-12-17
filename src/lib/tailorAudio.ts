import fs from 'fs';
import path from 'path';

export const TAILOR_AUDIO_MAX_BYTES = 8 * 1024 * 1024;
export const TAILOR_AUDIO_MIN_BYTES = 400;

const audioRoot = path.join(process.cwd(), 'uploads', 'tailor-audio');

export type TailorAudioFile = {
  ext: 'webm' | 'ogg' | 'wav' | 'mp4' | 'mp3';
  mime: string;
};

export function detectTailorAudio(buffer: Buffer): TailorAudioFile | null {
  if (buffer.length < TAILOR_AUDIO_MIN_BYTES || buffer.length > TAILOR_AUDIO_MAX_BYTES) return null;
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { ext: 'webm', mime: 'audio/webm' };
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { ext: 'ogg', mime: 'audio/ogg' };
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE') {
    return { ext: 'wav', mime: 'audio/wav' };
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { ext: 'mp4', mime: 'audio/mp4' };
  }
  if (
    buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
    (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
  ) {
    return { ext: 'mp3', mime: 'audio/mpeg' };
  }
  return null;
}

function insideAudioRoot(absolute: string) {
  const relative = path.relative(audioRoot, absolute);
  return relative.length > 0 && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function tailorAudioAbsolute(stored: string | null | undefined) {
  if (!stored) return null;
  const absolute = path.resolve(process.cwd(), stored);
  if (!insideAudioRoot(absolute) || !fs.existsSync(absolute)) return null;
  return absolute;
}

export function removeTailorAudioFile(stored: string | null | undefined) {
  const absolute = tailorAudioAbsolute(stored);
  if (absolute) fs.unlinkSync(absolute);
}

export function saveTailorAudioFile(id: string, buffer: Buffer, kind: TailorAudioFile) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('AUDIO_PATH');
  }
  fs.mkdirSync(audioRoot, { recursive: true });
  const filename = `${id}.${kind.ext}`;
  const absolute = path.join(audioRoot, filename);
  if (!insideAudioRoot(absolute)) {
    throw new Error('AUDIO_PATH');
  }
  const temp = `${absolute}.part`;
  fs.writeFileSync(temp, buffer);
  fs.renameSync(temp, absolute);
  return path.join('uploads', 'tailor-audio', filename);
}
