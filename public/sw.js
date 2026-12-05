// Unicycle service worker: Web Push only (no offline caching). Registered after the user clicks "Enable push".
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'Unicycle', body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Unicycle', {
    body: data.body || '',
    icon: '/unicycle-logo.svg',
    badge: '/favicon.ico',
    data: { link: data.link || '/notifications' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/notifications';
  const url = new URL(link, self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    for (const w of wins) { if (w.url.startsWith(self.location.origin) && 'focus' in w) { w.navigate(url); return w.focus(); } }
    return clients.openWindow(url);
  }));
});
