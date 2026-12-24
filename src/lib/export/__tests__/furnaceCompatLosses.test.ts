import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue } from '../../import/formats/furnace/FurnacePatternParser';
import { compatFlagLosses, rowJump } from '../furnaceCompatLosses';
import { furnaceToHuge } from '../gb/hugeSong';
import { furnaceToMds } from '../md/mdsSong';

const load = async (file: string): Promise<FurnaceModule> => {
  const b = readFileSync(path.resolve(import.meta.dirname, '../../../../public/data/songs/furnace', file));
  return parseFurnaceSong(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
};
const flagLines = (lossy: string[]): string[] => lossy.filter((l) => l.startsWith('compatibility flag'));
const withFlags = (m: FurnaceModule, flags: Record<string, unknown>): FurnaceModule => ({ ...m, compatFlags: { ...m.compatFlags, ...flags } });

describe('Furnace compatibility flags an export does not follow', () => {
  it('names a flag the Game Boy export ignores, and only when the song sets it', async () => {
    const m = await load('gameboy/lagtrain.fur');
    expect(flagLines(furnaceToHuge(withFlags(m, { oneTickCut: true })).lossy).join()).toContain('oneTickCut');
    expect(flagLines(furnaceToHuge(withFlags(m, { oneTickCut: false })).lossy).join()).not.toContain('oneTickCut');
  });

  it('stays silent when the flag is set but no row meets it', async () => {
    const m = await load('gameboy/lagtrain.fur');
    const patterns = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((c) => (convertFurnaceNoteValue(c) >= 0 ? { ...c, effects: [...c.effects, { type: 0x03, value: 0x10 }] } : c)) }]));
    expect(compatFlagLosses(withFlags({ ...m, patterns }, { oneTickCut: true }), 0, 4, ['oneTickCut'])).toEqual([]);
  });

  it('follows 0Bxx and 0Dxx on one row as FurnaceSequencer.cpp does', () => {
    const b = { type: 0x0b, value: 5 }, d = { type: 0x0d, value: 3 };
    expect(rowJump([b, d], 0, false)).toEqual({ order: 5, row: 3 });
    expect(rowJump([b, d], 1, false)).toEqual({ order: 5, row: 0 });
    expect(rowJump([b, d], 2, false)).toEqual({ order: -2, row: 3 });
    expect(rowJump([d], 0, true)).toEqual({ order: -1, row: 0 });
  });

  it('plays the last order of a Mega Drive song to its end with ignoreJumpAtEnd', async () => {
    const m = await load('genesis/darkstar.fur'), s = m.subsongs[0], last = s.ordersLen - 1;
    const key = `0_0_${s.orders[0][last]}`, p = m.patterns.get(key)!;
    // Every order of channel 0 that plays this pattern gets a pattern number of its own, so only the last order jumps.
    const free = 200, orders = s.orders.map((o, ch) => (ch ? o : o.map((v, i) => (i === last ? free : v))));
    const song = (jump: boolean): FurnaceModule => ({ ...m, subsongs: [{ ...s, orders }], patterns: new Map(m.patterns).set(`0_0_${free}`, { ...p, rows: p.rows.map((c, r) => (jump && r === 1 ? { ...c, effects: [...c.effects, { type: 0x0d, value: 0 }] } : c)) }) });
    const bytes = (x: FurnaceModule): number[] => [...furnaceToMds(x).seq];
    expect(bytes(withFlags(song(true), { ignoreJumpAtEnd: true }))).toEqual(bytes(song(false)));
    expect(bytes(song(true))).not.toEqual(bytes(song(false)));
  });
});
