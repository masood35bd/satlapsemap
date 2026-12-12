// SatLapseMap service worker: makes the site installable as an app (Edge/Chrome "Install").
// The page itself is fetched fresh from the network each time (so a publish shows up at once); the map layer data files
// open from the kept copy and are refreshed in the background (a changed data file shows from the next start).
// A copy of everything is kept, so the app still opens when the connection drops. The map libraries (Leaflet etc.,
// fixed versions on unpkg / jsdelivr / cdnjs) are kept too, so offline the map buttons (zoom, my location,
// follow, record track) still show and work. Map tiles, imagery and sign-in (other sites) are left alone.
const CACHE = 'satlapsemap-v2';
const LIBS = /^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//;
// fetched when the app is installed or updated, so they are there even if the first offline start comes next
const PRELOAD = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/images/layers.png',
  'https://unpkg.com/leaflet@1.9.4/dist/images/layers-2x.png',
  'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await Promise.all(PRELOAD.map(u => fetch(u, { mode: 'no-cors' }).then(res => c.put(u, res)).catch(() => {}))); // none needed to install
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (LIBS.test(r.url)) { // a library at a fixed version never changes: the kept copy first, else the network (and keep it)
    e.respondWith((async () => {
      const hit = await caches.match(r.url, { ignoreVary: true });
      if (hit && (hit.type !== 'opaque' || r.mode === 'no-cors')) return hit; // an opaque copy only serves <script>/<link>, not fetch()
      const res = await fetch(r);
      if (res.ok || res.type === 'opaque') { const c = await caches.open(CACHE); c.put(r.url, res.clone()).catch(() => {}); }
      return res;
    })());
    return;
  }
  if (u.origin !== self.location.origin) return; // other sites: the browser handles them as usual
  if (/\.js$/.test(u.pathname) && !/\/sw\.js$/.test(u.pathname)) { // map layer data (several MB): the kept copy at once,
    e.respondWith((async () => { // and a fresh copy fetched behind it for the next start (a changed file shows from the next start)
      const c = await caches.open(CACHE), hit = await caches.match(r, { ignoreSearch: true });
      const fresh = fetch(r, { cache: 'no-cache' }).then(res => { if (res.ok) c.put(r, res.clone()).catch(() => {}); return res; });
      if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
      try { return await fresh; } catch (err) { return Response.error(); }
    })());
    return;
  }
  e.respondWith((async () => {
    try {
      const res = await fetch(r, { cache: 'no-cache' }); // ask the server whether the file changed
      if (res.ok) { const c = await caches.open(CACHE); c.put(r, res.clone()); }
      return res;
    } catch (err) { // offline: use the last copy
      return (await caches.match(r, { ignoreSearch: true })) || (r.mode === 'navigate' && await caches.match('./')) || Response.error();
    }
  })());
});
