import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: linear slide shorter than half a semitone', () => {
  // oby1_ingame pulse2 order 4 row 2 (song frame 1548): 01xx moves 0.37 semitone before the next note. The target
  // rounded back to the start note, so the slide was dropped and marked pitch-lossy (Furnace 424 -> 433, ROM held 424).
  it('oby1_ingame pulse2 sub-semitone 01xx is sent, not dropped as lossy', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/oby1_ingame.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.pitchLossy.filter((s) => s.ch === 1)).toEqual([]);
  }, 300_000);
});
