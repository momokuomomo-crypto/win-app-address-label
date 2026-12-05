// 宛名ラベル印刷 - Service Worker（オフライン表示用に同一オリジンのファイルだけをキャッシュ）
var CACHE = 'address-label-v1';
var FILES = ['./', './index.html', './core.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }));
});
self.addEventListener('fetch', function (e) {
  e.respondWith(caches.match(e.request).then(function (r) { return r || fetch(e.request); }));
});
