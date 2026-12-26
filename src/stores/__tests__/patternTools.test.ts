/**
 * Pattern tools (gap 10 of the MilkyTracker comparison): filtered transpose over selection, channel,
 * pattern and song; split channel; zero and fill effect operands; relocate effects. Each runs through
 * the store action and undoes in one step. Cells are read back; nothing is taken from a return value.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({ stop: () => undefined, hasReplacedInstruments: false, replacedInstrumentIds: [] }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
  peekTrackerReplayer: () => null,
}));
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => {
  const state = new Proxy({}, { get: () => () => Promise.resolve() });
  return { useInstrumentTypeStore: { getState: () => state } };
});

import { useTrackerStore } from '../useTrackerStore';
import { useCursorStore } from '../useCursorStore';
import { useHistoryStore } from '../useHistoryStore';
import { useNotificationStore } from '../useNotificationStore';
import { resetStore } from './_harness';
import { patternToolRefusal, volumeColumnByteToEffect, type TransposeFilter } from '../tracker/patternTools';
import type { BlockSelection, TrackerCell } from '@typedefs/tracker';

const store = () => useTrackerStore.getState();
const cell = (ch: number, row: number, pattern = store().currentPatternIndex): TrackerCell => store().patterns[pattern].channels[ch].rows[row];
const ALL: TransposeFilter = { instrumentFirst: 0, instrumentLast: 255, noteFirst: 1, noteLast: 96 };
const undoSteps = () => useHistoryStore.getState().undoStack.length;

function cursorAt(channelIndex: number, rowIndex: number, selection: BlockSelection | null = null) {
  useCursorStore.setState({ cursor: { channelIndex, rowIndex, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 }, selection });
}
const block = (startChannel: number, endChannel: number, startRow: number, endRow: number): BlockSelection =>
  ({ startChannel, endChannel, startRow, endRow, startColumn: 'note', endColumn: 'note', columnTypes: ['note'] });

/** Run the tool, check it made exactly one undo step, and return a function that undoes it. */
function oneStep(run: () => void): () => void {
  const before = undoSteps();
  run();
  expect(undoSteps()).toBe(before + 1);
  return () => { store().undoEdit(); expect(undoSteps()).toBe(before); };
}

