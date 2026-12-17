// Service Worker for SQUALL PWA: App-Shell-Cache, Web Push & Benachrichtigungen

const CACHE_NAME = 'squall-shell-v4';
const APP_ROUTE_PATHS = ['/', '/index.html', '/support', '/chat', '/admin/dashboard'];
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

function isAppRoute(pathname) {
  return APP_ROUTE_PATHS.includes(pathname);
}

function isAppClientUrl(urlString) {
  try {
    const u = new URL(urlString);
    return u.origin === self.location.origin && isAppRoute(u.pathname);
  } catch (e) {
    return false;
  }
}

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

  // Navigationen (inkl. Shortcut- und Share-Target-URLs mit Query) immer frisch laden.
  // Nur echte App-Routen dürfen die Offline-Shell unter /index.html ersetzen –
  // Rechtsseiten & Co. dürfen den Offline-Start der App nicht überschreiben.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok && isAppRoute(url.pathname)) {
          const cache = await caches.open(CACHE_NAME);
          try { await cache.put('/index.html', response.clone()); } catch (e) {}
        }
        return response;
      } catch (err) {
        const cache = await caches.open(CACHE_NAME);
        const shell = (await cache.match('/index.html')) || (await cache.match('/'));
        if (shell) return shell;
        return new Response('SQUALL ist offline. Bitte prüfe deine Internetverbindung.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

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

      return new Response('SQUALL ist offline. Bitte prüfe deine Internetverbindung.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});

// --- Benachrichtigungs-Bausteine ---
function buildNotificationPayload(data) {
  const type = data.type || 'message';
  const chatNumber = String(data.chat_number || data.sender_number || '').trim();

  const targetUrl = new URL('/', self.location.origin);
  if (chatNumber) {
    targetUrl.searchParams.set('chat', chatNumber);
  } else if (data.url) {
    try {
      const parsed = new URL(data.url, self.location.origin);
      if (parsed.origin === self.location.origin) targetUrl.href = parsed.href;
    } catch (e) {}
  }

  let title = data.title || 'SQUALL';
  let body = data.body || 'Neue Nachricht';
  if (type === 'call') {
    title = data.title || 'SQUALL Anruf';
    body = data.body || 'Eingehender Anruf...';
  } else if (type === 'contact') {
    title = data.title || 'SQUALL';
    body = data.body || 'Neuer Kontakt hat sich verbunden';
  } else if (type === 'message') {
    title = data.title || data.sender_name || 'SQUALL';
    body = data.body || 'Neue Nachricht';
  }

  const tag = type === 'call'
    ? 'squall-call'
    : type === 'contact'
      ? 'squall-contact'
      : `squall-chat-${chatNumber || 'message'}`;

  const options = {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag,
    data: { ...data, chat_number: chatNumber || null, type, url: targetUrl.href },
    dir: 'auto',
    lang: 'de'
  };

  if (type === 'call') {
    options.vibrate = [300, 100, 300, 100, 300, 100, 300];
    options.requireInteraction = true;
    options.renotify = true;
    options.actions = [{ action: 'open', title: 'Öffnen' }];
  } else if (type === 'contact') {
    options.vibrate = [100, 50, 100];
    options.renotify = true;
    options.actions = [{ action: 'open', title: 'Öffnen' }];
  } else {
    options.vibrate = [100, 50, 100];
    options.renotify = true;
    options.actions = [{ action: 'open', title: 'Chat öffnen' }];
  }

  return { title, options, type };
}

// --- Push Notification Handler ---
self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: 'SQUALL', body: event.data.text(), type: 'message' };
    }
  }

  event.waitUntil((async () => {
    const { title, options, type } = buildNotificationPayload(data || {});

    // Ist die App sichtbar, entscheidet die Seite selbst (z. B. aktiver Chat vs. anderer Chat),
    // ob eine Benachrichtigung erscheint. So gibt es keine doppelten oder störenden Hinweise.
    if (type === 'message') {
      try {
        const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const visible = windowClients.filter((client) => client.visibilityState === 'visible' && isAppClientUrl(client.url));
        if (visible.length) {
          for (const client of visible) {
            try { client.postMessage({ type: 'squall-push', payload: options.data }); } catch (e) {}
          }
          return;
        }
      } catch (e) {}
    }

    await self.registration.showNotification(title, options);

    // Dezenter Hinweis am App-Symbol, bis die App den echten Zähler setzt.
    try {
      if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
        await self.navigator.setAppBadge();
      }
    } catch (e) {}
  })());
});

// --- Notification Click Handler ---
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const chatNumber = String(data.chat_number || data.chatNumber || '').trim();

  let targetUrl = new URL('/', self.location.origin);
  try {
    if (data.url) {
      const parsed = new URL(data.url, self.location.origin);
      if (parsed.origin === self.location.origin) targetUrl.href = parsed.href;
    }
  } catch (e) {}
  if (chatNumber && !targetUrl.searchParams.get('chat')) {
    targetUrl.searchParams.set('chat', chatNumber);
  }

  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Nur echte App-Fenster fokussieren – Rechtsseiten kennen den Chat-Listener nicht.
    const appClients = windowClients.filter((client) => isAppClientUrl(client.url));
    const existing = appClients.find((client) => client.visibilityState === 'visible') || appClients[0];
    if (existing) {
      try { await existing.focus(); } catch (e) {}
      if (chatNumber) {
        try { existing.postMessage({ type: 'squall-open-chat', chatNumber }); } catch (e) {}
      }
      return;
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetUrl.href);
    }
  })());
});
