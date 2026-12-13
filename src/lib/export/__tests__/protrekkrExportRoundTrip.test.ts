/**
 * ProTrekkr export through the vendored Save_Ptk (ptk_save): an unedited export reloads to the same grid,
 * an edited cell reads back as written, and a cell written into the playing song (ptk_set_cell) survives
 * the restart the engine does at song end. Real songs of both file families.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProTrekkrFile } from '@/lib/import/formats/ProTrekkrParser';
import { buildProTrekkrFile } from '@/lib/export/ProTrekkrExporter';
import { openProTrekkrSong } from '@/engine/protrekkr/protrekkrGridWasm';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const bufferOf = (file: string) => {
  const b = readFileSync(join(process.cwd(), 'public/data/songs', file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const grid = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows));
const toBuffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe.each(['protrekkr/primitive.ptk', 'noisetrekker-2/money.ntk'])('ProTrekkr export %s', (file) => {
  it('reloads an unedited export to the same grid and order', async () => {
    const song = await parseProTrekkrFile(bufferOf(file), file);
    const out = await buildProTrekkrFile(song);
    expect(String.fromCharCode(...out.subarray(0, 8))).toBe('PROTREKV');
    const back = await parseProTrekkrFile(toBuffer(out), file);
    expect(back.songPositions).toEqual(song.songPositions);
    expect(grid(back)).toEqual(grid(song));
  });

  it('reads an edited cell back as written', async () => {
    const song = await parseProTrekkrFile(bufferOf(file), file);
    const p = song.songPositions[0];
    const cell = song.patterns[p].channels[0].rows[3];
    Object.assign(cell, { note: 40, instrument: 2, volume: 0x30, effTyp: 0x08, eff: 0x40 });
    const back = await parseProTrekkrFile(toBuffer(await buildProTrekkrFile(song)), file);
    expect(back.patterns[p].channels[0].rows[3]).toMatchObject({ note: 40, instrument: 2, volume: 0x30, effTyp: 0x08, eff: 0x40 });
  });
});

describe('ptk_set_cell', () => {
  it('keeps a live edit across the restart at song end', async () => {
    const m = await openProTrekkrSong(new Uint8Array(bufferOf('protrekkr/primitive.ptk')));
    const bytes = m.HEAPU8.slice(m._ptk_cell(0, 5, 1), m._ptk_cell(0, 5, 1) + 42);
    bytes[0] = 64; bytes[1] = 3;
    const ptr = m._malloc(42);
    m.HEAPU8.set(bytes, ptr);
    m._ptk_set_cell(0, 5, 1, ptr);
    m._free(ptr);
    expect(m._ptk_restart()).toBe(1);
    const at = m._ptk_cell(0, 5, 1);
    expect([m.HEAPU8[at], m.HEAPU8[at + 1]]).toEqual([64, 3]);
  });
});
