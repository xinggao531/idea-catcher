// Offline support: the app shell is cached so the app opens (and records notes)
// with no signal. Notes captured offline are filed by keywords and can be
// re-sorted with AI later from Account.

const CACHE = 'idea-catcher-v31';
const PLACES = 'places-1'; // the list of towns, kept by places.js itself
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'db.js',
  'ai.js',
  'sync.js',
  'settings.js',
  'sketch.js',
  'avatar.js',
  'theme.js',
  'dialog.js',
  'ui.js',
  'board.js',
  'projects.js',
  'related.js',
  'richtext.js',
  'pinboard.js',
  'places.js',
  'train.js',
  'privacy.html',
  'terms.html',
  'vendor/anthropic-sdk.js',
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/wordmark.png',
  'icons/wordmark-dark.png',
  'icons/train-1.png',
  'icons/train-2.png',
  'icons/train-3.png',
  'icons/train-4.png',
  'icons/train-5.png',
  'icons/train-6.png',
  'icons/train-7.png',
  'icons/train-8.png',
  'icons/train-9.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== PLACES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first for our own files (so updates show up), cache when offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Account and sync requests always go to the network, never the cache.
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.endsWith('/places.bin')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
