// Shows the cooldown alerts sent by the Relay service (relay-worker/), even with the site closed.
self.addEventListener('install', () => self.skipWaiting());
// An alert takes the place of the last one for the same cooldown, and still pops up (renotify).
self.addEventListener('push', (e) => {
  const { title, body, url, tag } = e.data.json();
  e.waitUntil(self.registration.showNotification(title, { body, tag, renotify: true, icon: '/apple-touch-icon.png', data: { url } }));
});
// Opens the character.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow(e.notification.data.url));
});
