/**
 * Euphony typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real .eup song are
 * saved by the product's native export (exportNativeSong, eupmini route -> exportAsEup -> eup_edit_note /
 * eup_edit_insert) and read back in their cells after a reload through parseEupFile; every untouched cell reads back
 * equal. One edit changes an existing note, the other types a note into an empty cell of another channel.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEupFile } from '@/lib/import/formats/EupminiParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const NAME = 'Traumerei.eup';
const raw = readFileSync(join(process.cwd(), 'public/data/songs/euphony/Schumann - Traumerei', NAME));
const load = (b: Uint8Array) => parseEupFile(NAME, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('eupmini');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  expect(res!.filename.endsWith('.eup')).toBe(true);
  return res!.data;
};

describe('Euphony typed note round trip', () => {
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
    cells.forEach((c, ch) => c.forEach((cell, r) => { if (!b && ch !== e.ch && cell.note === 0 && cell.instrument === 0) b = { ch, r }; }));
    expect(b).not.toBeNull();
    const f = b!;

    const typedA = cells[e.ch][e.r].note + 1;
    const typedB = { note: 49, instrument: cells[e.ch][e.r].instrument }; // C-4 with the instrument the song already uses
    song.patterns[p].channels[e.ch].rows[e.r].note = typedA;
    Object.assign(song.patterns[p].channels[f.ch].rows[f.r], typedB);

    const got = rows(await load(await save(song)));
    expect(got[p][e.ch][e.r].note).toBe(typedA);
    expect({ note: got[p][f.ch][f.r].note, instrument: got[p][f.ch][f.r].instrument }).toEqual(typedB);
    got[p][e.ch][e.r] = before[p][e.ch][e.r];
    got[p][f.ch][f.r] = before[p][f.ch][f.r];
    expect(got).toEqual(before);
  });
});
