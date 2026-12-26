const CACHE = 'runner-202612262020';
const FILES = ["./","index.html","style.css","main.js","manifest.webmanifest","icon-192.png","icon-512.png","icon.svg","core/bot.js","core/cards.js","core/config.js","core/index.js","core/modes.js","core/net.js","core/record.js","core/scene.js","core/shapes.js","core/sim.js","core/track.js","world.js","citta.js","cielo.png","figure.js"];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  // se la rete non risponde o risponde con un errore (capita per qualche secondo durante una pubblicazione), vale la copia salvata
  const saved = () => caches.match(e.request, { ignoreSearch: true }).then((r) => r ?? caches.match('./'));
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { if (!r.ok) return saved().then((s) => s ?? r); const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
    .catch(saved));
});
