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
import { tingRowPitch } from '@/engine/upRoughTing/upRoughTingKit';
import { useBlockOperations } from '@hooks/tracker/BlockOperations';
import { generatePattern, transformPattern } from '@/bridge/handlers/generatorHandlers';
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

const extra = (row: number, pattern = store().currentPatternIndex) => (store().patterns[pattern].channels[0].rows[row].extraNotes ?? []).map((e) => e.note);

describe.each(Object.entries(DOORS))('further note columns, transpose of %s', (_name, transpose) => {
  it('moves every note column, never a release, and never the pad of a Ting column', () => {
    store().setCell(0, 8, { extraNotes: [{ note: 40, instrument: OTHER, delay: 2 }, { note: 97 }, { note: PAD_NOTE, instrument: TING }, {}] });
    store().setCell(0, 9, { note: 97, instrument: OTHER, extraNotes: [{ note: 50 }] });
    store().setCell(0, 10, { note: 0, extraNotes: [{ note: 60 }] });
    transpose(3);
    expect(cell(8).extraNotes).toEqual([{ note: 43, instrument: OTHER, delay: 2 }, { note: 97 }, { note: PAD_NOTE, instrument: TING }, {}]);
    expect([cell(9).note, ...extra(9)], 'a release with a note beside it').toEqual([97, 53]);
    expect([cell(10).note, ...extra(10)], 'a note in column 2 only').toEqual([0, 63]);
  });

  it('leaves a note that would leave the range as typed, and goes below C-0', () => {
    store().setCell(0, 8, { note: 95, extraNotes: [{ note: 96 }] });
    transpose(3);
    expect([cell(8).note, ...extra(8)]).toEqual([95, 96]);
    store().setCell(0, 8, { note: 1, extraNotes: [{ note: 2 }] });
    transpose(-2);
    expect([cell(8).note, ...extra(8)]).toEqual([-2, -1]);
  });
});

describe('transpose filters reach the further note columns', () => {
  it('by instrument and by note range', () => {
    store().setCell(0, 8, { note: 40, instrument: OTHER, extraNotes: [{ note: 60 }, { note: 40, instrument: 3 }, { note: 41 }] });
    store().applyPatternTool({ kind: 'transpose', scope: 'song', semitones: 1, filter: { instrumentFirst: OTHER, instrumentLast: OTHER, noteFirst: 1, noteLast: 50 } });
    expect([cell(8).note, ...extra(8)]).toEqual([41, 60, 40, 42]);
  });
});

