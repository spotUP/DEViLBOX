/**
 * Adopt as Chop: a hand-typed break becomes a chop region without a cell changing, every typed hit
 * is locked, and a later knob change fills only the free rows.
 */
import { describe, it, expect } from 'vitest';
import { SLICES } from './chopFixture';
import { chopPatternFingerprint, findChopRegeneration, generateChopPattern, type ChopEvent, type ChopOptions } from '../BreakPatternGenerator';
import { adoptChopRegion, chopLaneCells, keptChopRows, regenerateChopBars, type ChopRegionCore } from '../chopRegion';
import { adoptChopSource } from '../chopRegionLive';
import type { Pattern, TrackerCell } from '../../../types/tracker';

type ChopPattern = Pick<Pattern, 'channels' | 'chopRegion' | 'length'>;
const OPTIONS: ChopOptions = { style: 'jungle', bars: 4, seed: 3, density: 0.5, variation: 0.6, drift: 0.3 };

function core(options: ChopOptions): ChopRegionCore {
  return {
    generation: 1,
    channels: options.splitChannels ? [0, 1, 2] : [0],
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

const empty = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/** A break as the owner would type it: the generator's cells for `typedSeed`, no chop record. */
function typed(options: ChopOptions, typedSeed: number): ChopPattern {
  const region = core(options);
  const lanes = chopLaneCells(region, generateChopPattern(SLICES, 4, { ...options, seed: typedSeed, density: 0.2 }));
  const pattern = { length: 64, channels: Array.from({ length: 4 }, () => ({ rows: Array.from({ length: 64 }, empty) })) } as unknown as ChopPattern;
  lanes.forEach((cells, lane) => cells.forEach((cell, row) => {
    if (cell.note !== 0 || cell.effTyp !== 0) Object.assign(pattern.channels[region.channels[lane]].rows[row], cell);
  }));
  // A cell no chop hit expresses (another instrument) and a note-off, on the lane.
  pattern.channels[0].rows[63] = { ...empty(), note: 30, instrument: 9 };
  pattern.channels[0].rows[62] = { ...empty(), note: 97 };
  return pattern;
}

const nonEmptyRows = (p: ChopPattern, channels: number[]) => [...new Set(channels.flatMap((ch) =>
  p.channels[ch].rows.flatMap((r, row) => (r.note || r.instrument || r.volume || r.effTyp || r.eff || r.effTyp2 || r.eff2 ? [row] : []))))]
  .sort((a, b) => a - b);

describe('adoptChopRegion', () => {
  for (const [name, options] of [
    ['one lane', OPTIONS], ['split lanes', { ...OPTIONS, splitChannels: true }], ['9xx offsets', { ...OPTIONS, sliceMethod: 'offset' as const }],
  ] as const) {
    it(`leaves every cell byte-equal and locks every typed row (${name})`, () => {
      const pattern = typed(options, 11);
      const before = chopPatternFingerprint(pattern);
      const region = adoptChopRegion(pattern, core(options))!;
      expect(region).not.toBeNull();
      expect(chopPatternFingerprint(pattern)).toBe(before);
      expect(region.fingerprint).toBe(before);
      expect(region.adopted).toBe(true);
      expect(region.lockedHits).toEqual(nonEmptyRows(pattern, region.channels));
      expect(region.lockedRows.length).toBeGreaterThan(4);
      // The typed hits read back as the generator's events: slice, reverse, velocity and retrigger decode.
      const adopted = { ...structuredClone(pattern), chopRegion: region };
      expect(keptChopRows([adopted])).toEqual(region.lockedHits);
    });
  }

  it('a knob change keeps every typed hit and fills only free rows', () => {
    const pattern = typed(OPTIONS, 11);
    const adopted = { ...structuredClone(pattern), chopRegion: adoptChopRegion(pattern, core(OPTIONS))! };
    const { patterns: [after], kept } = regenerateChopBars([adopted], 0, 64, { density: 0.9, seed: 5 });
    const locked = new Set(adopted.chopRegion.lockedHits);
    expect(kept).toEqual([...locked]);
    for (const row of locked) expect(after.channels[0].rows[row]).toEqual(pattern.channels[0].rows[row]);
    // Rows 62 and 63 (the cells no hit expresses) stay as typed.
    expect(after.channels[0].rows[63]).toEqual({ ...empty(), note: 30, instrument: 9 });
    expect(after.channels[0].rows[62].note).toBe(97);
    const filled = after.channels[0].rows.filter((r, row) => !locked.has(row) && r.note !== 0);
    expect(filled.length).toBeGreaterThan(0);
    // Other channels are untouched.
    expect(after.channels[3]).toEqual(pattern.channels[3]);
  });

  it('a later Generate never replaces an adopted pattern', () => {
    const pattern = typed(OPTIONS, 11);
    const adopted = { ...pattern, chopRegion: adoptChopRegion(pattern, core(OPTIONS))! };
    expect(findChopRegeneration([adopted], 1)?.replaceable).toBe(false);
  });

  it('is null when the lanes hold no slice hit', () => {
    const pattern = typed(OPTIONS, 11);
    for (const row of pattern.channels[0].rows) Object.assign(row, { instrument: row.instrument ? 9 : 0 });
    expect(adoptChopRegion(pattern, core(OPTIONS))).toBeNull();
  });
});

describe('adoptChopSource', () => {
  const source = { id: 1, sample: { slices: SLICES } };
  const instruments = [source, ...SLICES.map((_, i) => ({ id: 100 + i, sample: { sourceInstrumentId: 1 } })), { id: 9 }];

  it('finds the break the slice notes play and the lanes that hold them', () => {
    const pattern = typed({ ...OPTIONS, splitChannels: true }, 11);
    expect(adoptChopSource(pattern, [0, 1, 2, 3], 0, 64, instruments)).toEqual({ sourceId: 1, channels: [0, 1, 2] });
  });

  it('gives a plain reason when it cannot adopt', () => {
    const pattern = typed(OPTIONS, 11);
    expect(adoptChopSource(pattern, [3], 0, 64, instruments)).toEqual({ reason: 'No slice instrument notes in the selection' });
    expect(adoptChopSource(pattern, [0], 0, 3, instruments)).toEqual({ reason: 'Select at least one beat (4 rows)' });
  });
});

describe('adoptChopRegion keeps typed effect commands through a regenerate', () => {
  // XM codes (core has no effectFormat): ECx cut, Axy slide, 1xx/2xx sweep, 8xx pan.
  const has: Record<'gate' | 'fade' | 'sweep' | 'pan', (c: TrackerCell) => boolean> = {
    gate: (c) => c.effTyp === 0x0E && (c.eff & 0xF0) === 0xC0,
    fade: (c) => c.effTyp === 0x0A,
    sweep: (c) => c.effTyp === 0x01 || c.effTyp === 0x02,
    pan: (c) => c.effTyp === 0x08,
  };
  for (const key of ['gate', 'fade', 'sweep', 'pan'] as const) {
    it(`${key}: typed rows stay byte-equal, locked or unlocked`, () => {
      const options = { ...OPTIONS, [key]: 1 };
      const pattern = typed(options, 11);
      const rows = pattern.channels[0].rows.flatMap((c, row) => (has[key](c) ? [row] : []));
      expect(rows.length).toBeGreaterThan(0);
      const region = adoptChopRegion(pattern, core(OPTIONS))!;
      // Unlocked too: the typed cell differs from what the locked event regenerates, so it reads as a hand edit.
      for (const lockedHits of [region.lockedHits, []]) {
        const adopted = { ...structuredClone(pattern), chopRegion: { ...region, lockedHits } };
        const { patterns: [after] } = regenerateChopBars([adopted], 0, 64, { density: 0.9, seed: 5, gate: 0, fade: 0, sweep: 0, pan: 0 });
        for (const row of rows) expect(after.channels[0].rows[row]).toEqual(pattern.channels[0].rows[row]);
      }
    });
  }
});

describe('adoptChopRegion reads gate, fade, sweep and pan back (inverse of the writer)', () => {
  const hit = (bar: number, step: number, slice: number, fx: Partial<ChopEvent>): ChopEvent =>
    ({ bar, step, slice, reverse: false, pitch: 0, velocity: 1, retrig: false, delay: 0, ...fx });
  // One effect column (tracker): one effect per hit, each hit its own.
  const EVENTS: ChopEvent[] = [
    hit(0, 0, 0, { sweep: 3 }), hit(0, 4, 1, { fade: 'out' }), hit(0, 8, 2, { gate: 0.5 }), hit(0, 12, 3, { pan: 0x30 }),
    hit(1, 0, 1, { reverse: true, velocity: 0.5, fade: 'in' }), hit(1, 4, 0, { sweep: -2 }),
  ];
  for (const effectFormat of ['xm', 'mod'] as const) {
    it(`${effectFormat}: adopt then re-render gives the same events and cells`, () => {
      const region: ChopRegionCore = { ...core(OPTIONS), effectFormat };
      const [cells] = chopLaneCells(region, EVENTS);
      const pattern = { length: 64, channels: [{ rows: cells.map((c) => ({ ...empty(), ...c })) }] } as unknown as ChopPattern;
      const adopted = adoptChopRegion(pattern, region)!;
      // MOD has no pan code: the pan hit plays plain, so nothing reads back.
      const expected = effectFormat === 'mod' ? EVENTS.map(({ pan: _pan, ...e }) => e) : EVENTS;
      expect(adopted.lockedRows).toEqual(expected);
      expect(chopLaneCells(adopted, adopted.lockedRows)[0]).toEqual(cells);
    });
  }
});
