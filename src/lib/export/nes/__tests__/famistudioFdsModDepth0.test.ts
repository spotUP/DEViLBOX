import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue } from '../../../import/formats/furnace/FurnacePatternParser';
import { furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: FDS instrument with mod depth 0 and mod speed after a deeper one', () => {
  // fds.cpp:252-255: depth 0 writes $4084 = 0x40 (sweep envelope mode, never clocked: no $408A), so the gain stays at the
  // previous instrument's depth and the mod unit keeps running on speed. The player halts the mod at depth 0 unless the
  // note carries the 0x58 depth override.
  /** SYNTHETIC FIXTURE (in memory): infinity.fur (NES + FDS, FDS = channel 5) with every channel emptied except FDS order 0: row 0 plays instrument A
   *  (depth 10, speed 40), row 8 plays instrument B (depth 0, speed `speedB`). Returns how often [0x58, 10] occurs. */
  const build = async (speedB: number): Promise<number> => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/infinity.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const s = m.subsongs[0];
    const top = [...m.patterns].filter(([k]) => k.startsWith('0_5_')).flatMap(([, p]) => p.rows).find((c) => { const v = convertFurnaceNoteValue(c); return v >= 0 && v < 253 && c.instrument >= 0; })!;
    const empty = { ...top, note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
    const base = m.instruments[top.instrument], a = m.instruments.length;
    const mk = (modDepth: number, modSpeed: number) => ({ ...base, fds: { initModTableWithFirstWave: false, modDepth, modSpeed, modTable: Array.from({ length: 32 }, (_, i) => (i & 1 ? 1 : 7)) } });
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) =>
      k !== `0_5_${s.orders[5][0]}` ? empty : r === 0 ? { ...top, instrument: a, volume: -1, effects: [] } : r === 8 ? { ...top, instrument: a + 1, volume: -1, effects: [] } : empty) }]));
    const mu = furnaceToFamistudio({ ...m, patterns, instruments: [...m.instruments, mk(10, 40), mk(0, speedB)] }, 0, 0x2000).music;
    let n = 0;
    for (let i = 0; i + 1 < mu.length; i++) if (mu[i] === 0x58 && mu[i + 1] === 10) n++;
    return n;
  };

  it('sends the held depth with the 0x58 override so the mod keeps running, like Furnace', async () => {
    const control = await build(0); // speed 0: the mod unit stops in Furnace too, no override
    expect(await build(40)).toBe(control + 1);
  });
});
