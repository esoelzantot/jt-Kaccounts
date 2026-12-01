/* Firebase Cloud Messaging service worker (also makes the app installable).
   The public web config arrives in the registration URL (?config=...), so no
   secrets or build step are needed here. */
let config = null;
try {
  config = JSON.parse(new URL(self.location.href).searchParams.get('config') || 'null');
} catch (e) {
  config = null;
}

// Only load FCM when push is configured; the worker must still install
// (for the PWA) when offline or when messaging isn't set up.
let fcmLoaded = false;
if (config && config.apiKey && config.messagingSenderId) {
  try {
    importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
    importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');
    fcmLoaded = true;
  } catch (e) {
    fcmLoaded = false;
  }
}

if (fcmLoaded) {
  firebase.initializeApp(config);
  const messaging = firebase.messaging();

  // Notification payloads (title/body + fcmOptions.link) are shown by the SDK
  // automatically while the app is in the background; this handles data-only ones.
  messaging.onBackgroundMessage((payload) => {
    if (payload.notification) return;
    const data = payload.data || {};
    self.registration.showNotification(data.title || 'Shipper Desk', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-72.png',
      data: { link: data.link || '/' },
    });
  });
}

self.addEventListener('notificationclick', (event) => {
  const link = (event.notification.data && (event.notification.data.link || (event.notification.data.FCM_MSG && event.notification.data.FCM_MSG.fcmOptions && event.notification.data.FCM_MSG.fcmOptions.link))) || '/';
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          c.navigate(link);
          return c.focus();
        }
      }
      return clients.openWindow(link);
    }),
  );
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
