// Shows the cooldown alerts sent by the Relay service (relay-worker/), even with the site closed.
self.addEventListener('install', () => self.skipWaiting());

// The character's current portrait, or the site's logo if it can't be found quickly. `tag` starts with
// their game and in-game ID. (iPhones always show the logo.)
async function face(tag) {
  try {
    const faces = await (await fetch('/faces.json', { signal: AbortSignal.timeout(5000) })).json();
    return faces[tag.split(' ', 2).join(' ')] ?? '/apple-touch-icon.png';
  } catch {
    return '/apple-touch-icon.png';
  }
}

// An alert takes the place of the last one for the same cooldown, and still pops up (renotify).
self.addEventListener('push', (e) => {
  const { title, body, url, tag } = e.data.json();
  e.waitUntil(face(tag).then((icon) => self.registration.showNotification(title, { body, tag, renotify: true, icon, data: { url } })));
});

// Opens the character.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow(e.notification.data.url));
});
