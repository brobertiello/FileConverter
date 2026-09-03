/// <reference lib="webworker" />
import { CACHE_PREFIX, cacheNameFor, classify, isCacheable, shellAssetUrls } from './strategy';

/**
 * The service worker. Built by vite.config.ts into dist/sw.js (an unhashed name at the root,
 * so its scope is the whole app) and registered by src/sw/register.ts in production only.
 * Policy in ./strategy.ts. Nothing here touches the network on the user's behalf beyond what
 * the page would fetch anyway: same-origin GETs only.
 */
declare const self: ServiceWorkerGlobalScope;

const SHELL_EXTRAS = ['/manifest.webmanifest', '/favicon.svg'];

/**
 * Same-origin, content-hashed assets never vary by request header, but servers add
 * `Vary: Origin` (Vite preview does) and module scripts send an Origin header the precache
 * request did not, so a strict match would miss its own entries.
 */
const MATCH: CacheQueryOptions = { ignoreVary: true };

/** Set at install; after a restart it is resolved from the caches that exist. */
let installedCacheName: string | null = null;

async function currentCacheName(): Promise<string> {
  if (installedCacheName) return installedCacheName;
  const ours = (await caches.keys()).filter((key) => key.startsWith(CACHE_PREFIX));
  installedCacheName = ours[0] ?? `${CACHE_PREFIX}runtime`;
  return installedCacheName;
}

async function put(request: Request, response: Response): Promise<void> {
  if (!isCacheable(response)) return;
  const cache = await caches.open(await currentCacheName());
  await cache.put(request, response.clone());
}

async function cacheFirst(request: Request): Promise<Response> {
  const cached = await caches.match(request, MATCH);
  if (cached) return cached;
  const response = await fetch(request);
  await put(request, response);
  return response;
}

async function networkFirst(request: Request, fallbackPath?: string): Promise<Response> {
  try {
    const response = await fetch(request);
    await put(request, response);
    return response;
  } catch (error) {
    const cached =
      (await caches.match(request, MATCH)) ??
      (fallbackPath ? await caches.match(fallbackPath, MATCH) : undefined);
    if (cached) return cached;
    throw error;
  }
}

async function staleWhileRevalidate(request: Request): Promise<Response> {
  const cached = await caches.match(request, MATCH);
  const refresh = fetch(request)
    .then(async (response) => {
      await put(request, response);
      return response;
    })
    .catch(() => undefined);
  if (cached) return cached;
  const fresh = await refresh;
  if (fresh) return fresh;
  throw new Error(`Offline and not cached: ${request.url}`);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch('/index.html', { cache: 'no-cache' });
      if (!response.ok) throw new Error(`Shell fetch failed: ${response.status}`);
      const html = await response.text();
      const name = cacheNameFor(html);
      installedCacheName = name;
      const cache = await caches.open(name);
      // The navigation fallback keeps the original headers (COOP/COEP) so isolation survives offline.
      await cache.put('/', new Response(html, { status: 200, headers: response.headers }));
      // __PRECACHE__ is the build-time static closure (vite.config.ts); the HTML scan is a backstop.
      const urls = new Set([...__PRECACHE__, ...shellAssetUrls(html), ...SHELL_EXTRAS]);
      await Promise.allSettled([...urls].map((url) => cache.add(url)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = installedCacheName;
      if (keep) {
        const stale = (await caches.keys()).filter(
          (key) => key.startsWith(CACHE_PREFIX) && key !== keep
        );
        await Promise.all(stale.map((key) => caches.delete(key)));
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const kind = classify(event.request, self.location.origin);
  if (kind === 'bypass') return;
  if (kind === 'asset') event.respondWith(cacheFirst(event.request));
  else if (kind === 'navigation') event.respondWith(networkFirst(event.request, '/'));
  else if (kind === 'shell') event.respondWith(staleWhileRevalidate(event.request));
  else event.respondWith(networkFirst(event.request));
});