describe('transform_pattern', () => {
  const run = (operation: string, params = {}, patternIndex = 0) => transformPattern({ patternIndex, channel: 0, operation, params });
  const OPERATIONS: Array<[string, Record<string, number>]> = [
    ['transpose', { semitones: 3 }], ['reverse', {}], ['rotate', { amount: 1 }], ['invert', {}], ['retrograde', {}], ['augment', {}], ['diminish', {}], ['humanize', { amount: 0.9 }],
  ];

  it.each(OPERATIONS)('%s writes to the pattern it was given, not the one on screen', (operation, params) => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    store().setCell(0, 0, { volume: 40 });
    store().addPattern();
    const second = store().patterns.length - 1;
    store().setCurrentPattern(second);
    store().setCell(0, 0, { note: 30, instrument: OTHER });
    const shown = store().patterns[second], given = store().patterns[0];
    expect(run(operation, params)).toMatchObject({ ok: true });
    expect(store().patterns[second]).toBe(shown);
    expect(store().patterns[0]).not.toBe(given);
    vi.restoreAllMocks();
  });

  /** Two pads, one with K, one that plays its root note, on Ting alone. */
  const twoPads = () => {
    for (const row of [4, 5, 8]) store().setCell(0, row, { note: 0, instrument: 0 });
    store().setCell(0, 4, { note: PAD_NOTE + 1, instrument: TING, effTyp: 0xA, eff: 4 });
  };
  const keyAt = (row: number) => tingRowPitch(cell(row));

  it.each(['reverse', 'retrograde'])('%s takes K along with its pad and leaves the other effects', (operation) => {
    twoPads();
    run(operation);
    expect([cell(0).note, keyAt(0)]).toEqual([PAD_NOTE + 1, undefined]);
    expect([cell(4).note, keyAt(4), cell(4).effTyp, cell(4).eff]).toEqual([PAD_NOTE, 67, 0xA, 4]);
  });

  it('reverse moves two notes of one pad that differ in K alone', () => {
    twoPads();
    store().setCell(0, 4, { note: PAD_NOTE, effTyp: K, eff: 50 });
    run('reverse');
    expect([keyAt(0), keyAt(4)]).toEqual([50, 67]);
  });

  it('reverse keeps a pad on Ting in a channel with another instrument', () => {
    for (const row of [4, 5]) store().setCell(0, row, { note: 0, instrument: 0 });
    store().setCell(0, 8, { note: 30 });
    run('reverse');
    expect([cell(0).note, cell(0).instrument, keyAt(0)]).toEqual([30, OTHER, undefined]);
    expect([cell(8).note, cell(8).instrument, keyAt(8)]).toEqual([PAD_NOTE, TING, 67]);
  });

  it('reverse writes nothing when a row has no free effect column for K', () => {
    twoPads();
    store().setCell(0, 4, { effTyp: 1, eff: 1, effTyp2: 1, eff2: 1, effTyp3: 1, eff3: 1, effTyp4: 1, eff4: 1, effTyp5: 1, eff5: 1, effTyp6: 1, eff6: 1, effTyp7: 1, eff7: 1, effTyp8: 1, eff8: 1 });
    const before = store().patterns[0];
    expect(run('reverse').error).toContain('row 4');
    expect(store().patterns[0]).toBe(before);
  });

  it('rotate, augment and diminish take K along', () => {
    twoPads();
    run('rotate', { amount: 1 });
    expect([cell(1).note, keyAt(1), keyAt(0)]).toEqual([PAD_NOTE, 67, undefined]);
    run('rotate', { amount: -1 });
    store().setCell(0, 4, { effTyp: K, eff: 50 });
    run('augment');
    expect([cell(8).note, keyAt(8), keyAt(4)]).toEqual([PAD_NOTE + 1, 50, undefined]);
    run('diminish');
    expect([cell(4).note, keyAt(4), keyAt(8)]).toEqual([PAD_NOTE + 1, 50, undefined]);
  });

  it('invert mirrors the key around the pivot and keeps the pad', () => {
    twoPads();
    run('invert', { pivot: 60 - 11 });
    expect([cell(0).note, keyAt(0)]).toEqual([PAD_NOTE, 53]);
    expect(cell(4).note).toBe(PAD_NOTE + 1);
  });

  it('invert without a pivot mirrors around the average key', () => {
    twoPads();
    store().setCell(0, 4, { note: PAD_NOTE, effTyp: K, eff: 57 });
    run('invert');
    expect([keyAt(0), keyAt(4)]).toEqual([57, 67]);
  });

  it('invert holds a note of another instrument in C-0 to B-7 as before', () => {
    store().setCell(0, 8, { note: 90 });
    run('invert', { pivot: 20 });
    expect(cell(8).note).toBe(1);
  });

  it('moves the further note columns with their note, and inverts them', () => {
    for (const row of [0, 4, 5]) store().setCell(0, row, { note: 0, instrument: 0, effTyp: 0, eff: 0 });
    store().setCell(0, 8, { note: 40, extraNotes: [{ note: 44 }, { note: 97 }] });
    store().setCell(0, 12, { note: 50, instrument: OTHER });
    run('invert', { pivot: 40 });
    expect([cell(8).note, ...extra(8)]).toEqual([40, 36, 97]);
    run('reverse');
    expect([cell(8).note, ...extra(8)]).toEqual([30]);
    expect([cell(12).note, ...extra(12)]).toEqual([40, 36, 97]);
    run('rotate', { amount: 1 });
    expect([cell(13).note, ...extra(13), ...extra(12)]).toEqual([40, 36, 97]);
  });

  it('leaves a release where it is, and as it is', () => {
    store().setCell(0, 10, { note: 97 });
    for (const operation of ['reverse', 'retrograde', 'invert']) { run(operation); expect(cell(10).note).toBe(97); }
  });
});

it('generate_pattern writes to the pattern it was given, not the one on screen', () => {
  store().addPattern();
  store().setCurrentPattern(store().patterns.length - 1);
  const shown = store().patterns[store().currentPatternIndex], given = store().patterns[0];
  expect(generatePattern({ patternIndex: 0, channel: 1, type: 'bass', instrument: OTHER })).toMatchObject({ ok: true });
  expect(store().patterns[store().currentPatternIndex]).toBe(shown);
  expect(store().patterns[0]).not.toBe(given);
});
