import { describe, it, expect, beforeEach, vi } from 'vitest';

// Instrument writes reach for the audio engine; none exists under test.
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ disposeInstrument: vi.fn(), invalidateInstrument: vi.fn(), ensureInstrumentReady: vi.fn() }),
}));

import { useTrackerStore } from '../useTrackerStore';
import { useHistoryStore } from '../useHistoryStore';
import { resetStore } from './_harness';

const write = (note: number, key?: string) =>
  useTrackerStore.getState().multiPatternEdit('chop', (song) => {
    song.patterns[0].channels[0].rows[1].note = note;
    song.patterns[0].channels[0].rows[2].note = note + 1;
  }, undefined, key);

const cell = (row: number) => useTrackerStore.getState().patterns[0].channels[0].rows[row].note;
const steps = () => useHistoryStore.getState().undoStack.length;

describe('multiPatternEdit coalesce key (one undo step per knob gesture)', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useHistoryStore.getState().clearHistory();
  });

  it('20 edits with one key are one step: undo restores the first before, redo the last after', () => {
    const start = structuredClone(useTrackerStore.getState().patterns);
    for (let i = 0; i < 20; i++) write(30 + i, 'range-0-15:density');
    expect(steps()).toBe(1);
    expect(cell(1)).toBe(49);

    useTrackerStore.getState().undoEdit();
    expect(steps()).toBe(0);
    expect(useTrackerStore.getState().patterns).toEqual(start);

    useTrackerStore.getState().redoEdit();
    expect(cell(1)).toBe(49);
    expect(cell(2)).toBe(50);
  });

  it('a different key or no key pushes a new step', () => {
    write(30, 'a');
    write(31, 'a');
    write(32, 'b');
    expect(steps()).toBe(2);
    write(33);
    write(34);
    expect(steps()).toBe(4);
    useTrackerStore.getState().undoEdit();
    expect(cell(1)).toBe(33);
  });

  it('another edit between two same-key edits splits the step', () => {
    write(30, 'a');
    useTrackerStore.getState().setCell(0, 5, { note: 60 });
    write(31, 'a');
    expect(steps()).toBe(3);
    useTrackerStore.getState().undoEdit();
    expect(cell(1)).toBe(30);
  });

  it('a later pattern in the gesture joins the step with its own before', () => {
    useTrackerStore.getState().addPattern();
    useHistoryStore.getState().clearHistory();
    const start = structuredClone(useTrackerStore.getState().patterns);
    write(30, 'a');
    useTrackerStore.getState().multiPatternEdit('chop', (song) => {
      song.patterns[1].channels[0].rows[0].note = 40;
    }, undefined, 'a');
    expect(steps()).toBe(1);
    useTrackerStore.getState().undoEdit();
    expect(useTrackerStore.getState().patterns).toEqual(start);
  });
});
