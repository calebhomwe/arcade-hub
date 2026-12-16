// Chess service worker: the game must open and be playable with no network.
// Network-first for the page itself so an edit is never masked by the cache (which also keeps the
// local test suite honest); cache-first for the static assets, which never change under their name.
const CACHE = 'chess-v2';
// Chess used to register this worker for the whole games/ folder. There it controlled every
// other game's page, cached each one as chess.html and served Chess in their place offline.
// chess.html now registers it for chess pages only. A copy still registered for games/ steps
// aside: it caches nothing, answers nothing and unregisters itself.
const BROAD = /\/games\/$/.test(self.registration.scope);
const CORE = [
  './chess.html',
  '../assets/offline-sdk/arcade-sdk.js', // the shared arcade SDK the page loads
  './chess.webmanifest',
  './assets/icons/chess-192.png',
  './assets/icons/chess-512.png',
  './chess-celebration.js', './chess-coach.js', './chess-personality.js', './chess-modes.js',
  './chess-sfx-bank.js', './chess-memes.js', './audio/memes/catalog.js',
  './audio/chess/manifest-natural.json',
  './assets/pieces/w_king.png', './assets/pieces/w_queen.png', './assets/pieces/w_rook.png',
  './assets/pieces/w_bishop.png', './assets/pieces/w_knight.png', './assets/pieces/w_pawn.png',
  './assets/pieces/b_king.png', './assets/pieces/b_queen.png', './assets/pieces/b_rook.png',
  './assets/pieces/b_bishop.png', './assets/pieces/b_knight.png', './assets/pieces/b_pawn.png'
];

self.addEventListener('install', event => {
  if (BROAD) { self.skipWaiting(); return; }
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // add individually so one missing file cannot fail the whole install
    await Promise.all(CORE.map(url => cache.add(url).catch(() => null)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  if (BROAD) { event.waitUntil(self.registration.unregister()); return; }
  event.waitUntil((async () => {
    const names = await caches.keys();
    // Every Pages site for this account shares one origin and one Cache Storage, so only
    // evict older Chess caches; other games' offline downloads must survive.
    await Promise.all(names.filter(n => n.startsWith('chess-') && n !== CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (BROAD) return;
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const isPage = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  if (isPage) {
    // Only chess.html is ever stored under chess.html.
    if (!/\/chess\.html$/.test(url.pathname)) return;
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put('./chess.html', fresh.clone());
        return fresh;
      } catch (e) {
        const cached = await caches.match('./chess.html');
        return cached || Response.error();
      }
    })());
    return;
  }
  // Stale-while-revalidate: serve the cached copy immediately (that is what makes offline work)
  // but refresh it in the background, so a deployed change reaches an installed client on its
  // next load instead of being pinned forever by a cache-first rule.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // one cache entry per file, not per query string, or every cache-busted request would
    // create a new entry and the original would stay stale forever
    const key = new URL(req.url);
    key.search = '';
    const cacheKey = key.toString();
    const hit = await cache.match(cacheKey);
    // revalidate with the server rather than letting the browser's own HTTP cache answer
    const network = fetch(req, { cache: 'no-cache' }).then(fresh => {
      if (fresh && fresh.ok && fresh.type === 'basic') cache.put(cacheKey, fresh.clone());
      return fresh;
    }).catch(() => null);
    if (hit) { event.waitUntil(network); return hit; }
    const fresh = await network;
    return fresh || Response.error();
  })());
});
