/**
 * Fetch a model file from the first source that answers, through the Cache API.
 *
 * Caching is optional: a cache that cannot be opened or written never discards
 * a good download. Every failed source is logged with its URL and error, so a
 * total failure says why each source failed instead of one generic message.
 */
export async function fetchModelWithCache(cacheName: string, urls: readonly string[], minBytes = 0): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(cacheName);
  } catch (err) {
    console.warn(`[fetchModelWithCache] cache ${cacheName} unavailable, fetching uncached:`, err);
  }
  for (const url of urls) {
    try {
      const cached = cache ? await cache.match(url) : undefined;
      if (cached) {
        const buf = await cached.arrayBuffer();
        if (buf.byteLength >= minBytes) return buf;
        console.warn(`[fetchModelWithCache] cached entry too small (${buf.byteLength} bytes), evicting: ${url}`);
        await cache?.delete(url);
      }
      const res = await fetch(url);
      if (!res.ok) {
        console.warn(`[fetchModelWithCache] ${url} answered HTTP ${res.status}`);
        continue;
      }
      // Read once, then store a copy: no tee of a large body between cache and caller.
      const buf = await res.arrayBuffer();
      if (buf.byteLength < minBytes) {
        console.warn(`[fetchModelWithCache] ${url} returned ${buf.byteLength} bytes, expected at least ${minBytes}`);
        continue;
      }
      if (cache) {
        try {
          await cache.put(url, new Response(buf, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream' } }));
        } catch (err) {
          console.warn(`[fetchModelWithCache] caching ${url} failed, using the download uncached:`, err);
        }
      }
      return buf;
    } catch (err) {
      console.warn(`[fetchModelWithCache] ${url} failed:`, err);
    }
  }
  throw new Error(`Failed to fetch from all sources: ${urls.join(', ')} (see warnings above)`);
}
