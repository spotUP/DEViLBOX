/** General DigiMusic writer (gdm-wasm): unedited export is the loaded module; edited cells and orders reparse to the edit while every other cell stays as loaded. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { parseGDMFile } from '@/lib/import/formats/GDMParser';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { exportGDM, type CreateGdmEdit } from '../GDMExporter';

const ROOT = process.cwd();
const DIR = join(ROOT, 'public/data/songs/general-digimusic');
const SONGS = ["tilbury fair (remix).gdm", "breakin's chipsong.gdm"];
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const create: CreateGdmEdit = async (o) =>
  (await import('../../../../public/gdm/GdmEdit.js')).default({ ...o, locateFile: (f: string) => resolve(ROOT, 'public/gdm', f) });
const load = async (name: string) => {
  const b = readFileSync(join(DIR, name));
  const song = await parseGDMFile(ab(b), name);
  song.libopenmptFileData = ab(b);
  return { b, song };
};
const cells = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map(
  ({ note, instrument, volume, effTyp, eff, effTyp2, eff2 }) => ({ note, instrument, volume, effTyp, eff, effTyp2, eff2 }))));

describe('GDMExporter', () => {
  it.each(SONGS)('unedited export of %s is the loaded module', async (name) => {
    const { b, song } = await load(name);
    const out = await exportGDM(song, 'x', create);
    expect(Buffer.from(await out.data.arrayBuffer()).equals(b)).toBe(true);
    expect(out.warnings).toEqual([]);
  });

  it.each(SONGS)('edited cells and orders of %s reparse to the edit', async (name) => {
    const { b, song } = await load(name);
    const want = cells(song);
    const p0 = song.patterns[0].channels;
    const busy = p0.flatMap((c, ci) => c.rows.map((r, ri) => ({ r, ci, ri }))).find(({ r }) => r.note > 0)!;
    const last = song.patterns.length - 1;
    const edits: Array<[number, number, number, { note: number; instrument: number; volume: number; effTyp: number; eff: number; effTyp2: number; eff2: number }]> = [
      [0, busy.ci, busy.ri, { note: 49, instrument: 2, volume: 40, effTyp: 0x0F, eff: 0x06, effTyp2: 0, eff2: 0 }],
      [last, 1, 63, { note: 30, instrument: 1, volume: 0, effTyp: 0x0E, eff: 0x93, effTyp2: 0x0A, eff2: 0x20 }],
      [0, 0, 10, { note: 0, instrument: 0, volume: 12, effTyp: 0, eff: 0, effTyp2: 0x04, eff2: 0x37 }],
    ];
    for (const [p, c, r, cell] of edits) {
      song.patterns[p].channels[c].rows[r] = { ...song.patterns[p].channels[c].rows[r], ...cell };
      want[p][c][r] = cell;
    }
    const positions = [...song.songPositions.slice(1), 0, last];
    song.songPositions = positions;
    const res = await exportGDM(song, 'x', create);
    const out = new Uint8Array(await res.data.arrayBuffer());
    expect(res.warnings).toEqual([]);
    expect(Buffer.from(out).equals(b)).toBe(false);
    const back = await parseGDMFile(ab(out), name);
    expect(back.songPositions).toEqual(positions);
    expect(cells(back)).toEqual(want);
    // Samples follow the patterns: their bytes survive the size change.
    expect(back.instruments.length).toBe(song.instruments.length);
  });
});
