/**
 * Live chop L5: per-hit reverse and retrigger toggles, in both slice modes.
 */
import { describe, it, expect } from 'vitest';
import { adoptChopRegion, chopCellOptions, chopCellSlice, chopLaneCells, toggleChopRetrig, toggleChopReverse, type ChopRegionCore } from '../chopRegion';
import { DEFAULT_CHOP_OPTIONS, chopRetrigParam, type ChopEvent } from '../BreakPatternGenerator';
import type { TrackerCell } from '../../../types/tracker';

/** Slice instruments 10-12, slice 1 reversed on 21, speed 6 (retrigger E93). */
function region(offsets?: [number, number][]): ChopRegionCore {
  return {
    generation: 1, channels: [0], options: DEFAULT_CHOP_OPTIONS,
    sliceSnapshot: { sourceBars: 1, slices: [] },
    sourceInstrumentId: 5,
    // A 9xx record names the source as the slice instrument of every slice 9xx reaches (writeChopPattern).
    instrumentIds: offsets ? [5, 5, 12] : [10, 11, 12],
    reverseInstrumentIds: [[1, 21]],
    sampleOffset: offsets && { offsets, sliceRows: [1, 1, 1] },
    baseNote: 49, speed: 6, lockedRows: [],
  };
}
const OFFSETS: [number, number][] = [[0, 0], [1, 4]];

const cell = (instrument: number, effTyp = 0, eff = 0, extra: Partial<TrackerCell> = {}): TrackerCell =>
  ({ note: 49, instrument, volume: 0x50, effTyp, eff, effTyp2: 0, eff2: 0, ...extra });

describe('chopCellSlice on a real 9xx record', () => {
  it('decodes a 9xx hit by its offset, not as the first slice playing the source', () => {
    expect(chopCellSlice(region(OFFSETS), cell(5, 9, 4))).toEqual({ slice: 1, mode: 'offset' });
    expect(chopCellSlice(region(OFFSETS), cell(5))).toBeNull();
    expect(chopCellSlice(region(OFFSETS), cell(12))).toEqual({ slice: 2, mode: 'instrument' });
  });
});

describe('toggleChopReverse', () => {
  it('slice instrument mode: forward to reverse and back', () => {
    const c = cell(11, 0x0E, 0xD2);
    expect(toggleChopReverse(region(), c)).toBe(true);
    expect(c).toEqual(cell(21, 0x0E, 0xD2));
    expect(toggleChopReverse(region(), c)).toBe(true);
    expect(c).toEqual(cell(11, 0x0E, 0xD2));
  });

  it('9xx mode: the delay moves between the columns and the 9xx comes back', () => {
    const c = cell(5, 9, 4, { effTyp2: 0x0E, eff2: 0xD2 });
    expect(toggleChopReverse(region(OFFSETS), c)).toBe(true);
    expect(c).toEqual(cell(21, 0x0E, 0xD2));
    expect(toggleChopReverse(region(OFFSETS), c)).toBe(true);
    expect(c).toEqual(cell(5, 9, 4, { effTyp2: 0x0E, eff2: 0xD2 }));
  });

  it('refuses without a reverse instrument, and on a non-hit', () => {
    const c = cell(10);
    expect(toggleChopReverse(region(), c)).toBe(false);
    expect(c).toEqual(cell(10));
    expect(toggleChopReverse(region(), cell(3))).toBe(false);
  });

  it('refuses a 9xx return when both effect columns are full', () => {
    const c = cell(21, 0x0E, 0xD2, { effTyp2: 0x0C, eff2: 0x20 });
    expect(toggleChopReverse(region(OFFSETS), c)).toBe(false);
    expect(c.instrument).toBe(21);
  });
});

