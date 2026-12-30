/** Sound in the sample ROMs' places for the tests: noise made here, nothing of a real unit. Indices as in lemus-wasm/src/machines/tr909.cpp. */
import type { Roms } from '../../lemus-shared/__tests__/drumRig';

const noise = (seed: number): Uint8Array => {
  let x = seed;
  return Uint8Array.from({ length: 32768 }, () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x & 0xff; });
};
export const TEST_SAMPLES: Roms = [[1, noise(1)], [2, noise(2)], [3, noise(3)]];
