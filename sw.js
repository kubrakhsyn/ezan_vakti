const V = 'ezan-v4';
const ASSETS = ['./', 'index.html', 'takip.html', 'nafile.html', 'zikir.html', 'dua.html', 'oruc.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => {
  // cache:'reload' -> tarayıcının eski HTTP önbelleğini atlayıp dosyaları sunucudan taze çeker
  e.waitUntil(caches.open(V).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Uygulama dosyaları: internet varsa önce sunucudan (hep güncel), yoksa ya da yavaşsa önbellekten.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(V);
    const net = fetch(req, { cache: 'no-cache' }).then(res => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
    net.catch(() => {});
    try {
      return await Promise.race([net, new Promise((_, rej) => setTimeout(rej, 3500))]);
    } catch (_) {
      return (await cache.match(req, { ignoreSearch: true })) || (await cache.match('index.html')) || net;
    }
  })());
});
