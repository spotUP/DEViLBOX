/**
 * Sound in the ROMs' places for the tests: noise that dies away, made here, nothing of a real unit. Indices as in
 * lemus-wasm/src/machines/tr707.cpp. The drums are signed around the middle, 8 KB each; the cymbals have six bits.
 */
import type { Roms } from '../../lemus-shared/__tests__/drumRig';

const noise = (seed: number, of: (random: number, at: number) => number): Uint8Array => {
  let x = seed;
  return Uint8Array.from({ length: 32768 }, (_, i) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return of(((x >>> 8) & 0xffff) / 0xffff, i); });
};
const drums = (seed: number) => noise(seed, (random, at) => Math.round(128 + (random * 2 - 1) * 120 * Math.exp(-(at & 8191) / 2500)));
const cymbal = (seed: number) => noise(seed, (random, at) => Math.round(128 + (random * 2 - 1) * 120 * Math.exp(-at / 9000)));
export const TEST_SAMPLES: Roms = [[1, drums(1)], [2, drums(2)], [3, cymbal(3)], [4, cymbal(4)]];
