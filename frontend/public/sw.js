const SHELL_CACHE = 'textile-erp-shell-v18';
const DB_NAME = 'textile-erp-offline';
const DB_VERSION = 3;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.add('/').catch(() => undefined))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())
  );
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
          if (event.request.mode === 'navigate') await cache.put('/', fresh.clone());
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

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('responses')) db.createObjectStore('responses', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('logins')) db.createObjectStore('logins', { keyPath: 'email' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function storeRequest(storeName, mode, run) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const request = run(tx.objectStore(storeName));
        let result;
        request.onsuccess = () => {
          result = request.result;
        };
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      })
  );
}

function sendUrl(storedUrl, params) {
  const withApi = storedUrl.startsWith('/api') ? storedUrl : `/api${storedUrl.startsWith('/') ? storedUrl : `/${storedUrl}`}`;
  const path = withApi.split('?')[0];
  if (!params || typeof params !== 'object') return path;
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    query.set(key, String(value));
  });
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

async function refreshToken(refreshToken) {
  if (!refreshToken) return null;
  const response = await fetch('/api/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!response.ok) return null;
  const data = await response.json();
  return data.accessToken || null;
}

async function sendEntry(entry, auth, retried) {
  const method = String(entry.method || 'POST').toUpperCase();
  const foreign = Boolean(entry.accessToken);
  const token = entry.accessToken || auth?.accessToken;
  if (!token) throw new Error('Sign-in expired');
  const response = await fetch(sendUrl(entry.url, entry.params), {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Idempotency-Key': entry.id,
    },
    body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(entry.body ?? {}),
  });
  if (response.status === 401 && !retried) {
    const nextToken = await refreshToken(entry.refreshToken || auth?.refreshToken);
    if (!nextToken) throw new Error('Sign-in expired');
    if (foreign) {
      entry = { ...entry, accessToken: nextToken };
      await storeRequest('queue', 'readwrite', (store) => store.put(entry));
      return sendEntry(entry, auth, true);
    }
    const next = { ...(auth || {}), key: 'auth', accessToken: nextToken };
    await storeRequest('meta', 'readwrite', (store) => store.put(next));
    return sendEntry(entry, next, true);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || data?.message || `Request failed (${response.status})`);
  }
}

async function flushQueue() {
  const run = async () => {
    const auth = (await storeRequest('meta', 'readonly', (store) => store.get('auth'))) || {};
    const queued = (await storeRequest('queue', 'readonly', (store) => store.getAll())) || [];
    if (!auth.accessToken && !queued.some((entry) => entry.accessToken && !entry.error)) return;
    queued.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const entry of queued) {
      if (entry.error) continue;
      try {
        await sendEntry(entry, auth);
      } catch (error) {
        if (error instanceof TypeError) return;
        await storeRequest('queue', 'readwrite', (store) => store.put({ ...entry, error: error.message || 'Send failed' }));
        continue;
      }
      await storeRequest('queue', 'readwrite', (store) => store.delete(entry.id));
      const clients = await self.clients.matchAll({ includeUncontrolled: true });
      clients.forEach((client) => client.postMessage({ type: 'sent', id: entry.id, url: entry.url }));
    }
  };

  if (self.navigator?.locks?.request) {
    await self.navigator.locks.request('textile-erp-flush', { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      await run();
    });
    return;
  }
  await run();
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'flush') {
    event.waitUntil(flushQueue().catch(() => undefined));
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'textile-erp-flush') {
    event.waitUntil(flushQueue().catch(() => undefined));
  }
});

function isIncomingCallUrl(url) {
  return String(url || '').includes('incoming-call');
}

function isApplePhone() {
  return /iPhone|iPad|iPod/.test(self.navigator.userAgent || '');
}

async function openIncomingCallScreen(callUrl, payload) {
  const absoluteUrl = new URL(callUrl, self.location.origin).href;
  const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windowClients) {
    client.postMessage({ type: 'shop-open-call', url: callUrl, payload });
    try {
      if (isIncomingCallUrl(client.url)) {
        try {
          if ('focus' in client) await client.focus();
        } catch {
          // The call screen is already open even if the phone keeps another app in front.
        }
        return true;
      }
      if ('navigate' in client) {
        const navigated = await client.navigate(absoluteUrl);
        if (navigated) {
          try {
            if ('focus' in navigated) await navigated.focus();
          } catch {
            // The call screen can still open in the existing shop window.
          }
          return true;
        }
      }
    } catch {
      // A closed or background phone may refuse to move the old shop page.
    }
  }
  try {
    const opened = await self.clients.openWindow(absoluteUrl);
    return Boolean(opened);
  } catch {
    return false;
  }
}

async function showIncomingCallNotification(title, body, payload, callUrl) {
  const notification = {
    body,
    icon: '/incoming-call-screen.png',
    badge: '/kutali-mzhda-logo.jpg',
    image: payload.image || '/incoming-call-screen.png',
    tag: payload.tag || 'textile-erp',
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [500, 180, 500, 180, 500, 180, 500, 900],
    actions: [
      { action: 'decline', title: 'Decline' },
      { action: 'answer', title: 'Answer' },
    ],
    data: { url: callUrl, callId: payload.callId || '' },
  };
  try {
    await self.registration.showNotification(title, notification);
  } catch {
    delete notification.image;
    delete notification.actions;
    await self.registration.showNotification(title, notification);
  }
}

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload = {};
      try {
        payload = event.data ? event.data.json() : {};
      } catch {
        payload = { title: 'Textile ERP', body: event.data ? event.data.text() : '' };
      }
      const title = payload.title || 'Incoming call';
      const body = payload.body || 'Tailor, come to sales';
      const callUrl = payload.url || '/incoming-call.html';
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      clients.forEach((client) => client.postMessage({ type: 'shop-push', payload }));
      const shopInFront = clients.some(
        (client) =>
          String(client.url || '').startsWith(self.location.origin) &&
          client.visibilityState === 'visible' &&
          client.focused
      );
      if (!shopInFront) {
        await openIncomingCallScreen(callUrl, payload);
      }
      // A locked or closed phone can keep a hidden shop window. Moving that window
      // does not put the dark call screen on the closed screen, so the call still
      // has to appear there. iPhone also turns notifications off if a push shows nothing.
      if (!shopInFront || isApplePhone()) {
        const existing = await self.registration.getNotifications();
        existing.forEach((notification) => {
          if (String(notification.tag || '').startsWith('tailor-call-') && notification.tag !== payload.tag) {
            notification.close();
          }
        });
        await showIncomingCallNotification(title, body, payload, callUrl);
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || '/incoming-call.html';
  const callId = event.notification.data?.callId || '';
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (event.action === 'decline') {
        clients.forEach((client) => client.postMessage({ type: 'shop-call-decline', callId }));
        if (clients.length === 0) {
          try {
            await self.clients.openWindow(target);
          } catch {
            // The tailor can open the shop and decline from the incoming call screen.
          }
        }
        return;
      }
      await openIncomingCallScreen(target, { callId });
    })()
  );
});
