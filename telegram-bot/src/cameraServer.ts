import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramApi } from './api.js';
import {
  attendanceCameraBranchId,
  attendanceDayClosedMessage,
  getZonedParts,
  isAttendanceDayClosed,
  recordAttendanceSelfie,
  resolveEmployeeDisplayName,
} from './attendance.js';
import { askAttendanceWorkBranch, deliverAttendanceSelfie } from './attendanceNotify.js';
import {
  TASK_PHOTO_MAX,
  TASK_PHOTO_MIN,
  canConfirmAfterPhotos,
  canConfirmBeforePhotos,
  ensurePhotosDir,
  findWork,
  isAttendanceWorkTitle,
  photoProgressLabel,
  setAfterPhoto,
  setBeforePhoto,
} from './erakekan.js';
import { postCompletionAlbumToLinkedGroup } from './groupNotify.js';
import { httpsUrlFromEnvValue, loadEnvKey } from './env.js';
import {
  assertCaptureFreshness,
  parseExifDateTimeOriginal,
  parseExifAsciiDate,
} from './captureFreshness.js';
import { canUseTasks, tasksDisabledEmployeeMessage } from './features.js';
import {
  pointAfterCameraKeyboard,
  pointAfterProgressKeyboard,
  pointBeforeCameraKeyboard,
  pointBeforeProgressKeyboard,
  pointCameraWebAppInline,
  pointCompletedKeyboard,
  pointHomeKeyboard,
} from './keyboards.js';
import { isApprovedPointMember } from './pointMembers.js';
import { clearPointSession, setPointSession } from './sessions.js';
import {
  signCameraToken,
  validateCameraToken,
  validateWebAppInitData,
  type CameraPhotoKind,
} from './webappAuth.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(rootDir, 'public', 'camera');

type PhotoKind = CameraPhotoKind;

type UploadBody = {
  branchId?: string;
  workId?: string;
  kind?: string;
  imageBase64?: string;
  initData?: string;
  camToken?: string;
  /** Stable per-capture id so retries replace the same photo slot. */
  clientUploadId?: string;
  /** `live` = getUserMedia canvas; `native` = `<input capture="user">`. */
  captureSource?: string;
  /** File.lastModified (ms) from native capture. */
  fileLastModified?: number;
  /** ISO or EXIF ascii datetime from client, if parsed. */
  exifDateTimeOriginal?: string;
};

function normalizePhotoKind(value: unknown): PhotoKind | null {
  if (value === 'before' || value === 'after' || value === 'attendance') return value;
  return null;
}

/**
 * Attendance selfies must never hit take/before ownership checks.
 * Detect explicit kind, synthetic att branch, or a real attendance-title work
 * opened with a stale before/after URL (common after stuck await_before sessions).
 */
export function shouldHandleAsAttendanceUpload(
  kind: PhotoKind,
  branchId: string,
  workId: string
): boolean {
  if (kind === 'attendance') return true;
  if (branchId === attendanceCameraBranchId()) return true;
  const found = findWork(branchId, workId);
  return Boolean(found && isAttendanceWorkTitle(found.work.title));
}

function sendJson(res: http.ServerResponse, status: number, body: Record<string, unknown>) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Access-Control-Allow-Origin': '*',
  });
  res.end(payload);
}

