/**
 * Service worker registration (public/sw.js).
 *
 * Production registers the worker for the offline app shell and sample
 * packs. Development must not: Vite serves hundreds of un-hashed module
 * URLs (/node_modules/.vite/deps/*.js?v=...), and the worker would revalidate
 * and cache.put every one of them on each load, filling "app-shell-v1" with
 * dev modules and slowing the normal window compared to an incognito one.
 * A worker registered by an earlier dev session keeps controlling
 * localhost:5174 until it is unregistered, so development removes it and the
 * cache only it writes.
 */

/** Cache names written only by public/sw.js (app code never opens them). wam-plugins-: no longer written, only cleared. */
const WORKER_ONLY_CACHE_PREFIXES = ['app-shell-', 'wam-plugins-'];

export function isWorkerOnlyCache(name: string): boolean {
  return WORKER_ONLY_CACHE_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export interface ServiceWorkerHost {
  getRegistrations(): Promise<ReadonlyArray<{ unregister(): Promise<boolean> }>>;
}

export interface CacheHost {
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
}

/** Unregister every service worker of this origin and delete its own caches. */
export async function removeServiceWorker(sw: ServiceWorkerHost, cacheHost: CacheHost | undefined): Promise<void> {
  const registrations = await sw.getRegistrations();
  await Promise.all(registrations.map((r) => r.unregister()));
  if (!cacheHost) return;
  const names = await cacheHost.keys();
  await Promise.all(names.filter(isWorkerOnlyCache).map((name) => cacheHost.delete(name)));
}

export function setupServiceWorker(isDev: boolean): void {
  if (!('serviceWorker' in navigator)) return;
  if (isDev) {
    const cacheHost = typeof caches === 'undefined' ? undefined : caches;
    removeServiceWorker(navigator.serviceWorker, cacheHost).catch((err: unknown) => {
      console.warn('[SW] Removing the development service worker failed:', err);
    });
    return;
  }
  navigator.serviceWorker.register('/sw.js').catch((err: unknown) => {
    console.warn('[SW] Registration failed:', err);
  });
}
