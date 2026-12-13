// Service Worker PWA Autentika TTE: cache aset statis saja, jangan pernah men-cache API GAS.
const CACHE_NAME = 'autentika-tte-v1.0.0';
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/app.css',
  './js/config.js',
  './js/icons.js',
  './js/api.js',
  './js/demo-mock.js',
  './js/crypto-pdf.js',
  './js/resi-printer.js',
  './js/app.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_NAME) return caches.delete(key);
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function (event) {
  var url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin.indexOf('script.google.com') > -1 || url.origin.indexOf('script.googleusercontent.com') > -1) {
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(function () {
        return caches.match('./index.html');
      })
    );
    return;
  }

  // Cache-dulu untuk aset statis, segarkan di latar agar versi baru cepat masuk.
  event.respondWith(
    caches.match(event.request).then(function (cached) {
      var net = fetch(event.request).then(function (resp) {
        if (resp && resp.status === 200 && url.origin === self.location.origin) {
          var copy = resp.clone();
          caches.open(CACHE_NAME).then(function (c) { c.put(event.request, copy); });
        }
        return resp;
      }).catch(function () { return cached; });
      return cached || net;
    })
  );
});
