// Service Worker for SQUALL PWA Web Push Notifications & Calls

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Push Notification Handler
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

// Notification Click Handler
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
