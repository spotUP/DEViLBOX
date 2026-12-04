/**
 * Live chop L1: the record rebuilds the written cells, a beat range regenerates alone, hand edits stay.
 */
import { describe, it, expect } from 'vitest';
import { SLICES } from './chopFixture';
import { chopPatternFingerprint, generateChopPattern, type ChopOptions } from '../BreakPatternGenerator';
import {
  chopCellSlice, chopLaneCells, chopLaneSteps, expectedChopCells, handEditedRows, keptChopRows, regenerateChopBars, rotateChopRange,
  shuffleChopRange, toggleLockedHit, type ChopRegionCore,
} from '../chopRegion';
import type { Pattern, TrackerCell } from '../../../types/tracker';

type ChopPattern = Pick<Pattern, 'channels' | 'chopRegion'>;
const CHANNELS = 4;
const BASE: ChopOptions = { style: 'jungle', bars: 8, seed: 7, density: 0.5, variation: 0.6, drift: 0.3, fillFrequency: 0.5, stretch: 0.5 };

function core(options: ChopOptions, channel = 0): ChopRegionCore {
  return {
    generation: 1,
    channels: options.splitChannels ? [channel, channel + 1, channel + 2] : [channel],
    options,
    sliceSnapshot: { sourceBars: 4, slices: SLICES.map(({ bar, step, hitClass, amp }) => ({ bar, step, hitClass, amp })) },
    sourceInstrumentId: 1,
    instrumentIds: SLICES.map((_, i) => 100 + i),
    reverseInstrumentIds: SLICES.map((_, i) => [i, 200 + i] as [number, number]),
    sampleOffset: options.sliceMethod === 'offset'
      ? { offsets: SLICES.map((s, i) => [i, Math.round(s.startFrame / 256)] as [number, number]), sliceRows: SLICES.map(() => 1) }
      : undefined,
    stretchSource: { starts: SLICES.map((s) => s.startFrame), lengths: SLICES.map((s) => s.endFrame - s.startFrame) },
    baseNote: 49,
    speed: 6,
    lockedRows: [],
  };
}

/** The writer's layout: generator events through chopLaneCells onto empty 64-row patterns. */
function written(options: ChopOptions, channel = 0): ChopPattern[] {
  const region = core(options, channel);
  const lanes = chopLaneCells(region, generateChopPattern(SLICES, 4, options));
  const empty = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
  return Array.from({ length: options.bars / 4 }, (_, n) => {
    const pattern = { channels: Array.from({ length: CHANNELS }, () => ({ rows: Array.from({ length: 64 }, empty) })) } as unknown as ChopPattern;
    // Another channel's content must survive untouched.
    pattern.channels[3].rows[5] = { ...empty(), note: 30, instrument: 9 };
    lanes.forEach((cells, lane) => cells.slice(n * 64, n * 64 + 64).forEach((cell, row) => {
      if (cell.note !== 0 || cell.effTyp !== 0) Object.assign(pattern.channels[region.channels[lane]].rows[row], cell);
    }));
    pattern.chopRegion = { ...structuredClone(region), index: n, firstBar: n * 4, fingerprint: chopPatternFingerprint(pattern) };
    return pattern;
  });
}

const rowsOf = (patterns: ChopPattern[], channel: number) => patterns.flatMap((p) => p.channels[channel].rows);
const strip = (patterns: ChopPattern[]) => patterns.map((p) => p.channels);

describe('expectedChopCells', () => {
  for (const [name, options] of [
    ['one lane', BASE], ['split lanes', { ...BASE, splitChannels: true }], ['9xx offsets', { ...BASE, sliceMethod: 'offset' as const }],
  ] as const) {
    it(`equals the written cells (${name})`, () => {
      const patterns = written(options);
      expect(handEditedRows(patterns)).toEqual([]);
      const expected = expectedChopCells(patterns[0].chopRegion!);
      expected.forEach((lane, l) => expect(rowsOf(patterns, patterns[0].chopRegion!.channels[l]).map((r) => ({ ...r, effTyp2: r.effTyp2 || undefined, eff2: r.eff2 || undefined })))
        .toEqual(lane.map((c) => ({ ...c, effTyp2: c.effTyp2 || undefined, eff2: c.eff2 || undefined }))));
    });
  }
});

