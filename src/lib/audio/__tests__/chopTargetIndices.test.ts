/**
 * Generate on the fresh default song must not leave an empty pattern at position 0 in front of the break
 * (owner 2026-12-03: "can we make it not leave an empty first pattern when it generates?").
 */
import { describe, it, expect } from 'vitest';
import { chopTargetIndices, patternIsEmpty } from '../BreakPatternGenerator';
import type { ChopRegion, Pattern, TrackerCell } from '../../../types/tracker';

type P = Pick<Pattern, 'channels' | 'chopRegion'>;
const cell = (over: Partial<TrackerCell> = {}): TrackerCell =>
  ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...over }) as TrackerCell;
const pattern = (over?: Partial<TrackerCell>): P => {
  const p = { channels: Array.from({ length: 4 }, () => ({ rows: Array.from({ length: 64 }, () => cell()) })) } as unknown as P;
  if (over) p.channels[2].rows[10] = cell(over);
  return p;
};

describe('chopTargetIndices', () => {
  it('writes the chop into the untouched default pattern: no empty position 0 is left', () => {
    expect(chopTargetIndices([pattern()], [0], 2)).toEqual([0, 1]);
    expect(chopTargetIndices([pattern()], [0], 1)).toEqual([0]);
  });

  it('appends after a song with any note, instrument, volume or effect', () => {
    for (const over of [{ note: 49 }, { instrument: 1 }, { volume: 0x40 }, { effTyp: 0x0f, eff: 3 }, { effTyp2: 1, eff2: 2 }]) {
      expect(chopTargetIndices([pattern(over)], [0], 2)).toEqual([1, 2]);
    }
  });

  it('appends when the song has more than the default pattern or order', () => {
    expect(chopTargetIndices([pattern(), pattern()], [0, 1], 2)).toEqual([2, 3]);
    expect(chopTargetIndices([pattern()], [0, 0], 1)).toEqual([1]);
  });

  it('appends after an empty pattern that holds a chop region (a generated, emptied break)', () => {
    const p = pattern();
    p.chopRegion = {} as ChopRegion;
    expect(chopTargetIndices([p], [0], 2)).toEqual([1, 2]);
  });

  it('the replaceable last generation wins', () => {
    expect(chopTargetIndices([pattern(), pattern(), pattern()], [0, 1, 2], 2, [1, 2])).toEqual([1, 2]);
  });

  it('patternIsEmpty sees every column', () => {
    expect(patternIsEmpty(pattern())).toBe(true);
    expect(patternIsEmpty(pattern({ note: 97 }))).toBe(false);
  });
});
