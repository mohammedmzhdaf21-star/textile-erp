import http from 'http';
import { Request, Response, NextFunction } from 'express';

/**
 * Reverse-proxy the Telegram before-photo camera Mini App
 * (hosted by telegram-bot on CAMERA_PORT) under /telegram-camera
 * so it can use the ERP public HTTPS URL.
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
  delete headers['content-length'];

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

  req.pipe(proxyReq);
}
