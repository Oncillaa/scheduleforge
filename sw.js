'use strict';

const ROOT = self.registration.scope;
const CACHE_PREFIX = `scheduleforge-static:${ROOT}:`;
const CACHE = CACHE_PREFIX+'v1-night-lab';
const bundled = [
  'index.html','src/app.mjs','src/core.mjs','src/style.css','assets/rainline-hero.jpg','assets/rainline-loop.webp','src/i18n.mjs',
  'manifest.webmanifest','assets/mark.svg','assets/mark-192.png','assets/mark-512.png',
].map(path=>new URL(path,ROOT).href);
const assetURLs = new Set(bundled);
const entry = bundled[0];

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(bundled.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(
    keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE).map(key=>caches.delete(key))
  )).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET') return;
  if(request.mode==='navigate'&&(request.url===ROOT||request.url===entry)) {
    event.respondWith(caches.match(entry,{cacheName:CACHE}).then(cached=>cached||fetch(request)));
    return;
  }
  if(assetURLs.has(request.url)) {
    event.respondWith(caches.match(request,{cacheName:CACHE}).then(cached=>cached||fetch(request)));
  }
});
