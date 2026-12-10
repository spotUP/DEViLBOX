/**
 * Dave Lowe New: a section longer than 256 rows loads and exports in full.
 * Both parsers capped a pattern at 256 rows, so the tail of a longer section was cut from the grid and the grid
 * re-encode (the only export path of a Dave Lowe edit) wrote the section back without it.
 *
 * Fixture: public/data/songs/dave-lowe-new/m-bison.dln. Measured: its longest section is 1024 rows (one section is
 * above 256; the grid shows it across 64-row slices of the shared timeline); incredibleshrinkingsphere.dl (Dave Lowe) peaks at 144 rows, so no real Dave Lowe song reaches the cap.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDaveLoweNewFile } from '../DaveLoweNewParser';
import { patchModuleByVariableLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { dlPlayRows } from '../daveLoweTimeline';

afterAll(() => setGridBaseline(null));

const load = () => {
  const f = readFileSync(resolve(process.cwd(), 'public/data/songs/dave-lowe-new/m-bison.dln'));
  const ab = f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
  return { ab, parse: () => parseDaveLoweNewFile(ab.slice(0), 'm-bison.dln') };
};

describe('Dave Lowe New: sections past 256 rows', () => {
  it('m-bison.dln: the long section loads in full, exports byte-exact unedited, and a tail edit survives export and reload', async () => {
    const { ab, parse } = load();
    const song = await parse();
    const layout = (song as unknown as { uadeVariableLayout: UADEVariablePatternLayout }).uadeVariableLayout;
    const orig = new Uint8Array(ab);

    // the grid is the shared tick timeline in 64-row slices; the long section is one section play spanning slices
    const tl = layout.sectionTimeline!;
    let ch = -1, play = -1;
    for (let c = 0; c < 4 && ch < 0; c++) { const i = tl.plays[c].findIndex((pl) => pl.rows > 256); if (i >= 0) { ch = c; play = i; } }
    expect(ch, 'a section play longer than 256 rows').toBeGreaterThanOrEqual(0);
    const { fp, start } = tl.plays[ch][play];
    const rows = dlPlayRows(tl, song.patterns, ch, play);
    const row = rows.map((c) => c.note > 0).lastIndexOf(true);
    expect(row, 'a note in the tail (past row 256)').toBeGreaterThanOrEqual(256);
    const at = (pats: typeof song.patterns, r: number) => pats[Math.floor((start + r) / tl.sliceRows)].channels[ch].rows[(start + r) % tl.sliceRows];

    // unedited: the grid re-encode of every block reproduces the section bytes (the tail included)
    setGridBaseline(baselineOf(song.patterns));
    const same = patchModuleByVariableLayout(ab, layout, song.patterns);
    expect(Array.from(same.bytes)).toEqual(Array.from(orig));
    const addr = layout.filePatternAddrs[fp];
    const size = layout.filePatternSizes[fp];
    const carried = layout.encoder.encodePattern(layout.blockRows![fp], ch);
    expect(Array.from(carried), 'the carrier rows encode to the section bytes').toEqual(Array.from(orig.subarray(addr, addr + size)));
    // the grid re-encode keeps the tail: its last note is still there (instrument commands are not in the grid)
    const gridBytes = layout.encoder.encodePattern(rows, ch);
    expect(gridBytes.length, 'the grid re-encode carries the whole long section').toBeGreaterThan(1000);

    // edited tail note
    const cell = at(song.patterns, row) as unknown as Record<string, number>;
    const was = cell.note;
    cell.note = was + 2;
    const out = patchModuleByVariableLayout(ab, layout, song.patterns);
    expect(out.refused, 'the re-encoded section fits its slot').toEqual([]);
    expect(out.patched, 'the edit wrote bytes').toBeGreaterThan(0);
    const again = await parseDaveLoweNewFile(out.bytes.slice().buffer as ArrayBuffer, 'm-bison.dln');
    expect(again.uadeVariableLayout!.sectionTimeline!.plays[ch][play].rows, 'the long section is still long').toBe(tl.plays[ch][play].rows);
    expect(at(again.patterns, row).note, 'the tail edit reloads').toBe(was + 2);
    cell.note = was;
    for (let r = 0; r < tl.plays[ch][play].rows; r++) if (r !== row) expect(at(again.patterns, r).note, `row ${r}`).toBe(at(song.patterns, r).note);
  });
});
