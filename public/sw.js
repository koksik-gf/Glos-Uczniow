'use strict';

const CACHE_NAME = 'glos-uczniow-shell-v2';
const PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith('glos-uczniow-shell-') && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache login, reset links, student data, surveys or any API response.
  if (url.pathname.toLowerCase().startsWith('/api/')) return;
  if (url.searchParams.has('reset')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        // Keep only the clean public HTML app shell. API, non-shell paths,
        // non-HTML responses, and query-string URLs are never stored.
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        const isShellPath = url.pathname === '/' || url.pathname === '/index.html';
        if (response.ok && url.search === '' && isShellPath && contentType.includes('text/html')) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put('/', response.clone());
        }
        return response;
      } catch (_) {
        const cachedShell = await caches.match('/');
        if (cachedShell) return cachedShell;
        return new Response('Głos Uczniów wymaga połączenia z internetem.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  if (url.pathname === '/manifest.webmanifest' || url.pathname.startsWith('/icons/')) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    })());
  }
});
