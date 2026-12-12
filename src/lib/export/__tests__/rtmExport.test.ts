/** Real Tracker 2 writer (rtm-wasm): unedited export is the loaded module; edited cells, an added pattern and orders reparse to the edit while every other cell stays as loaded. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { parseRTMFile } from '@/lib/import/formats/RTMParser';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { exportRTM, type CreateRtmEdit } from '../RTMExporter';

const ROOT = process.cwd();
const FILE = join(ROOT, 'public/data/songs/real-tracker/odyssey.rtm');
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const create: CreateRtmEdit = async (o) =>
  (await import('../../../../public/rtm/RtmEdit.js')).default({ ...o, locateFile: (f: string) => resolve(ROOT, 'public/rtm', f) });
const load = async () => {
  const b = readFileSync(FILE);
  const song = await parseRTMFile(ab(b), 'odyssey.rtm');
  song.libopenmptFileData = ab(b);
  return { b, song };
};
const cells = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map(
  ({ note, instrument, volume, effTyp, eff, effTyp2, eff2 }) => ({ note, instrument, volume, effTyp, eff, effTyp2, eff2 }))));

describe('RTMExporter', () => {
  it('unedited export of odyssey.rtm is the loaded module', async () => {
    const { b, song } = await load();
    const out = await exportRTM(song, 'x', create);
    expect(Buffer.from(await out.data.arrayBuffer()).equals(b)).toBe(true);
    expect(out.warnings).toEqual([]);
  });

  it('edited cells, an added pattern and orders reparse to the edit', async () => {
    const { b, song } = await load();
    const p0 = song.patterns[0].channels;
    const busy = p0.flatMap((c, ci) => c.rows.map((r, ri) => ({ r, ci, ri }))).find(({ r }) => r.note > 0)!;
    const last = song.patterns.length - 1;
    const lastRow = song.patterns[last].length - 1;
    // An added pattern: a copy of pattern 0 with one more edit.
    song.patterns.push({ ...song.patterns[0], id: 'added', channels: song.patterns[0].channels.map((c) => ({ ...c, rows: c.rows.map((r) => ({ ...r })) })) });
    const want = cells(song);
    const added = song.patterns.length - 1;
    const edits: Array<[number, number, number, { note: number; instrument: number; volume: number; effTyp: number; eff: number; effTyp2: number; eff2: number }]> = [
      [0, busy.ci, busy.ri, { note: 49, instrument: 2, volume: 0, effTyp: 0x0F, eff: 0x06, effTyp2: 0, eff2: 0 }],
      [last, 1, lastRow, { note: 97, instrument: 0, volume: 0, effTyp: 0x0E, eff: 0x93, effTyp2: 0x0A, eff2: 0x20 }],
      [0, 0, 10, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0x04, eff2: 0x37 }],
      [added, 2, 5, { note: 61, instrument: 1, volume: 0, effTyp: 0x08, eff: 0x80, effTyp2: 0, eff2: 0 }],
    ];
    for (const [p, c, r, cell] of edits) {
      song.patterns[p].channels[c].rows[r] = { ...song.patterns[p].channels[c].rows[r], ...cell };
      want[p][c][r] = cell;
    }
    const positions = [...song.songPositions.slice(1), 0, added];
    song.songPositions = positions;
    const res = await exportRTM(song, 'x', create);
    const out = new Uint8Array(await res.data.arrayBuffer());
    expect(res.warnings).toEqual([]);
    expect(Buffer.from(out).equals(b)).toBe(false);
    const back = await parseRTMFile(ab(out), 'odyssey.rtm');
    expect(back.songPositions).toEqual(positions);
    expect(cells(back)).toEqual(want);
    // Instruments follow the patterns: their bytes survive the size change.
    expect(back.instruments.length).toBe(song.instruments.length);
  });

  it('warns for a volume column value, which RTM cannot hold', async () => {
    const { song } = await load();
    song.patterns[0].channels[0].rows[0] = { ...song.patterns[0].channels[0].rows[0], volume: 32 };
    const res = await exportRTM(song, 'x', create);
    expect(res.warnings).toEqual(['1 volume column value(s) were not saved (RTM has no volume column)']);
  });
});
