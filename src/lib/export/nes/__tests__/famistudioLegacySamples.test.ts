import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { convertLegacySamples, furnaceToFamistudio } from '../famistudioSong';

const load = async (name: string): Promise<FurnaceModule> => {
  const fur = readFileSync(path.resolve(import.meta.dirname, `../../../../../public/data/songs/furnace/nes/${name}.fur`));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};
/** Instruments of the DPCM notes of pattern `p`. */
const noteIns = (m: FurnaceModule, p: number): number[] => [...new Set(m.patterns.get(`0_4_${p}`)!.rows.filter((c) => c.note >= 1 && c.note <= 12).map((c) => c.instrument))];
const samples = (m: FurnaceModule): Array<{ len: number; rate: number }> => {
  const s = furnaceToFamistudio(m, 0, 0x2000);
  return Array.from({ length: s.sizes.samples / 4 }, (_, i) => ({ len: s.music[s.sizes.header + i * 4 + 1], rate: s.music[s.sizes.header + i * 4 + 2] & 15 }));
};

describe('FamiStudio export: DPCM notes of songs before version 239 (Furnace legacySample.cpp)', () => {
  // carve_your_own_path (v236), dev258 capture frame 6760 (order 33 row 0): $4010 rate 9 = the 11025 Hz sample rate, not C-2's rate 3.
  it('plays a pattern before the first sample instrument at the sample rate (carve_your_own_path)', async () => {
    const m = await load('carve_your_own_path'), c = convertLegacySamples(m);
    expect([noteIns(c, 0), noteIns(c, 1)]).toEqual([[m.instruments.length], [m.instruments.length]]);
    expect(noteIns(c, 3)).toEqual(noteIns(m, 3)); // after the NES instrument at order 32
    expect(noteIns(m, 0)).toEqual([0]); // the input module stays as loaded
    expect(samples(m).map((x) => x.rate)).toContain(9);
  });

  // Rise_against_the_ashes_to_the_new_dawn (v223), dev258 capture frame 9240 (order 24 row 4): C# plays sample 1 ($4013 = 12), C sample 0 (8).
  it('picks the sample by note % 12 (Rise_against_the_ashes_to_the_new_dawn)', async () => {
    const m = await load('Rise_against_the_ashes_to_the_new_dawn');
    expect(samples(m)).toEqual(expect.arrayContaining([{ len: 8, rate: 9 }, { len: 12, rate: 9 }]));
    // Sample 0 has 934 samples = 116 bytes + 6 bits; Furnace leaves the last two bits at its 0xaa pad (dev258 frame 8448).
    expect(furnaceToFamistudio(m, 0, 0x2000).dpcm![116] & 0xc0).toBe(0x80);
  });

  it('leaves songs of version 239 and later alone', async () => {
    const m = { ...(await load('carve_your_own_path')), version: 239 };
    expect(convertLegacySamples(m)).toBe(m);
  });
});
