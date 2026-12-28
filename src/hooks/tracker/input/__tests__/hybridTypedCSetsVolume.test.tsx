/**
 * Owner on awake.hyb, track 6: "i couldnt type C as the effect command". A .hyb cell has its volume in a field of its own, so
 * no command has the code C and the key did nothing. C and two digits typed in an effect column now set that field, as in ProTracker.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderHook } from '@testing-library/react';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => ({ isPlaying: () => false, getCurrentPosition: () => 0, seekTo: () => {} }),
  peekTrackerReplayer: () => null,
}));

import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { exportAmigaHybrid } from '@/lib/export/AmigaHybridExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { hybridTypedColumn } from '@/engine/amigahybrid/amigaHybridCommands';
import { useCursorStore, useEditorStore, useTrackerStore } from '@stores';
import { useKeyboardStore } from '@stores/useKeyboardStore';
import { useEffectInput } from '../useEffectInput';

const TRACK = 5; // track 6 of the owner
const KNOB = 0x10; // Set a Knob: at position 13 every row of the track holds one, shown in the knob column
let PATTERN = 0;
let song: Awaited<ReturnType<typeof parseAmigaHybridFile>>;
let file: Uint8Array;
let restoreFetch = (): void => {};

const cell = (row: number) => useTrackerStore.getState().patterns[PATTERN].channels[TRACK].rows[row];
const cursorTo = (rowIndex: number, columnType: 'effTyp' | 'effParam' = 'effTyp', digitIndex = 0): void =>
  useCursorStore.setState({ cursor: { channelIndex: TRACK, rowIndex, noteColumnIndex: 1, columnType, digitIndex } }); // the effect column; 0 is the knob column
/** Types where the cursor stands, and lets the cursor walk on as it does in the grid. */
function type(text: string): void {
  const cursorRef = { get current() { return useCursorStore.getState().cursor; } };
  for (const key of text) {
    renderHook(() => useEffectInput({ cursorRef, selectionRef: { current: null } } as never)).result.current.handleKeyDown(new KeyboardEvent('keydown', { key }));
  }
}

beforeAll(async () => {
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  file = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/songs/amiga-hybrid/awake.hyb')));
  song = await parseAmigaHybridFile(file.slice().buffer, 'awake.hyb');
  PATTERN = song.songPositions[13];
}, 60_000);
afterAll(() => restoreFetch());
beforeEach(() => {
  useTrackerStore.setState({ patterns: structuredClone(song.patterns), patternOrder: [...song.songPositions], currentPatternIndex: PATTERN });
  setGridBaseline(baselineOf(song.patterns));
  useEditorStore.setState({ recordMode: true, editStep: 1 });
  // Whether the cursor waits on the row for the digits is the Edit Behaviour setting, for every code alike (entryAdvanceProfiles.ts).
  // The tests type C40 in one go, so they name the behaviour that waits; the FastTracker 2 one of the default key scheme steps down
  // behind every key and has a test of its own below.
  useKeyboardStore.setState({ editBehaviour: 'devilbox' });
});

describe('C typed in an effect column of an Amiga Hybrid song', () => {
  it('sets the volume with both digits and keeps the knob code of the row', () => {
    const { effTyp, eff, eff2 } = cell(4);
    expect(effTyp, 'every row of the track holds a knob code').toBe(KNOB);
    cursorTo(4);
    type('C');
    expect(cell(4)).toMatchObject({ effTyp, eff, eff2, effTyp3: 0 });
    expect(useCursorStore.getState().cursor).toMatchObject({ rowIndex: 4, columnType: 'effParam', noteColumnIndex: 1, digitIndex: 0 });
    type('2');
    expect(cell(4).volume).toBe(0x10 + 0x20);
    type('5');
    expect(cell(4).volume).toBe(0x10 + 0x25);
    // Behind the last digit this behaviour goes down in the same column, on the first digit (effectParam 'downFirstDigit'), for
    // C as for every code; the next code is typed after a step left.
    const afterC = useCursorStore.getState().cursor;
    expect(afterC).toMatchObject({ rowIndex: 5, columnType: 'effParam', noteColumnIndex: 1, digitIndex: 0 });
    cursorTo(4);
    type('A0F');
    expect(useCursorStore.getState().cursor).toEqual(afterC);
    cursorTo(5);
    type('c40');
    expect(cell(5)).toMatchObject({ volume: 0x50, effTyp: KNOB });
  });

  it('steps down behind every key in the FastTracker 2 behaviour, as every other code does, and takes the digits typed back on the row', () => {
    useKeyboardStore.setState({ editBehaviour: 'fasttracker2' });
    const cursorAfter = (key: string) => { cursorTo(4); type(key); return useCursorStore.getState().cursor; };
    const afterA = cursorAfter('A');
    expect(afterA).toMatchObject({ rowIndex: 5, columnType: 'effTyp', noteColumnIndex: 1 });
    expect(cursorAfter('C')).toEqual(afterA);
    cursorTo(4, 'effParam', 0);
    type('2');
    cursorTo(4, 'effParam', 1);
    type('5');
    expect(cell(4)).toMatchObject({ volume: 0x10 + 0x25, effTyp: KNOB, effTyp3: 0 });
  });

  it('holds the volume to 64, and keeps the one of the row until a digit is typed', () => {
    cursorTo(4);
    type('C7F');
    expect(cell(4).volume).toBe(0x50);
    cursorTo(4);
    type('C');
    expect(cell(4).volume).toBe(0x50);
    type('1');
    expect(cell(4).volume).toBe(0x20);
  });

  it('works in an extra column and leaves the other commands; a digit on a row with no volume and no command says nothing', () => {
    const first = { effTyp: 0x17, eff: 0, eff2: 0x0f };
    expect(hybridTypedColumn({ ...first, effTyp3: 0x10, eff3: 1, eff4: 2 }, 1, 'effTyp', 0, 'C')?.patch).toEqual({ effTyp3: 0, eff3: 0, eff4: 0, volume: 0x10 });
    expect(hybridTypedColumn({ ...first, volume: 0x50 }, 0, 'effParam', 0, '3')?.patch).toEqual({ effTyp: 0x17, eff: 0, eff2: 0x3f });
    expect(hybridTypedColumn({}, 0, 'effParam', 0, '4')).toBeNull();
    expect(hybridTypedColumn({ volume: 0x50 }, 0, 'effParam', 0, 'G')).toBeNull();
  });

  it('is undone key by key, back to the command it replaced', () => {
    const before = { ...cell(4) };
    cursorTo(4);
    type('C40');
    for (let i = 0; i < 3; i++) useTrackerStore.getState().undoEdit();
    expect(cell(4)).toEqual(before);
  });

  it('is in the bytes the player reads, and comes back when the saved file is opened', async () => {
    cursorTo(4);
    type('C25');
    const saved = await exportAmigaHybrid({ ...song, patterns: useTrackerStore.getState().patterns });
    expect(saved.warnings).toEqual([]);
    const data = new Uint8Array(saved.data);
    const at = song.uadePatternLayout!.getCellFileOffset!(PATTERN, 4, TRACK);
    // Volume v is byte v + 1 of the cell; the knob command behind it is as it was.
    expect(data[at + 2]).toBe(0x25 + 1);
    expect([...data].flatMap((b, i) => (b !== file[i] ? [i] : [])), 'only the volume byte changed').toEqual([at + 2]);
    const back = await parseAmigaHybridFile(data.slice().buffer, 'awake.hyb');
    expect(back.patterns[PATTERN].channels[TRACK].rows[4]).toMatchObject({ volume: 0x35, effTyp: KNOB });
  }, 60_000);
});
