/** Max age for a native `<input capture>` selfie before upload is rejected. */
export const CAPTURE_MAX_AGE_MS = 2 * 60 * 1000;

/**
 * Parse JPEG EXIF DateTimeOriginal (tag 0x9003) if present.
 * Returns null when the buffer is not JPEG/EXIF or the tag is missing.
 */
export function parseExifDateTimeOriginal(buf: Buffer): Date | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;

  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1]!;
    const size = buf.readUInt16BE(offset + 2);
    if (size < 2 || offset + 2 + size > buf.length) break;
    if (marker === 0xe1) {
      const segment = buf.subarray(offset + 4, offset + 2 + size);
      const parsed = parseExifSegment(segment);
      if (parsed) return parsed;
    }
    if (marker === 0xda) break; // start of scan
    offset += 2 + size;
  }
  return null;
}

function parseExifSegment(segment: Buffer): Date | null {
  if (segment.length < 14) return null;
  if (segment.toString('ascii', 0, 4) !== 'Exif' || segment[4] !== 0 || segment[5] !== 0) {
    return null;
  }
  const tiff = segment.subarray(6);
  if (tiff.length < 8) return null;
  const le = tiff.toString('ascii', 0, 2) === 'II';
  const be = tiff.toString('ascii', 0, 2) === 'MM';
  if (!le && !be) return null;
  const readU16 = (pos: number) => (le ? tiff.readUInt16LE(pos) : tiff.readUInt16BE(pos));
  const readU32 = (pos: number) => (le ? tiff.readUInt32LE(pos) : tiff.readUInt32BE(pos));
  if (readU16(2) !== 42) return null;
  let ifdOffset = readU32(4);
  // Walk IFD0 → ExifIFD (tag 0x8769) → DateTimeOriginal (0x9003)
  const exifIfd = findPointerTag(tiff, ifdOffset, 0x8769, readU16, readU32);
  if (exifIfd != null) ifdOffset = exifIfd;
  const raw = findAsciiTag(tiff, ifdOffset, 0x9003, readU16, readU32);
  if (!raw) {
    // Some cameras only set DateTime (0x0132) in IFD0
    const fallback = findAsciiTag(tiff, readU32(4), 0x0132, readU16, readU32);
    return fallback ? parseExifAsciiDate(fallback) : null;
  }
  return parseExifAsciiDate(raw);
}

function findPointerTag(
  tiff: Buffer,
  ifdOffset: number,
  tagId: number,
  readU16: (pos: number) => number,
  readU32: (pos: number) => number
): number | null {
  if (ifdOffset < 0 || ifdOffset + 2 > tiff.length) return null;
  const count = readU16(ifdOffset);
  for (let i = 0; i < count; i += 1) {
    const entry = ifdOffset + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    if (readU16(entry) === tagId) {
      return readU32(entry + 8);
    }
  }
  return null;
}

function findAsciiTag(
  tiff: Buffer,
  ifdOffset: number,
  tagId: number,
  readU16: (pos: number) => number,
  readU32: (pos: number) => number
): string | null {
  if (ifdOffset < 0 || ifdOffset + 2 > tiff.length) return null;
  const count = readU16(ifdOffset);
  for (let i = 0; i < count; i += 1) {
    const entry = ifdOffset + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    if (readU16(entry) !== tagId) continue;
    const type = readU16(entry + 2);
    const components = readU32(entry + 4);
    if (type !== 2 || components < 1) continue;
    const valueOffset = components <= 4 ? entry + 8 : readU32(entry + 8);
    if (valueOffset < 0 || valueOffset + components > tiff.length) continue;
    return tiff.toString('utf8', valueOffset, valueOffset + components).replace(/\0+$/, '').trim();
  }
  return null;
}

/** EXIF dates look like `2026:12:10 09:15:30` (no timezone). Treat as local wall clock. */
export function parseExifAsciiDate(raw: string): Date | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(raw || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6]);
  if (![y, mo, d, h, mi, s].every((n) => Number.isFinite(n))) return null;
  const dt = new Date(y, mo - 1, d, h, mi, s);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

export type CaptureFreshnessInput = {
  /** Epoch ms from File.lastModified (native capture). */
  fileLastModified?: number | null;
  /** Parsed EXIF DateTimeOriginal / DateTime. */
  exifTakenAt?: Date | null;
  /** When the check runs. */
  now?: Date;
  maxAgeMs?: number;
};

export type CaptureFreshnessResult =
  | { ok: true }
  | { ok: false; error: string; reason: 'stale_last_modified' | 'stale_exif' };

/**
 * Reject gallery / old files. Live getUserMedia canvas shots skip this
 * (no fileLastModified / EXIF required).
 */
export function assertCaptureFreshness(input: CaptureFreshnessInput): CaptureFreshnessResult {
  const now = input.now || new Date();
  const maxAge = input.maxAgeMs ?? CAPTURE_MAX_AGE_MS;
  const nowMs = now.getTime();

  if (input.fileLastModified != null && Number.isFinite(input.fileLastModified)) {
    const age = nowMs - Number(input.fileLastModified);
    if (age > maxAge || age < -60_000) {
      return {
        ok: false,
        reason: 'stale_last_modified',
        error:
          'ئەم وێنەیە کۆنە (گەلەری). تکایە دوگمەی «کردنەوەی کامێرای ئایفۆن» دابگرە و سێڵفی ئێستا بگرە.',
      };
    }
  }

  if (input.exifTakenAt instanceof Date && !Number.isNaN(input.exifTakenAt.getTime())) {
    const age = nowMs - input.exifTakenAt.getTime();
    // EXIF has no TZ — allow a wider skew (±12h) only for "future" clock skew,
    // but still reject clearly old shots beyond maxAge.
    if (age > maxAge) {
      return {
        ok: false,
        reason: 'stale_exif',
        error:
          'کاتی وێنەکە (EXIF) کۆنە. گەلەری قبوڵ نییە — سێڵفی نوێ لە کامێرا بگرە.',
      };
    }
  }

  return { ok: true };
}
