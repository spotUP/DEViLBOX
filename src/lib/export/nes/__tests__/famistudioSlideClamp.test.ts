import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: linear slide that runs into the period limit', () => {
  // Rise triangle frame 1152: 0244 on C-3 slides down 2.1 semitones per frame until Furnace clamps the period at 2047.
  // Dropping the slide envelope at the clamp fell back to a 0x50 slide (+64 period per frame, marked pitch-lossy);
  // the envelope now ends on the clamped offset and holds it.
  it('Rise triangle 02xx is sent as a pitch envelope, not a lossy 0x50 slide', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Rise_against_the_ashes_to_the_new_dawn.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.pitchLossy.filter((s) => s.ch === 2 && s.from <= 1152 && s.to > 1152)).toEqual([]);
  }, 300_000);

  // Rise order 35 row 48 (song frame 13728): 0204 on pulse2 and triangle runs 496 frames without reaching the period
  // limit. One envelope cannot hold it (the engine's envelope pointer is 8-bit), so it was dropped for a 0x50 slide at
  // the wrong rate; it is now sent as chained pitch envelopes, each 0x49 continuing from the running offset.
  it('Rise 02xx longer than one envelope is sent as chained pitch envelopes, not a lossy 0x50 slide', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Rise_against_the_ashes_to_the_new_dawn.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.pitchLossy.filter((s) => s.ch <= 2 && s.from <= 13728 + 240 && s.to > 13728)).toEqual([]);
  }, 300_000);
});
