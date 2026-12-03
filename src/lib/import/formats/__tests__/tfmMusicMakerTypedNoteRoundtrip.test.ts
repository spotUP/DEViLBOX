/**
 * TFM Music Maker typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real .tfe song
 * are saved by the product's native export (exportNativeSong, tfmMusicMaker route -> exportTfmMusicMaker: unpack, write
 * the columns, pack) and read back in their cells after a reload through parseTfmMusicMakerFile; every untouched cell
 * reads back equal. One edit changes an existing note, the other types a note into an empty cell of another channel.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTfmMusicMakerFile } from '@lib/import/formats/TFMMusicMakerParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const NAME = 'rainstorm.tfe';
const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/tfm-music-maker', NAME)));
// The product sets the grid baseline when a song loads; the exporter writes the cells that differ from it.
const load = async (b: Uint8Array) => { const s = await parseTfmMusicMakerFile(b, NAME); setGridBaseline(baselineOf(s.patterns)); return s; };
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('tfmMusicMaker');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  expect(res!.filename.endsWith('.tfe')).toBe(true);
  return res!.data as Uint8Array;
};

describe('TFM Music Maker typed note round trip', () => {
  it('saves an unedited song to the same grid', async () => {
    const song = await load(raw);
    const before = rows(song);
    expect(rows(await load(await save(song)))).toEqual(before);
  });

  it('reloads a changed note and a note typed in an empty cell of another channel, leaving every other cell', async () => {
    const song = await load(raw);
    const before = rows(song);
    let a: { p: number; ch: number; r: number } | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => { if (!a && cell.note > 1 && cell.note < 95 && cell.instrument > 0) a = { p, ch, r }; })));
    expect(a).not.toBeNull();
    const e = a!;
    let b: { ch: number; r: number } | null = null;
    before[e.p].forEach((c, ch) => c.forEach((cell, r) => { if (!b && ch !== e.ch && cell.note === 0 && cell.instrument === 0) b = { ch, r }; }));
    expect(b).not.toBeNull();
    const f = b!;

    const typedA = before[e.p][e.ch][e.r].note + 1;
    const typedB = { note: 49, instrument: before[e.p][e.ch][e.r].instrument }; // C-4 with the instrument the song already uses
    song.patterns[e.p].channels[e.ch].rows[e.r].note = typedA;
    Object.assign(song.patterns[e.p].channels[f.ch].rows[f.r], typedB);

    const got = rows(await load(await save(song)));
    expect(got[e.p][e.ch][e.r].note).toBe(typedA);
    expect({ note: got[e.p][f.ch][f.r].note, instrument: got[e.p][f.ch][f.r].instrument }).toEqual(typedB);
    got[e.p][e.ch][e.r] = before[e.p][e.ch][e.r];
    got[e.p][f.ch][f.r] = before[e.p][f.ch][f.r];
    expect(got).toEqual(before);
  });
});
