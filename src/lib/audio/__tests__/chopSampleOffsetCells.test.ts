/** Sample offset (9xx) mode of the chop generator: source instrument, 9xx, ECx cut, fallbacks. */
import { describe, it, expect } from 'vitest';
import { chopEventsToCells, sliceOffsets, type ChopEvent } from '../BreakPatternGenerator';

const ev = (step: number, slice: number, extra: Partial<ChopEvent> = {}): ChopEvent =>
  ({ bar: 0, step, slice, reverse: false, pitch: 0, velocity: 1, retrig: false, delay: 0, ...extra });

describe('chop cells in sample offset mode', () => {
  it('maps slice starts to 9xx and drops slices past 0xFF', () => {
    const offsets = sliceOffsets([{ startFrame: 0 }, { startFrame: 5120 }, { startFrame: 0xFF * 256 }, { startFrame: 0x100 * 256 }]);
    expect([...offsets]).toEqual([[0, 0], [1, 20], [2, 0xFF]]);
    expect(sliceOffsets([{ startFrame: 2560 }], 0.5).get(0)).toBe(5);
  });

  it('writes source instrument + 9xx, cuts where the slice ends, falls back for reverse and out-of-range', () => {
    const events = [ev(0, 0), ev(4, 1, { retrig: true }), ev(8, 2), ev(12, 0, { reverse: true })];
    const cells = chopEventsToCells(events, {
      bars: 1, instrumentIds: [10, 11, 12], reverseInstrumentIds: new Map([[0, 20]]), baseNote: 49, speed: 6,
      sampleOffset: { instrument: 1, offsets: new Map([[0, 0], [1, 20]]), sliceRows: [2.5, 10, 1] },
    });
    expect(cells[0]).toMatchObject({ note: 49, instrument: 1, effTyp: 0x09, eff: 0 });
    // Slice 0 is 2.5 rows: cut on row 2, tick 3.
    expect(cells[2]).toMatchObject({ note: 0, effTyp: 0x0E, eff: 0xC3 });
    expect(cells[4]).toMatchObject({ instrument: 1, effTyp: 0x09, eff: 20, effTyp2: 0x0E, eff2: 0x93 });
    // Slice 1 runs 10 rows but the hit on row 8 comes first: no cut.
    for (let r = 5; r < 8; r++) expect(cells[r].effTyp).toBe(0);
    // Slice 2 has no offset: its own slice instrument, no 9xx.
    expect(cells[8]).toMatchObject({ instrument: 12, effTyp: 0 });
    // Reverse hit: reversed slice instrument, no 9xx.
    expect(cells[12]).toMatchObject({ instrument: 20, effTyp: 0 });
  });
});
