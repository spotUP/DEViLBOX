/** Quartet (qpa.*) export through the native router: unedited export is the loaded file; edited cells survive a reload. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseQuartetFile } from '@/lib/import/formats/QuartetParser';
import { exportNativeSong } from '../nativeExportRouter';

const DIR = join(process.cwd(), 'public/data/songs/quartet');
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const load = (b: Uint8Array) => parseQuartetFile(ab(b), 'qpa.DemoMusic', undefined, new Map([['SMP.DemoMusic', ab(readFileSync(join(DIR, 'SMP.DemoMusic')))]]));

describe('Quartet PCM export', () => {
  it('unedited qpa.DemoMusic exports byte-identical', async () => {
    const b = readFileSync(join(DIR, 'qpa.DemoMusic'));
    const r = await exportNativeSong(await load(b));
    expect(r?.filename).toBe('qpa.DemoMusic');
    expect(Buffer.from(r!.data).equals(b)).toBe(true);
    expect(r!.warnings).toEqual([]);
  });

  it('an edited note, sample, volume and an empty cell survive export and reload', async () => {
    const b = readFileSync(join(DIR, 'qpa.DemoMusic'));
    const song = await load(b);
    const rows = song.patterns[0].channels[0].rows;
    const r = rows.findIndex((c) => c.note > 0);
    const e = rows.findIndex((c, i) => i > r && c.note > 0);
    const note = rows[r].note === 37 ? 39 : 37; // C-3 / D-3: in the table at octave 1
    rows[r] = { ...rows[r], note, instrument: 3, volume: 0x30 };
    rows[e] = { ...rows[e], note: 0, instrument: 0, volume: 0 };
    const out = await exportNativeSong(song);
    expect(out!.warnings).toEqual([]);
    expect(out!.data.length).toBe(b.length);
    const back = (await load(out!.data)).patterns[0].channels[0].rows;
    expect([back[r].note, back[r].instrument, back[r].volume]).toEqual([note, 3, 0x30]);
    expect(back[e].note).toBe(0);
    expect(back.filter((_, i) => i !== r && i !== e)).toEqual(rows.filter((_, i) => i !== r && i !== e));
  });
});
