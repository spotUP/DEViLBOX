/**
 * Furnace keyOffAffectsArp (playback.cpp 887-896): on SN76489, PCE and Genesis PSG a note played while the key is off
 * (channel start, note off, note release) clears the sticky 00 arp before the row's effects; a note while the key is on keeps it.
 * Each case compares the export with no effect on the later row against the export with the effect Furnace implies there.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFurnaceSong } from '../../import/formats/FurnaceSongParser';
import type { FurnacePatternCell } from '../../import/formats/furnace/FurnacePatternParser';
import { furnaceToMds } from '../md/mdsSong';
import { furnaceToHusic, type HusicLayout } from '../pce/husicSong';
import { convertPattern } from '../sms/banjoSong';
import { Lossy } from '../md/mdsSong';

const root = join(__dirname, '../../../..');
type Fx = { type: number; value: number }[];
const cell = (note: number, effects: Fx = []): FurnacePatternCell => ({ note, octave: 0, instrument: -1, volume: -1, effects });
const ARP: Fx = [{ type: 0x00, value: 0x47 }];
const OFF: Fx = [{ type: 0x00, value: 0 }];
// Row 0: note + 00 47; row 1: note off (or a second note); row 2: a note.
const rowsOf = (row1: FurnacePatternCell, row2fx: Fx) => [cell(72, ARP), row1, cell(74, row2fx)];

async function exportWith(song: string, ch: number, rows: FurnacePatternCell[], conv: (m: Awaited<ReturnType<typeof parseFurnaceSong>>) => Uint8Array) {
  const b = readFileSync(join(root, 'public/data/songs/furnace', song));
  const m = await parseFurnaceSong(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
  const key = `0_${ch}_${m.subsongs[0].orders[ch][0]}`;
  // A channel the song leaves unused has no pattern: give it an empty one.
  if (!m.patterns.get(key)) m.patterns.set(key, { ...m.patterns.values().next().value!, rows: Array.from({ length: m.subsongs[0].patLen }, () => cell(0)) });
  const pat = m.patterns.get(key)!;
  rows.forEach((c, r) => { pat.rows[r] = c; });
  return Buffer.from(conv(m));
}

describe('00 arp cleared by a note after a note off (keyOffAffectsArp)', () => {
  it('Banjo (SN76489) turns the arp off on that note', () => {
    const run = (cells: FurnacePatternCell[]) => convertPattern((r) => cells[r], cells.length, 0, 1, 0, 0, new Lossy());
    expect(run(rowsOf(cell(180), []))).toEqual(run(rowsOf(cell(180), OFF)));
    // Carried across patterns: a later pattern's first note after a note off clears the arp the previous pattern set.
    const ka = { keyOn: false, arp: false };
    convertPattern((r) => [cell(72, ARP), cell(180)][r], 2, 0, 1, 0, 0, new Lossy(), undefined, false, ka);
    const next = (fx: Fx) => convertPattern((r) => [cell(74, fx)][r], 1, 0, 1, 0, 0, new Lossy(), undefined, false, { ...ka });
    expect(next([])).toEqual(next(OFF));
  });

  it('HuSIC (PC Engine) drops the arp on that note', async () => {
    const player = readFileSync(join(root, 'public/pce/player.pce'));
    const layout = JSON.parse(readFileSync(join(root, 'public/pce/player.json'), 'utf8')) as HusicLayout;
    const rom = (fx: Fx) => exportWith('pce/Ma-Da-Ra.fur', 0, rowsOf(cell(180), fx), (m) => furnaceToHusic(m, 0, player, layout).rom);
    expect((await rom([])).equals(await rom(OFF))).toBe(true);
  });

  it('MDS (Genesis PSG) drops the arp after a note off but keeps it on a note while the key is on', async () => {
    const mds = (row1: FurnacePatternCell, fx: Fx) => exportWith('genesis/Solar_Man.fur', 6, rowsOf(row1, fx), (m) => furnaceToMds(m).seq);
    expect((await mds(cell(180), [])).equals(await mds(cell(180), OFF))).toBe(true);
    const held = (row1fx: Fx) => exportWith('genesis/Solar_Man.fur', 6, [cell(72, ARP), cell(73, row1fx), cell(74)], (m) => furnaceToMds(m).seq);
    expect((await held([])).equals(await held(ARP))).toBe(true);
  });
});
