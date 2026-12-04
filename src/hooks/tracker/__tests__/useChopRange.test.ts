/**
 * Live chop L3: range from the selection, one coalesce key per gesture, kept rows, and the slice
 * instruments a change needs made through the Generate store path and joined to the undo step.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Pattern, TrackerCell } from '@typedefs/tracker';
import type { InstrumentChange } from '@stores/useHistoryStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { SLICES } from '@/lib/audio/__tests__/chopFixture';
import { chopPatternFingerprint, generateChopPattern, type ChopOptions } from '@/lib/audio/BreakPatternGenerator';
import { chopLaneCells, handEditedRows, type ChopRegionCore } from '@/lib/audio/chopRegion';
import { chopRangeLabel, chopRangeRows, missingChopInstruments } from '@/lib/audio/chopRegionLive';

const state = vi.hoisted(() => ({
  patterns: [] as Pattern[],
  currentPatternIndex: 0,
  selection: null as { startRow: number; endRow: number } | null,
  edits: [] as { label: string; instruments?: InstrumentChange[]; key?: string }[],
  created: [] as { reverse: boolean; indices: number[] }[],
}));

vi.mock('@stores', () => ({
  useTrackerStore: {
    getState: () => ({
      patterns: state.patterns,
      currentPatternIndex: state.currentPatternIndex,
      multiPatternEdit: (label: string, edit: (song: { patterns: Pattern[] }) => void, instruments?: InstrumentChange[], key?: string) => {
        const song = { patterns: [...state.patterns] };
        edit(song);
        state.patterns = song.patterns;
        state.edits.push({ label, instruments, key });
      },
      replacePattern: (index: number, pattern: Pattern) => {
        state.patterns = state.patterns.map((p, i) => (i === index ? structuredClone(pattern) : p));
      },
    }),
  },
  useCursorStore: { getState: () => ({ selection: state.selection }) },
  useInstrumentStore: {
    getState: () => ({
      instruments: [
        { id: 1, sample: { slices: SLICES } },
        ...state.created.flatMap((c, n) => c.indices.map((_, k) => ({ id: 500 + n * 50 + k }))),
      ],
    }),
  },
  notify: { error: vi.fn() },
}));

// The Generate store path: reuse or make slice instruments; made ids go to `created`.
vi.mock('@/lib/audio/breakPatternToTracker', () => ({
  sliceInstrumentIds: async (_source: unknown, _slices: unknown, indices: readonly number[], reverse: boolean, created: InstrumentChange[]) => {
    const n = state.created.push({ reverse, indices: [...indices] }) - 1;
    const ids = new Map(indices.map((slice, k) => [slice, 500 + n * 50 + k] as [number, number]));
    created.push(...[...ids.values()].map((id) => ({ id, before: null, after: { id } as InstrumentConfig })));
    return ids;
  },
}));

import {
  chopCompare, chopKeptRows, chopRotate, chopShuffle, chopTarget, chopToggleLock, createGestureKey, writeChopChange, CHOP_GESTURE_IDLE_MS, CHOP_ORIGINAL,
} from '../useChopRange';
import { regenerateChopBars } from '@/lib/audio/chopRegion';

const BASE: ChopOptions = { style: 'jungle', bars: 8, seed: 7, density: 0.5, variation: 0.6, drift: 0.3, fillFrequency: 0.5, stretch: 0.5 };
const empty = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/** Generate's layout: two 64-row patterns of one generation; `reverseIds` false = no reversed slice instruments. */
function generated(options: ChopOptions, reverseIds = true): Pattern[] {
  const region: ChopRegionCore = {
    generation: 1,
    channels: [0],
    options,
    sliceSnapshot: { sourceBars: 4, slices: SLICES.map(({ bar, step, hitClass, amp }) => ({ bar, step, hitClass, amp })) },
    sourceInstrumentId: 1,
    instrumentIds: SLICES.map((_, i) => 100 + i),
    reverseInstrumentIds: reverseIds ? SLICES.map((_, i) => [i, 200 + i] as [number, number]) : [],
    stretchSource: { starts: SLICES.map((s) => s.startFrame), lengths: SLICES.map((s) => s.endFrame - s.startFrame) },
    baseNote: 49,
    speed: 6,
    lockedRows: [],
  };
  const lane = chopLaneCells(region, generateChopPattern(SLICES, 4, options))[0];
  return Array.from({ length: options.bars / 4 }, (_, n) => {
    const pattern = { id: `p${n}`, name: '', length: 64, channels: [{ rows: Array.from({ length: 64 }, empty) }] } as unknown as Pattern;
    lane.slice(n * 64, n * 64 + 64).forEach((cell, row) => {
      if (cell.note !== 0 || cell.effTyp !== 0) Object.assign(pattern.channels[0].rows[row], cell);
    });
    pattern.chopRegion = { ...structuredClone(region), index: n, firstBar: n * 4, fingerprint: chopPatternFingerprint(pattern) };
    return pattern;
  });
}

beforeEach(() => {
  state.patterns = generated(BASE);
  state.currentPatternIndex = 1;
  state.selection = null;
  state.edits = [];
  state.created = [];
});

