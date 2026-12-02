/** New PSM (MASI) PBOD writer (psm-wasm): unedited export is the loaded module; edited cells reparse to the edit while every other cell stays as loaded. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { parsePSMFile } from '@/lib/import/formats/PSMParser';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { exportPSM, type CreatePsmEdit } from '../PSMExporter';

const ROOT = process.cwd();
const FIXTURE = join(ROOT, 'public/data/songs/psm/Epic Pinball - Song 0 - Title.psm');
const NAME = 'Epic Pinball - Song 0 - Title.psm';
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const create: CreatePsmEdit = async (o) =>
  (await import('../../../../public/psm/PsmEdit.js')).default({ ...o, locateFile: (f: string) => resolve(ROOT, 'public/psm', f) });
const load = () => {
  const b = readFileSync(FIXTURE);
  const song = parsePSMFile(new Uint8Array(b), NAME)!;
  song.libopenmptFileData = ab(b);
  return { b, song };
};
const cells = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map(({ note, instrument, volume, effTyp, eff }) => ({ note, instrument, volume, effTyp, eff }))));

describe('PSMExporter (new PSM)', () => {
  it('unedited export is the loaded module', async () => {
    const { b, song } = load();
    const out = await exportPSM(song, 'title', create);
    expect(Buffer.from(await out.data.arrayBuffer()).equals(b)).toBe(true);
    expect(out.warnings).toEqual([]);
  });

  it('edited cells reparse to the edit and leave every other cell as loaded', async () => {
    const { b, song } = load();
    const want = cells(song);
    // One cell in an empty spot and one that overwrites a loaded event, in different patterns.
    const p0 = song.patterns[0].channels;
    const busy = p0.flatMap((c, ci) => c.rows.map((r, ri) => ({ r, ci, ri }))).find(({ r }) => r.note > 0)!;
    const edits: Array<[number, number, number]> = [[1, 2, 5], [0, busy.ci, busy.ri]];
    for (const [p, c, r] of edits) {
      const row = song.patterns[p].channels[c].rows[r];
      song.patterns[p].channels[c].rows[r] = { ...row, note: 49, instrument: 2, volume: 40, effTyp: 0x0F, eff: 0x06 };
      want[p][c][r] = { note: 49, instrument: 2, volume: 40, effTyp: 0x0F, eff: 0x06 };
    }
    const res = await exportPSM(song, 'title', create);
    const out = new Uint8Array(await res.data.arrayBuffer());
    expect(res.warnings).toEqual([]);
    expect(Buffer.from(out).equals(b)).toBe(false);
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 12);
    expect(cells(parsePSMFile(out, NAME)!)).toEqual(want);
  });

  it('an edited order list (changed, removed and added positions) reparses to the edit', async () => {
    const { song } = load();
    const want = cells(song);
    for (const positions of [
      [3, ...song.songPositions.slice(1, -2)],
      [...song.songPositions, 0, 5],
    ]) {
      song.songPositions = positions;
      const res = await exportPSM(song, 'title', create);
      const out = new Uint8Array(await res.data.arrayBuffer());
      expect(res.warnings).toEqual([]);
      expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 12);
      const back = parsePSMFile(out, NAME)!;
      expect(back.songPositions).toEqual(positions);
      expect(cells(back)).toEqual(want);
    }
  });
});
