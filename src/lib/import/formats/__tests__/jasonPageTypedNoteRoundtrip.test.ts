/**
 * Jason Page typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed in the grid is written by the
 * exporter as the pattern note byte of that note, the track transpose beside it (jasonPageGrid.applyJasonPageGridEdits)
 * and reads back in its cell; an unedited save is byte-exact. A pattern byte is played by every track entry that
 * reaches it (a placement each, with its own transpose), so every cell placed on the edited byte reads the new byte
 * under its own transpose; every other cell reads back equal and the file changes in that one byte only.
 * Old .jpo files are Steve Turner modules (AmigaFormatParsers routes them by signature), not this grid.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseJasonPageFile } from '@/lib/import/formats/JasonPageParser';
import { buildJasonPageGrid, jasonPageTypedNote, JASON_PAGE_ROWS_PER_PATTERN as R } from '@/lib/import/formats/jasonPageGrid';
import { exportJasonPage } from '@/lib/export/JasonPageExporter';

const dir = 'public/data/songs/jason-page/';
type Song = Awaited<ReturnType<typeof parseJasonPageFile>>;
const rows = (s: Song) => s.patterns.map((p) => p.channels.map((c) => c.rows));

// fire and ice-1: Graftgold pattern syntax (flagged first byte). virocop-14: the Virocop syntax of Play_2 (porta
// instrument notes take a parameter byte, FC takes one); both go through the same grid and exporter.
describe.each(['fire and ice-1', 'virocop-14'])('Jason Page typed note round trip: %s', (song) => {
  const raw = new Uint8Array(readFileSync(`${dir}jpn.${song}`));
  const smp = new Uint8Array(readFileSync(`${dir}smp.${song}`));
  const load = (b: Uint8Array) => parseJasonPageFile(b.slice().buffer as ArrayBuffer, `jpn.${song}`,
    new Map([[`smp.${song}`, smp.slice().buffer as ArrayBuffer]]));

  it('saves an unedited song byte-exact', async () => {
    const loaded = await load(raw);
    expect(loaded.patterns.length).toBeGreaterThan(0);
    const res = await exportJasonPage(loaded);
    expect(res.warnings).toEqual([]);
    expect(Array.from(res.data)).toEqual(Array.from(raw));
  });

  it('reloads a typed note in its cell and leaves every cell off the edited byte', async () => {
    const grid = buildJasonPageGrid(raw, '')!;
    // A note one byte up that is still below the period table clamp, so it is a new grid note.
    const noteOf = (byte: number, transpose: number) => jasonPageTypedNote(byte, transpose, grid.graftgold)?.note ?? 0;
    const pl = grid.placements.find((p) => p.note > 0 && raw[p.offset] < 0x3f && noteOf(raw[p.offset] + 1, p.transpose) > p.note)!;
    expect(pl).toBeTruthy();
    const loaded = await load(raw);
    const before = structuredClone(rows(loaded));
    const typed = noteOf(raw[pl.offset] + 1, pl.transpose);
    loaded.patterns[Math.floor(pl.tick / R)].channels[pl.voice].rows[pl.tick % R].note = typed;
    const res = await exportJasonPage(loaded);
    expect(res.warnings).toEqual([]);
    const changed = Array.from(res.data).flatMap((b, i) => (b !== raw[i] ? [i] : []));
    expect(changed).toEqual([pl.offset]);
    const got = rows(await load(res.data));
    expect(got[Math.floor(pl.tick / R)][pl.voice][pl.tick % R].note).toBe(typed);
    // By design: every placement of the same pattern byte plays the new byte under its own track transpose.
    for (const q of grid.placements.filter((x) => x.offset === pl.offset)) {
      before[Math.floor(q.tick / R)][q.voice][q.tick % R].note = noteOf(res.data[pl.offset], q.transpose);
    }
    expect(got).toEqual(before);
  });
});
