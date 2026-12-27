/**
 * Levels of the 303 drum lanes with one drum machine on all lanes and the chains on the mixer channels, offline, no sound made.
 * Usage: npx tsx --tsconfig <tsconfig> tools/303-lane-measure.ts <earlier 303-drum-characters.ts> <out.json>
 * (tsconfig as for tools/303-dirt-measure.ts). Numbers: thoughts/shared/research/one-drum-instrument-2026-12-23.md.
 *
 * What changes with the chain on the channel: the cell volume (volume column) now comes before the chain, where it came
 * after it. `earlier` is the earlier order with the earlier module's chain: chain at full level, then the cell volume.
 * Hats: the owner passed Tidal Lathe (Dirty) with the lofiHouse TR-909 hats chain, EQ3 trim 0, in the earlier order.
 * Its level at cell volume 43 (that song's loud hat) against the kick's is the mark; `trim` is the flat hats trim that
 * puts every profile and drum machine on that mark in the new order.
 * shortcut: the two-bar pattern of 303-dirt-measure.ts at 130 BPM, not the songs' beats; the channel filter as one
 * 12 dB low-pass at Q 1. Upgrade when a song's own level must be exact.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderChain, SR, type Fx } from '../src/test/audio/masterChainRig';
import { stem, through } from './303-dirt-measure';
import * as NOW from './303-drum-characters';

type Lane = 'kick' | 'snare' | 'hats' | 'perc';
type Kit = 'TR909' | 'TR808';
const BPM = 130, MARK = ['lofiHouse', 'TR909', 43] as const;
const db = (x: number): number => Math.round(200 * Math.log10(x + 1e-12)) / 10;
const rms = (x: Float32Array): number => db(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length));
const peak = (x: Float32Array): number => db(x.reduce((p, v) => Math.max(p, Math.abs(v)), 0));
const scaled = (x: Float32Array, dB: number): Float32Array => x.map((v) => v * 10 ** (dB / 20));
const vol = (cell: number): number => 20 * Math.log10(cell / 64);
const r1 = (x: number): number => Math.round(10 * x) / 10;
const lowPass = (closed: number): Fx => ({ id: 'f', category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { type: 'lowpass', frequency: Math.max(80, 20000 * (100 / 20000) ** closed), rolloff: -12, Q: 1, gain: 0 } } as Fx);

async function main(): Promise<void> {
  const [earlierPath, outPath] = process.argv.slice(2);
  if (!earlierPath || !outPath) throw new Error('usage: 303-lane-measure.ts <earlier characters module> <out.json>');
  const WAS = await import(path.resolve(earlierPath)) as typeof NOW;
  await renderChain(null, new Float32Array(SR / 10)); // installs Web Audio
  const result: Record<string, unknown> = {};
  const stems = {} as Record<Kit, Record<Lane, Float32Array>>;
  for (const kit of ['TR909', 'TR808'] as Kit[]) {
    stems[kit] = {} as Record<Lane, Float32Array>;
    for (const [n, lane] of NOW.DRUM_LANE_KEYS.entries()) stems[kit][lane] = await stem(kit, lane, BPM, n < 2 ? -12 : -18);
  }
  // What the channel low-pass takes from each bare lane, dB of RMS, at the most closed positions the specs use.
  const filter: Record<string, number> = {};
  for (const kit of ['TR909', 'TR808'] as Kit[]) for (const [lane, closed] of [['kick', 0.65], ['snare', 0.5], ['snare', 0.3], ['perc', 0.5], ['perc', 0.3], ['hats', 0.75], ['hats', 0.5], ['hats', 0.3], ['hats', 0.28], ['hats', 0.2], ['hats', 0.15], ['hats', 0.1], ['hats', 0.05]] as [Lane, number][]) {
    filter[`${kit} ${lane} ${closed}`] = r1(rms((await renderChain([lowPass(closed)], stems[kit][lane]))[0]) - rms(stems[kit][lane]));
  }
  result.filterLoss = filter;
  console.log('filterLoss', JSON.stringify(filter));
  // The stand-in gain (a high shelf from 10 Hz): how far from +10 dB on the kick, the lane with the lowest notes.
  const shelf = NOW.channelChain('raw909Jam', 'kick', BPM, 'TR909').slice(0, 1) as unknown as Fx[];
  result.shelf = { stated: NOW.DRUM_INPUT.TR909.kick, measured: r1(rms((await renderChain(shelf, stems.TR909.kick))[0]) - rms(stems.TR909.kick)) };
  console.log('shelf', JSON.stringify(result.shelf));

  const now = async (character: string, lane: Lane, kit: Kit, cell: number, trim?: number): Promise<Float32Array> =>
    through(NOW.channelChain(character, lane, BPM, kit, trim) as unknown as Fx[], scaled(stems[kit][lane], vol(cell) - NOW.DRUM_INPUT[kit][lane]), false);
  const kick = async (character: string, kit: Kit): Promise<Float32Array> => through(NOW.channelChain(character, 'kick', BPM, kit).slice(1) as unknown as Fx[], stems[kit].kick, false);
  const passed = scaled(await through(NOW.drumChain(MARK[0], 'hats', BPM, MARK[1], 0) as unknown as Fx[], stems[MARK[1]].hats, false), vol(MARK[2]));
  const mark = rms(passed) - rms(await kick(MARK[0], MARK[1]));
  result.mark = { hatsRms: rms(passed), hatsPeak: peak(passed), hatsAgainstKickRms: r1(mark) };
  console.log('mark', JSON.stringify(result.mark));

  const rows: Record<string, unknown> = {};
  for (const character of Object.keys(NOW.DRUM_TRIM)) for (const kit of ['TR909', 'TR808'] as Kit[]) {
    const k = await kick(character, kit);
    const trim = r1(rms(k) + mark - rms(await now(character, 'hats', kit, MARK[2], 0)));
    const earlierHats = await through(WAS.drumChain(character, 'hats', BPM, kit) as unknown as Fx[], stems[kit].hats, false);
    const hats: Record<string, unknown> = { trim };
    for (const cell of [14, 28, 43, 64]) {
      const y = await now(character, 'hats', kit, cell, trim);
      hats[cell] = { rms: rms(y), peak: peak(y), earlierRms: r1(rms(earlierHats) + vol(cell)), earlierPeak: r1(peak(earlierHats) + vol(cell)) };
    }
    const row: Record<string, unknown> = { kickRms: rms(k), kickPeak: peak(k), hats };
    // Kick, snare and percussion keep chain and trim: only the cell volume moved in front of the chain. Cell 36 is level 5 of 9.
    for (const lane of ['kick', 'snare', 'perc'] as Lane[]) {
      const earlier = lane === 'kick' ? k : await through(WAS.drumChain(character, lane, BPM, kit) as unknown as Fx[], stems[kit][lane], false);
      const full = lane === 'kick' ? await now(character, lane, kit, 64) : undefined, low = await now(character, lane, kit, 36);
      row[lane] = { ...(full ? { rms64: r1(rms(full) - rms(earlier)), peak64: r1(peak(full) - peak(earlier)) } : {}), rms36: r1(rms(low) - rms(earlier) - vol(36)), peak36: r1(peak(low) - peak(earlier) - vol(36)) };
    }
    rows[`${character} ${kit}`] = row;
    console.log(character, kit, JSON.stringify(row));
    writeFileSync(outPath, JSON.stringify({ ...result, rows }, null, 1));
  }
  writeFileSync(`${outPath}.done`, 'done');
  process.exit(0);
}
void main();
