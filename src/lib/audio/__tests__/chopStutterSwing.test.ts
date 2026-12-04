/**
 * Stutter (a slice repeated on the next free step at 0.85 of its velocity) and swing (odd-step hits
 * delayed by the style's swing; slide, stretch and retrigger hits keep the effect column and take none).
 */
import { describe, it, expect } from 'vitest';
import { generateChopPattern, type ChopEvent, type ChopOptions } from '../BreakPatternGenerator';
import { CHOP_STYLE_RULES } from '../../../engine/uprough/chopRules';
import { SLICES } from './chopFixture';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

/** Hits that repeat the slice of the step before at 0.85 of its velocity, outside a fill roll (rolls carry pitch). */
function stutterHits(events: readonly ChopEvent[]): ChopEvent[] {
  return events.filter((e, i) => {
    const before = events[i - 1];
    return before !== undefined && before.bar === e.bar && before.step === e.step - 1 && before.slice === e.slice
      && e.pitch === 0 && before.pitch === 0 && Math.abs(e.velocity - before.velocity * 0.85) < 1e-9;
  });
}

describe('stutter', () => {
  const base: ChopOptions = { style: 'drum_and_bass', bars: 16, seed: 1, density: 0.5, variation: 0, rolls: 0, reverses: 0 };

  it('stutter 1 repeats a slice on the next step at 0.85 velocity; stutter 0 never does', () => {
    const on = SEEDS.flatMap((seed) => stutterHits(generateChopPattern(SLICES, 4, { ...base, seed, stutter: 1 })));
    const off = SEEDS.flatMap((seed) => stutterHits(generateChopPattern(SLICES, 4, { ...base, seed, stutter: 0 })));
    // 0.4 chance per bar over 320 bars: far more than a handful.
    expect(on.length).toBeGreaterThan(40);
    expect(off).toEqual([]);
  });

  it('a stutter never lands on a backbone step (kick on one, snare on two and four)', () => {
    for (const seed of SEEDS) {
      for (const e of stutterHits(generateChopPattern(SLICES, 4, { ...base, seed, stutter: 1 }))) {
        expect([0, 4, 12]).not.toContain(e.step);
      }
    }
  });
});

describe('swing delay', () => {
  const swing = CHOP_STYLE_RULES.garage_two_step.swing;

  it('the swung style delays every plain odd-step hit by its swing and no even-step hit', () => {
    expect(swing).toBeGreaterThan(0);
    for (const seed of SEEDS) {
      const events = generateChopPattern(SLICES, 4, { style: 'garage_two_step', bars: 8, seed, density: 0.5, variation: 0.6 });
      for (const e of events) {
        const plain = !e.retrig && e.slide === undefined && e.stretch === undefined;
        expect(e.delay).toBe(e.step % 2 === 1 && plain ? swing : 0);
      }
      expect(events.some((e) => e.step % 2 === 1 && e.delay === swing)).toBe(true);
    }
  });

  it('slide, stretch and retrigger hits on odd steps take no swing', () => {
    const special: ChopEvent[] = [];
    for (const seed of SEEDS) {
      const events = generateChopPattern(SLICES, 4, {
        style: 'garage_two_step', bars: 16, seed, density: 0.5, variation: 0.6, pitchDrop: 1, stretch: 1,
      });
      special.push(...events.filter((e) => e.step % 2 === 1 && (e.retrig || e.slide !== undefined || e.stretch !== undefined)));
    }
    expect(special.some((e) => e.stretch !== undefined)).toBe(true);
    expect(special.some((e) => e.retrig)).toBe(true);
    for (const e of special) expect(e.delay).toBe(0);
  });

  it('an unswung style writes no delay on any hit', () => {
    expect(CHOP_STYLE_RULES.jungle.swing).toBe(0);
    for (const seed of SEEDS) {
      const events = generateChopPattern(SLICES, 4, { style: 'jungle', bars: 8, seed, density: 0.5, variation: 0.6 });
      expect(events.every((e) => e.delay === 0)).toBe(true);
    }
  });
});
