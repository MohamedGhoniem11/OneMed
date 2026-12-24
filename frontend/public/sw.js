/* Cache only the public static shell. Protected and capability routes stay online-only. */
const CACHE = 'onemed-v6';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/onemed-wordmark.svg'];
const BUNDLED = /^\/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{6,}\.(?:js|css|svg|png|webp|woff2)$/;
const FONTS = /^\/fonts\/IBMPlexSans(?:-[A-Za-z]+-Latin1|Arabic-(?:Regular|SemiBold))\.woff2$/;

function cacheable(response) {
  return response.ok && response.type === 'basic' &&
    !/\b(?:private|no-store)\b/i.test(response.headers.get('cache-control') || '');
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(SHELL.map(async (file) => {
    const response = await fetch(file, { cache: 'reload', credentials: 'omit' });
    if (cacheable(response)) await cache.put(file, response);
  }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) =>
    key.startsWith('onemed-') && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.search) return;
  if (!SHELL.includes(url.pathname) && !BUNDLED.test(url.pathname) && !FONTS.test(url.pathname)) return;

  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(event.request);
    if (hit) return hit;
    const response = await fetch(event.request);
    if (cacheable(response)) {
      try { await cache.put(event.request, response.clone()); }
      catch { /* Quota or disabled storage must not hide a successful network response. */ }
    }
    return response;
  }));
});
