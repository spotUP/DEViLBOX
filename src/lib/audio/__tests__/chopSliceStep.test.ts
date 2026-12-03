/**
 * Live chop L4: a cell decodes back to its slice in both slice modes, and stepping it wraps.
 */
import { describe, it, expect } from 'vitest';
import { chopCellSlice, stepChopSlice, type ChopRegionCore } from '../chopRegion';
import { DEFAULT_CHOP_OPTIONS } from '../BreakPatternGenerator';
import type { TrackerCell } from '../../../types/tracker';

/** Three slices: instruments 10-12, slice 1 reversed on 21, source 5 with 9xx 00 / 04 / 08. */
function region(offsets: [number, number][] | undefined = [[0, 0], [1, 4], [2, 8]]): ChopRegionCore {
  return {
    generation: 1, channels: [0], options: DEFAULT_CHOP_OPTIONS,
    sliceSnapshot: { sourceBars: 1, slices: [] },
    sourceInstrumentId: 5, instrumentIds: [10, 11, 12], reverseInstrumentIds: [[1, 21], [2, 22]],
    sampleOffset: offsets && { offsets, sliceRows: [1, 1, 1] },
    baseNote: 49, speed: 6, lockedRows: [],
  };
}

const cell = (instrument: number, effTyp = 0, eff = 0, extra: Partial<TrackerCell> = {}): TrackerCell =>
  ({ note: 49, instrument, volume: 0x50, effTyp, eff, effTyp2: 0, eff2: 0, ...extra });

describe('chopCellSlice', () => {
  it('decodes slice instruments, reverse instruments and 9xx offsets', () => {
    expect(chopCellSlice(region(), cell(11))).toEqual({ slice: 1, mode: 'instrument' });
    expect(chopCellSlice(region(), cell(22))).toEqual({ slice: 2, mode: 'reverse' });
    expect(chopCellSlice(region(), cell(5, 9, 8))).toEqual({ slice: 2, mode: 'offset' });
  });

  it('a cell that is no slice hit decodes to null', () => {
    expect(chopCellSlice(region(), cell(3))).toBeNull();
    expect(chopCellSlice(region(), cell(5, 9, 6))).toBeNull(); // 9xx between slice starts: a stretch grain
    expect(chopCellSlice(region(), cell(5))).toBeNull();
    expect(chopCellSlice(region(), { ...cell(11), note: 0 })).toBeNull();
    expect(chopCellSlice(region(), { ...cell(11), note: 97 })).toBeNull();
  });
});

describe('stepChopSlice', () => {
  it('slice instrument mode: next and previous, wrapping at both ends; note and volume stay', () => {
    const c = cell(12);
    expect(stepChopSlice(region(), c, 1)).toBe(true);
    expect(c).toEqual(cell(10));
    expect(stepChopSlice(region(), c, -1)).toBe(true);
    expect(c.instrument).toBe(12);
    stepChopSlice(region(), c, -1);
    expect(c.instrument).toBe(11);
  });

  it('9xx mode: steps the offset, wrapping', () => {
    const c = cell(5, 9, 8, { effTyp2: 0x0E, eff2: 0xD2 });
    stepChopSlice(region(), c, 1);
    expect(c).toEqual(cell(5, 9, 0, { effTyp2: 0x0E, eff2: 0xD2 }));
    stepChopSlice(region(), c, -1);
    expect(c.eff).toBe(8);
  });

  it('9xx hit onto a slice without an offset plays its slice instrument; the delay moves to column 1', () => {
    const c = cell(5, 9, 4, { effTyp2: 0x0E, eff2: 0xD2 });
    stepChopSlice(region([[0, 0], [1, 4]]), c, 1);
    expect(c).toEqual(cell(12, 0x0E, 0xD2));
  });

  it('reverse hit keeps reverse when the new slice has one, else plays forward', () => {
    const c = cell(21);
    stepChopSlice(region(), c, 1);
    expect(c.instrument).toBe(22);
    stepChopSlice(region(), c, 1);
    expect(c.instrument).toBe(10);
  });

  it('leaves a non-hit cell untouched', () => {
    const c = cell(3, 9, 4);
    expect(stepChopSlice(region(), c, 1)).toBe(false);
    expect(c).toEqual(cell(3, 9, 4));
  });
});
