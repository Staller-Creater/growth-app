// Daybreak service worker: shows reminders sent by the server.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = {body: e.data ? e.data.text() : ''}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Daybreak', {
    body: d.body || '',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: d.tag || undefined,
    data: {url: d.url || 'dashboard.html'}
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const scope = new URL(self.registration.scope);
  let target = new URL((e.notification.data && e.notification.data.url) || 'dashboard.html', scope);
  if (target.origin !== scope.origin) target = new URL('dashboard.html', scope);   // never open another website
  const url = target.href;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope) && 'focus' in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
