// Do not retain health information or authenticated responses in browser caches.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>/medelife/i.test(k)).map(k=>caches.delete(k)));
    await self.clients.claim();
})()));
