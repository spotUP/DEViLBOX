import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { adsrReleaseLost, expandProcMacro, furnaceToFamistudio } from '../famistudioSong';

type Mac = Parameters<typeof expandProcMacro>[0];

describe('FamiStudio export: pre-245 ADSR macro timing', () => {
  // infinity.fur (version 197) "Lead 1" duty ADSR: low 1, high 3, attack 6, other rates 0. Furnace dev258
  // rescales the rate on load (instrument.cpp convertOldADSRLFO: 6 * 512 / 255 = 12) and adds it to a 16-bit position, so duty 2
  // starts on tick 22 (256 / 12). Furnace 0.6.8.3 reached it on tick 15.
  it('reaches the middle value on tick 22 like Furnace dev258', () => {
    const mac = { code: 2, type: 3, data: [1, 3, 6, 0, 0, 0, 0, 0], length: 8, loop: 255, release: 255, delay: 0, speed: 1, open: 3 } as unknown as Mac;
    const out = expandProcMacro(mac, 197).data;
    expect(out.slice(0, 20).every((v) => v === 1)).toBe(true);
    expect(out[20]).toBe(1);
    expect(out[21]).toBe(2);
  });
});

describe('FamiStudio export: note release on a volume ADSR that is still moving', () => {
  const LOST = 'note release while a volume ADSR is still moving';
  // [low, high, attack, hold, decay, sustain level, sustain time, sustain rate, release rate], version 245 units (1/256 level per tick)
  const adsr = (...data: number[]): Mac => ({ code: 0, type: 2, data: [...data, ...Array<number>(16 - data.length).fill(0)], length: 16, loop: 255, release: 255, delay: 0, speed: 1 }) as unknown as Mac;

  it('loses the release while the level moves, not once it holds or has ended', () => {
    const falling = adsr(0, 15, 4096, 0, 64, 0, 0, 64, 512); // never stands still, silent after about 65 ticks
    expect(adsrReleaseLost(falling, 245, 10)).toBe(true);
    expect(adsrReleaseLost(falling, 245, 200)).toBe(false);
    const held = adsr(0, 15, 256, 0, 512, 8, 0, 0, 512); // reaches level 8 and holds it
    expect(adsrReleaseLost(held, 245, 5)).toBe(true); // released in the attack, below the held level
    expect(adsrReleaseLost(held, 245, 100)).toBe(false);
    expect(adsrReleaseLost(adsr(0, 15, 4096, 0, 512, 8, 0, 0, 0), 245, 100)).toBe(false); // release rate 0: the level stays
  });

  it('names it in the loss list of a song (delarosamazapan, its ADSRs made to fall slowly)', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../third-party/furnace-master/demos/nes/delarosamazapan.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const named = (): boolean => furnaceToFamistudio(m, 0, 0x2000).lossy.some((l) => l.startsWith(LOST));
    expect(named()).toBe(false);
    for (const mac of m.instruments.flatMap((i) => i.macros)) if (mac.code === 0 && ((mac.type >> 1) & 3) === 1) { mac.data[4] = 1; mac.data[5] = 0; }
    expect(named()).toBe(true);
  });
});

describe('FamiStudio export: LFO arp macro range check', () => {
  it('Byte-Sized Bop: an octave LFO (-12 / 0) is not taken for a step above B-8', async () => {
    // Its parameter bytes hold the LFO speed 226, which the range check read as an arp step on 112 notes.
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Byte-Sized Bop.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    expect(furnaceToFamistudio(m).lossy.filter((l) => l.startsWith('arp step above B-8'))).toEqual([]);
  });
});
