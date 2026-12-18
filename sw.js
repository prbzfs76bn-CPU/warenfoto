/* Service Worker: App-Dateien offline verfügbar halten. Server-Anfragen (Google) werden nicht abgefangen. */
var CACHE = 'warenfoto-v5';
var DATEIEN = ['./', 'index.html', 'app.css?v=33', 'app.js?v=33', 'pa.js?v=33', 'config.js?v=33', 'zxing-reader.js?v=3.1.9', 'zxing_reader.wasm?v=3.1.9', 'manifest.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'favicon.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(DATEIEN); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var r = e.request;
  // „Teilen“ an die App (Android): Datei merken, dann die App öffnen
  if (r.method === 'POST' && new URL(r.url).pathname.slice(-7) === '/teilen') {
    e.respondWith(r.formData().then(function (fd) {
      var f = fd.get('datei');
      return caches.open('geteilt').then(function (c) {
        return f ? c.put('datei', new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'Zettel') } })) : null;
      });
    }).then(function () { return Response.redirect('./?geteilt=1', 303); }, function () { return Response.redirect('./', 303); }));
    return;
  }
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  var wasm = r.url.indexOf('.wasm') > -1;
  if (wasm) { e.respondWith(caches.match(r).then(function (t) { return t || fetch(r); })); return; }
  // Netz zuerst (immer aktuelle Version), sonst Zwischenspeicher
  // Netz zuerst und am Zwischenspeicher des Browsers vorbei (sonst kommt bis zu 10 Minuten eine alte Version)
  var netz = r.mode === 'navigate' ? fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' });
  e.respondWith(netz.then(function (antwort) {
    if (antwort.ok) { var kopie = antwort.clone(); caches.open(CACHE).then(function (c) { c.put(r, kopie); }); }
    return antwort;
  }).catch(function () { return caches.match(r, { ignoreSearch: false }).then(function (t) { return t || caches.match('index.html'); }); }));
});
