import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchModelWithCache } from '../fetchModelWithCache';

function fakeCache(put: Cache['put']): Cache {
  return {
    match: vi.fn(async () => undefined),
    delete: vi.fn(async () => true),
    put,
  } as unknown as Cache;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchModelWithCache', () => {
  it('returns the download when cache.put fails', async () => {
    const put = vi.fn(async () => { throw new DOMException('quota', 'QuotaExceededError'); });
    vi.stubGlobal('caches', { open: vi.fn(async () => fakeCache(put)) });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(16))));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const buf = await fetchModelWithCache('c', ['/a', '/b'], 8);

    expect(buf.byteLength).toBe(16);
    expect(put).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('caching /a failed'))).toBe(true);
  });

  it('returns the download when the cache cannot be opened', async () => {
    vi.stubGlobal('caches', { open: vi.fn(async () => { throw new Error('no storage'); }) });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(4))));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect((await fetchModelWithCache('c', ['/a'])).byteLength).toBe(4);
  });

  it('logs every failed source with its URL and error before throwing', async () => {
    vi.stubGlobal('caches', { open: vi.fn(async () => fakeCache(vi.fn(async () => {}))) });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/a') throw new TypeError('network down');
      return new Response('nope', { status: 404 });
    }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(fetchModelWithCache('c', ['/a', 'https://x/b'])).rejects.toThrow('Failed to fetch from all sources');
    const lines = warn.mock.calls.map((c) => `${String(c[0])} ${String(c[1] ?? '')}`);
    expect(lines.some((l) => l.includes('/a failed') && l.includes('network down'))).toBe(true);
    expect(lines.some((l) => l.includes('https://x/b answered HTTP 404'))).toBe(true);
  });

  it('skips a source that returns fewer than minBytes', async () => {
    vi.stubGlobal('caches', { open: vi.fn(async () => fakeCache(vi.fn(async () => {}))) });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(new Uint8Array(url === '/a' ? 2 : 10))));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect((await fetchModelWithCache('c', ['/a', '/b'], 8)).byteLength).toBe(10);
  });
});
