const CACHE = 'madds-socials-shell-v10';
const SHELL = ['/', '/app.js', '/team-mail.js', '/member-profile.js', '/finance.js', '/style.css', '/Icon5.webp', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))),
    self.clients.claim()
  ]));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const path = new URL(request.url).pathname;
  if (path.startsWith('/api/')) return;
  if (!SHELL.includes(path) && !['/admin', '/team'].includes(path)) return;
  event.respondWith(fetch(request).catch(() => caches.match(request).then(cached => cached || caches.match('/'))));
});
