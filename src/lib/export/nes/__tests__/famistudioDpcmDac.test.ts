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

  // nes_feature_test: Furnace 11xx writes $4011 at once (nes.cpp DIV_CMD_NES_DMC); the ROM wrote nothing (frame 38: 64 vs none).
  // The exporter sends FamiStudio's delta-counter opcode $52 with bit 7 set (write now) for every 11xx.
  it('exports 11xx as delta-counter opcode $52 with bit 7 set', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const want = new Set<number>();
    for (const p of m.patterns.values()) for (const r of p.rows) for (const e of r?.effects ?? []) if (e.type === 0x11) want.add(0x80 | (e.value & 0x7f));
    expect(want.size).toBeGreaterThan(0);
    const song = furnaceToFamistudio(m, 0, 0x2000);
    const got = new Set<number>();
    for (let i = 0; i + 1 < song.music.length; i++) if (song.music[i] === 0x52 && want.has(song.music[i + 1])) got.add(song.music[i + 1]);
    expect([...got].sort()).toEqual([...want].sort());
  });
});
