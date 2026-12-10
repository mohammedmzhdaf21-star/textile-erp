import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CAPTURE_MAX_AGE_MS,
  assertCaptureFreshness,
  parseExifAsciiDate,
} from '../src/captureFreshness.js';

describe('captureFreshness', () => {
  it('accepts a fresh lastModified within the window', () => {
    const now = new Date('2026-12-10T06:30:00.000Z');
    const result = assertCaptureFreshness({
      fileLastModified: now.getTime() - 30_000,
      now,
    });
    assert.equal(result.ok, true);
  });

  it('rejects stale lastModified (gallery photo)', () => {
    const now = new Date('2026-12-10T06:30:00.000Z');
    const result = assertCaptureFreshness({
      fileLastModified: now.getTime() - CAPTURE_MAX_AGE_MS - 5_000,
      now,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, 'stale_last_modified');
      assert.match(result.error, /گەلەری|کردنەوەی کامێرای ئایفۆن/);
    }
  });

  it('rejects stale EXIF DateTimeOriginal', () => {
    const now = new Date('2026-12-10T06:30:00.000Z');
    const result = assertCaptureFreshness({
      exifTakenAt: new Date(now.getTime() - 10 * 60_000),
      now,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, 'stale_exif');
  });

  it('parses EXIF ascii datetime', () => {
    const d = parseExifAsciiDate('2026:12:10 09:15:30');
    assert.ok(d);
    assert.equal(d!.getFullYear(), 2026);
    assert.equal(d!.getMonth(), 11);
    assert.equal(d!.getDate(), 10);
    assert.equal(d!.getHours(), 9);
    assert.equal(d!.getMinutes(), 15);
    assert.equal(d!.getSeconds(), 30);
  });
});
