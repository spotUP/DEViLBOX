/**
 * Mark Cooksey old player grid (mco. data files, markCookseyGrid.oldPlayerReader): the walker reads subsong 0's four
 * command streams into one grid row per 50 Hz frame. Every placed note is a note command (byte 00 at offset - 1) whose
 * period byte is (grid note - delta) * 2, and its cell holds that note. The new player (D040 D040 4EFB) grid is the one
 * it was before the old player was added: counts recorded from the walker before the change.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseMarkCookseyFile } from '@/lib/import/formats/MarkCookseyParser';
import { buildMarkCookseyGrid, MARK_COOKSEY_ROWS_PER_PATTERN as R } from '@/lib/import/formats/markCookseyGrid';
import { exportMarkCooksey } from '@/lib/export/MarkCookseyExporter';

const OLD = 'public/data/songs/mark-cooksey-old/mco.overlander';
const raw = new Uint8Array(readFileSync(OLD));
const load = (b: Uint8Array) => parseMarkCookseyFile(b.slice().buffer as ArrayBuffer, 'mco.overlander');

describe('Mark Cooksey old player grid', () => {
  it('reads mco.overlander into a grid whose notes are the stored period bytes', () => {
    const grid = buildMarkCookseyGrid(raw, '')!;
    expect(grid).toBeTruthy();
    expect(grid.patterns.length).toBe(344);
    expect(grid.placements.length).toBe(7736);
    for (const pl of grid.placements) {
      expect(raw[pl.offset - 1]).toBe(0x00);
      expect((pl.note - pl.delta) * 2).toBe(raw[pl.offset]);
      expect(grid.patterns[Math.floor(pl.tick / R)].channels[pl.voice].rows[pl.tick % R].note).toBe(pl.note);
    }
    expect(new Set(grid.placements.map((p) => p.voice)).size).toBe(4);
  });

  it('loads sample instruments and saves unedited byte-exact', async () => {
    const song = await load(raw);
    for (let id = 1; id <= 5; id++) expect(song.instruments[id - 1].type).toBe('sample');
    const res = await exportMarkCooksey(song);
    expect(res.warnings).toEqual([]);
    expect(Array.from(res.data)).toEqual(Array.from(raw));
  });

  it('writes a typed note as its period byte', async () => {
    const grid = buildMarkCookseyGrid(raw, '')!;
    const pl = grid.placements.find((p) => p.note > 0 && (p.note + 1 - p.delta) * 2 <= (p.maxByte ?? 0))!;
    const song = await load(raw);
    song.patterns[Math.floor(pl.tick / R)].channels[pl.voice].rows[pl.tick % R].note = pl.note + 1;
    const res = await exportMarkCooksey(song);
    const changed = Array.from(res.data).flatMap((b, i) => (b !== raw[i] ? [i] : []));
    expect(changed).toEqual([pl.offset]);
    expect(res.data[pl.offset]).toBe(raw[pl.offset] + 2);
  });

  it('leaves the new player grids as they were', () => {
    for (const [file, ticks, patterns, blocks, placements] of [
      ['grand_national-title.mc', 10112, 158, 34, 4810],
      ['mighty bombjack.mc', 1356, 22, 16, 529],
    ] as const) {
      const g = buildMarkCookseyGrid(new Uint8Array(readFileSync(`public/data/songs/mark-cooksey/${file}`)), '')!;
      expect([g.patterns.length * R >= ticks, g.patterns.length, g.blockRows.length, g.placements.length]).toEqual([true, patterns, blocks, placements]);
    }
  });
});
