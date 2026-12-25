/**
 * A pair of wave ROMs for tests: Roland's own may not be in the repository. Bank 2 (the lower half of ROM B) holds one
 * steady tone, 4 periods in 217 samples, in the chip's delta code, with address and data lines crossed as on the board.
 */
const AA = [2, 0, 3, 4, 1, 9, 13, 10, 18, 17, 6, 15, 11, 16, 8, 5, 12, 7, 14, 19];
const DD = [2, 0, 4, 5, 7, 6, 3, 1];
const SIZE = 0x200000;
/** Where the engine's default sample region begins, and its loop length. */
export const TONE_START = 0xf94e0;
const LOOP = 217;
/** Each delta is the byte times 2 to this power. */
const EXPONENT = 7;

/** @param silent samples of silence from TONE_START on, before the tone */
export function gpTestRom(silent = 0): Uint8Array<ArrayBuffer> {
  const plain = new Uint8Array(SIZE);
  // The first 32 KB of a bank hold one exponent (4 bits) for every 16 samples
  plain.fill(EXPONENT * 0x11, 0, 0x8000);
  const wave = (i: number): number => {
    const x = (2 * Math.PI * 4 * i) / LOOP;
    return Math.round((30000 * Math.sin(x) + 10000 * Math.sin(3 * x) + 3750 * Math.sin(9 * x)) / 2 ** EXPONENT);
  };
  const from = silent ? TONE_START + silent : 0x8000;
  for (let a = from; a < 0x100000; a++) plain[a] = wave(a - TONE_START - silent + 1) - wave(a - TONE_START - silent);
  const crossed = new Uint8Array(2 * SIZE);
  for (let i = 0; i < 0x100000; i++) {
    let address = 0, data = 0;
    for (let j = 0; j < 20; j++) if ((i >> j) & 1) address |= 1 << AA[j];
    for (let j = 0; j < 8; j++) if ((plain[i] >> j) & 1) data |= 1 << DD[j];
    crossed[SIZE + address] = data;
  }
  return crossed;
}

/** Messages that load the ROM into a bare worklet and point it at the tone, without reverb. */
export function gpTestSetup(silent = 0): object[] {
  const end = TONE_START + 0x24f0;
  const loop = end - LOOP + 1;
  const values: Array<[paramId: number, value: number]> = [
    [1, 2], [2, TONE_START >> 12], [3, TONE_START & 4095], [4, loop >> 12], [5, loop & 4095], [6, end >> 12], [7, end & 4095],
    [10, 74], [12, -7], [31, 0],
  ];
  return [{ type: 'loadROM', data: gpTestRom(silent).buffer }, ...values.map(([paramId, value]) => ({ type: 'setParameter', paramId, value }))];
}
