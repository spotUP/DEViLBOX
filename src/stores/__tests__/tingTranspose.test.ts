/**
 * Transpose on a note of Up Rough Ting: the cell note is the pad and effect K the key, so every transpose of the pattern
 * grid moves K (or writes it from the root note of the pad) and never the pad. A note of another instrument moves as before.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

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
import { useInstrumentStore } from '../useInstrumentStore';
import { resetStore } from './_harness';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { midiToNoteValue } from '@/lib/tracker/noteValue';
import { useBlockOperations } from '@hooks/tracker/BlockOperations';
import { transformPattern } from '@/bridge/handlers/generatorHandlers';
import type { BlockSelection, TrackerCell } from '@typedefs/tracker';
import type { InstrumentConfig } from '@typedefs/instrument';

const TING = 1, OTHER = 2, PAD = 17, ROOT = 48, K = TING_FX.key;
const PAD_NOTE = midiToNoteValue(36 + PAD);
const store = () => useTrackerStore.getState();
const cell = (row: number): TrackerCell => store().patterns[store().currentPatternIndex].channels[0].rows[row];
const read = (row: number) => { const c = cell(row); return [c.note, c.effTyp, c.eff]; };
const SELECTION: BlockSelection = { startChannel: 0, endChannel: 0, startRow: 0, endRow: 15, startColumn: 'note', endColumn: 'note', columnTypes: ['note'] };

beforeEach(() => {
  resetStore(useTrackerStore); resetStore(useCursorStore); resetStore(useHistoryStore);
  useInstrumentStore.setState({ instruments: [
    { id: TING, name: 'Ting', synthType: 'UpRoughTing', upRoughTing: { pad: { [PAD]: { rootNote: ROOT } } } },
    { id: OTHER, name: 'Other', synthType: 'TB303' },
  ] as unknown as InstrumentConfig[] });
  store().setCell(0, 0, { note: PAD_NOTE, instrument: TING, effTyp: K, eff: 67 });
  store().setCell(0, 4, { note: PAD_NOTE, instrument: TING });
  store().setCell(0, 5, { note: PAD_NOTE });
  store().setCell(0, 8, { note: PAD_NOTE, instrument: OTHER });
  useCursorStore.setState({ selection: SELECTION });
});

const DOORS: Record<string, (semitones: number) => void> = {
  'the selection': (n) => store().transposeSelection(n),
  'the channel': (n) => store().transposeTrack(0, n),
  'the pattern': (n) => store().transposePattern(n),
  'the pattern tool over the song': (n) => store().applyPatternTool({ kind: 'transpose', scope: 'song', semitones: n, filter: { instrumentFirst: 0, instrumentLast: 255, noteFirst: 1, noteLast: 96 } }),
  'the block operation': (n) => renderHook(() => useBlockOperations()).result.current.transposeBlock(n),
  'the agent tool transform_pattern': (n) => { transformPattern({ patternIndex: 0, channel: 0, operation: 'transpose', params: { semitones: n } }); },
};

describe.each(Object.entries(DOORS))('transpose of %s', (_name, transpose) => {
  it('moves K, writes K from the root note where there is none, and leaves the pad', () => {
    transpose(3);
    expect(read(0)).toEqual([PAD_NOTE, K, 70]);
    expect(read(4)).toEqual([PAD_NOTE, K, ROOT + 3]);
    expect(read(5), 'a note without a number plays the instrument above it').toEqual([PAD_NOTE, K, ROOT + 3]);
    expect(read(8), 'another instrument').toEqual([PAD_NOTE + 3, 0, 0]);
  });
});

describe('transpose of a Ting note', () => {
  it('holds K in 0 to 127', () => {
    store().transposeSelection(90);
    expect(read(0)).toEqual([PAD_NOTE, K, 127]);
    store().transposeSelection(-200);
    expect(read(0)).toEqual([PAD_NOTE, K, 0]);
  });

  it('keeps an effect that is there and puts K beside it', () => {
    store().setCell(0, 4, { effTyp: 0xA, eff: 4 });
    store().transposeSelection(-5);
    expect(read(4)).toEqual([PAD_NOTE, 0xA, 4]);
    expect([cell(4).effTyp2, cell(4).eff2]).toEqual([K, ROOT - 5]);
  });

  it('undoes in one step', () => {
    store().transposeSelection(3);
    store().undoEdit();
    expect(read(0)).toEqual([PAD_NOTE, K, 67]);
    expect(read(4)).toEqual([PAD_NOTE, 0, 0]);
  });
});
