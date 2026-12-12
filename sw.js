// Offline support. The site files are stored on the first visit so every page opens without a connection.
// Site files and data: network first (online visitors always get the newest version), stored copy when offline.
// Dictionary shards: the stored copy first, refreshed in the background; kept only for words someone opened.
// Fonts: stored the first time the browser asks for them.
// tools/build-sw.mjs writes the PRECACHE list and the SITE version; run it before every deploy.

const SITE = 'ct2you-site-5997d60fe8';            // tools/build-sw.mjs sets the version
const DICT = 'ct2you-dict-v1';
const FONTS = 'ct2you-fonts-v1';
const DICT_MAX = 400;          // shards kept on the device; the oldest go first
const NETWORK_WAIT = 4000;     // on a slow connection, show the stored copy after this many ms

// PRECACHE:START
const PRECACHE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon.svg',
  'icons/maskable-512.png',
  'css/base.css',
  'css/components.css',
  'css/home.css',
  'css/mascot.css',
  'css/tokens.css',
  'css/views.css',
  'js/app.js',
  'js/bands.js',
  'js/components.js',
  'js/data.js',
  'js/dict-filters.js',
  'js/dict.js',
  'js/flashcards.js',
  'js/i18n.js',
  'js/mascot.js',
  'js/offline.js',
  'js/patterns-core.js',
  'js/pron.js',
  'js/speech.js',
  'js/srs.js',
  'js/store.js',
  'js/util.js',
  'js/views/credits.js',
  'js/views/dict.js',
  'js/views/glossary.js',
  'js/views/grammar.js',
  'js/views/home.js',
  'js/views/journey.js',
  'js/views/path.js',
  'js/views/patterns.js',
  'js/views/practice.js',
  'js/views/talk.js',
  'data/dialogues.json',
  'data/dict-en-extra.json',
  'data/grammar.json',
  'data/patterns.json',
  'data/terms.json',
  'dict/meta.json',
];
// PRECACHE:END

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SITE);
    // cache: 'reload' skips the browser's HTTP cache, so the stored copy is the current file.
    await cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SITE, DICT, FONTS]);
    for (const key of await caches.keys()) if (key.startsWith('ct2you-') && !keep.has(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === 'https://fonts.googleapis.com') { event.respondWith(staleWhileRevalidate(req, FONTS)); return; }
  if (url.origin === 'https://fonts.gstatic.com') { event.respondWith(cacheFirst(req, FONTS)); return; }
  if (url.origin !== self.location.origin) return;

  const scope = new URL(self.registration.scope);
  const path = url.pathname.slice(scope.pathname.length);
  if (path.startsWith('dict/') && path !== 'dict/meta.json') { event.respondWith(dictShard(req)); return; }
  event.respondWith(networkFirst(req, req.mode === 'navigate'));
});

/** Newest from the network, stored for later; the stored copy when the network fails or is too slow. */
async function networkFirst(req, isPage) {
  const cache = await caches.open(SITE);
  const network = fetch(req).then((res) => {
    if (res.ok) cache.put(isPage ? 'index.html' : stripSearch(req), res.clone());
    return res;
  });
  network.catch(() => {});   // handled below; keeps a late failure from being reported as unhandled
  const stored = () => cache.match(isPage ? 'index.html' : stripSearch(req));
  try {
    return await Promise.race([network, timeout(NETWORK_WAIT).then(async () => (await stored()) ?? network)]);
  } catch {
    return (await stored()) ?? Response.error();
  }
}

/** Dictionary shards rarely change: answer from the device, refresh in the background. */
async function dictShard(req) {
  const cache = await caches.open(DICT);
  const key = stripSearch(req);
  const stored = await cache.match(key);
  const network = fetch(req).then(async (res) => {
    if (res.ok) {
      await cache.put(key, res.clone());
      trim(cache);
    }
    return res;
  });
  if (stored) {
    network.catch(() => {});
    return stored;
  }
  return network;
}

async function staleWhileRevalidate(req, name) {
  const cache = await caches.open(name);
  const stored = await cache.match(req);
  const network = fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  if (stored) {
    network.catch(() => {});
    return stored;
  }
  return network;
}

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const stored = await cache.match(req);
  if (stored) return stored;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - DICT_MAX; i++) await cache.delete(keys[i]);
}

const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function stripSearch(req) {
  const url = new URL(req.url);
  url.search = '';
  return url.href;
}
