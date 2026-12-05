/**
 * Mark Cooksey old player grid (mco. data files, markCookseyGrid.oldPlayerReader): the walker reads subsong 0's four
 * command streams into one grid row per 50 Hz frame. Every placed note is a note command (byte 00 at offset - 1) whose
 * period byte is (grid note - delta) * 2, and its cell holds that note. The new player (D040 D040 4EFB) grid is the one
 * it was before the old player was added: counts recorded from the walker before the change.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseMarkCookseyFile } from '@/lib/import/formats/MarkCookseyParser';
import {
  applyMarkCookseyGridEdits, buildMarkCookseyGrid, markCookseySubsongCount, MARK_COOKSEY_ROWS_PER_PATTERN as R,
} from '@/lib/import/formats/markCookseyGrid';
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

  it('has exactly the sample table entries as instruments, none invented', async () => {
    // The sample table (data long +4 from 0x1C) ends where its first sample starts: 28 bytes, so 7 samples
    // (markcooksey_old.c mco_sample_count). Subsong 0 plays 1-5; 6 and 7 play in subsongs 1 and 3.
    const u32 = (o: number) => ((raw[o] << 24) | (raw[o + 1] << 16) | (raw[o + 2] << 8) | raw[o + 3]) >>> 0;
    const table = 0x1c + u32(0x1c + 4);
    expect(u32(table)).toBe(28);
    const song = await load(raw);
    expect(song.instruments.map((i) => [i.id, i.type])).toEqual([1, 2, 3, 4, 5, 6, 7].map((id) => [id, 'sample']));
    for (const id of [6, 7]) {
      const at = table + u32(table + 4 * (id - 1)), words = (raw[at] << 8) | raw[at + 1];
      expect(words).toBeGreaterThan(0);
      // the WAV holds the sample's own bytes: words * 2 of 8-bit data after a header
      expect(song.instruments[id - 1].sample?.audioBuffer?.byteLength ?? 0).toBeGreaterThanOrEqual(words * 2);
    }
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
  it('builds each subsong as its own grid and saves each unedited byte-exact', async () => {
    // Subsong records are 16 bytes from data +8; the first stream starts after the last one (mco_load): 5 tunes.
    expect(markCookseySubsongCount(raw)).toBe(5);
    const counts = [7736, 1704, 53, 193, 81];
    for (let s = 0; s < 5; s++) {
      const g = buildMarkCookseyGrid(raw, '', s)!;
      expect(g.placements.length).toBe(counts[s]);
      expect(Array.from(applyMarkCookseyGridEdits(raw, g.patterns, s).data)).toEqual(Array.from(raw));
    }
    expect(buildMarkCookseyGrid(raw, '', 5)).toBeNull();
    const song = await parseMarkCookseyFile(raw.slice().buffer as ArrayBuffer, 'mco.overlander', { count: 5, current: 1, fileName: 'mco.overlander' });
    expect(song.fileSubsongs?.current).toBe(1);
    expect(song.fileSubsongs?.count).toBe(5);
    const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((r) => r.instrument))));
    expect(used.has(6) || used.has(7)).toBe(true);
    const res = await exportMarkCooksey(song);
    expect(Array.from(res.data)).toEqual(Array.from(raw));
  });

  it('marks a 04 retune with tone portamento and writes only its period byte back', async () => {
    const at = buildMarkCookseyGrid(raw, '')!.placements[0].offset;
    const src = raw.slice();
    src[at - 1] = 0x04; // same size as the 00 note op: period byte follows, no sample restart
    const g = buildMarkCookseyGrid(src, '')!;
    const pl = g.placements.find((p) => p.offset === at)!;
    expect(pl.retune).toBe(true);
    const cell = g.patterns[Math.floor(pl.tick / R)].channels[pl.voice].rows[pl.tick % R];
    expect([cell.note, cell.effTyp, cell.eff]).toEqual([pl.note, 0x03, 0]);
    expect(Array.from(applyMarkCookseyGridEdits(src, g.patterns, 0).data)).toEqual(Array.from(src));
    cell.note = pl.note + 1;
    const out = applyMarkCookseyGridEdits(src, g.patterns, 0).data;
    expect(Array.from(out).flatMap((b, i) => (b !== src[i] ? [i] : []))).toEqual([at]);
    expect(out[at - 1]).toBe(0x04);
  });
});