describe('regenerateChopBars', () => {
  it('unchanged settings on bars 2-3 leave every cell as written', () => {
    const patterns = written({ ...BASE, splitChannels: true });
    const { patterns: out, kept } = regenerateChopBars(patterns, 32, 64, { drift: BASE.drift });
    expect(strip(out)).toEqual(strip(patterns));
    expect(kept).toEqual([]);
  });

  it('changed settings change only the range rows, on every lane', () => {
    const patterns = written({ ...BASE, splitChannels: true });
    const { patterns: out } = regenerateChopBars(patterns, 32, 64, { seed: 4242, drift: 0.9 });
    let changed = 0;
    for (let ch = 0; ch < CHANNELS; ch++) {
      const before = rowsOf(patterns, ch);
      const after = rowsOf(out, ch);
      after.forEach((cell, row) => {
        if (row < 32 || row >= 64 || ch === 3) expect(cell).toEqual(before[row]);
        else if (JSON.stringify(cell) !== JSON.stringify(before[row])) changed++;
      });
    }
    expect(changed).toBeGreaterThan(0);
    expect(out[0].chopRegion!.barOverrides).toEqual(Object.fromEntries([8, 9, 10, 11, 12, 13, 14, 15].map((b) => [b, { seed: 4242, drift: 0.9 }])));
    expect(handEditedRows(out)).toEqual([]);
    expect(out.every((p) => chopPatternFingerprint(p) === p.chopRegion!.fingerprint)).toBe(true);
  });

  it('a partial range widens to whole beats (4 rows)', () => {
    const patterns = written(BASE);
    const { patterns: out } = regenerateChopBars(patterns, 33, 35, { seed: 99, drift: 1 });
    rowsOf(out, 0).forEach((cell, row) => { if (row < 32 || row >= 36) expect(cell).toEqual(rowsOf(patterns, 0)[row]); });
    expect(Object.keys(out[0].chopRegion!.barOverrides!)).toEqual(['8']);
  });

  it('knob there and back gives the same cells', () => {
    const patterns = written(BASE);
    const there = regenerateChopBars(patterns, 16, 48, { drift: 0.95 }).patterns;
    expect(strip(there)).not.toEqual(strip(patterns));
    const back = regenerateChopBars(there, 16, 48, { drift: BASE.drift }).patterns;
    expect(strip(back)).toEqual(strip(patterns));
  });

  it('a hand-edited row is reported and kept', () => {
    const patterns = written(BASE);
    patterns[0].channels[0].rows[40] = { ...patterns[0].channels[0].rows[40], note: 61, instrument: 103, volume: 0x40 };
    expect(handEditedRows(patterns)).toEqual([40]);
    expect(patterns[0].chopRegion!.fingerprint).not.toBe(chopPatternFingerprint(patterns[0]));
    const { patterns: out, kept } = regenerateChopBars(patterns, 32, 64, { seed: 4242, drift: 0.9 });
    expect(kept).toEqual([40]);
    expect(out[0].channels[0].rows[40]).toEqual(patterns[0].channels[0].rows[40]);
    expect(handEditedRows(out)).toEqual([40]);
    // The fingerprint stays "as generated", so the panel still sees the hand edit.
    expect(out[0].chopRegion!.fingerprint).not.toBe(chopPatternFingerprint(out[0]));
  });
});

