'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { app } = require('../server');

test('PWA manifest, service worker and install icons are served correctly', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const base = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /serviceWorker\.register\('\/sw\.js'/);

  const manifestResponse = await fetch(base + '/manifest.webmanifest');
  assert.equal(manifestResponse.status, 200);
  const manifest = await manifestResponse.json();
  assert.equal(manifest.name, 'Głos Uczniów — SLO7');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));

  for (const [path, expectedSize] of [
    ['/icons/icon-192.png', 192],
    ['/icons/icon-512.png', 512],
    ['/icons/apple-touch-icon.png', 180],
  ]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path + ' should exist');
    assert.match(response.headers.get('content-type') || '', /image\/png/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137,80,78,71,13,10,26,10]));
    assert.equal(bytes.readUInt32BE(16), expectedSize);
    assert.equal(bytes.readUInt32BE(20), expectedSize);
  }

  const workerResponse = await fetch(base + '/sw.js');
  assert.equal(workerResponse.status, 200);
  const worker = await workerResponse.text();
  assert.match(workerResponse.headers.get('content-type') || '', /javascript/);
  assert.match(worker, /url\.pathname\.toLowerCase\(\)\.startsWith\('\/api\/'\)/);
  assert.match(worker, /url\.searchParams\.has\('reset'\)/);
  assert.match(worker, /caches\.match\('\/'\)/);
  assert.match(worker, /contentType\.includes\('text\/html'\)/);
});

test('service worker never caches API (any casing), icon, query-string, or non-HTML navigations as the shell', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const swSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');

  const listeners = {};
  const cacheStore = new Map();
  const mockCache = {
    put: async (req, res) => { cacheStore.set(typeof req === 'string' ? req : req.url, res); },
    match: async (req) => cacheStore.get(typeof req === 'string' ? req : req.url),
    addAll: async () => {},
  };
  let nextResponse = { ok: true, headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }), clone() { return this; } };
  const sandbox = {
    URL,
    Headers,
    Response,
    location: { origin: 'https://glos.example' },
    caches: {
      open: async () => mockCache,
      match: async (req) => mockCache.match(req),
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async () => nextResponse,
    skipWaiting: () => {},
    clients: { claim: async () => {} },
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  sandbox.self = sandbox;
  vm.runInNewContext(swSource, sandbox);

  async function dispatchFetch(urlStr, mode = 'navigate', contentType = 'text/html; charset=utf-8') {
    let respondedWith = null;
    nextResponse = { ok: true, headers: new Headers({ 'content-type': contentType }), clone() { return { body: urlStr, contentType }; } };
    const event = {
      request: { method: 'GET', url: urlStr, mode },
      respondWith: (p) => { respondedWith = p; },
    };
    listeners.fetch(event);
    if (respondedWith) await respondedWith;
    return respondedWith !== null;
  }

  // Case-insensitive API bypass
  assert.equal(await dispatchFetch('https://glos.example/api/state', 'navigate', 'application/json'), false);
  assert.equal(await dispatchFetch('https://glos.example/API/state', 'navigate', 'application/json'), false);
  assert.equal(cacheStore.has('/'), false);

  // Icon navigation must not overwrite shell
  await dispatchFetch('https://glos.example/icons/icon-192.png', 'navigate', 'image/png');
  assert.equal(cacheStore.has('/'), false);

  // Non-HTML response on / must not overwrite shell
  await dispatchFetch('https://glos.example/', 'navigate', 'application/json');
  assert.equal(cacheStore.has('/'), false);

  // Query-string navigation must not overwrite shell
  await dispatchFetch('https://glos.example/?reset=secret', 'navigate', 'text/html');
  assert.equal(cacheStore.has('/'), false);

  // Clean HTML shell navigation IS cached under /
  await dispatchFetch('https://glos.example/', 'navigate', 'text/html; charset=utf-8');
  assert.equal(cacheStore.has('/'), true);
  assert.equal(cacheStore.get('/').body, 'https://glos.example/');
});
