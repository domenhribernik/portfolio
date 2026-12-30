// views/midva: notifications only. No caching, so nobody ever sees an old moment.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* let network handle */ });

const pages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then((all) => all.filter((page) => page.url.startsWith(self.registration.scope)));

self.addEventListener('push', (event) => {
    let sent = {};
    try { sent = event.data.json().notification ?? {}; } catch { /* still has to show something */ }
    event.waitUntil(Promise.all([
        // iOS 18.4 and later has already read the message itself, shows it when we
        // do not, and opens the right page on a tap without waking this file. Every
        // other browser needs it shown here, and Safari stops notifying a site that
        // ever skips one.
        event.notification ? null : self.registration.showNotification(sent.title || 'Something arrived', {
            tag: sent.tag, icon: 'icon-192.png', data: { url: sent.navigate },
        }),
        // Someone looking at the page right now sees it arrive.
        pages().then((open) => open.forEach((page) => page.postMessage({ type: 'arrived' }))),
    ]));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    // Only ever our own page, whatever the message said.
    let id = '';
    try { id = new URL(event.notification.data.url).searchParams.get('moment') ?? ''; } catch { /* just open it */ }
    const query = /^\d+$/.test(id) ? `?moment=${id}` : '';
    event.waitUntil(pages().then(async ([page]) => {
        if (!page) return self.clients.openWindow(self.registration.scope + query);
        await page.focus().catch(() => {});
        page.postMessage({ type: 'open', id: Number(id) });
    }));
});
