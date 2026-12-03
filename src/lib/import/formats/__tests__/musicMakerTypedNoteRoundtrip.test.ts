/**
 * Music Maker typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real .sdata song are
 * saved by the product's native export (exportNativeSong, musicMaker route -> exportMusicMaker) and read back in their
 * cells after a reload through parseMusicMakerSongFile; every untouched cell reads back equal. One edit changes an
 * existing note (patched in its triple), the other types a note into an empty cell of another voice (a new triple
 * split off the one that covers the cell). Both edits sit in triples played once, so no macro copy elsewhere changes.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMusicMakerSongFile, buildMusicMakerGrid, decodeMusicMakerSong } from '@lib/import/formats/MusicMakerParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const DIR = join(process.cwd(), 'public/data/songs/musicmaker-v8/old/- unknown');
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const side = new Map(['moveback.ip', 'moveback.ip.n'].map((n) => [n, ab(new Uint8Array(readFileSync(join(DIR, n))))]));
const raw = new Uint8Array(readFileSync(join(DIR, 'moveback.sdata')));
const load = (b: Uint8Array) => parseMusicMakerSongFile(b, 'moveback.sdata', side);
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('musicMaker');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  expect(res!.filename.endsWith('.sdata')).toBe(true);
  return res!.data as Uint8Array;
};

describe('Music Maker typed note round trip', () => {
  it('saves an unedited song to the same grid', async () => {
    const song = load(raw);
    expect(rows(load(await save(song)))).toEqual(rows(song));
  });

  it('reloads a changed note and a note typed in an empty cell of another voice, leaving every other cell', async () => {
    const song = load(raw);
    const before = rows(song);
    const { sources } = buildMusicMakerGrid(decodeMusicMakerSong(raw));
    const uses = new Map<number, number>();
    sources.forEach((pp) => pp.forEach((vv) => vv.forEach((s) => { if (s) uses.set(s.at, (uses.get(s.at) ?? 0) + 1); })));
    const once = (p: number, v: number, r: number) => { const s = sources[p][v][r]; return !!s?.note && !s.legato && uses.get(s.at) === 1; };

    let a: { p: number; ch: number; r: number } | null = null;
    let b: { p: number; ch: number; r: number } | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => {
      if (!a && once(p, ch, r) && cell.note < 95 && cell.instrument > 0) a = { p, ch, r };
    })));
    expect(a).not.toBeNull();
    const e = a!;
    // An empty cell two rows after a note played once, in another voice: the note's triple covers it.
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => {
      if (!b && ch !== e.ch && r >= 2 && cell.note === 0 && cell.instrument === 0 && c[r - 1].note === 0
        && once(p, ch, r - 2) && c[r - 2].instrument > 0 && c[r - 2].instrument <= 16) b = { p, ch, r };
    })));
    expect(b).not.toBeNull();
    const f = b!;

    const typedA = before[e.p][e.ch][e.r].note + 2; // +2: a pitch the quarter-tone note table holds (musicMakerExport.test.ts)
    const typedB = { note: before[f.p][f.ch][f.r - 2].note + 2, instrument: before[f.p][f.ch][f.r - 2].instrument }; // the note before, +2
    song.patterns[e.p].channels[e.ch].rows[e.r].note = typedA;
    Object.assign(song.patterns[f.p].channels[f.ch].rows[f.r], typedB);

    const got = rows(load(await save(song)));
    expect(got[e.p][e.ch][e.r].note).toBe(typedA);
    expect({ note: got[f.p][f.ch][f.r].note, instrument: got[f.p][f.ch][f.r].instrument }).toEqual(typedB);
    got[e.p][e.ch][e.r] = before[e.p][e.ch][e.r];
    got[f.p][f.ch][f.r] = before[f.p][f.ch][f.r];
    expect(got).toEqual(before);
  });
});
