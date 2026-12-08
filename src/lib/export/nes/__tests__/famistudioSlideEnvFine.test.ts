import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: slide envelope after a played-out pitch override', () => {
  // oby1_ingame pulse1 (song frame 2220): a 02xx slide after a finished [3,0] absolute override fell back to a 0x50
  // slide (ROM 1008, Furnace 1191). Played as a slide envelope, the next row's fine pitch (E590) must keep the fine offset the
  // envelope was built on: fine computed for the slide target put the ROM one period low (863 vs 864).
  it('oby1_ingame pulse1 slides stay in the envelope, not marked pitch-lossy', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/oby1_ingame.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.pitchLossy.filter((s) => s.ch === 0)).toEqual([]);
  }, 300_000);
});
