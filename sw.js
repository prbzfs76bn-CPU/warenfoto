/* Service Worker: App-Dateien offline verfügbar halten. Server-Anfragen (Google) werden nicht abgefangen. */
var CACHE = 'warenfoto-v3';
var DATEIEN = ['./', 'index.html', 'app.css?v=2', 'app.js?v=2', 'pa.js?v=2', 'config.js?v=2', 'zxing-reader.js?v=3.1.9', 'zxing_reader.wasm?v=3.1.9', 'manifest.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'favicon.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(DATEIEN); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  var wasm = r.url.indexOf('.wasm') > -1;
  if (wasm) { e.respondWith(caches.match(r).then(function (t) { return t || fetch(r); })); return; }
  // Netz zuerst (immer aktuelle Version), sonst Zwischenspeicher
  e.respondWith(fetch(r).then(function (antwort) {
    if (antwort.ok) { var kopie = antwort.clone(); caches.open(CACHE).then(function (c) { c.put(r, kopie); }); }
    return antwort;
  }).catch(function () { return caches.match(r, { ignoreSearch: false }).then(function (t) { return t || caches.match('index.html'); }); }));
});
