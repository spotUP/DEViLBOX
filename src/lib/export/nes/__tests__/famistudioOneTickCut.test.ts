import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { convertFurnaceNoteValue } from '../../../import/formats/furnace/FurnacePatternParser';
import { furnaceToFamistudio } from '../famistudioSong';

type Fx = { type: number; value: number };
const SPEED = 6;

describe('FamiStudio export: note cuts and jumps set by compatibility flags', () => {
  /** SYNTHETIC FIXTURE (in memory): nes_feature_test.fur cut to one order at 60 Hz and 6 ticks per row, every channel empty
   *  except the triangle. rows: effects per row; `notes` lists the rows that hold a note. */
  const build = async (notes: number[], rows: Record<number, Fx[]>, flags: Record<string, unknown>): Promise<number[]> => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/nes_feature_test.fur'));
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const s = m.subsongs[0], ch = 2;
    const top = [...m.patterns].filter(([k]) => k.startsWith(`0_${ch}_`)).flatMap(([, p]) => p.rows).find((c) => { const v = convertFurnaceNoteValue(c); return v >= 0 && v < 253 && c.instrument >= 0; })!;
    const patterns: FurnaceModule['patterns'] = new Map([...m.patterns].map(([k, p]) => [k, { ...p, rows: p.rows.map((_, r) => {
      const on = k === `0_${ch}_${s.orders[ch][0]}`, note = on && notes.includes(r);
      return { ...top, ...(note ? {} : { note: 0, octave: 0, instrument: -1 }), volume: -1, effects: on ? rows[r] ?? [] : [] };
    }) }]));
    const one = { ...s, hz: 60, virtualTempo: 150, virtualTempoD: 150, speed1: SPEED, speed2: SPEED, speedPattern: [SPEED], patLen: 16, ordersLen: 1, orders: s.orders.map((o) => [o[0]]) };
    const song = { ...m, subsongs: [one], patterns, compatFlags: { ...m.compatFlags, delayBehavior: 2, loopModality: 2, jumpTreatment: 0, ignoreJumpAtEnd: false, oneTickCut: false, ...flags } };
    return [...furnaceToFamistudio(song, 0, 0x2000).music];
  };
  const cut = (value: number): Fx => ({ type: 0xec, value });

  // FurnaceSequencer.cpp:1467-1500: the row before a note cuts at its last tick, as an ECxx of that tick would.
  it('cuts a note one tick before the next one when the song sets oneTickCut', async () => {
    const flagged = await build([0, 8], {}, { oneTickCut: true });
    expect(flagged).toEqual(await build([0, 8], { 7: [cut(SPEED - 1)], 15: [cut(SPEED - 1)] }, {}));
    expect(flagged).not.toEqual(await build([0, 8], {}, {}));
  });

  it('moves that cut along with a delayed next note', async () => {
    const late = { 8: [{ type: 0xed, value: 3 }] }, flagged = await build([0, 8], late, { oneTickCut: true });
    expect(flagged).toEqual(await build([0, 8], { ...late, 7: [cut(SPEED - 1 + 3)], 15: [cut(SPEED - 1)] }, {}));
    // 0x48 (cut) goes ahead of 0x47 (note delay), which holds back the rest of its row.
    const text = flagged.join();
    expect(text).toContain('72,2,71,2');
  });

  it('keeps a note that slides into the next one', async () => {
    const slide = { 8: [{ type: 0x03, value: 0x20 }] };
    expect(await build([0, 8], slide, { oneTickCut: true })).toEqual(await build([0, 8], { ...slide, 15: [cut(SPEED - 1)] }, {}));
  });

  it('plays a cut that runs past the song end in the repeat', async () => {
    const at = (value: number, loopModality: number) => build([0], value ? { 15: [cut(value)] } : {}, { loopModality });
    expect((await at(0x10, 2)).length).toBeGreaterThan((await at(0, 2)).length);
    // loopModality 0/1 resets every channel at the song end, so the cut is gone.
    expect(await at(0x10, 0)).toEqual(await at(0, 0));
  });

  it('plays the last order to its end when the song sets ignoreJumpAtEnd', async () => {
    const jump = { 4: [{ type: 0x0d, value: 0 }] };
    expect(await build([0, 8], jump, { ignoreJumpAtEnd: true })).toEqual(await build([0, 8], {}, {}));
    expect(await build([0, 8], jump, {})).not.toEqual(await build([0, 8], {}, {}));
  });
});
