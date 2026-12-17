// Service Worker for SQUALL PWA: App-Shell-Cache & Web Push Notifications

const CACHE_NAME = 'squall-shell-v2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/site.webmanifest',
  '/favicon.svg',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/logo-light.svg',
  '/logo-dark.svg',
  '/vendor/simplewebauthn-browser.js'
];

// --- App-Shell vorinstallieren ---
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(APP_SHELL.map(async (url) => {
      try {
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (response && response.ok) await cache.put(url, response);
      } catch (e) {}
    }));
    await self.skipWaiting();
  })());
});

// --- Alte Caches entfernen ---
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('squall-shell-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

// --- Fetch: nur statische eigene Dateien cachen, niemals API- oder Nachrichtendaten ---
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws' || url.pathname === '/sw.js') return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === 'basic') {
        try {
          await cache.put(request, response.clone());
        } catch (e) {}
      }
      return response;
    } catch (err) {
      const cached = await cache.match(request);
      if (cached) return cached;

      if (request.mode === 'navigate') {
        const shell = (await cache.match('/index.html')) || (await cache.match('/'));
        if (shell) return shell;
      }

      return new Response('SQUALL ist offline. Bitte prüfe deine Internetverbindung.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});

// --- Push Notification Handler ---
self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: 'SQUALL', body: event.data.text() };
    }
  }

  const notificationType = data.type || 'message';
  let title = data.title || 'SQUALL';
  let body = data.body || 'Neue Nachricht erhalten';
  let options = {
    body: body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: data
  };

  if (notificationType === 'call') {
    title = data.title || 'SQUALL Anruf';
    body = data.body || 'Eingehender Anruf...';
    options.body = body;
    options.vibrate = [300, 100, 300, 100, 300, 100, 300];
    options.requireInteraction = true;
    options.tag = 'squall-call';
    options.renotify = true;
  } else if (notificationType === 'contact') {
    title = data.title || 'SQUALL';
    body = data.body || 'Neuer Kontakt hat sich verbunden';
    options.body = body;
    options.vibrate = [100, 50, 100];
    options.tag = 'squall-contact';
  } else {
    // Standard message
    options.vibrate = [100, 50, 100];
    options.tag = 'squall-message';
  }

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// --- Notification Click Handler ---
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const urlToOpen = new URL('/', self.location.origin).href;

  const promiseChain = self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true
  }).then((windowClients) => {
    for (let i = 0; i < windowClients.length; i++) {
      const client = windowClients[i];
      if (client.url === urlToOpen && 'focus' in client) {
        return client.focus();
      }
    }
    if (self.clients.openWindow) {
      return self.clients.openWindow(urlToOpen);
    }
  });

  event.waitUntil(promiseChain);
});
