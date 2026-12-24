/**
 * Psycle typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes and a command typed in the grid of a real PSY3 .psy song are
 * saved by the product's native export (exportNativeSong, cpsycle route -> exportAsCpsycle -> cps_edit_save) and
 * read back in their cells after a reload through parsePsycleFile; every untouched cell reads back equal. One edit
 * changes an existing note, the other types a note into an empty cell of another channel.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePsycleFile } from '@/lib/import/formats/CpsycleParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const NAME = 'acidate.psy';
const raw = readFileSync(join(process.cwd(), 'public/data/songs/psycle', NAME));
const load = (b: Uint8Array) => parsePsycleFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, NAME);
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('cpsycle');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  expect(res!.filename.endsWith('.psy')).toBe(true);
  return res!.data;
};

describe('Psycle typed note round trip', () => {
  it('saves an unedited song to the same grid', async () => {
    const song = await load(raw);
    expect(rows(await load(await save(song)))).toEqual(rows(song));
  });

  it('reloads a changed note and a note typed in an empty cell of another channel, leaving every other cell', async () => {
    const song = await load(raw);
    const before = rows(song);
    const p = song.songPositions[0];
    const cells = before[p];
    let a: { ch: number; r: number } | null = null;
    cells.forEach((c, ch) => c.forEach((cell, r) => { if (!a && cell.note > 1 && cell.note < 95 && cell.instrument > 0) a = { ch, r }; }));
    expect(a).not.toBeNull();
    const e = a!;
    let b: { ch: number; r: number } | null = null;
    cells.forEach((c, ch) => c.forEach((cell, r) => { if (!b && ch !== e.ch && cell.note === 0 && cell.instrument === 0 && !cell.effTyp && !cell.effTyp2) b = { ch, r }; }));
    expect(b).not.toBeNull();
    const f = b!;

    const typedA = cells[e.ch][e.r].note + 1;
    const typedB = { note: 49, instrument: cells[e.ch][e.r].instrument, effTyp: 0xfc, eff: 0x80 }; // C-4 on the machine the song already uses
    song.patterns[p].channels[e.ch].rows[e.r].note = typedA;
    Object.assign(song.patterns[p].channels[f.ch].rows[f.r], typedB);

    const got = rows(await load(await save(song)));
    expect(got[p][e.ch][e.r].note).toBe(typedA);
    expect({ note: got[p][f.ch][f.r].note, instrument: got[p][f.ch][f.r].instrument, effTyp: got[p][f.ch][f.r].effTyp, eff: got[p][f.ch][f.r].eff }).toEqual(typedB);
    got[p][e.ch][e.r] = before[p][e.ch][e.r];
    got[p][f.ch][f.r] = before[p][f.ch][f.r];
    expect(got).toEqual(before);
  });
});
