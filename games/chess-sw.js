// Retired. Chess plays offline through this site's package worker (../sw.js), which downloads and
// checks every file Chess needs. This worker used to be registered for the whole games/ folder, where
// it answered every other game's pages with chess.html, and later for chess pages only, where it had
// only part of Chess's files. An installed copy now removes its own caches and unregisters itself,
// so the package worker serves Chess. It never touches another game's caches.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('chess-')).map(n => caches.delete(n)));
    await self.registration.unregister();
  })());
});
