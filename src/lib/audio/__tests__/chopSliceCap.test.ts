/**
 * maxSlices: the Up Rough demo system 4k tier keeps a 4-bit slice index per chop step, so a song
 * for it uses at most 16 distinct slices. Unset leaves the output as it was (chopPatternPinned.test.ts
 * holds the stored snapshot); set, it only renames slices, never moves a hit.
 */
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { CASES, SLICES } from './chopFixture';
import { readWav } from './readWav';
import { BeatSliceAnalyzer, analyzeBreak } from '../BeatSliceAnalyzer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../../../types/beatSlicer';
import { DEFAULT_CHOP_OPTIONS, capChopSlices, generateChopPattern, type ChopEvent, type ChopSlice } from '../BreakPatternGenerator';

const AMEN = join(process.cwd(), 'public/data/samples/packs/juggle-records/amen_break_175.wav');
const withoutSlice = (events: ChopEvent[]) => events.map(({ slice: _slice, ...rest }) => rest);

describe('chop slice cap', () => {
  it('unset and absent give the same events for every pinned style, seed and density', () => {
    for (const o of CASES) {
      expect(generateChopPattern(SLICES, 4, { ...o, maxSlices: undefined })).toEqual(generateChopPattern(SLICES, 4, o));
    }
  });

  it('keeps by class round robin, loudest first, and maps a dropped slice to its loudest kept class mate', () => {
    const s = (hitClass: ChopSlice['hitClass'], amp: number, step: number): ChopSlice => ({ bar: 0, step, hitClass, amp });
    // 0 kick .9, 1 kick .5, 2 snare 1, 3 hat .4, 4 kick .8, 5 ghost .2 -> keep kick 0, snare 2, hat 3, ghost 5, then kick 4.
    const slices = [s('kick', 0.9, 0), s('kick', 0.5, 2), s('snare', 1, 4), s('hat', 0.4, 6), s('kick', 0.8, 8), s('ghost', 0.2, 9)];
    expect(capChopSlices(slices, 5)).toEqual([0, 0, 2, 3, 4, 5]);
    // A class with nothing kept falls back to the kept slice nearest in break position.
    expect(capChopSlices(slices, 2)).toEqual([0, 0, 2, 2, 0, 2]);
    expect(capChopSlices(slices, 6)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('caps the Amen jungle seed 1 at 16 distinct slices without moving a hit', () => {
    const buffer = readWav(AMEN)!;
    const amen = analyzeBreak(buffer, new BeatSliceAnalyzer(buffer).analyze(DEFAULT_BEAT_SLICE_CONFIG));
    const options = { ...DEFAULT_CHOP_OPTIONS, style: 'jungle' as const, seed: 1, bars: 16 };
    const free = generateChopPattern(amen.slices, amen.bars, options);
    const capped = generateChopPattern(amen.slices, amen.bars, { ...options, maxSlices: 16 });
    expect(amen.slices.length).toBeGreaterThan(16);
    expect(withoutSlice(capped)).toEqual(withoutSlice(free));
    expect(new Set(capped.map((e) => e.slice)).size).toBeLessThanOrEqual(16);
    // Every hit keeps its class where the cap kept a slice of it (all four classes are kept at 16).
    capped.forEach((e, i) => expect(amen.slices[e.slice].hitClass).toBe(amen.slices[free[i].slice].hitClass));
    console.log(`[chop cap] amen jungle seed 1: ${amen.slices.length} slices, ${free.length} events, `
      + `${free.filter((e) => e.slice > 15).length} above 15 uncapped, distinct ${new Set(free.map((e) => e.slice)).size} -> ${new Set(capped.map((e) => e.slice)).size}, `
      + `max index ${Math.max(...capped.map((e) => e.slice))}`);
  });
});
