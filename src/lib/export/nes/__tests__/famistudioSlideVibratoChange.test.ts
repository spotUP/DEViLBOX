import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: slide under a vibrato that changes before the next note', () => {
  // sweatsmile_bossfight: E1xy note rows under a running 04xy, with another 04xy (pulse2 order 6 row 10, pulse1 order 16)
  // or an empty 00 (pulse2 order 13 row 19) before the next note. The slide fell back to a 0x50 slide whose vibrato envelope
  // is scaled for the start note (+-7 periods for Furnace's +-5; 80 bad frames in nes-famistudio-check). The slide and the
  // vibrato pieces now go into one pitch envelope, so those rows are no longer marked pitch-lossy.
  it('sweatsmile_bossfight keeps those slides out of the lossy spans', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/sweatsmile_bossfight.fur'));
    const { pitchLossy } = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    const lossyAt = (ch: number, frame: number): boolean => pitchLossy.some((s) => s.ch === ch && s.from <= frame && frame < s.to);
    expect([lossyAt(1, 1160), lossyAt(1, 2498), lossyAt(0, 3168)]).toEqual([false, false, false]);
  }, 300_000);
});
