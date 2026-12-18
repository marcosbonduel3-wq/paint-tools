/* Caches the app files so TraceView and PaintRef start without a network once they have been opened. */
const CACHE = 'tvpr-v2';
const FILES = ['./', 'index.html', 'traceview.html', 'paintref.html', 'traceview.webmanifest', 'paintref.webmanifest', 'css/common.css',
  'js/core-trace.js', 'js/core-paint.js', 'js/core-3d.js', 'js/core-model.js', 'js/core-shapes.js', 'js/ui.js', 'js/traceview.js', 'js/paintref.js',
  'icons/traceview-180.png', 'icons/traceview-192.png', 'icons/traceview-512.png', 'icons/paintref-180.png', 'icons/paintref-192.png', 'icons/paintref-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FILES.map((f) => c.add(f).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); return r; }).catch(() => caches.match(e.request)));
});
