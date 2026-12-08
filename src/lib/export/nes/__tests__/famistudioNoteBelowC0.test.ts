import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: a note below C-0 is a note, not an empty cell', () => {
  // turtle_byte pulse 2 (frame 7680, order 20 row 48): B-(-1), instrument 9, volume 10, arp 12 00. convertFurnaceNoteValue
  // returns -1 for it, the same as an empty cell, so the exporter dropped the note, instrument and duty and the ROM held
  // the previous note (252 at duty 2 against Furnace's 2047/1698 at duty 0). Furnace plays it with the period clamped to
  // 2047 and counts the arp steps from the real note, so the export clamps to the lowest note and records the range loss.
  // shortcut: a stream-size bound plus the lossy entry, not a decoded stream check; replace with a stream decoder if one is added.
  it('turtle_byte pulse 2 keeps the B-(-1) note', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/turtle_byte.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.sizes.streams[1]).toBeGreaterThanOrEqual(1449);
    expect(song.lossy.some((l) => /note outside FamiStudio range/.test(String(l)))).toBe(true);
  }, 300_000);
});
