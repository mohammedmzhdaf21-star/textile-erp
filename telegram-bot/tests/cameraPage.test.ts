import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const htmlPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../public/camera/index.html'
);

describe('camera Mini App page (attendance front camera)', () => {
  it('uses getUserMedia front camera for attendance with flip, no file picker', () => {
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(html, /getUserMedia/);
    assert.match(html, /facingMode:\s*\{\s*ideal:\s*facing/);
    assert.match(html, /facingMode:\s*\{\s*exact:\s*facing/);
    assert.match(html, /enumerateDevices/);
    assert.match(html, /id="flip"/);
    assert.match(html, /preferredFacing = isAttendance \? 'user'/);
    assert.match(html, /playsinline/);
    assert.match(html, /webkit-playsinline/);
    assert.match(html, /mirrorPreview/);
    assert.match(html, /drawImage\(video/);
    assert.doesNotMatch(html, /<input[^>]*type=["']file["']/i);
    assert.doesNotMatch(html, /capture=["'](?:environment|user|camera)["']/i);
    // Attendance never loops for more photos after upload.
    assert.match(html, /data\.needMore && !isAttendance/);
  });

  it('locks flip while switching and toggles facingMode deterministically', () => {
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(html, /switchingCam/);
    assert.match(html, /flipLockUntil/);
    assert.match(html, /gUMInFlight/);
    assert.match(html, /preferExactFacing/);
    assert.match(html, /allowAnyFallback:\s*false/);
    assert.match(html, /گۆڕینی کامێرا…/);
    assert.match(html, /readCurrentFacingFromStream/);
    assert.match(html, /facingMode:\s*\{\s*exact:\s*facing/);
  });

  it('shows graceful fatal error with chat-photo fallback and iOS Telegram Camera settings', () => {
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(html, /function showFatalError/);
    assert.match(html, /id="fatal"/);
    assert.match(html, /id="chatFallback"/);
    assert.match(html, /ناردنی سێڵفی لە چات/);
    assert.match(html, /function closeToChatForPhotoFallback/);
    assert.match(html, /WebApp\.close|t\.close/);
    assert.match(html, /NotAllowedError/);
    assert.match(html, /Settings → Telegram → Camera/);
    assert.match(html, /سێڵفی وەک وێنە/);
    assert.match(html, /webkitGetUserMedia/);
    assert.match(html, /padding-bottom:\s*133\.333%/);
    assert.match(html, /Old-iOS friendly/);
    assert.match(html, /playsinline/);
    assert.doesNotMatch(html, /requestFullscreen/);
    assert.doesNotMatch(html, /\?\./); // no optional chaining in page script
    assert.doesNotMatch(html, /\?\?/); // no nullish coalescing in page script
  });
});
