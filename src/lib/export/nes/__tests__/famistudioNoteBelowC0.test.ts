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
  // Compared with the same song without that note: a byte count of its own moves with every change to the pitch envelopes.
  it('turtle_byte pulse 2 keeps the B-(-1) note', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/turtle_byte.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const cell = m.patterns.get(`0_1_${m.subsongs[0].orders[1][20]}`)!.rows[48];
    expect([cell.note, cell.octave]).toEqual([11, -1]);
    Object.assign(cell, { note: 0, octave: 0, instrument: -1, volume: -1 });
    expect(song.sizes.streams[1]).toBeGreaterThan(furnaceToFamistudio(m, 0, 0x2000).sizes.streams[1]);
    expect(song.lossy.some((l) => /note outside FamiStudio range/.test(String(l)))).toBe(true);
  }, 300_000);
});
