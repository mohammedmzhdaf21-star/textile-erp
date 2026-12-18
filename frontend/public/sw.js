const SHELL_CACHE = 'textile-erp-shell-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.add('/').catch(() => undefined))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/telegram-camera')) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      try {
        const fresh = await fetch(event.request);
        if (fresh.ok && (event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/sw.js')) {
          await cache.put(event.request, fresh.clone());
          if (event.request.mode === 'navigate') {
            await cache.put('/', fresh.clone());
          }
        }
        return fresh;
      } catch {
        const cached =
          (await cache.match(event.request)) ||
          (event.request.mode === 'navigate' ? await cache.match('/') : undefined);
        if (cached) return cached;
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      }
    })()
  );
});
