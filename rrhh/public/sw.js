// Permite abrir la app sin señal. Los datos (/api) nunca se guardan aquí: siempre van al servidor.
const VERSION = 'gemelas-v2-12';
const BASE = ['/', '/operaciones.js', '/lib/jspdf.umd.min.js', '/lib/jspdf.plugin.autotable.min.js', '/manifest.webmanifest', '/iconos/icono-192.png', '/iconos/icono-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  // La página: primero internet (para tener la versión nueva), si no hay señal, la guardada
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSION).then(x => x.put('/', c)); return r; })
      .catch(() => caches.match('/')));
    return;
  }
  // Archivos de la app y letra: usar lo guardado y actualizar por detrás
  const propio = url.origin === location.origin;
  const letra = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!propio && !letra) return;
  e.respondWith(caches.open(VERSION).then(async c => {
    const guardado = await c.match(e.request);
    const red = fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }).catch(() => guardado);
    return guardado || red;
  }));
});
