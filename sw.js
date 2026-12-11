const CACHE_NAME = 'copio-cards-cache-v9'; // bump this on every deploy

// --------------------------------------------------------
// install: fetch files-to-cache.json & precache all listed files.
// Do NOT call skipWaiting() here so updates wait passively until
// the user taps "Update" (sending SKIP_WAITING) or closes all tabs.
// --------------------------------------------------------
self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch('/files-to-cache.json', { cache: 'no-cache' })
      .then((response) => {
        if (!response.ok) {
          throw new Error('Failed to fetch files-to-cache.json');
        }
        return response.json();
      })
      .then(async (files) => {
        const cache = await caches.open(CACHE_NAME);
        await Promise.all(
          files.map(async (file) => {
            const res = await fetch(file, { cache: 'no-cache' });
            if (!res.ok) {
              throw new Error(`Failed to precache ${file}: ${res.status}`);
            }
            await cache.put(file, res);
          }),
        );
      })
      .catch((err) => {
        console.error('Service Worker install failed:', err);
        throw err;
      }),
  );
});

// --------------------------------------------------------
// message: activate a waiting service worker when requested by the app
// --------------------------------------------------------
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// --------------------------------------------------------
// activate: delete any caches from old versions
// --------------------------------------------------------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// --------------------------------------------------------
// fetch: offline-only (cache-only after install)
// Once installed, all app requests are served strictly from CACHE_NAME
// without hitting the network.
// --------------------------------------------------------
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Bypass Netlify internal scripts and telemetry (e.g. /.netlify/scripts/cdp)
  if (url.pathname.startsWith('/.netlify/')) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(event.request, { ignoreSearch: true });
      if (cachedResponse) {
        return cachedResponse;
      }

      if (event.request.mode === 'navigate') {
        const cachedIndex =
          (await cache.match('/index.html')) || (await cache.match('/'));
        if (cachedIndex) {
          return cachedIndex;
        }
      }

      return new Response('Offline — resource not in cache', {
        status: 503,
        statusText: 'Service Unavailable',
      });
    }),
  );
});
