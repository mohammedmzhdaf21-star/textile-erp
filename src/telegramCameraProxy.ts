import http from 'http';
import { Request, Response, NextFunction } from 'express';

/**
 * Reverse-proxy the Telegram before-photo camera Mini App
 * (hosted by telegram-bot on CAMERA_PORT) under /telegram-camera
 * so it can use the ERP public HTTPS URL.
 *
 * Mount this BEFORE express.json()/urlencoded() so POST /upload
 * bodies are not consumed before they are forwarded.
 */
export function telegramCameraProxy(req: Request, res: Response, next: NextFunction) {
  const port = process.env.CAMERA_PORT || '3099';
  const pathAndQuery = req.url || '/';

  // Drop ERP helmet frame locks so Telegram Mini App can open in WebView.
  res.removeHeader('X-Frame-Options');
  res.removeHeader('Content-Security-Policy');
  res.removeHeader('Cross-Origin-Opener-Policy');
  res.removeHeader('Cross-Origin-Resource-Policy');
  res.removeHeader('Origin-Agent-Cluster');

  const headers: http.OutgoingHttpHeaders = { ...req.headers, host: `127.0.0.1:${port}` };
  // Let Node recompute length when we may rewrite the body.
  delete headers['content-length'];
  delete headers['Content-Length'];

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port,
      path: pathAndQuery,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      const outHeaders = { ...proxyRes.headers };
      delete outHeaders['x-frame-options'];
      res.writeHead(proxyRes.statusCode || 502, outHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (error) => {
    if (!res.headersSent) {
      res.status(502).json({
        ok: false,
        error: 'Camera webapp is not running (start textile-telegram-bot)',
        detail: error.message,
      });
    } else {
      next(error);
    }
  });

  // If a body parser already ran (mis-ordered middleware), re-serialize.
  const parsed = (req as Request & { body?: unknown }).body;
  if (parsed && typeof parsed === 'object' && Object.keys(parsed as object).length > 0) {
    const payload = Buffer.from(JSON.stringify(parsed));
    proxyReq.setHeader('Content-Type', 'application/json');
    proxyReq.setHeader('Content-Length', String(payload.length));
    proxyReq.end(payload);
    return;
  }

  req.pipe(proxyReq);
}
