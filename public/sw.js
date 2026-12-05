/**
 * Service Worker for DEViLBOX
 *
 * Caching strategy:
 * 1. Sample packs (/data/samples/packs/*) — CACHE-FIRST (existing)
 * 2. App shell (HTML, JS, CSS, WASM, fonts)
 *    - Content-hashed build output (/assets/name-<hash>.ext) — CACHE-FIRST.
 *      Its name changes whenever its content does, so a cached copy is never stale.
 *    - Everything else (index.html, the engines' .wasm/.js/worklets under
 *      public/, songs) — NETWORK-FIRST, falling back to the cache offline.
 *      These keep their names across deploys. Serving them stale-while-
 *      revalidate ran the PREVIOUS build's engine on the first load after every
 *      deploy (or local rebuild) — a fixed DefleMask file refused by the old
 *      FurnaceFileOps.wasm until a second reload.
 * 3. WAM plugins (mainline.i3s.unice.fr, webaudiomodules.com) — CACHE-FIRST
 *    Once downloaded, WAM plugins never change. Cache-first for instant offline load.
 * 4. API calls, Modland downloads — NETWORK-ONLY (data goes through IndexedDB)
 */

const SAMPLE_CACHE_NAME = 'sample-packs-v1';
const APP_CACHE_NAME = 'app-shell-v1';
const WAM_CACHE_NAME = 'wam-plugins-v1';

// WAM plugin host domains to cache
const WAM_HOSTS = [
  'mainline.i3s.unice.fr',
  'webaudiomodules.com',
  'www.webaudiomodules.com',
];

// App shell file patterns to cache
const APP_SHELL_PATTERNS = [
  /\.(js|css|wasm|html)(\?.*)?$/,
  /\/assets\//,
  /\/(uade|db303|ft2|pt2|furnace|vocoder|sc|chiptune3|flac)\//,  // WASM engines + FLAC encoder
  /\/fonts\//,
  /\/manifest\.json$/,
  // Demo songs + instruments: stale-while-revalidate means any song the user
  // has played once replays offline. (Only visited files are cached — this
  // does not bulk-download the library.)
  /\/data\/songs\//,
  /\/data\/instruments\//,
];

function isAppShellRequest(url) {
  // Skip API calls and external requests
  if (url.pathname.startsWith('/api/')) return false;
  if (url.origin !== self.location.origin) return false;
  // Match app shell patterns
  return APP_SHELL_PATTERNS.some(p => p.test(url.pathname));
}

// Vite's content-hashed build output: /assets/<name>-<hash>.<ext>
const HASHED_ASSET = /^\/assets\/.+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

function isImmutableAsset(url) {
  return HASHED_ASSET.test(url.pathname);
}

function isWAMRequest(url) {
  return WAM_HOSTS.some(host => url.hostname === host || url.hostname.endsWith('.' + host));
}

// Install: activate immediately
self.addEventListener('install', () => {
  self.skipWaiting();
});

// Caches this worker owns. Older versions of these families are pruned on
// activate. Every other cache belongs to app code (GM soundfonts, the
// instrument classifier model) and must survive a worker update.
const OWN_CACHES = [SAMPLE_CACHE_NAME, APP_CACHE_NAME, WAM_CACHE_NAME];

function isStaleOwnCache(name) {
  if (OWN_CACHES.includes(name)) return false;
  return OWN_CACHES.some((current) => name.startsWith(current.replace(/v\d+$/, '')));
}

// Only a complete (200) answer to a plain GET may be stored. cache.put
// rejects 206 partial responses and non-GET requests; opaque and error
// responses would be replayed as if they were the file.
function isCacheable(request, response) {
  if (request.method !== 'GET') return false;
  if (request.headers && request.headers.get('range')) return false;
  return response.status === 200;
}

function storeInCache(cache, request, response) {
  if (!isCacheable(request, response)) return;
  cache.put(request, response.clone()).catch(() => {});
}

// Activate: claim clients, prune old versions of this worker's caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter(isStaleOwnCache).map((name) => caches.delete(name)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1. Sample packs: cache-first
  if (url.pathname.startsWith('/data/samples/packs/')) {
    event.respondWith(
      caches.open(SAMPLE_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const response = await fetch(event.request);
        storeInCache(cache, event.request, response);
        return response;
      })
    );
    return;
  }

  // 2. WAM plugins: cache-first (cross-origin, never change once published)
  if (isWAMRequest(url) && event.request.method === 'GET') {
    event.respondWith(
      caches.open(WAM_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        try {
          const response = await fetch(event.request);
          storeInCache(cache, event.request, response);
          return response;
        } catch {
          return new Response('WAM plugin unavailable offline', { status: 503 });
        }
      })
    );
    return;
  }

  // 3. App shell: cache-first for content-hashed files, network-first for the rest
  if (isAppShellRequest(url) && event.request.method === 'GET') {
    event.respondWith(
      caches.open(APP_CACHE_NAME).then(async (cache) => {
        if (isImmutableAsset(url)) {
          const cached = await cache.match(event.request);
          if (cached) return cached;
        }
        try {
          // 'no-cache' makes the HTTP cache revalidate with the server (a 304
          // when unchanged). Production sends ETag/Last-Modified but no
          // Cache-Control, so without it the browser may apply heuristic
          // freshness and hand back an old engine file without asking.
          const response = isImmutableAsset(url)
            ? await fetch(event.request)
            : await fetch(event.request, { cache: 'no-cache' });
          storeInCache(cache, event.request, response);
          return response;
        } catch {
          // Offline — the cached copy is all there is
          const cached = await cache.match(event.request);
          return cached || new Response('Offline', { status: 503 });
        }
      })
    );
    return;
  }

  // 4. Everything else (API, Modland, etc.): network only
});

// Version check messaging + WAM prefetch
self.addEventListener('message', (event) => {
  if (event.data === 'CHECK_VERSION') {
    checkForUpdates();
  }
  if (event.data?.type === 'PREFETCH_WAMS') {
    prefetchWAMs(event.data.urls);
  }
});

/**
 * Prefetch WAM plugin entry points and cache them.
 * The real caching happens via the fetch interceptor above — when the app
 * loads each WAM plugin, all sub-resources (WASM, worklets, JSON) are
 * automatically cached by the service worker. This pre-warms the entry points.
 */
async function prefetchWAMs(urls) {
  const cache = await caches.open(WAM_CACHE_NAME);
  let cached = 0;
  let failed = 0;

  for (const url of urls) {
    try {
      const existing = await cache.match(url);
      if (existing) { cached++; continue; }
      const response = await fetch(url, { mode: 'cors' });
      if (response.ok) {
        await cache.put(url, response);
        cached++;
      } else {
        failed++;
      }
    } catch {
      failed++;
    }
  }

  // Notify clients of completion
  const clients = await self.clients.matchAll();
  clients.forEach((client) => {
    client.postMessage({ type: 'WAM_PREFETCH_DONE', cached, failed, total: urls.length });
  });
}

async function checkForUpdates() {
  try {
    const response = await fetch('/DEViLBOX/version.json?t=' + Date.now(), {
      cache: 'no-cache',
    });
    const versionInfo = await response.json();
    const clients = await self.clients.matchAll();
    clients.forEach((client) => {
      client.postMessage({ type: 'VERSION_INFO', version: versionInfo });
    });
  } catch (error) {
    console.error('[Service Worker] Version check failed:', error);
  }
}