describe('live chop L5: locks, slice lane, rotate, shuffle', () => {
  const lock = (patterns: ChopPattern[], rows: number[]) => patterns.forEach((p) => { p.chopRegion!.lockedHits = rows; });
  const hitRows = (patterns: ChopPattern[], from: number, to: number) =>
    chopLaneSteps(patterns, from, to, 0).filter((s) => s.slice !== null).map((s) => s.row);

  it('toggleLockedHit adds and removes, sorted', () => {
    expect(toggleLockedHit(undefined, 5)).toEqual([5]);
    expect(toggleLockedHit([9, 5], 2)).toEqual([2, 5, 9]);
    expect(toggleLockedHit([2, 5], 5)).toEqual([2]);
  });

  it('a locked row is kept by a regenerate exactly like a hand edit: one kept-rows list', () => {
    const patterns = written(BASE);
    patterns[0].channels[0].rows[40] = { ...patterns[0].channels[0].rows[40], note: 61, instrument: 103, volume: 0x40 };
    const locked = hitRows(patterns, 32, 64).find((r) => r !== 40)!;
    lock(patterns, [locked]);
    expect(keptChopRows(patterns)).toEqual([40, locked].sort((a, b) => a - b));
    const { patterns: out, kept } = regenerateChopBars(patterns, 32, 64, { seed: 4242, drift: 0.9 });
    expect(kept).toEqual([40, locked].sort((a, b) => a - b));
    expect(out[0].channels[0].rows[locked]).toEqual(patterns[0].channels[0].rows[locked]);
    expect(out[1].chopRegion!.lockedHits).toEqual([locked]);
  });

  it('the slice lane lists one step per row with the hit slice and lock, across patterns', () => {
    const patterns = written(BASE);
    lock(patterns, [64]);
    const steps = chopLaneSteps(patterns, 60, 68, 0);
    expect(steps.map((s) => s.row)).toEqual([60, 61, 62, 63, 64, 65, 66, 67]);
    const cell = patterns[1].channels[0].rows[0];
    expect(steps[4]).toEqual({ row: 64, slice: chopCellSlice(patterns[1].chopRegion!, cell)?.slice ?? null, locked: true });
    expect(steps.filter((s) => s.locked).length).toBe(1);
  });

  it('rotate moves free rows one step and wraps; kept rows stay; back again restores', () => {
    const patterns = written(BASE);
    const before = structuredClone(patterns);
    lock(patterns, [18]);
    rotateChopRange(patterns, 16, 32, 1);
    const rows = patterns[0].channels[0].rows;
    const old = before[0].channels[0].rows;
    expect(rows[18]).toEqual(old[18]);
    expect(rows[17]).toEqual(old[16]);
    expect(rows[19]).toEqual(old[17]); // skips the locked row
    expect(rows[16]).toEqual(old[31]);
    expect(rows[15]).toEqual(old[15]);
    expect(patterns[0].channels[3].rows[5]).toEqual(before[0].channels[3].rows[5]);
    expect(keptChopRows(patterns)).toEqual([18]);
    rotateChopRange(patterns, 16, 32, 1);
    expect(patterns[0].channels[0].rows[17]).toEqual(old[31]);
    rotateChopRange(patterns, 16, 32, -1);
    rotateChopRange(patterns, 16, 32, -1);
    expect(strip(patterns)).toEqual(strip(before));
  });

  it('shuffle is seeded, keeps the rhythm and the locked hit, and only moves hits', () => {
    const patterns = written(BASE);
    const rhythm = hitRows(patterns, 0, 64);
    const locked = rhythm[3];
    lock(patterns, [locked]);
    const a = structuredClone(patterns);
    const b = structuredClone(patterns);
    shuffleChopRange(a, 0, 64, 42);
    shuffleChopRange(b, 0, 64, 42);
    expect(strip(a)).toEqual(strip(b));
    expect(strip(a)).not.toEqual(strip(patterns));
    expect(hitRows(a, 0, 64)).toEqual(rhythm);
    expect(a[0].channels[0].rows[locked]).toEqual(patterns[0].channels[0].rows[locked]);
    const sorted = (ps: ChopPattern[]) => ps[0].channels[0].rows.map((c) => JSON.stringify(c)).sort();
    expect(sorted(a)).toEqual(sorted(patterns));
  });
});

describe('Chop strip effect knobs (gate, fade, sweep, pan)', () => {
  // XM codes (core has no effectFormat): ECx cut, Axy slide, 1xx/2xx sweep, 8xx pan.
  const has: Record<'gate' | 'fade' | 'sweep' | 'pan', (c: TrackerCell) => boolean> = {
    gate: (c) => c.effTyp === 0x0E && (c.eff & 0xF0) === 0xC0,
    fade: (c) => c.effTyp === 0x0A,
    sweep: (c) => c.effTyp === 0x01 || c.effTyp === 0x02,
    pan: (c) => c.effTyp === 0x08,
  };
  for (const key of ['gate', 'fade', 'sweep', 'pan'] as const) {
    it(`${key} at 1 on bars 0-3 writes its command there and stores the override; bars 4-7 stay`, () => {
      const patterns = written(BASE);
      expect(rowsOf(patterns, 0).some(has[key])).toBe(false);
      const { patterns: out } = regenerateChopBars(patterns, 0, 64, { [key]: 1 });
      expect(out[0].channels[0].rows.some(has[key])).toBe(true);
      expect(out[1].channels).toEqual(patterns[1].channels);
      expect(out[0].chopRegion!.barOverrides![0][key]).toBe(1);
      expect(handEditedRows(out)).toEqual([]);
    });
  }
});
