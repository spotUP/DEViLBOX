import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: merged pitch envelope clamps the period instead of ending', () => {
  // turtle_byte pulse 2 (frame 1629, order 4 row 63, instrument "guitarslide"): the falling relative pitch macro
  // drives the period past 2047. Furnace clamps to 0..2047 (nes.cpp:394-395) and keeps going; ending the merged
  // envelope at the first out-of-range step held the last in-range period (2003 for 2047). The clamped envelope
  // runs on to 2047, so the envelope section grows from 3103 to 3106 bytes.
  // shortcut: a section-size bound, not a decoded envelope check; replace with an envelope decoder if one is added.
  it('turtle_byte envelopes include the clamped tail of the guitarslide pitch envelope', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/turtle_byte.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.sizes.envelopes).toBeGreaterThanOrEqual(3106);
  }, 300_000);
});