describe('pattern tools', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    resetStore(useHistoryStore);
    useNotificationStore.setState({ notifications: [] });
    while (store().patterns[0].channels.length < 4) store().addChannel();
    cursorAt(0, 0);
  });

  it('transposes only notes of the chosen instruments and note range, over the selection', () => {
    store().setCell(0, 0, { note: 49, instrument: 1 });
    store().setCell(0, 1, { note: 49 });                  // no number: counts as instrument 1, set above
    store().setCell(0, 2, { note: 49, instrument: 2 });   // other instrument
    store().setCell(0, 3, { note: 61, instrument: 1 });   // above the note range
    store().setCell(0, 4, { note: 97, instrument: 1 });   // note off
    store().setCell(0, 5, { note: 49, instrument: 1 });   // outside the selection
    cursorAt(0, 1, block(0, 0, 1, 4));
    const undo = oneStep(() => store().applyPatternTool({
      kind: 'transpose', scope: 'block', semitones: 3, filter: { instrumentFirst: 1, instrumentLast: 1, noteFirst: 40, noteLast: 50 },
    }));
    expect([0, 1, 2, 3, 4, 5].map((r) => cell(0, r).note)).toEqual([49, 52, 49, 61, 97, 49]);
    undo();
    expect(cell(0, 1).note).toBe(49);
  });

  it('leaves a note that would leave the range as typed', () => {
    store().setCell(0, 0, { note: 95, instrument: 1 });
    store().setCell(0, 1, { note: 90, instrument: 1 });
    store().applyPatternTool({ kind: 'transpose', scope: 'track', semitones: 5, filter: ALL });
    expect([cell(0, 0).note, cell(0, 1).note]).toEqual([95, 95]);
  });

  it('transposes the whole song in one undo step', () => {
    store().setCell(1, 2, { note: 30, instrument: 1 });
    store().addPattern();
    const second = store().patterns.length - 1;
    store().setCurrentPattern(second);
    store().setCell(2, 5, { note: 40, instrument: 1 });
    const undo = oneStep(() => store().applyPatternTool({ kind: 'transpose', scope: 'song', semitones: -12, filter: ALL }));
    expect([cell(1, 2, 0).note, cell(2, 5, second).note]).toEqual([18, 28]);
    undo();
    expect([cell(1, 2, 0).note, cell(2, 5, second).note]).toEqual([30, 40]);
  });

  it('splits a channel over three channels, effects follow their note, with note off', () => {
    store().setCell(1, 0, { note: 49, instrument: 1 });
    store().setCell(1, 1, { note: 52, instrument: 1 });
    store().setCell(1, 2, { effTyp: 0xA, eff: 0x04 });      // belongs to the note of row 1
    store().setCell(1, 3, { note: 56, instrument: 1 });
    store().setCell(1, 4, { note: 61, instrument: 1 });
    cursorAt(1, 0);
    const undo = oneStep(() => store().applyPatternTool({ kind: 'split', channels: 3, noteOff: true }));
    expect([0, 1, 2, 3, 4].map((r) => cell(1, r).note)).toEqual([49, 97, 0, 0, 61]);
    expect([0, 1, 2, 3, 4].map((r) => cell(2, r).note)).toEqual([0, 52, 0, 97, 0]);
    expect([cell(2, 2).effTyp, cell(2, 2).eff, cell(1, 2).effTyp]).toEqual([0xA, 0x04, 0]);
    expect([0, 1, 2, 3, 4].map((r) => cell(3, r).note)).toEqual([0, 0, 0, 56, 97]);
    undo();
    expect([0, 1, 2, 3, 4].map((r) => cell(1, r).note)).toEqual([49, 52, 0, 56, 61]);
    expect(cell(2, 1).note).toBe(0);
  });

  it('refuses to split into a channel that holds data', () => {
    store().setCell(0, 0, { note: 49, instrument: 1 });
    store().setCell(0, 1, { note: 52, instrument: 1 });
    store().setCell(1, 7, { note: 30, instrument: 2 });
    const before = undoSteps();
    store().applyPatternTool({ kind: 'split', channels: 2, noteOff: false });
    expect(cell(0, 1).note).toBe(52);
    expect(undoSteps()).toBe(before);
    expect(useNotificationStore.getState().notifications.length).toBe(1);
  });

  it('zeroes repeated operands and fills them back, per memory', () => {
    store().setCell(0, 0, { effTyp: 0x1, eff: 0x10 });
    store().setCell(0, 1, { effTyp: 0x1, eff: 0x10 });   // repeat: becomes 100
    store().setCell(0, 2, { effTyp: 0x2, eff: 0x10 });   // other memory, first use: stays
    store().setCell(0, 3, { effTyp: 0xA, eff: 0x04 });
    store().setCell(0, 4, { effTyp: 0x6, eff: 0x04 });   // 6xx reads the volume slide memory: becomes 600
    store().setCell(0, 5, { effTyp: 0xE, eff: 0xA2 });
    store().setCell(0, 6, { effTyp: 0xE, eff: 0xB2 });   // EBx is not EAx: stays
    store().setCell(0, 7, { effTyp: 0xE, eff: 0xA2 });   // becomes EA0
    store().setCell(0, 8, { effTyp: 0xC, eff: 0x10 });
    store().setCell(0, 9, { effTyp: 0xC, eff: 0x10 });   // no memory: stays
    const effs = () => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((r) => cell(0, r).eff);
    const typed = effs();
    const undo = oneStep(() => store().applyPatternTool({ kind: 'operands', scope: 'pattern', mode: 'zero' }));
    expect(effs()).toEqual([0x10, 0x00, 0x10, 0x04, 0x00, 0xA2, 0xB2, 0xA0, 0x10, 0x10]);
    store().applyPatternTool({ kind: 'operands', scope: 'pattern', mode: 'fill' });
    expect(effs()).toEqual(typed);
    store().undoEdit();
    undo();
    expect(effs()).toEqual(typed);
  });

  it('relocates an effect to the volume column and back, only when it plays the same', () => {
    store().setCell(0, 0, { effTyp: 0xC, eff: 0x20 });                 // set volume: moves
    store().setCell(0, 1, { effTyp: 0xA, eff: 0x04 });                 // slide down: moves
    store().setCell(0, 2, { effTyp: 0x3, eff: 0x18 });                 // porta 18 is not a step of 16: stays
    store().setCell(0, 3, { effTyp: 0xA, eff: 0x00 });                 // reads memory: stays
    store().setCell(0, 4, { effTyp: 0xC, eff: 0x20, volume: 0x30 });   // volume column taken: stays
    store().setCell(0, 5, { effTyp: 0x1, eff: 0x10 });                 // no volume column form: stays
    const cells = () => [0, 1, 2, 3, 4, 5].map((r) => [cell(0, r).volume, cell(0, r).effTyp, cell(0, r).eff]);
    const typed = cells();
    const undo = oneStep(() => store().applyPatternTool({ kind: 'relocate', scope: 'pattern', direction: 'toVolume' }));
    expect(cells()).toEqual([[0x30, 0, 0], [0x64, 0, 0], [0, 0x3, 0x18], [0, 0xA, 0], [0x30, 0xC, 0x20], [0, 0x1, 0x10]]);
    store().applyPatternTool({ kind: 'relocate', scope: 'pattern', direction: 'toEffect' });
    expect(cells()).toEqual(typed);
    store().undoEdit();
    undo();
    expect(cells()).toEqual(typed);
  });

  it('has no effect for volume column bytes that no effect plays the same', () => {
    expect(volumeColumnByteToEffect(0xA5)).toBeNull();   // set vibrato speed
    expect(volumeColumnByteToEffect(0xD3)).toBeNull();   // panning slide
    expect(volumeColumnByteToEffect(0x60)).toBeNull();   // slide 0: A00 would read memory
    expect(volumeColumnByteToEffect(0xF2)).toEqual({ effTyp: 0x3, eff: 0x20 });
  });

  it('keeps the operand and relocate tools to XM songs', () => {
    expect(patternToolRefusal('operands', 'mod', false)).toMatch(/XM songs only/);
    expect(patternToolRefusal('relocate', null, true)).toMatch(/XM songs only/);
    expect(patternToolRefusal('relocate', 'xm', false)).toBeNull();
    expect(patternToolRefusal('transpose', 'mod', false)).toBeNull();
  });
});
