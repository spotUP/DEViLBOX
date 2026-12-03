/**
 * Variation (drift), Fill Frequency and the Character presets of the chop generator,
 * and short / fractional source loops.
 */
import { describe, it, expect } from 'vitest';
import { SLICES } from './chopFixture';
import {
  CHOP_CHARACTERS, chopCharacterOf, generateChopPattern, withChopCharacter, type ChopEvent, type ChopOptions,
} from '../BreakPatternGenerator';

const BASE: ChopOptions = { style: 'jungle', bars: 16, seed: 1, density: 0.5, variation: 0 };
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const STYLES = ['jungle', 'drum_and_bass', 'boom_bap', 'breakcore'] as const;

/** Slice per row (-1 = rest), fills off so only drift moves hits. */
function rows(events: ChopEvent[], bars: number): number[] {
  const out = new Array<number>(bars * 16).fill(-1);
  for (const e of events) out[e.bar * 16 + e.step] = e.slice;
  return out;
}

function meanDiffering(drift: number): number {
  let total = 0, runs = 0;
  for (const style of STYLES) {
    for (const seed of SEEDS) {
      const o = { ...BASE, style, seed, fillFrequency: 0 };
      const original = rows(generateChopPattern(SLICES, 4, { ...o, drift: 0 }), 16);
      const got = rows(generateChopPattern(SLICES, 4, { ...o, drift }), 16);
      total += got.filter((s, i) => s !== original[i]).length;
      runs++;
    }
  }
  return total / runs;
}

const fillBars = (fillFrequency: number) => {
  let total = 0;
  for (const seed of SEEDS) {
    const events = generateChopPattern(SLICES, 4, { ...BASE, seed, fillFrequency, drift: 0 });
    // A fill bar holds its roll: rising pitch on steps 12-15.
    total += new Set(events.filter((e) => e.step >= 12 && e.pitch > 0).map((e) => e.bar)).size;
  }
  return total / SEEDS.length;
};

describe('Variation (drift)', () => {
  it('drift 0 plays the break bars in order', () => {
    const events = generateChopPattern(SLICES, 4, { ...BASE, drift: 0, fillFrequency: 0 });
    for (const e of events) {
      const slice = SLICES[e.slice];
      // Every hit is the break's own hit at its step, or a backbone hit.
      if (slice.bar === e.bar % 4 && slice.step === e.step) continue;
      expect([0, 4, 12]).toContain(e.step);
    }
  });

  it('a higher drift never moves the pattern closer to the break', () => {
    const means = [0, 0.25, 0.5, 0.75, 1].map(meanDiffering);
    console.log('[chopVariation] mean differing steps for drift 0/25/50/75/100:', means.map((m) => m.toFixed(2)).join(' / '));
    expect(means[0]).toBe(0);
    for (let i = 1; i < means.length; i++) expect(means[i]).toBeGreaterThan(means[i - 1]);
  });

  it('every bar responds to drift, not only the odd ones', () => {
    const changed = new Set<number>();
    for (const seed of SEEDS.slice(0, 10)) {
      const original = rows(generateChopPattern(SLICES, 4, { ...BASE, seed, drift: 0, fillFrequency: 0 }), 16);
      const got = rows(generateChopPattern(SLICES, 4, { ...BASE, seed, drift: 0.5, fillFrequency: 0 }), 16);
      got.forEach((s, i) => { if (s !== original[i]) changed.add(Math.floor(i / 16)); });
    }
    expect(changed.size).toBe(16);
  });

  it('a bar is the same for any pattern length', () => {
    const o = { ...BASE, seed: 9, drift: 0.7, fillFrequency: 0.5 };
    const long = generateChopPattern(SLICES, 4, { ...o, bars: 16 });
    const short = generateChopPattern(SLICES, 4, { ...o, bars: 8 });
    expect(long.filter((e) => e.bar < 8)).toEqual(short);
  });
});

describe('Fill Frequency', () => {
  it('0 writes no fills, more frequency never fewer fill bars, 1 fills every phrase end and mid-phrase', () => {
    const counts = [0, 0.25, 0.5, 0.75, 1].map(fillBars);
    console.log('[chopVariation] mean fill bars of 16 for fill frequency 0/25/50/75/100:', counts.map((c) => c.toFixed(2)).join(' / '));
    expect(counts[0]).toBe(0);
    for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1]);
    for (const seed of SEEDS) {
      const bars = new Set(generateChopPattern(SLICES, 4, { ...BASE, seed, fillFrequency: 1, drift: 0 })
        .filter((e) => e.step >= 12 && e.pitch > 0).map((e) => e.bar));
      for (const bar of [3, 7, 11, 15]) expect(bars.has(bar)).toBe(true);
    }
  });
});

describe('Character presets', () => {
  it('a preset reads back as itself, a moved knob as custom', () => {
    for (const c of Object.keys(CHOP_CHARACTERS) as (keyof typeof CHOP_CHARACTERS)[]) {
      const o = withChopCharacter(BASE, c);
      expect(chopCharacterOf(o)).toBe(c);
      expect(chopCharacterOf({ ...o, stutter: 0.123 })).toBe('custom');
    }
    expect(chopCharacterOf(BASE)).toBe('custom');
  });
});

describe('short and fractional source loops', () => {
  for (const sourceBars of [0.75, 0.875, 3, 4.5]) {
    it(`${sourceBars} bars generates a full pattern`, () => {
      // Slices of the fixture that fit inside the loop.
      const slices = SLICES.filter((s) => s.bar * 16 + s.step < sourceBars * 16);
      for (const drift of [undefined, 0, 1]) {
        const events = generateChopPattern(slices, sourceBars, { ...BASE, drift, variation: 0.9, fillFrequency: drift === undefined ? undefined : 0.5 });
        expect(new Set(events.map((e) => e.bar)).size).toBe(16);
        for (const e of events) expect(slices[e.slice]).toBeDefined();
      }
    });
  }
});
