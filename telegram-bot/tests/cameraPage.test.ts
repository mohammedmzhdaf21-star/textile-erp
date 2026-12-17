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
  it('uses getUserMedia front camera for attendance with flip', () => {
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

  it('offers native iOS capture fallback without chat-photo guidance', () => {
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(html, /function showFatalError/);
    assert.match(html, /id="fatal"/);
    assert.match(html, /id="nativeCamBtn"/);
    assert.match(html, /کردنەوەی کامێرای ئایفۆن/);
    assert.match(html, /<input[^>]*type=["']file["'][^>]*capture=["']user["']/i);
    assert.match(html, /accept=["']image\/\*["']/);
    assert.match(html, /NotAllowedError/);
    assert.match(html, /Settings → Telegram → Camera/);
    assert.match(html, /Screen Time/);
    assert.match(html, /CAPTURE_MAX_AGE_MS/);
    assert.match(html, /assertClientCaptureFresh/);
    assert.match(html, /captureSource/);
    assert.match(html, /fileLastModified/);
    assert.match(html, /handleNativeCameraFile/);
    assert.doesNotMatch(html, /id="chatFallback"/);
    assert.doesNotMatch(html, /سێڵفی وەک وێنە/);
    assert.doesNotMatch(html, /ناردنی سێڵفی لە چات/);
    assert.doesNotMatch(html, /closeToChatForPhotoFallback/);
    assert.match(html, /webkitGetUserMedia/);
    assert.match(html, /padding-bottom:\s*133\.333%/);
    assert.match(html, /Old-iOS friendly/);
    assert.doesNotMatch(html, /requestFullscreen/);
    assert.doesNotMatch(html, /\?\./); // no optional chaining in page script
    assert.doesNotMatch(html, /\?\?/); // no nullish coalescing in page script
  });

  it('shows Kurdish retry/refresh camera controls on error and live view', () => {
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(html, /id="retryCamBtn"/);
    assert.match(html, /id="retryCamLive"/);
    assert.match(html, /دووبارە کردنەوەی کامێرا/);
    assert.match(html, /دووبارە هەوڵ/);
    assert.match(html, /function retryCameraFull/);
    assert.match(html, /lowRes:\s*true/);
    assert.match(html, /anyCamera:\s*true/);
    assert.match(html, /stopCamera\(\)/);
  });

  it('keeps camera taps immediate and stops the preview from eating touches', () => {
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(html, /touch-action:\s*manipulation/);
    assert.match(html, /pointer-events:\s*none/);
    assert.match(html, /function bindTap/);
    assert.match(html, /disableVerticalSwipes/);
    assert.match(html, /viewportStableHeight/);
    assert.match(html, /min-height:\s*48px/);
    assert.match(html, /requestAnimationFrame/);
  });
});
