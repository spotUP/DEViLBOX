/**
 * A-Pro-Sys typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real .aps song are saved
 * by the product's native export (exportNativeSong, layout route -> exportAProSys -> patchModuleByLayout /
 * encodeAProSysCell) and read back in their cells after a reload through parseAProSysFile; every untouched cell reads back
 * equal. One edit changes an existing note, the other types a note into a cell with no note.
 * Only one voice of this song reads track bytes no other cell shows, so both edits sit in that voice.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAProSysFile } from '@lib/import/formats/AProSysParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const NAME = 'action.aps';
const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/aprosys', NAME)));
// The product sets the grid baseline when a song loads; the exporter writes the cells that differ from it.
const load = (b: Uint8Array) => { const s = parseAProSysFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, NAME); setGridBaseline(baselineOf(s.patterns)); return s; };
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('layoutExporter');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  expect(res!.filename.endsWith('.aps')).toBe(true);
  return res!.data as Uint8Array;
};

describe('A-Pro-Sys typed note round trip', () => {
  it('saves an unedited song byte-exact and to the same grid', async () => {
    const song = load(raw);
    const out = await save(song);
    expect(Array.from(out)).toEqual(Array.from(raw));
    expect(rows(load(out))).toEqual(rows(song));
  });

  it('reloads a changed note and a note typed in an empty cell, leaving every other cell', async () => {
    const song = load(raw);
    const before = rows(song);
    const off = song.uadePatternLayout!.getCellFileOffset!;
    // A track several voices or steps read shows each its own transpose, so both edits sit in track bytes one cell shows.
    const uses = new Map<number, number>();
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((_, r) => { const o = off(p, r, ch); uses.set(o, (uses.get(o) ?? 0) + 1); })));
    const once = (p: number, ch: number, r: number) => { const o = off(p, r, ch); return o >= 0 && uses.get(o) === 1; };
    let a: { p: number; ch: number; r: number } | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => { if (!a && once(p, ch, r) && cell.note > 1 && cell.note < 95 && cell.instrument > 0) a = { p, ch, r }; })));
    expect(a).not.toBeNull();
    const e = a!;
    // A-Pro-Sys cells carry an instrument byte with no note, so "empty" means no note.
    let b: { p: number; ch: number; r: number } | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => { if (!b && (p !== e.p || r !== e.r) && once(p, ch, r) && cell.note === 0) b = { p, ch, r }; })));
    expect(b).not.toBeNull();
    const f = b!;

    const typedA = before[e.p][e.ch][e.r].note + 1;
    const typedB = { note: 49, instrument: before[e.p][e.ch][e.r].instrument }; // C-4 with the instrument the song already uses
    song.patterns[e.p].channels[e.ch].rows[e.r].note = typedA;
    Object.assign(song.patterns[f.p].channels[f.ch].rows[f.r], typedB);

    expect(rows(load(await save(song)))).toEqual(rows(song));
  });
});
