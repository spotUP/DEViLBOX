/** Sample offset (9xx) mode of the chop generator: source instrument, 9xx, ECx cut, fallbacks. */
import { describe, it, expect } from 'vitest';
import { chopEventsToCells, sliceOffsets, sliceOffsetSegments, maxSampleOffset, FURNACE_SAMPLE_POS, FURNACE_SAMPLE_POS_OLD, type ChopEvent } from '../BreakPatternGenerator';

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

  // Furnace songs: 09xx is a speed change there, so the hit carries the song's sample position code.
  const furnaceCells = (effTyp: number) => chopEventsToCells(
    [ev(0, 0), ev(4, 1, { retrig: true }), ev(8, 2), ev(12, 0, { reverse: true })], {
      bars: 1, instrumentIds: [10, 11, 12], reverseInstrumentIds: new Map([[0, 20]]), baseNote: 49, speed: 6, furnaceEffects: true,
      sampleOffset: { instrument: 1, offsets: new Map([[0, 0], [1, 20]]), sliceRows: [2.5, 10, 1], effTyp },
    });

  it('Furnace song with the old sample offset flag: 90xx, never 09xx, Furnace cut and retrigger codes', () => {
    const cells = furnaceCells(FURNACE_SAMPLE_POS_OLD);
    expect(cells[0]).toMatchObject({ note: 49, instrument: 1, effTyp: 0x90, eff: 0 });
    // Slice 0 is 2.5 rows: Furnace ECxx on row 2, tick 3 (tracker ECx would be Furnace E-family garbage).
    expect(cells[2]).toMatchObject({ note: 0, effTyp: 0xEC, eff: 3 });
    // Retrigger goes to the second effect column as Furnace 0Cxx.
    expect(cells[4]).toMatchObject({ instrument: 1, effTyp: 0x90, eff: 20, effTyp2: 0x0C, eff2: 3 });
    expect(cells[8]).toMatchObject({ instrument: 12, effTyp: 0 });
    expect(cells[12]).toMatchObject({ instrument: 20, effTyp: 0 });
    expect(cells.some((c) => c.effTyp === 0x09 || c.effTyp === 0x0E)).toBe(false);
  });

  it('Furnace song without the flag: 91xx (byte 1 of the position = xx * 256 frames)', () => {
    const cells = furnaceCells(FURNACE_SAMPLE_POS);
    expect(cells[0]).toMatchObject({ instrument: 1, effTyp: 0x91, eff: 0 });
    expect(cells[4]).toMatchObject({ instrument: 1, effTyp: 0x91, eff: 20, effTyp2: 0x0C, eff2: 3 });
    expect(cells[2]).toMatchObject({ effTyp: 0xEC, eff: 3 });
  });

  it('Furnace cut on a row\'s first tick is a note off: EC00 does nothing in Furnace', () => {
    const cells = chopEventsToCells([ev(0, 0)], {
      bars: 1, instrumentIds: [10], reverseInstrumentIds: new Map(), baseNote: 49, speed: 6, furnaceEffects: true,
      sampleOffset: { instrument: 1, offsets: new Map([[0, 0]]), sliceRows: [2], effTyp: FURNACE_SAMPLE_POS },
    });
    expect(cells[2]).toMatchObject({ note: 97, effTyp: 0 });
  });

  it('Furnace 91xx past byte 1: every hit also writes 92xx (byte 2) in column 3, even when byte 2 is 0', () => {
    const cells = chopEventsToCells([ev(0, 0), ev(4, 1, { retrig: true })], {
      bars: 1, instrumentIds: [10, 11], reverseInstrumentIds: new Map(), baseNote: 49, speed: 6, furnaceEffects: true,
      sampleOffset: { instrument: 1, offsets: new Map([[0, 0x10], [1, 0x123]]), sliceRows: [4, 12], effTyp: FURNACE_SAMPLE_POS },
    });
    expect(cells[0]).toMatchObject({ instrument: 1, effTyp: 0x91, eff: 0x10, effTyp3: 0x92, eff3: 0 });
    expect(cells[4]).toMatchObject({ instrument: 1, effTyp: 0x91, eff: 0x23, effTyp2: 0x0C, eff2: 3, effTyp3: 0x92, eff3: 1 });
  });

  it('Furnace 91xx in a short break still writes 9200: byte 2 persists from earlier hits (playback.cpp:1327)', () => {
    const cells = chopEventsToCells([ev(0, 0)], {
      bars: 1, instrumentIds: [10], reverseInstrumentIds: new Map(), baseNote: 49, speed: 6, furnaceEffects: true,
      sampleOffset: { instrument: 1, offsets: new Map([[0, 0x10]]), sliceRows: [4], effTyp: FURNACE_SAMPLE_POS },
    });
    expect(cells[0]).toMatchObject({ effTyp: 0x91, eff: 0x10, effTyp3: 0x92, eff3: 0 });
  });

  it('old-mode 9Nxx carries bits 8-11 in the code nibble (playback.cpp:1323)', () => {
    const cells = chopEventsToCells([ev(0, 0), ev(4, 1)], {
      bars: 1, instrumentIds: [10, 11], reverseInstrumentIds: new Map(), baseNote: 49, speed: 6, furnaceEffects: true,
      sampleOffset: { instrument: 1, offsets: new Map([[0, 0x10], [1, 0x123]]), sliceRows: [4, 12], effTyp: FURNACE_SAMPLE_POS_OLD },
    });
    expect(cells[0]).toMatchObject({ effTyp: 0x90, eff: 0x10 });
    expect(cells[4]).toMatchObject({ effTyp: 0x91, eff: 0x23 });
    expect(cells[4].effTyp3 ?? 0).toBe(0);
  });

  it('a long break stays one instrument with 91xx + 92xx, old-mode 9Nxx reaches 0xFFF, 9xx splits', () => {
    const slices = [{ startFrame: 0 }, { startFrame: 0x180 * 256 }];
    const wide = sliceOffsetSegments(slices, 1, 1, maxSampleOffset(FURNACE_SAMPLE_POS));
    expect(wide.segments).toHaveLength(1);
    expect([...wide.offsets]).toEqual([[0, 0], [1, 0x180]]);
    expect(sliceOffsetSegments(slices, 1, 1, maxSampleOffset(FURNACE_SAMPLE_POS_OLD)).segments).toHaveLength(1);
    expect(maxSampleOffset(FURNACE_SAMPLE_POS_OLD)).toBe(0xFFF);
    expect(sliceOffsetSegments([{ startFrame: 0 }, { startFrame: 0x1100 * 256 }], 1, 1, maxSampleOffset(FURNACE_SAMPLE_POS_OLD)).segments).toHaveLength(2);
    expect(maxSampleOffset(0x09)).toBe(0xFF);
  });
});
