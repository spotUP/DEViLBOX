/**
 * Round 2 Phase B: typed seed, locked hits, regenerate-in-place detection.
 */
import { describe, it, expect } from 'vitest';
import { SLICES } from './chopFixture';
import {
  chopEventsToCells, chopPatternFingerprint, findChopRegeneration, generateChopPattern,
  type ChopCellOptions, type ChopOptions,
} from '../BreakPatternGenerator';
import type { ChopRegion, Pattern } from '../../../types/tracker';

const BASE: ChopOptions = { style: 'jungle', bars: 8, seed: 7, density: 0.5, variation: 0.6 };
const CELLS: ChopCellOptions = {
  bars: 8, instrumentIds: SLICES.map((_, i) => 100 + i),
  reverseInstrumentIds: new Map(SLICES.map((_, i) => [i, 200 + i] as [number, number])),
  baseNote: 49, speed: 6,
};

type ChopPattern = Pick<Pattern, 'channels' | 'chopRegion'>;

/** The writer's layout: 64 rows a pattern, one channel, region stamped with the fingerprint. */
function writtenPatterns(options: ChopOptions, generation: number): ChopPattern[] {
  const cells = chopEventsToCells(generateChopPattern(SLICES, 4, options), { ...CELLS, bars: options.bars });
  const count = Math.ceil(cells.length / 64);
  return Array.from({ length: count }, (_, n) => {
    const rows = cells.slice(n * 64, n * 64 + 64).map((c) => ({ ...c, effTyp2: 0, eff2: 0 }));
    const pattern = { channels: [{ rows }] } as unknown as ChopPattern;
    pattern.chopRegion = {
      generation, index: n, firstBar: n * 4, channels: [0], options, sourceInstrumentId: 1,
      fingerprint: chopPatternFingerprint(pattern),
    } as unknown as ChopRegion;
    return pattern;
  });
}

describe('typed seed', () => {
  it('the same seed gives identical cells', () => {
    const a = chopEventsToCells(generateChopPattern(SLICES, 4, { ...BASE, seed: 4242 }), CELLS);
    const b = chopEventsToCells(generateChopPattern(SLICES, 4, { ...BASE, seed: 4242 }), CELLS);
    expect(a).toEqual(b);
    expect(chopEventsToCells(generateChopPattern(SLICES, 4, { ...BASE, seed: 4243 }), CELLS)).not.toEqual(a);
  });
});

describe('locked hits', () => {
  it('locked events survive a reroll', () => {
    const first = generateChopPattern(SLICES, 4, BASE);
    const locked = first.filter((e) => e.step % 4 === 2).slice(0, 6);
    expect(locked.length).toBeGreaterThan(0);
    for (const seed of [8, 99, 31337]) {
      const reroll = generateChopPattern(SLICES, 4, { ...BASE, seed, locked });
      for (const lock of locked) {
        expect(reroll.filter((e) => e.bar === lock.bar && e.step === lock.step)).toEqual([lock]);
      }
    }
  });

  it('a lock on a backbone step with the wrong drum keeps the backbone', () => {
    const hat = SLICES.findIndex((s) => s.hitClass === 'hat');
    const first = generateChopPattern(SLICES, 4, BASE);
    const lock = { ...first[0], bar: 0, step: 4, slice: hat };
    const out = generateChopPattern(SLICES, 4, { ...BASE, locked: [lock] });
    const atSnare = out.filter((e) => e.bar === 0 && e.step === 4);
    expect(atSnare.every((e) => SLICES[e.slice].hitClass === 'snare')).toBe(true);
  });
});

describe('regenerate in place', () => {
  it('untouched patterns are replaceable, so a second Generate keeps the pattern count', () => {
    const patterns = writtenPatterns(BASE, 5);
    const found = findChopRegeneration(patterns, 1);
    expect(found).toEqual({ generation: 5, indices: [0, 1], replaceable: true });
  });

  it('the newest generation wins', () => {
    const patterns = [...writtenPatterns(BASE, 5), ...writtenPatterns(BASE, 9)];
    expect(findChopRegeneration(patterns, 1)?.indices).toEqual([2, 3]);
  });

  it('a hand-edited pattern is not replaceable, so Generate appends', () => {
    const patterns = writtenPatterns(BASE, 5);
    patterns[1].channels[0].rows[3] = { ...patterns[1].channels[0].rows[3], note: 61, instrument: 100 };
    expect(findChopRegeneration(patterns, 1)?.replaceable).toBe(false);
  });

  it('patterns with no chop region give nothing to replace', () => {
    const plain = writtenPatterns(BASE, 5).map((p) => ({ channels: p.channels }));
    expect(findChopRegeneration(plain, 1)).toBeNull();
    expect(findChopRegeneration(writtenPatterns(BASE, 5), 2)).toBeNull();
  });
});
