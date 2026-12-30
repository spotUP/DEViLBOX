/**
 * Sound in the ROMs' places for the tests: noise that dies away, made here, nothing of a real unit. Each sound starts and ends
 * where lemus-wasm/upstream/machines/drumulator/core/board.cpp has it. A byte is a sign and seven bits of a logarithm.
 * The unit holds the last sample of a sound, and that byte can be the first of the next one: both are zero.
 */
import type { Roms } from '../../lemus-shared/__tests__/drumRig';

const SOUNDS = [
  [0xb84e, 1968], [0xf548, 2741], [0xe6b4, 3733], [0x800b, 8673], [0xa1eb, 2513], [0x000b, 16372],
  [0xd78d, 1544], [0xabbb, 3220], [0xdd94, 2337], [0xc00b, 6019], [0x400b, 7190], [0x5c20, 9148],
] as const;
const all = new Uint8Array(65536);
let x = 1;
for (const [start, length] of SOUNDS) for (let i = 2; i < length; i++) {
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  const random = (((x >>> 8) & 0xffff) / 0xffff) * 2 - 1;
  all[start + i] = (random < 0 ? 0x80 : 0) | Math.max(0, Math.min(127, 127 * Math.sqrt(Math.abs(random)) - (100 * i) / length));
}
export const TEST_SAMPLES: Roms = [1, 2, 3, 4].map((index) => [index, all.slice((index - 1) * 16384, index * 16384)] as const);
