import { afterEach, expect, it, vi } from 'vitest';
import { codeKey, prove, sha256 } from './agentLink';

afterEach(() => { vi.unstubAllGlobals(); });

// A phone gets its page over plain http, where browsers have no crypto.subtle.
it('makes the same proofs without the browser cipher functions', async () => {
  const inputs = [0, 1, 55, 56, 63, 64, 65, 119, 120, 300].map((n) => new Uint8Array(n).map((_, i) => (i * 37 + n) & 255));
  const key = new Uint8Array(32).fill(7);
  const all = async (): Promise<unknown[]> => [
    await Promise.all(inputs.map((i) => sha256(i))),
    await Promise.all(['', 'a|b', 'x'.repeat(200)].map((n) => prove(key, 'page', n))),
    await codeKey('ABCD2345', 'aa|bb'),
  ];
  const real = await all();
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  expect(crypto.subtle).toBeUndefined();
  expect(await all()).toEqual(real);
});
