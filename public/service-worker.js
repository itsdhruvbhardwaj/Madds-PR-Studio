const PREFIX = 'madds-socials-shell-';
const CACHE = PREFIX + '__SHELL_VERSION__';
const SHELL = ['/', '/theme.js', '/app.js', '/team-mail.js', '/member-profile.js', '/finance.js', '/notifications.js', '/style.css', '/madds-loader.css', '/madds-logo.png', '/Icon5.webp', '/instagram.png', '/icon-192.png', '/icon-512.png', '/notification-badge.png', '/manifest.webmanifest'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)))),
    self.clients.claim()
  ]));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const path = new URL(request.url).pathname;
  // All three routes serve the same public HTML. Render can return a successful
  // HTML loading screen during startup, so a network-error fallback is too late.
  const key = path === '/admin' || path === '/team' ? '/' : path;
  if (!SHELL.includes(key)) return;
  event.respondWith(caches.match(key, {cacheName: CACHE}).catch(() => undefined)
    .then(cached => cached || fetch(request)));
});

self.addEventListener('push',event=>{
  let data;try{data=event.data.json()}catch{return}
  if(typeof data.id!=='string'||typeof data.title!=='string'||typeof data.body!=='string')return;
  const vibrate=data.urgent===true?[200,120,200,120,200]:data.kind==='assigned'?[180,120,180]:[180];
  event.waitUntil(self.registration.showNotification(data.title,{body:data.body,tag:data.id,icon:'/icon-192.png',badge:'/notification-badge.png',vibrate,data:data.kind==='device-test'?{}:{id:data.id}}));
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const id=event.notification.data?.id;
  if(!id)return;
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=windows.find(client=>new URL(client.url).pathname==='/team');
    if(existing){await existing.focus();existing.postMessage({type:'madds-notification',id});return}
    await self.clients.openWindow('/team?notification='+encodeURIComponent(id));
  })());
});
