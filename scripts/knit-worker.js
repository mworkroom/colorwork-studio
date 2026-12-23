// The build supplies version and files. Other Pages apps share this origin.
const prefix = 'colorwork-studio:knit-shell:';
const name = prefix + version;
const root = self.registration.scope;
const urls = files.map(file => new URL(file,root).href);
const index = new URL('index.html',root).href;

async function fillShell() {
  const cache = await caches.open(name);
  await cache.addAll(urls.map(url => new Request(url,{cache:'reload'})));
}

self.addEventListener('install', event => event.waitUntil((async () => {
  await fillShell();
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith(prefix) && k !== name).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('fetch',event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.search = '';
  url.hash = '';
  if (req.mode === 'navigate' && (url.href === root || url.href === index)) {
    // Never put a login redirect or query string into the cache.
    event.respondWith((async () => {
      try {
        const response = await fetch(req);
        if (response.status < 500) return response;
      } catch { /* Use the last complete installation. */ }
      return (await caches.match(index,{cacheName:name})) || Response.error();
    })());
  } else if (urls.includes(req.url)) {
    // Vite's crossorigin module loads can send a different Origin header than
    // cache.addAll. These exact static URLs have the same content in both cases.
    event.respondWith(caches.match(req.url,{cacheName:name,ignoreVary:true}).then(hit => hit || fetch(req)));
  }
});

self.addEventListener('message',event => {
  if (event.data !== 'knit-ready') return;
  event.waitUntil((async () => {
    const cached = await (await caches.open(name)).keys();
    const keys = new Set(cached.map(request => request.url));
    if (!urls.every(url => keys.has(url))) {
      // Cache storage can be cleared while the worker remains installed.
      try { await fillShell(); }
      catch { event.ports[0].postMessage(false); return; }
    }
    event.ports[0].postMessage(true);
  })());
});
