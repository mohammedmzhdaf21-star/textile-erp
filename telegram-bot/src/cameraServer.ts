import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramApi } from './api.js';
import { ensurePhotosDir, setBeforePhoto } from './erakekan.js';
import { clearPointSession } from './sessions.js';
import { validateWebAppInitData } from './webappAuth.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(rootDir, 'public', 'camera');

type UploadBody = {
  branchId?: string;
  workId?: string;
  kind?: string;
  imageBase64?: string;
};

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

export function buildBeforeCameraUrl(
  publicBaseUrl: string,
  branchId: string,
  workId: string
): string {
  const base = publicBaseUrl.replace(/\/$/, '');
  const url = new URL(base.includes('://') ? base : `https://${base}`);
  // Trailing slash so relative fetch('./upload') stays under /telegram-camera/
  if (!url.pathname.endsWith('/')) {
    url.pathname = `${url.pathname}/`;
  }
  url.searchParams.set('branchId', branchId);
  url.searchParams.set('workId', workId);
  return url.toString();
}

export function startCameraServer(options: CameraServerOptions): http.Server {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Telegram-Init-Data');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    // Telegram WebView friendly CSP (must allow framing by Telegram)
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self' https://telegram.org; script-src 'self' 'unsafe-inline' https://telegram.org; style-src 'self' 'unsafe-inline'; media-src 'self' blob: mediastream:; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors https://web.telegram.org https://telegram.org 'self'"
    );
    res.removeHeader('X-Frame-Options');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      (pathname === '/' || pathname === '/index.html')
    ) {
      const filePath = path.join(publicDir, 'index.html');
      const html = fs.readFileSync(filePath);
      res.writeHead(200, {
        'Content-Type': contentTypeFor(filePath),
        'Content-Length': html.length,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(html);
      return;
    }

    if (req.method === 'POST' && pathname === '/upload') {
      try {
        const raw = await readBody(req, 8 * 1024 * 1024);
        if (!raw.length) {
          sendJson(res, 400, { ok: false, error: 'جەستەی داواکاری بەتاڵە (proxy/body)' });
          return;
        }
        const body = JSON.parse(raw.toString('utf8')) as UploadBody & { initData?: string };

        // Prefer header; fall back to body for WebViews that strip custom headers.
        const initData = String(
          req.headers['x-telegram-init-data'] || body.initData || ''
        );
        const auth = validateWebAppInitData(initData, options.botToken);
        if (!auth.ok) {
          sendJson(res, 401, { ok: false, error: auth.error });
          return;
        }

        if (body.kind !== 'before') {
          sendJson(res, 400, { ok: false, error: 'تەنها وێنەی پێش لەم پەڕەیە قبوڵە' });
          return;
        }
        if (!body.branchId || !body.workId || !body.imageBase64) {
          sendJson(res, 400, { ok: false, error: 'داتای وێنە ناتەواوە' });
          return;
        }

        const buffer = Buffer.from(body.imageBase64, 'base64');
        if (buffer.length < 1000) {
          sendJson(res, 400, { ok: false, error: 'وێنە زۆر بچووکە' });
          return;
        }

        const dir = ensurePhotosDir();
        const localPath = path.join(dir, `${body.workId}-before.jpg`);
        fs.writeFileSync(localPath, buffer);

        const saved = {
          fileId: `camera:${body.workId}:${Date.now()}`,
          localPath,
          uploadedAt: new Date().toISOString(),
        };

        const result = setBeforePhoto(body.branchId, body.workId, auth.userId, saved);
        clearPointSession(auth.userId);

        const checkDoneMarkup = {
          inline_keyboard: [
            [
              {
                text: '✔️ پشکنینی تەواو',
                callback_data: `p:d:${result.branch.id}:${result.work.id}`,
              },
            ],
          ],
        };

        // Deliver the actual photo into chat so the user can see it.
        try {
          await options.api.sendPhoto(auth.userId, buffer, {
            filename: `${result.work.id}-before.jpg`,
            caption: [
              '✅ وێنەی پێش (کامێرا)',
              `ئەرک: ${result.work.title}`,
              '',
              'ئێستا «پشکنینی تەواو» دابگرە، پاشان وێنەی دوای بنێرە.',
            ].join('\n'),
            reply_markup: checkDoneMarkup,
          });
        } catch {
          // Fallback text if sendPhoto fails (e.g. user never /start'ed the bot).
          try {
            await options.api.sendMessage(
              auth.userId,
              [
                '✅ وێنەی پێش تۆمارکرا.',
                `ئەرک: ${result.work.title}`,
                '',
                'ئێستا «پشکنینی تەواو» دابگرە، پاشان وێنەی دوای بنێرە.',
              ].join('\n'),
              { reply_markup: checkDoneMarkup }
            );
          } catch {
            // Private chat may be blocked until the user opens the bot once.
          }
        }

        sendJson(res, 200, { ok: true, workId: result.work.id });
      } catch (error: any) {
        sendJson(res, 400, { ok: false, error: error?.message || 'upload failed' });
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  server.listen(options.port, '0.0.0.0', () => {
    console.log(`Camera webapp listening on :${options.port} (public URL: ${options.publicBaseUrl})`);
  });

  return server;
}

export function resolveCameraPublicUrl(
  readEnv: (key: string) => string | null = (key) => process.env[key]?.trim() || null
): string | null {
  const explicit =
    readEnv('CAMERA_WEBAPP_URL') ||
    readEnv('TELEGRAM_CAMERA_WEBAPP_URL') ||
    null;
  if (explicit) return explicit.replace(/\/$/, '');

  const erp = readEnv('ERP_PUBLIC_URL')?.replace(/\/$/, '');
  if (erp) return `${erp}/telegram-camera`;

  return null;
}