describe('toggleChopRetrig', () => {
  const retrig = chopRetrigParam(6);
  it('writes the generator roll retrigger in column 1 and removes it again', () => {
    expect(retrig).toBe(0x93);
    const c = cell(10);
    expect(toggleChopRetrig(region(), c)).toBe(true);
    expect(c).toEqual(cell(10, 0x0E, retrig));
    expect(toggleChopRetrig(region(), c)).toBe(true);
    expect(c).toEqual(cell(10));
  });

  it('a delay gives way; a 9xx hit takes it in column 2', () => {
    const delayed = cell(10, 0x0E, 0xD2);
    toggleChopRetrig(region(), delayed);
    expect(delayed).toEqual(cell(10, 0x0E, retrig));
    const offset = cell(5, 9, 4);
    toggleChopRetrig(region(OFFSETS), offset);
    expect(offset).toEqual(cell(5, 9, 4, { effTyp2: 0x0E, eff2: retrig }));
    toggleChopRetrig(region(OFFSETS), offset);
    expect(offset).toEqual(cell(5, 9, 4));
  });

  it('leaves a non-hit alone', () => {
    const c = cell(3);
    expect(toggleChopRetrig(region(), c)).toBe(false);
    expect(c).toEqual(cell(3));
  });
});

describe('Furnace song: retrigger and delay in Furnace codes', () => {
  // Furnace cells hold raw codes: 0Cxx retrigger, EDxx delay (FurnaceSequencer.cpp); 0Exx means neither.
  const furnace = (): ChopRegionCore => ({ ...region(), furnaceEffects: true, options: { ...DEFAULT_CHOP_OPTIONS, bars: 1 } });
  const hit = (step: number, slice: number, retrig: boolean, delay: number): ChopEvent =>
    ({ bar: 0, step, slice, reverse: false, pitch: 0, velocity: 1, retrig, delay });
  const events = [hit(0, 0, true, 0), hit(4, 2, false, 2 / 6)];

  it('a roll writes 0C03 and a delay ED02 at speed 6; a tracker record keeps E93 / ED2', () => {
    const [cells] = chopLaneCells(furnace(), events);
    expect([cells[0].effTyp, cells[0].eff]).toEqual([0x0C, 3]);
    expect([cells[4].effTyp, cells[4].eff]).toEqual([0xED, 2]);
    const [tracker] = chopLaneCells({ ...furnace(), furnaceEffects: undefined }, events);
    expect([tracker[0].effTyp, tracker[0].eff, tracker[4].effTyp, tracker[4].eff]).toEqual([0x0E, 0x93, 0x0E, 0xD2]);
  });

  it('the written cells read back as the same hits (Adopt as Chop)', () => {
    const [cells] = chopLaneCells(furnace(), events);
    const pattern = { channels: [{ rows: cells.map((c) => ({ effTyp2: 0, eff2: 0, ...c })) }] } as never;
    const adopted = adoptChopRegion(pattern, furnace())!;
    expect(adopted.lockedRows.map(({ step, slice, retrig, delay }) => ({ step, slice, retrig, delay })))
      .toEqual(events.map(({ step, slice, retrig, delay }) => ({ step, slice, retrig, delay })));
  });

  it('toggleChopRetrig writes and removes 0C03; a delay ED02 gives way', () => {
    const c = cell(10, 0xED, 2);
    expect(toggleChopRetrig(furnace(), c)).toBe(true);
    expect(c).toEqual(cell(10, 0x0C, 3));
    toggleChopRetrig(furnace(), c);
    expect(c).toEqual(cell(10));
  });
});

describe('Furnace song: stretch hits stay plain slice hits', () => {
  // 9xx is groove speed on Furnace (chopRegion.ts chopCellOptions), so stretchSource is dropped there.
  const stretch = { starts: [0, 1000, 2000], lengths: [1000, 1000, 1000] };
  const withStretch = (furnaceEffects?: true): ChopRegionCore =>
    ({ ...region(), furnaceEffects, stretchSource: stretch, options: { ...DEFAULT_CHOP_OPTIONS, bars: 1 } });
  const events: ChopEvent[] = [{ bar: 0, step: 0, slice: 1, reverse: false, pitch: 0, velocity: 1, retrig: false, delay: 0, stretch: 0.5 }];

  it('drops stretchSource and writes no 9xx; a tracker record keeps the 9xx stretch cell', () => {
    expect(chopCellOptions(withStretch(true)).stretchSource).toBeUndefined();
    const [furnace] = chopLaneCells(withStretch(true), events);
    expect([furnace[0].instrument, furnace[0].effTyp]).toEqual([11, 0]);
    expect(chopCellOptions(withStretch()).stretchSource).toBeDefined();
    const [tracker] = chopLaneCells(withStretch(), events);
    expect([tracker[0].instrument, tracker[0].effTyp]).toEqual([5, 9]);
  });
});
