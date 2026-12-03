/**
 * Live chop L4: Next / Previous Slice edit the hit under the cursor, or every selected hit, as one undo step.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../playRow', () => ({ playRow: vi.fn(() => 1) }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ disposeInstrument: vi.fn(), invalidateInstrument: vi.fn(), ensureInstrumentReady: vi.fn() }),
}));

import { chopNextSlice, chopPreviousSlice, chopToggleRetrigger, chopToggleReverse, hasChopHit } from '../chop';
import { playRow } from '../playRow';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { DEFAULT_CHOP_OPTIONS } from '@/lib/audio/BreakPatternGenerator';
import { resetStore } from '@stores/__tests__/_harness';
import type { ChopRegion, TrackerCell } from '@/types/tracker';

const REGION: ChopRegion = {
  generation: 1, index: 0, firstBar: 0, fingerprint: '', channels: [0], options: DEFAULT_CHOP_OPTIONS,
  sliceSnapshot: { sourceBars: 1, slices: [] },
  sourceInstrumentId: 5, instrumentIds: [10, 11, 12], reverseInstrumentIds: [],
  sampleOffset: { offsets: [[0, 0], [1, 4], [2, 8]], sliceRows: [1, 1, 1] },
  baseNote: 49, speed: 6, lockedRows: [],
};

const hit = (instrument: number, effTyp = 0, eff = 0): Partial<TrackerCell> => ({ note: 49, instrument, volume: 0x50, effTyp, eff });
const at = (channel: number, row: number) => useTrackerStore.getState().patterns[0].channels[channel].rows[row];

/** Rows 0-2 on channel 0: slice 2 instrument, slice 0 by 9xx, slice 1 instrument. Channel 1 (no lane) has a slice instrument too. */
function load(chop = true): void {
  useTrackerStore.getState().multiPatternEdit('fixture', (song) => {
    const p = song.patterns[0];
    Object.assign(p.channels[0].rows[0], hit(12));
    Object.assign(p.channels[0].rows[1], hit(5, 9, 0));
    Object.assign(p.channels[0].rows[2], hit(11));
    Object.assign(p.channels[1].rows[0], hit(11));
    if (chop) p.chopRegion = structuredClone(REGION);
  });
  useHistoryStore.getState().clearHistory();
}

const cursorAt = (channelIndex: number, rowIndex: number) =>
  useCursorStore.setState({ cursor: { ...useCursorStore.getState().cursor, channelIndex, rowIndex }, selection: null });

describe('chop per-hit commands', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useCursorStore.setState({ selection: null });
    vi.mocked(playRow).mockClear();
  });

  it('Next Slice wraps after the last slice, is one undo step and auditions the row', () => {
    load();
    cursorAt(0, 0);
    expect(chopNextSlice()).toBe(true);
    expect(at(0, 0).instrument).toBe(10);
    expect(useHistoryStore.getState().undoStack.length).toBe(1);
    expect(playRow).toHaveBeenCalledTimes(1);
    useTrackerStore.getState().undoEdit();
    expect(at(0, 0).instrument).toBe(12);
  });

  it('Previous Slice in 9xx mode wraps before the first slice', () => {
    load();
    cursorAt(0, 1);
    expect(chopPreviousSlice()).toBe(true);
    expect(at(0, 1)).toMatchObject({ instrument: 5, effTyp: 9, eff: 8 });
  });

  it('a selection steps every hit in it, one undo step; the non-lane channel stays', () => {
    load();
    useCursorStore.setState({ selection: {
      startChannel: 1, endChannel: 0, startRow: 2, endRow: 0, startColumn: 'note', endColumn: 'note', columnTypes: ['note'],
    } });
    expect(chopNextSlice()).toBe(true);
    expect([at(0, 0).instrument, at(0, 1).eff, at(0, 2).instrument]).toEqual([10, 4, 12]);
    expect(at(1, 0).instrument).toBe(11);
    expect(useHistoryStore.getState().undoStack.length).toBe(1);
  });

  it('a menu target is used without a selection', () => {
    load();
    cursorAt(0, 5);
    expect(chopNextSlice({ channel: 0, row: 2 })).toBe(true);
    expect(at(0, 2).instrument).toBe(12);
  });

  it('no-op outside a chop region, on an empty row and on a non-lane channel', () => {
    load(false);
    cursorAt(0, 0);
    expect(hasChopHit()).toBe(false);
    expect(chopNextSlice()).toBe(false);
    expect(at(0, 0).instrument).toBe(12);

    resetStore(useTrackerStore);
    load();
    cursorAt(0, 3);
    expect(chopNextSlice()).toBe(false);
    cursorAt(1, 0);
    expect(chopNextSlice()).toBe(false);
    expect(at(1, 0).instrument).toBe(11);
    expect(useHistoryStore.getState().undoStack.length).toBe(0);
    expect(playRow).not.toHaveBeenCalled();
  });
});

describe('chop Reverse and Retrigger', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useCursorStore.setState({ selection: null });
  });

  it('Retrigger writes the generator roll E9x and undoes in one step', () => {
    load();
    cursorAt(0, 0);
    expect(chopToggleRetrigger()).toBe(true);
    expect(at(0, 0)).toMatchObject({ instrument: 12, effTyp: 0x0E, eff: 0x93 });
    expect(useHistoryStore.getState().undoStack.length).toBe(1);
    expect(chopToggleRetrigger()).toBe(true);
    expect(at(0, 0)).toMatchObject({ effTyp: 0, eff: 0 });
    cursorAt(0, 5);
    expect(chopToggleRetrigger()).toBe(false);
  });

  it('Reverse swaps a hit to a known reverse instrument and back, one undo step each', async () => {
    load();
    useTrackerStore.getState().multiPatternEdit('fixture', (song) => { song.patterns[0].chopRegion!.reverseInstrumentIds = [[2, 22]]; });
    useHistoryStore.getState().clearHistory();
    cursorAt(0, 0);
    expect(await chopToggleReverse()).toBe(true);
    expect(at(0, 0).instrument).toBe(22);
    expect(useHistoryStore.getState().undoStack.length).toBe(1);
    expect(await chopToggleReverse()).toBe(true);
    expect(at(0, 0).instrument).toBe(12);
    useTrackerStore.getState().undoEdit();
    expect(at(0, 0).instrument).toBe(22);
  });

  it('Reverse without a source sample to slice leaves the hit forward', async () => {
    load();
    cursorAt(0, 2);
    expect(await chopToggleReverse()).toBe(true);
    expect(at(0, 2).instrument).toBe(11);
  });
});
