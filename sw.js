// The offline store. Network first: with a connection the newest files are always used,
// the stored copies are only for opening without a connection.
// the version number comes from the address install.js uses (it is set in index.html only)
const V = new URL(self.location.href).searchParams.get('v') ?? '0';
const VERSION = `sim3d-v${V}`;

const FILES = [
  './', './manifest.webmanifest',
  ...['main', 'sim', 'view', 'scl', 'wiring', 'panel', 'builder', 'build_logic',
    'share', 'parts', 'music', 'sound', 'update', 'awake', 'install', 'operator', 'operator_core', 'link',
    'line_file', 'replay']
    .map((name) => `./${name}.js?v=${V}`),
  `./merge_replay.json?v=${V}`, `./sort_replay.json?v=${V}`,    // the recorded runs of the two pages
  './lib/three.module.min.js', './lib/OrbitControls.js',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const store = await caches.open(VERSION);
    // 'reload' skips the browser's own old copies
    await store.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('sim3d-') && name !== VERSION)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  const mine = new URL('./', self.location).pathname;
  // only this app's own files; the lab pages of the PC stay outside
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(mine) || url.pathname.startsWith(`${mine}lab/`)) return;
  // music files go straight to the browser: it asks for parts of them, and they are too big to keep
  if (url.pathname.startsWith(`${mine}music/`)) return;
  // update.js asks what is published now: that question goes straight to the server and is not stored
  if (url.searchParams.has('check')) return;

  event.respondWith((async () => {
    const store = await caches.open(VERSION);
    try {
      // 'no-cache' asks the server whether the file changed, so an update arrives at once
      const answer = await fetch(request.url, { cache: 'no-cache' });
      // (the one-time address update.js opens is not worth keeping)
      if (answer.ok && !url.searchParams.has('u')) await store.put(request.url, answer.clone());
      return answer;
    } catch (error) {
      // a start address with something added behind it still opens the start page
      const saved = await store.match(request.url)
        ?? (request.mode === 'navigate' ? await store.match('./') : undefined);
      if (saved) return saved;
      throw error;
    }
  })());
});
