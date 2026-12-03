/**
 * Mark Cooksey typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed in the grid is written by the
 * exporter as its stored note byte (grid note minus the delta in force, markCookseyGrid.applyMarkCookseyGridEdits) and
 * reads back in its cell; an unedited save is byte-exact. One note byte is played by every call and repeat that reaches
 * it (a placement each), so every cell placed on the edited byte moves with it, by the same step; every other cell reads
 * back equal and the file changes in that one byte only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseMarkCookseyFile } from '@/lib/import/formats/MarkCookseyParser';
import { buildMarkCookseyGrid, MARK_COOKSEY_ROWS_PER_PATTERN as R } from '@/lib/import/formats/markCookseyGrid';
import { exportMarkCooksey } from '@/lib/export/MarkCookseyExporter';

const raw = new Uint8Array(readFileSync('public/data/songs/mark-cooksey/mighty bombjack.mc'));
const load = (b: Uint8Array) => parseMarkCookseyFile(b.slice().buffer as ArrayBuffer, 'mighty bombjack.mc');
type Song = Awaited<ReturnType<typeof load>>;
const rows = (s: Song) => s.patterns.map((p) => p.channels.map((c) => c.rows));

describe('Mark Cooksey typed note round trip', () => {
  it('saves an unedited song byte-exact', async () => {
    const res = await exportMarkCooksey(await load(raw));
    expect(res.warnings).toEqual([]);
    expect(Array.from(res.data)).toEqual(Array.from(raw));
  });

  it('reloads a typed note in its cell and leaves every cell off the edited byte', async () => {
    const grid = buildMarkCookseyGrid(raw, '')!;
    const pl = grid.placements.find((p) => raw[p.offset] < 0x5f && p.note > 0)!;
    expect(pl).toBeTruthy();
    const song = await load(raw);
    const before = structuredClone(rows(song));
    const typed = pl.note + 1;
    song.patterns[Math.floor(pl.tick / R)].channels[pl.voice].rows[pl.tick % R].note = typed;
    const res = await exportMarkCooksey(song);
    expect(res.warnings).toEqual([]);
    const changed = Array.from(res.data).flatMap((b, i) => (b !== raw[i] ? [i] : []));
    expect(changed).toEqual([pl.offset]);
    const got = rows(await load(res.data));
    expect(got[Math.floor(pl.tick / R)][pl.voice][pl.tick % R].note).toBe(typed);
    // By design: every placement of the same stored byte plays the new byte (grid note = byte + its own delta).
    const shared = grid.placements.filter((q) => q.offset === pl.offset);
    for (const q of shared) before[Math.floor(q.tick / R)][q.voice][q.tick % R].note = q.note + 1;
    expect(got).toEqual(before);
  });
});
