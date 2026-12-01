/** DSMI AMF track re-pack (amf-wasm): unedited export is the loaded module; an edited cell reparses to the edit while every other cell, including those in orders that share the edited track, stays as loaded. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { parseAMFFile } from '@/lib/import/formats/AMFParser';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { exportAMF, type CreateAmfEdit } from '../AMFExporter';

const ROOT = process.cwd();
const FIXTURE = join(ROOT, 'public/data/songs/advanced-music-format/avoid.amf');
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const create: CreateAmfEdit = async (o) =>
  (await import('../../../../public/amf/AmfEdit.js')).default({ ...o, locateFile: (f: string) => resolve(ROOT, 'public/amf', f) });
const load = async () => {
  const b = readFileSync(FIXTURE);
  const song = await parseAMFFile(ab(b), 'avoid.amf');
  song.libopenmptFileData = ab(b);
  return { b, song };
};
const cells = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map(({ note, instrument, volume, effTyp, eff }) => ({ note, instrument, volume, effTyp, eff }))));

describe('AMFExporter (DSMI)', () => {
  it('unedited export is the loaded module', async () => {
    const { b, song } = await load();
    expect(Buffer.from(await (await exportAMF(song, 'avoid', create)).data.arrayBuffer()).equals(b)).toBe(true);
  });

  it('an edited cell reparses to the edit and leaves every other cell as loaded', async () => {
    const { song } = await load();
    const want = cells(song);
    const row = song.patterns[1].channels[2].rows[5];
    song.patterns[1].channels[2].rows[5] = { ...row, note: 49, instrument: 2, volume: 40, effTyp: 0x0F, eff: 0x06 };
    want[1][2][5] = { note: 49, instrument: 2, volume: 40, effTyp: 0x0F, eff: 0x06 };
    const out = new Uint8Array(await (await exportAMF(song, 'avoid', create)).data.arrayBuffer());
    expect(cells(await parseAMFFile(ab(out), 'avoid.amf'))).toEqual(want);
  });
});