describe('range from the selection', () => {
  it('no selection is the whole region', () => {
    const target = chopTarget(state.patterns, 1, null)!;
    expect(target).toMatchObject({ indices: [0, 1], fromRow: 0, toRow: 128 });
    expect(chopRangeLabel(target.region, target.fromRow, target.toRow)).toBe('Whole region');
  });

  it('a selection in the second pattern widens to whole beats in generation rows', () => {
    const region = state.patterns[1].chopRegion!;
    expect(chopRangeRows(region, { startRow: 6, endRow: 1 })).toEqual({ fromRow: 64, toRow: 72 });
    expect(chopRangeLabel(region, 64, 72)).toBe('Beats 17 to 18');
    // One row is still one beat.
    expect(chopRangeRows(region, { startRow: 63, endRow: 63 })).toEqual({ fromRow: 124, toRow: 128 });
    expect(chopRangeLabel(region, 124, 128)).toBe('Beat 32');
  });

  it('a pattern Generate did not make has no target', () => {
    const plain = { ...state.patterns[0], chopRegion: undefined } as Pattern;
    expect(chopTarget([plain], 0, null)).toBeNull();
  });
});

describe('coalesce key', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('is one key per gesture: kept while changes come, new after idle, retire or another control', () => {
    vi.useFakeTimers();
    const gesture = createGestureKey();
    const first = gesture.take('chop:1:0-128:density');
    vi.advanceTimersByTime(CHOP_GESTURE_IDLE_MS - 1);
    expect(gesture.take('chop:1:0-128:density')).toBe(first);
    vi.advanceTimersByTime(CHOP_GESTURE_IDLE_MS);
    const second = gesture.take('chop:1:0-128:density');
    expect(second).not.toBe(first);
    gesture.retire(); // selection change
    const third = gesture.take('chop:1:0-128:density');
    expect(third).not.toBe(second);
    expect(gesture.take('chop:1:0-128:rolls')).not.toBe(third);
  });
});

describe('writeChopChange', () => {
  it('reports and keeps the hand-edited rows in the range', async () => {
    state.patterns[1].channels[0].rows[10] = { ...empty(), note: 61, instrument: 103, volume: 0x40 };
    state.selection = { startRow: 8, endRow: 11 };
    const target = chopTarget(state.patterns, 1, state.selection)!;
    expect(chopKeptRows(state.patterns, target)).toEqual([74]);
    const kept = await writeChopChange({ seed: 4242, drift: 0.9 }, 'variation', (base) => `${base}#1`);
    expect(kept).toEqual([74]);
    expect(state.patterns[1].channels[0].rows[10]).toMatchObject({ note: 61, instrument: 103 });
    expect(state.edits).toEqual([{ label: 'Live chop', instruments: [], key: 'chop:1:72-76:variation#1' }]);
    expect(handEditedRows(state.patterns)).toEqual([74]);
  });

  it('makes the missing reversed slice instruments and joins them to the undo step', async () => {
    state.patterns = generated(BASE, false);
    const change = { reverses: 1, seed: 11 };
    const missing = missingChopInstruments(state.patterns[1].chopRegion!, 0, 128, change);
    expect(missing.reverse.length).toBeGreaterThan(0);

    await writeChopChange(change, 'reverses');
    expect(state.created).toEqual([{ reverse: false, indices: [] }, { reverse: true, indices: missing.reverse }]);
    const ids = missing.reverse.map((_, k) => 550 + k);
    expect(state.edits[0].instruments!.map((c) => [c.id, c.before])).toEqual(ids.map((id) => [id, null]));
    const region = state.patterns[0].chopRegion!;
    expect(region.reverseInstrumentIds).toEqual(missing.reverse.map((slice, k) => [slice, ids[k]]));
    // Reversed hits now play the made instruments, never the source fallback.
    const used = new Set(state.patterns.flatMap((p) => p.channels[0].rows.map((r) => r.instrument)));
    expect(ids.some((id) => used.has(id))).toBe(true);
    expect(missingChopInstruments(region, 0, 128, change).reverse).toEqual([]);
  });
});

describe('live chop L5: lock, rotate, shuffle, hold to compare', () => {
  const lane = () => state.patterns.map((p) => p.channels[0].rows);

  it('lock, rotate and shuffle are one undo step each, and a locked row survives them', () => {
    const target = chopTarget(state.patterns, 1, null)!;
    const locked = state.patterns[0].channels[0].rows.findIndex((c) => c.note !== 0);
    const cell = structuredClone(state.patterns[0].channels[0].rows[locked]);
    chopToggleLock(target, locked);
    expect(state.patterns.map((p) => p.chopRegion!.lockedHits)).toEqual([[locked], [locked]]);
    chopRotate(target, 1);
    chopShuffle(target, 7);
    expect(state.edits.map((e) => e.label)).toEqual(['Lock Hit', 'Rotate Right', 'Shuffle']);
    expect(state.patterns[0].channels[0].rows[locked]).toEqual(cell);
    expect(chopKeptRows(state.patterns, target)).toContain(locked);
  });

  it('hold to compare shows the Original chop without an undo step; release restores exactly', () => {
    const target = chopTarget(state.patterns, 1, null)!;
    const before = structuredClone(state.patterns);
    const original = regenerateChopBars(before, target.fromRow, target.toRow, CHOP_ORIGINAL).patterns;
    const restore = chopCompare(target);
    expect(lane()).toEqual(original.map((p) => p.channels[0].rows));
    expect(lane()).not.toEqual(before.map((p) => p.channels[0].rows));
    restore();
    expect(state.patterns).toEqual(before);
    expect(state.edits).toEqual([]);
  });
});
