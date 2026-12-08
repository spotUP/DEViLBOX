import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: DPCM initial DMC counter', () => {
  // Byte-Sized Bop: Furnace 0.6.8.3 never writes $4011 (no note-map delta), the ROM wrote 64 on all 388 sample starts and the
  // DAC jumped on every drum. Byte 3 of each sample-table entry = $80 tells the player (famistudio_ca65.s sample_play) to keep the level.
  it('leaves $4011 alone for samples without a note-map delta', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Byte-Sized Bop.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const n = song.sizes.samples / 4;
    expect(n).toBeGreaterThan(0);
    const dac = Array.from({ length: n }, (_, i) => song.music[song.sizes.header + i * 4 + 3]);
    expect(dac).toEqual(new Array<number>(n).fill(0x80));
  });
});