function readBody(req: http.IncomingMessage, limitBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('وێنە زۆر گەورەیە'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function contentTypeFor(filePath: string): string {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  return 'application/octet-stream';
}

export type CameraServerOptions = {
  port: number;
  botToken: string;
  api: TelegramApi;
  publicBaseUrl: string;
};

export function buildCameraUrl(
  publicBaseUrl: string,
  branchId: string,
  workId: string,
  kind: PhotoKind = 'before',
  auth?: { userId: number; botToken: string }
): string {
  const base = publicBaseUrl.replace(/\/$/, '');
  const url = new URL(base.includes('://') ? base : `https://${base}`);
  // Trailing slash so relative fetch('./upload') stays under /telegram-camera/
  if (!url.pathname.endsWith('/')) {
    url.pathname = `${url.pathname}/`;
  }
  url.searchParams.set('branchId', branchId);
  url.searchParams.set('workId', workId);
  url.searchParams.set('kind', kind);
  // Cache-bust so Telegram WebView / iOS reopen a fresh Mini App document.
  url.searchParams.set('_t', String(Date.now()));
  if (auth?.userId && auth.botToken) {
    url.searchParams.set(
      'cam',
      signCameraToken(
        {
          userId: auth.userId,
          branchId,
          workId,
          kind,
        },
        auth.botToken
      )
    );
  }
  return url.toString();
}

/** @deprecated Prefer buildCameraUrl(..., 'before') */
export function buildBeforeCameraUrl(
  publicBaseUrl: string,
  branchId: string,
  workId: string,
  auth?: { userId: number; botToken: string }
): string {
  return buildCameraUrl(publicBaseUrl, branchId, workId, 'before', auth);
}

export function startCameraServer(options: CameraServerOptions): http.Server {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    res.setHeader('Access-Control-Allow-Origin', '*');
    // Allow ngrok-skip-browser-warning so Mini App uploads can bypass free-tier interstitial HTML.
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, X-Telegram-Init-Data, ngrok-skip-browser-warning'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    // `camera=*` — Telegram iOS WKWebView sometimes treats framed/Mini App origins
    // more strictly than `(self)` alone; native <input capture> does not need this.
    res.setHeader('Permissions-Policy', 'camera=*, microphone=(), geolocation=()');
    // Telegram WebView friendly CSP (must allow framing by Telegram)
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self' https://telegram.org",
        "script-src 'self' 'unsafe-inline' https://telegram.org",
        "style-src 'self' 'unsafe-inline'",
        "media-src 'self' blob: mediastream:",
        "img-src 'self' blob: data:",
        "connect-src 'self'",
        "frame-ancestors https://web.telegram.org https://webk.telegram.org https://webz.telegram.org https://telegram.org https://*.telegram.org 'self'",
      ].join('; ')
    );
    res.removeHeader('X-Frame-Options');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // Serve the Mini App at / and /telegram-camera (ERP proxy + direct tunnel).
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      (pathname === '/' ||
        pathname === '/index.html' ||
        pathname === '/telegram-camera' ||
        pathname === '/telegram-camera/index.html')
    ) {
      const ua = String(req.headers['user-agent'] || '').slice(0, 160);
      const cam = url.searchParams.get('cam') || '';
      let camUserId: number | null = null;
      let camKind: string | null = null;
      if (cam) {
        const peeked = validateCameraToken(cam, options.botToken);
        if (peeked.ok) {
          camUserId = peeked.userId;
          try {
            const encoded = cam.split('.')[0] || '';
            const payload = JSON.parse(
              Buffer.from(encoded, 'base64url').toString('utf8')
            ) as { kind?: string };
            camKind = payload.kind || null;
          } catch {
            camKind = null;
          }
        }
      }
      console.log(
        `[camera] GET ${pathname} ua=${ua || '-'} userId=${camUserId ?? '-'} kind=${camKind ?? '-'} cam=${cam ? 'yes' : 'no'}`
      );
      const filePath = path.join(publicDir, 'index.html');
      const html = fs.readFileSync(filePath);
      res.writeHead(200, {
        'Content-Type': contentTypeFor(filePath),
        'Content-Length': html.length,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(html);
      return;
    }

    // Uploads may land under /upload or /telegram-camera/upload depending on public base path.
    if (
      req.method === 'POST' &&
      (pathname === '/upload' || pathname === '/telegram-camera/upload')
    ) {
      try {
        const raw = await readBody(req, 8 * 1024 * 1024);
        if (!raw.length) {
          sendJson(res, 400, { ok: false, error: 'جەستەی داواکاری بەتاڵە (proxy/body)' });
          return;
        }
        const body = JSON.parse(raw.toString('utf8')) as UploadBody;

        const kind = normalizePhotoKind(body.kind);
        if (!kind) {
          sendJson(res, 400, { ok: false, error: 'جۆری وێنە نادروستە (before/after/attendance)' });
          return;
        }
        if (!body.branchId || !body.workId || !body.imageBase64) {
          sendJson(res, 400, { ok: false, error: 'داتای وێنە ناتەواوە' });
          return;
        }

        // Prefer signed URL token (works when Telegram leaves initData empty).
        // Fall back to Mini App initData when present.
        const camToken = String(body.camToken || '');
        let auth = camToken
          ? validateCameraToken(camToken, options.botToken, {
              branchId: body.branchId,
              workId: body.workId,
              kind,
            })
          : ({ ok: false, error: 'تۆکنی کامێرا ونە' } as const);

        if (!auth.ok) {
          const initData = String(
            req.headers['x-telegram-init-data'] || body.initData || ''
          );
          auth = validateWebAppInitData(initData, options.botToken);
        }
        if (!auth.ok) {
          sendJson(res, 401, {
            ok: false,
            error:
              auth.error ||
              'دڵنیابوونەوە سەرنەکەوت. «🔄 نوێکردنەوەی کامێرا» دابگرە و دووبارە هەوڵبدە.',
          });
          return;
        }

        if (!isApprovedPointMember(auth.userId)) {
          console.warn(`[camera] POST upload forbidden userId=${auth.userId} kind=${kind}`);
          sendJson(res, 403, {
            ok: false,
            error:
              'دەستگەیشتنت بۆ بۆتی پۆینت نییە — چاوەڕێی قبوڵکردنی خاوەن بکە یان /start بنێرە.',
          });
          return;
        }

        console.log(
          `[camera] POST upload userId=${auth.userId} kind=${kind} branch=${body.branchId} work=${body.workId} bytes≈${Math.round((body.imageBase64.length * 3) / 4)}`
        );

        const buffer = Buffer.from(body.imageBase64, 'base64');
        if (buffer.length < 1000) {
          sendJson(res, 400, { ok: false, error: 'وێنە زۆر بچووکە' });
          return;
        }

        const clientUploadId =
          typeof body.clientUploadId === 'string' && body.clientUploadId.trim()
            ? body.clientUploadId.trim().slice(0, 80)
            : null;
        const captureSource =
          body.captureSource === 'native' || body.captureSource === 'live'
            ? body.captureSource
            : null;
        const dir = ensurePhotosDir();
        const stamp = Date.now();
        const slotHint = clientUploadId ? clientUploadId.replace(/[^\w.-]/g, '').slice(0, 24) : String(stamp);
        const asAttendance = shouldHandleAsAttendanceUpload(kind, body.branchId, body.workId);
        const fileKind = asAttendance ? 'attendance' : kind;
        const localPath = path.join(dir, `${body.workId}-${fileKind}-${slotHint}.jpg`);
        fs.writeFileSync(localPath, buffer);

        // --- Daily attendance selfie (single photo; not take/active-task; not report group) ---
        // Also catches mis-tagged before/after uploads aimed at attendance titles.
        if (asAttendance) {
          const { localDate } = getZonedParts();
          if (isAttendanceDayClosed(localDate)) {
            const closed = attendanceDayClosedMessage(localDate);
            try {
              await options.api.sendMessage(auth.userId, closed, {
                reply_markup: pointHomeKeyboard({ userId: auth.userId }),
                track: { kind: 'attendance' },
              });
            } catch {
              // ignore DM failure
            }
            sendJson(res, 403, { ok: false, error: closed });
            return;
          }
          // Synthetic att branch is preferred; real attendance-title works are also accepted.
          if (
            body.branchId !== attendanceCameraBranchId() &&
            !findWork(body.branchId, body.workId)
          ) {
            sendJson(res, 400, { ok: false, error: 'ناسنامەی ئامادەبوون نادروستە' });
            return;
          }

          // Native <input capture> must prove the file is fresh — never accept gallery silently.
          if (captureSource === 'native') {
            const exifFromFile = parseExifDateTimeOriginal(buffer);
            const exifFromClient =
              typeof body.exifDateTimeOriginal === 'string' && body.exifDateTimeOriginal.trim()
                ? parseExifAsciiDate(body.exifDateTimeOriginal.trim()) ||
                  (() => {
                    const d = new Date(body.exifDateTimeOriginal!);
                    return Number.isNaN(d.getTime()) ? null : d;
                  })()
                : null;
            const freshness = assertCaptureFreshness({
              fileLastModified:
                typeof body.fileLastModified === 'number' ? body.fileLastModified : null,
              exifTakenAt: exifFromFile || exifFromClient,
            });
            if (!freshness.ok) {
              console.warn(
                `[camera] rejected stale native attendance upload userId=${auth.userId} reason=${freshness.reason}`
              );
              sendJson(res, 400, { ok: false, error: freshness.error });
              return;
            }
            if (
              body.fileLastModified == null &&
              !exifFromFile &&
              !exifFromClient
            ) {
              // No freshness signal at all — refuse rather than accept a possible gallery pick.
              sendJson(res, 400, {
                ok: false,
                error:
                  'نەتوانرا نوێیی وێنەکە پشتڕاست بکرێتەوە. دوگمەی «کردنەوەی کامێرای ئایفۆن» دابگرە و سێڵفی ئێستا بگرە.',
              });
              return;
            }
          }

          clearPointSession(auth.userId);
          // Name/username from the registered employee store (Telegram id), not the
          // camera token / Mini App body (token auth always had name "user").
          const identity = resolveEmployeeDisplayName(auth.userId, {
            username: auth.username,
            // initData may carry a real first+last; token auth leaves name empty.
            name: auth.name,
          });
          // Attendance time is always stamped by the server at upload (not EXIF / client clock).
          const recorded = recordAttendanceSelfie({
            userId: auth.userId,
            username: identity.username,
            name: identity.name,
            photoPath: localPath,
            clientUploadId,
            at: new Date(),
          });
          if (recorded.created || recorded.replaced) {
            void deliverAttendanceSelfie(options.api, recorded.completion).catch((error) => {
              console.error('[attendance] deliver after upload failed', error);
            });
          }
          const statusLine = recorded.completion.late
            ? 'دواکەوتوو تۆمارکرا (late).'
            : 'لە کاتدا تۆمارکرا (on time).';
          const msg = recorded.created
            ? `✅ سێڵفی ئامادەبوون وەرگیرا.\n${statusLine}`
            : recorded.replaced
              ? `✅ هەمان سێڵفی نوێکرایەوە.\n${statusLine}`
              : `ℹ️ پێشتر ئەمڕۆ ئامادەبوونت تۆمار کراوە.\n${statusLine}`;
          try {
            await options.api.sendMessage(auth.userId, msg, {
              reply_markup: pointHomeKeyboard({ userId: auth.userId }),
              track: { kind: 'attendance' },
            });
          } catch (error) {
            console.error('[attendance] ack DM failed', error);
          }
          // Always ask (or re-confirm) today's work branch — independent of tasks gate.
          // Group selfie delivery above is also ungated.
          void askAttendanceWorkBranch(options.api, auth.userId, {
            completion: recorded.completion,
          }).catch((error) => {
            console.error('[attendance] work-branch prompt after selfie failed', error);
          });
          sendJson(res, 200, {
            ok: true,
            kind: 'attendance',
            delivered: true,
            needMore: false,
            localDate,
            late: recorded.completion.late,
            created: recorded.created,
            replaced: recorded.replaced,
            message: msg,
          });
          return;
        }

        if (!canUseTasks(auth.userId)) {
          sendJson(res, 403, {
            ok: false,
            error: tasksDisabledEmployeeMessage(),
          });
          try {
            await options.api.sendMessage(auth.userId, tasksDisabledEmployeeMessage(), {
              reply_markup: pointHomeKeyboard({ userId: auth.userId }),
              track: { kind: 'attendance' },
            });
          } catch (error) {
            console.error('[camera] tasks-disabled notice failed', error);
          }
          return;
        }

        const saved = {
          fileId: `camera:${body.workId}:${kind}:${clientUploadId || stamp}`,
          localPath,
          uploadedAt: new Date().toISOString(),
          ...(clientUploadId ? { clientUploadId } : {}),
        };

        const result =
          kind === 'before'
            ? setBeforePhoto(body.branchId, body.workId, auth.userId, saved)
            : setAfterPhoto(body.branchId, body.workId, auth.userId, saved);

        const count =
          kind === 'before' ? result.work.beforePhotos.length : result.work.afterPhotos.length;
        const completed = result.work.status === 'completed';
        const canConfirm =
          kind === 'before'
            ? canConfirmBeforePhotos(result.work)
            : canConfirmAfterPhotos(result.work);
        const needMore = count < TASK_PHOTO_MAX && !completed;
        const progress = photoProgressLabel(count);

        if (kind === 'before') {
          setPointSession(auth.userId, {
            kind: 'await_before',
            branchId: result.branch.id,
            workId: result.work.id,
          });
        } else if (!completed) {
          setPointSession(auth.userId, {
            kind: 'await_after',
            branchId: result.branch.id,
            workId: result.work.id,
          });
        } else {
          clearPointSession(auth.userId);
        }

        const liveBase =
          resolveCameraPublicUrl(loadEnvKey) || options.publicBaseUrl;
        const cameraUrl = buildCameraUrl(liveBase, result.branch.id, result.work.id, kind, {
          userId: auth.userId,
          botToken: options.botToken,
        });

        const inlineMarkup =
          kind === 'before'
            ? pointBeforeProgressKeyboard(result.work, result.branch.id)
            : completed
              ? pointCompletedKeyboard(result.branch.id)
              : pointAfterProgressKeyboard(result.work, result.branch.id);

        const replyKeyboard =
          kind === 'before'
            ? needMore
              ? pointBeforeCameraKeyboard()
              : pointHomeKeyboard({ userId: auth.userId })
            : completed
              ? pointHomeKeyboard({ userId: auth.userId })
              : pointAfterCameraKeyboard();

        const caption =
          kind === 'before'
            ? [
                `✅ وێنەی پێش #${count}`,
                `پێشڕەوی: ${progress}`,
                `ئەرک: ${result.work.title}`,
                '',
                count < TASK_PHOTO_MIN
                  ? `هێشتا ${TASK_PHOTO_MIN - count} وێنەی تر پێویستە پێش «چالاککردن».`
                  : result.work.activatedAt
                    ? 'ژمێریار چالاکە. کاتێک کار تەواو بوو «تەواوبوونی ئەرک» دابگرە.'
                    : count < TASK_PHOTO_MAX
                      ? 'دەتوانیت وێنەی تر زیاد بکەیت، یان «چالاککردن» دابگرە.'
                      : 'گەیشتیتە زۆرترین — «چالاککردن» دابگرە.',
              ].join('\n')
            : completed
              ? [
                  `🏁 وێنەی دوای #${count} — ئەرک تەواوکرا / داخرا`,
                  `پێشڕەوی: ${progress}`,
                  `ئەرک: ${result.work.title}`,
                  `لق: ${result.branch.name}`,
                ].join('\n')
              : [
                  `✅ وێنەی دوای #${count}`,
                  `پێشڕەوی: ${progress}`,
                  `ئەرک: ${result.work.title}`,
                  '',
                  count < TASK_PHOTO_MIN
                    ? `هێشتا ${TASK_PHOTO_MIN - count} وێنەی تر پێویستە پێش تەواوکردن.`
                    : 'دەتوانیت وێنەی تر زیاد بکەیت، یان «تەواوکردن / داخستن» دابگرە.',
                ].join('\n');

        // Must deliver the image into Telegram chat — this is what the user views.
        let delivered = false;
        let deliverError: string | null = null;
        try {
          await options.api.sendPhoto(auth.userId, buffer, {
            filename: `${result.work.id}-${kind}-${count}.jpg`,
            caption,
            reply_markup: inlineMarkup,
            track: { kind: 'task' },
          });
          // Keep camera available while more photos are needed (fresh URL at send time).
          if (needMore) {
            await options.api.sendMessage(
              auth.userId,
              `کامێرا بۆ وێنەی ${kind === 'before' ? 'پێش' : 'دوای'}ی تر (${progress}) — دوگمەی خوارەوە:`,
              {
                reply_markup: pointCameraWebAppInline(cameraUrl, kind),
                track: { kind: 'task' },
              }
            );
          }
          await options.api.sendMessage(
            auth.userId,
            needMore
              ? 'یان «📷 کردنەوەی کامێرا» بۆ بەستەری نوێ:'
                : completed
                ? 'ئەرک تەواوکرا.'
                : kind === 'before'
                  ? result.work.activatedAt
                    ? 'ژمێریار چالاکە. کاتێک کار تەواو بوو «تەواوبوونی ئەرک» دابگرە.'
                    : 'ئێستا دەتوانیت «چالاککردن» دابگرە.'
                  : 'ئێستا دەتوانیت «تەواوکردن / داخستن» دابگرە.',
            { reply_markup: replyKeyboard, track: { kind: 'task' } }
          );
          delivered = true;
        } catch (error: any) {
          deliverError = error?.message || 'sendPhoto failed';
          console.error('[camera] sendPhoto failed:', deliverError);
          try {
            await options.api.sendPhoto(auth.userId, buffer, {
              filename: `${result.work.id}-${kind}-${count}.jpg`,
              caption,
            });
            await options.api.sendMessage(auth.userId, caption, { reply_markup: inlineMarkup });
            await options.api.sendMessage(auth.userId, 'بەردەوامبە:', { reply_markup: replyKeyboard });
            delivered = true;
            deliverError = null;
          } catch (retryError: any) {
            deliverError = retryError?.message || deliverError;
            console.error('[camera] sendPhoto retry failed:', deliverError);
          }
        }

        if (!delivered) {
          sendJson(res, 502, {
            ok: false,
            error:
              'وێنە پاشەکەوتکرا بەڵام نەگەیشتە چات. بۆت بکەوە (/start) و دووبارە بنێرە.\n' +
              (deliverError || ''),
            workId: result.work.id,
            kind,
            count,
          });
          return;
        }

        // After-photo completion → optional linked-group album (never fails the upload).
        if (kind === 'after' && completed) {
          try {
            await postCompletionAlbumToLinkedGroup(options.api, result.branch, result.work);
          } catch (error: any) {
            console.error('[camera] group album notify crashed:', error?.message || error);
          }
        }

        sendJson(res, 200, {
          ok: true,
          workId: result.work.id,
          kind,
          delivered: true,
          count,
          min: TASK_PHOTO_MIN,
          max: TASK_PHOTO_MAX,
          progress,
          needMore,
          canConfirm,
          completed,
        });
      } catch (error: any) {
        console.error('[camera] upload failed:', error?.message || error);
        sendJson(res, 400, { ok: false, error: error?.message || 'upload failed' });
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  // Guard/ngrok restarts can briefly leave :3099 occupied. Retry instead of
  // crashing the whole process (that kills Point/control polling).
  const listenWithRetry = (attempt = 1) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      if (error.code === 'EADDRINUSE' && attempt < 15) {
        console.error(
          `[camera] port ${options.port} in use — retry ${attempt}/15 in 500ms (not exiting pollers)`
        );
        setTimeout(() => listenWithRetry(attempt + 1), 500);
        return;
      }
      console.error('[camera] listen failed:', error);
    };
    const onListening = () => {
      server.off('error', onError);
      console.log(
        `Camera webapp listening on :${options.port} (public URL: ${options.publicBaseUrl})`
      );
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(options.port, '0.0.0.0');
  };
  listenWithRetry();

  return server;
}

export function resolveCameraPublicUrl(
  readEnv: (key: string) => string | null = (key) => process.env[key]?.trim() || null
): string | null {
  const explicit =
    httpsUrlFromEnvValue(readEnv('CAMERA_WEBAPP_URL')) ||
    httpsUrlFromEnvValue(readEnv('TELEGRAM_CAMERA_WEBAPP_URL')) ||
    null;
  if (explicit) return explicit;

  const erp = readEnv('ERP_PUBLIC_URL')?.replace(/\/$/, '');
  if (erp) return `${erp}/telegram-camera`;

  return null;
}
