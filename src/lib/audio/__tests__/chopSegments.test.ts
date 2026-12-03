/**
 * 9xx segments: a break longer than one 9xx range (0xFF * 256 frames) splits into the fewest
 * segment instruments, so every slice plays with 9xx; a short break gets no segments.
 */
import { describe, it, expect } from 'vitest';
import {
  sliceOffsetSegments, sliceOffsets, chopEventsToCells, chopSegmentInstrument, DEFAULT_CHOP_OPTIONS,
  SAMPLE_OFFSET_UNIT, type ChopEvent,
} from '../BreakPatternGenerator';
import { chopCellOptions, chopCellSlice, stepChopSlice, toggleChopReverse, type ChopRegionCore } from '../chopRegion';
import type { TrackerCell } from '../../../types/tracker';

const SOURCE = 5;
const LONG_GAP = 16000;
/** 32 slices, 16000 frames apart: the last starts at 496000 frames, far past 0xFF * 256 = 65280. */
const LONG = Array.from({ length: 32 }, (_, i) => ({ startFrame: i * LONG_GAP }));

function longRegion(): ChopRegionCore {
  const { offsets, segments } = sliceOffsetSegments(LONG);
  return {
    generation: 1, channels: [0], options: DEFAULT_CHOP_OPTIONS,
    sliceSnapshot: { sourceBars: 2, slices: [] },
    sourceInstrumentId: SOURCE, instrumentIds: LONG.map(() => SOURCE), reverseInstrumentIds: [[7, 70]],
    sampleOffset: {
      offsets: [...offsets], sliceRows: LONG.map(() => 1),
      segments: segments.map((seg, k): [number, number] => [seg.firstSlice, k === 0 ? SOURCE : 100 + k]),
    },
    baseNote: 49, speed: 6, lockedRows: [],
  };
}

const hit = (slice: number, extra: Partial<ChopEvent> = {}): ChopEvent =>
  ({ bar: Math.floor(slice / 16), step: slice % 16, slice, reverse: false, pitch: 0, velocity: 1, retrig: false, delay: 0, ...extra });

const asCell = (c: { note: number; instrument: number; volume: number; effTyp: number; eff: number }): TrackerCell =>
  ({ effTyp2: 0, eff2: 0, ...c });

describe('sliceOffsetSegments', () => {
  it('a break inside one 9xx range has one segment and the plain slice offsets', () => {
    const short = Array.from({ length: 16 }, (_, i) => ({ startFrame: i * 4000 }));
    for (const ratio of [1, 44100 / 48000]) {
      const { offsets, segments } = sliceOffsetSegments(short, ratio);
      expect(segments).toEqual([{ firstSlice: 0, startFrame: 0 }]);
      expect(offsets).toEqual(sliceOffsets(short, ratio));
    }
  });

  it('cuts the fewest segments, only on slice starts, and every slice gets an offset in range', () => {
    const { offsets, segments } = sliceOffsetSegments(LONG);
    // 0xFF * 256 / 16000 => 5 slices per segment: 32 slices need 7.
    expect(segments.map((s) => s.firstSlice)).toEqual([0, 5, 10, 15, 20, 25, 30]);
    for (const seg of segments) expect(seg.startFrame).toBe(LONG[seg.firstSlice]!.startFrame);
    expect(offsets.size).toBe(LONG.length);
    LONG.forEach((slice, i) => {
      const seg = [...segments].reverse().find((s) => s.firstSlice <= i)!;
      expect(offsets.get(i)).toBe(Math.round((slice.startFrame - seg.startFrame) / SAMPLE_OFFSET_UNIT));
      expect(offsets.get(i)!).toBeLessThanOrEqual(0xFF);
    });
  });

  it('scales only the source segment by the frame ratio; segment instruments count buffer frames', () => {
    const { offsets, segments } = sliceOffsetSegments(LONG, 2);
    expect(segments[1]).toEqual({ firstSlice: 3, startFrame: 3 * LONG_GAP });
    expect(offsets.get(2)).toBe(Math.round(2 * LONG_GAP * 2 / SAMPLE_OFFSET_UNIT));
    expect(offsets.get(4)).toBe(Math.round(LONG_GAP / SAMPLE_OFFSET_UNIT));
  });
});

describe('long break: every slice reachable and decodable', () => {
  it('each hit plays its segment instrument with 9xx and decodes back to the same slice', () => {
    const region = longRegion();
    const events = LONG.map((_, i) => hit(i));
    const cells = chopEventsToCells(events, chopCellOptions(region));
    LONG.forEach((_, i) => {
      const cell = cells[i]!;
      expect(cell.effTyp).toBe(9);
      expect(cell.instrument).toBe(chopSegmentInstrument(region.sampleOffset!.segments, i, SOURCE));
      expect(chopCellSlice(region, asCell(cell))).toEqual({ slice: i, mode: 'offset' });
    });
    expect(cells[29]!.instrument).toBe(105);
    expect(cells[31]!.instrument).toBe(106);
  });

  it('same 9xx on another segment instrument is a different slice', () => {
    const region = longRegion();
    expect(chopCellSlice(region, asCell({ note: 49, instrument: SOURCE, volume: 0, effTyp: 9, eff: 0 }))).toEqual({ slice: 0, mode: 'offset' });
    expect(chopCellSlice(region, asCell({ note: 49, instrument: 101, volume: 0, effTyp: 9, eff: 0 }))).toEqual({ slice: 5, mode: 'offset' });
    expect(chopCellSlice(region, asCell({ note: 49, instrument: 101, volume: 0, effTyp: 9, eff: 0x77 }))).toBeNull();
  });

  it('stepping across a segment border changes instrument and offset together', () => {
    const region = longRegion();
    const cell = asCell({ note: 49, instrument: SOURCE, volume: 0x50, effTyp: 9, eff: region.sampleOffset!.offsets[4]![1] });
    expect(stepChopSlice(region, cell, 1)).toBe(true);
    expect(cell).toMatchObject({ instrument: 101, effTyp: 9, eff: 0 });
    expect(chopCellSlice(region, cell)).toEqual({ slice: 5, mode: 'offset' });
    expect(stepChopSlice(region, cell, -1)).toBe(true);
    expect(cell).toMatchObject({ instrument: SOURCE, effTyp: 9, eff: region.sampleOffset!.offsets[4]![1] });
  });

  it('reverse off returns a late slice to its segment instrument with 9xx', () => {
    const region = longRegion();
    const cell = asCell({ note: 49, instrument: 70, volume: 0x50, effTyp: 0, eff: 0 });
    expect(toggleChopReverse(region, cell)).toBe(true);
    expect(cell).toMatchObject({ instrument: 101, effTyp: 9, eff: region.sampleOffset!.offsets[7]![1] });
    expect(chopCellSlice(region, cell)).toEqual({ slice: 7, mode: 'offset' });
  });

  it('a pitch-drop hit keeps its own slice instrument', () => {
    const region = { ...longRegion(), instrumentIds: LONG.map((_, i) => (i === 12 ? 212 : SOURCE)) };
    const cells = chopEventsToCells([hit(12, { slide: 4 })], chopCellOptions(region));
    expect(cells[12]).toMatchObject({ instrument: 212, effTyp: 2, eff: 4 });
  });
});
