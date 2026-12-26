/**
 * A ProTracker module becomes an Amiga Hybrid song: every cell by the mapping of docs/formats/amiga-hybrid-effects.md, the sample
 * bytes as they are, and what the player cannot do in the list. How the two sound against each other, tick by tick against
 * pt2_replayer.c: thoughts/spot/2026-12-26-hybrid-stage2.md.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { describeAmigaHybrid, getAmigaHybridWasm, hybridFromMod, hybridModWarnings, readHybridSample, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';

type Cell = readonly [row: number, channel: number, period: number, sample: number, effect: number];

/** One pattern, two samples: 1 plain at volume 64, 2 looped at volume 40. */
function mod(cells: readonly Cell[]): Uint8Array {
  const out = new Uint8Array(1084 + 1024 + 600 + 400), v = new DataView(out.buffer);
  const sample = (n: number, words: readonly number[], volume: number): void => {
    const at = 20 + (n - 1) * 30;
    [words[0], volume, words[1], words[2]].forEach((w, i) => v.setUint16(at + 22 + i * 2, w));
  };
  for (let n = 3; n <= 31; n++) sample(n, [0, 0, 1], 0);
  sample(1, [300, 0, 1], 64);
  sample(2, [200, 50, 100], 40);
  out.set([1, 127], 950);
  out.set(new TextEncoder().encode('M.K.'), 1080);
  for (const [row, channel, period, n, effect] of cells) {
    v.setUint16(1084 + row * 16 + channel * 4, (n & 0xf0) << 8 | period);
    v.setUint16(1086 + row * 16 + channel * 4, (n & 15) << 12 | effect);
  }
  for (let i = 0; i < 1000; i++) out[2108 + i] = i * 7; // the first word of a sample stays what it is
  return out;
}

let m: AmigaHybridWasmModule;
let restoreFetch = (): void => {};
beforeAll(async () => {
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  m = await getAmigaHybridWasm();
});
afterAll(() => restoreFetch());

const cellOf = (file: Uint8Array, row: number, channel: number): number[] => {
  const v = new DataView(file.buffer, file.byteOffset), at = v.getUint32(v.getUint32(0x28)) + (row * 4 + channel) * 6;
  return [...file.subarray(at, at + 6)];
};

const PLAIN: readonly Cell[] = [
  [0, 0, 428, 1, 0], [0, 1, 214, 2, 0xc20], [1, 0, 0, 0, 0x103], [2, 0, 0, 0, 0x204], [3, 0, 381, 0, 0x305], [4, 0, 0, 0, 0x468],
  [5, 0, 0, 0, 0xa0f], [6, 0, 0, 0, 0x502], [7, 0, 0, 0, 0x620], [8, 0, 428, 1, 0x901], [9, 0, 0, 0, 0xf03], [10, 0, 0, 0, 0xe60], [11, 0, 0, 0, 0xe62],
];

describe('ProTracker module to Amiga Hybrid song', { timeout: 30_000 }, () => {
  it('writes every cell by the mapping, with nothing to report', () => {
    const { bytes, reports } = hybridFromMod(m, mod(PLAIN))!;
    expect(reports).toEqual([]);
    expect(PLAIN.map(([row, channel]) => cellOf(bytes, row, channel))).toEqual([
      [49, 1, 0, 0, 0, 0], [61, 2, 33, 0, 0, 0], [0, 0, 0, 0x13, 0, 3], [0, 0, 0, 0x14, 0, 4], [51, 0, 0, 0x15, 0, 5], [0, 0, 0, 0x16, 0, 0x68],
      [0, 0, 0, 0x17, 0, 15], [0, 0, 0, 0x18, 0, 2], [0, 0, 0, 0x19, 0, 0x20], [49, 1, 0, 0x0a, 0, 1], [0, 0, 0, 0x0d, 0, 3], [0, 0, 0, 0x1a, 0, 0], [0, 0, 0, 0x1a, 0, 2],
    ]);
    const song = describeAmigaHybrid(m, bytes);
    expect([song.tracks, song.orders, song.patterns.map((p) => p.rows)]).toEqual([4, [0], [64]]);
  });

  it('carries the sample bytes over as they are', () => {
    const source = mod(PLAIN), { bytes } = hybridFromMod(m, source)!;
    const second = readHybridSample(m, bytes, 2);
    expect([...readHybridSample(m, bytes, 1).data]).toEqual([...new Int8Array(source.buffer, 2108, 600)]);
    expect([...second.data]).toEqual([...new Int8Array(source.buffer, 2708, 400)].slice(0, second.data.length));
    expect([second.loopStart, second.loopLength]).toEqual([100, 200]);
  });

  it('lists what the player cannot do, and where', () => {
    const { reports } = hybridFromMod(m, mod([[0, 0, 428, 1, 0], [1, 0, 0, 0, 0x037], [2, 0, 0, 0, 0x752], [3, 0, 381, 2, 0x305], [4, 0, 0, 0, 0x300], [5, 2, 0, 0, 0xf80]]))!;
    expect(reports.map((r) => [r.kind, r.row, r.channel, r.command, r.param])).toEqual([[1, 1, 0, 0, 0x37], [0, 2, 0, 7, 0x52], [3, 3, 0, 3, 5], [15, 4, 0, 3, 0], [9, 5, 2, 15, 0x80]]);
    expect(hybridModWarnings(reports)).toHaveLength(5);
    expect(hybridModWarnings(reports)[1]).toMatch(/^7xx in 1 cell\(s\), pattern 0 row 2 channel 1: .*left out/);
  });

  it('refuses a file that is no module of 4 channels', () => {
    const eight = mod(PLAIN);
    eight.set(new TextEncoder().encode('8CHN'), 1080);
    expect([hybridFromMod(m, eight), hybridFromMod(m, new Uint8Array(100)), hybridFromMod(m, new Uint8Array(0))]).toEqual([null, null, null]);
  });
});
