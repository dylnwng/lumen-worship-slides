/* sw.js — offline cache for the app shell.

   A presentation app that dies when the wifi drops mid-service is worse than
   useless, so every file needed to run is cached on first visit and served
   from cache afterwards. Songs and backgrounds already live in the browser's
   own storage, so once this is installed the whole app works with the network
   unplugged.

   Note: service workers only run over http(s). Opening index.html directly
   from disk skips this entirely (and that's fine — local files can't go
   offline). Use start.command to get the real thing. */

const VERSION = 'lumen-v1.13.0';
const SHELL = [
  './',
  './index.html',
  './audience.html',
  './css/app.css',
  './css/slide.css',
  './js/parse.js',
  './js/api.js',
  './js/livelink.js',
  './js/media.js',
  './js/scenes.js',
  './js/store.js',
  './js/render.js',
  './js/present.js',
  './js/share.js',
  './js/sync.js',
  './js/listen.js',
  './stage.html',
  './js/scripture.js',
  './js/dragsort.js',
  './js/undo.js',
  './js/app.js',
  './manifest.webmanifest',
  './icon.svg',
  './scenes/sunrise-lake.jpg',
  './scenes/misty-forest.jpg',
  './scenes/mountain-mist.jpg',
  './scenes/forest-light.jpg',
  './scenes/ocean-calm.jpg',
  './scenes/golden-field.jpg',
  './scenes/dusk-sky.jpg',
  './scenes/still-water.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      // addAll fails the whole install if any one file 404s, so take them
      // one at a time and let the rest succeed.
      .then((cache) => Promise.all(SHELL.map((url) =>
        cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  // Webfonts: cache opportunistically, never block on them.
  if (!sameOrigin) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => hit))
    );
    return;
  }

  // App shell: network first, cache as the fallback.
  //
  // Cache-first would be faster, but it served stale code whenever a file
  // changed — the `?v=` query on the script tags can't fix that, because a
  // cache lookup that ignores the query matches the old copy, and one that
  // respects it misses every cached file when offline. Network-first keeps
  // edits taking effect immediately and still works with the wifi unplugged,
  // which is the only thing the cache is really here for.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        // Offline. Try the exact URL, then the same file without its ?v=,
        // then — for a page navigation — the app shell itself.
        caches.match(req)
          .then((hit) => hit || caches.match(req, { ignoreSearch: true }))
          .then((hit) => {
            if (hit) return hit;
            if (req.mode === 'navigate') return caches.match('./index.html');
            return Response.error();
          })
      )
  );
});
