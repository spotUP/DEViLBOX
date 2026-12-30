/**
 * Sound in the ROMs' places for the tests: noise that dies away, made here, nothing of a real unit. MS2 and MS4 end with a list of
 * the sounds as lemus-wasm/upstream/machines/sp12/core/voicemode.cpp reads it; the level PROM is a curve of 1.5 dB a step.
 */
import type { Roms } from '../../lemus-shared/__tests__/drumRig';

const SIZE = 32768, LENGTH = 4000, BANK_SOUNDS = 12;
/** Which of the eight outputs each of the 24 sounds has, by the names on the rear */
const OUTPUT = [2, 2, 3, 3, 3, 3, 3, 5, 0, 1, 0, 1, 0, 1, 0, 1, 6, 6, 6, 4, 4, 7, 7, 7];

let x = 1;
const random = (): number => {
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  return (((x >>> 8) & 0xffff) / 0xffff) * 2 - 1;
};
/** One bank: 65536 samples of 12 bits, the high eight in two ROMs. The low four stay 0. */
function bank(first: number): [Uint8Array, Uint8Array] {
  const all = new Uint8Array(2 * SIZE).fill(0x80);
  for (let s = 0; s < BANK_SOUNDS; s++) {
    for (let i = 0; i < LENGTH - 8; i++) all[s * LENGTH + i] = 0x80 + Math.round(110 * random() * (1 - i / LENGTH));
  }
  let at = 2 * SIZE - SIZE + 0x7feb;
  for (let s = 0; s < BANK_SOUNDS; s++, at -= 19) {
    const start = s * LENGTH, word = (offset: number, value: number) => { all[at + offset] = (value >> 8) & 0xff; all[at + offset + 1] = value & 0xff; };
    word(0, 0xfffd); word(2, start + LENGTH - 6); word(4, 65536 - (LENGTH - 6)); word(6, start);
    all.fill(0x20, at + 8, at + 18);
    all[at + 8] = 0x80;
    all[at + 9] = OUTPUT[first + s];
    all[at + 18] = first + s;
  }
  all[at + 18] = 0xff;
  return [all.slice(0, SIZE), all.slice(SIZE)];
}
const [ms1, ms2] = bank(0), [ms3, ms4] = bank(BANK_SOUNDS);
const levels = Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 0 : Math.round(255 * 10 ** ((1.5 * (i - 31)) / 20))));
export const TEST_SAMPLES: Roms = [
  [2, ms1], [3, ms2], [4, ms3], [5, ms4], [6, new Uint8Array(SIZE)], [7, new Uint8Array(SIZE)], [8, levels],
];
