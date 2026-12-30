// Keeps a full copy of the prayer book on the phone. The version changes whenever any file does.
const VERSION = 'prayer-book-1c1c8a79c3';
const FILES = ["app.js", "bible-books.json", "bible.json", "book.json", "calendar.js", "garamond-italic.woff2", "garamond.woff2", "holy-lessons.json", "icon-180.png", "icon-512.png", "index.html", "manifest.webmanifest", "offices.json", "plan.json", "propers.json", "psalter.json"];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION)
  .then(c => c.addAll(['./', ...FILES].map(f => new Request(f, { cache: 'reload' }))))
  .then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('prayer-book-') && k !== VERSION).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true }))
    .then(r => r || fetch(e.request).catch(() => e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
