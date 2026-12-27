// @vitest-environment node
/**
 * AXS and P/ECE songs played eight times too fast on a 384000 Hz device: a rate above 192000 was taken as 48000.
 * Both engines draw straight lines between their own samples, so every eighth sample at 384000 is the 48000 one.
 */
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadWebBundle } from '../../test/wasm/webBundle';
import { ROOT, songBuffer } from './workletHarness';

type Core = Record<string, (...args: number[]) => number>;

describe.each([
  ['axs', 'Axs', 'public/templates/axs.axs'],
  ['piece', 'Piece', 'public/data/songs/pmd/piece-ff-prelude.pmd'],
])('%s player', (dir, stem, path) => {
  const load = () => {
    // The bundle is built for a worker only and reads its own address there
    const g = globalThis as { self?: unknown };
    g.self ??= { location: { href: '' } };
    return loadWebBundle<Core>(resolve(ROOT, `public/${dir}/${stem}.js`), resolve(ROOT, `public/${dir}/${stem}.wasm`), `create${stem}`);
  };
  const render = async (rate: number, seconds: number) => {
    const { module: m, heap } = await load();
    const song = new Uint8Array(songBuffer(path)), src = m._malloc(song.length), out = m._malloc(128 * 8);
    heap().set(song, src);
    expect(m[`_${dir}_open`](src, song.length, rate)).toBe(1);
    const sound = new Float32Array(rate * seconds);
    for (let at = 0; at + 128 <= sound.length; at += 128) {
      m[`_${dir}_render`](out, 128);
      const block = new Float32Array(heap().buffer, out, 256);
      for (let i = 0; i < 128; i++) sound[at + i] = block[i * 2];
    }
    return sound;
  };

  it('plays at the same speed at 48000 and 384000 Hz', async () => {
    const low = await render(48000, 4), high = await render(384000, 4);
    expect(low.some((v) => Math.abs(v) > 0.01)).toBe(true);
    let worst = 0;
    for (let i = 0; i < low.length - 128; i++) worst = Math.max(worst, Math.abs(low[i] - high[i * 8]));
    expect(worst).toBeLessThan(0.001);
  }, 60_000);

  it('refuses a rate of zero', async () => {
    const { module: m, heap } = await load();
    const song = new Uint8Array(songBuffer(path)), src = m._malloc(song.length);
    heap().set(song, src);
    expect(m[`_${dir}_open`](src, song.length, 0)).toBe(0);
  });
});
