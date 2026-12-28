/**
 * The extra effect columns of an Amiga Hybrid track (up to three more commands per cell: effTyp3/eff3/eff4, effTyp5/eff5/eff6,
 * effTyp7/eff7/eff8): shown with the codes of the first column, typed, deleted, copied, pasted and undone like it, saved and
 * loaded, and absent in a song that has no extra command.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => { throw new Error('no audio'); },
  peekTrackerReplayer: () => null,
}));

import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { exportAmigaHybrid } from '@/lib/export/AmigaHybridExporter';
import { HYBRID_CODE_ROWS, HYBRID_FIRST_COLUMN_ONLY, hybridColumnText, hybridFreeColumn, hybridGridSlot, hybridTypedColumn, hybridTypedGrid } from '@/engine/amigahybrid/amigaHybridCommands';
import { namedClearPatch, namedEffectDescription, namedEffectText, namedEffectTexts } from '@/lib/tracker/namedEffectColumn';
import { hasHiddenText } from '@/lib/tracker/shownEffectColumns';
import { resolveCellColumn } from '@/lib/tracker/cellHitTest';
import { computeCaretRect } from '@/lib/tracker/caretGeometry';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { channelColumns, useCursorStore } from '@/stores/useCursorStore';
import { clearFieldAtCursor } from '@/engine/keyboard/commands/edit';

type Cell = Record<string, number>;
const NAMED = { channelMeta: { effectNotation: 'named', effectCols: 3 } };

/** Types `text` into effect column `column` of `cell` the way a person does: the code, then each digit where the grid shows it. */
function typeInto(cell: Cell, column: number, text: string): Cell | null {
  let now: Cell | null = cell;
  [...text].forEach((key, i) => {
    const typed = now && hybridTypedColumn(now, column, i === 0 ? 'effTyp' : i < 3 ? 'effParam' : 'effParam2', i === 0 ? 0 : (i - 1) % 2, key);
    now = now && typed ? { ...now, ...typed.patch } as Cell : null;
  });
  return now;
}

describe('typing in an extra column', () => {
  it('writes the three fields of that column and leaves the others', () => {
    const first = { effTyp: 0x17, eff: 0, eff2: 0x0f };
    expect(typeInto(first, 1, 'S0F40')).toEqual({ ...first, effTyp3: 0x10, eff3: 0x0f, eff4: 0x40 });
    expect(typeInto(first, 2, 'S0F40')).toEqual({ ...first, effTyp5: 0x10, eff5: 0x0f, eff6: 0x40 });
    expect(typeInto(first, 3, 'A0F')).toEqual({ ...first, effTyp7: 0x17, eff7: 0, eff8: 0x0f });
    expect(hybridTypedColumn(first, 4, 'effTyp', 0, 'A')).toBeNull();
  });
  it('takes Slide to the Note, Note Delay and commands 15 and 18 in the first column only', () => {
    const codes = HYBRID_CODE_ROWS.filter((r) => HYBRID_FIRST_COLUMN_ONLY.has(r.command));
    expect(codes.map((r) => r.command).sort((a, b) => a - b)).toEqual([0x03, 0x09, 0x15, 0x18]);
    for (const { code } of codes) {
      expect(hybridTypedColumn({}, 0, 'effTyp', 0, code)).not.toBeNull();
      for (const column of [1, 2, 3]) expect(hybridTypedColumn({}, column, 'effTyp', 0, code)).toBeNull();
    }
  });
  it('a digit needs a command in its own column', () => {
    expect(hybridTypedColumn({ effTyp: 0x17, eff2: 0x0f }, 1, 'effParam', 0, '4')).toBeNull();
  });
});

describe('the cells the grid draws', () => {
  const rows = [{ effTyp: 0x17, eff2: 0x0f, effTyp3: 0x10, eff3: 0x0f, eff4: 0x40 }, { effTyp5: 0x11, eff5: 2, eff6: 0xfe }, {}];
  it('one text per column and row, the knob column first, in the codes of the first column', () => {
    expect(namedEffectTexts({ ...NAMED, rows })).toEqual([['S0F40', 'Z02FE', ''], ['A0F', '', ''], ['', '', ''], ['', '', '']]);
    expect(namedEffectText({ ...NAMED, rows }, 0)).toBe('A0F S0F40');
    expect(hybridColumnText(rows[1], 2)).toBe('Z02FE');
  });
  it('a track without extra commands has the knob column and one effect column', () => {
    expect(namedEffectTexts({ channelMeta: { effectNotation: 'named', effectCols: 1 }, rows })).toHaveLength(2);
    expect(namedEffectTexts({ channelMeta: { effectNotation: 'named' }, rows })).toHaveLength(2);
  });
  it('a folded track marks the row whose hidden columns hold a command', () => {
    const texts = namedEffectTexts({ ...NAMED, rows });
    expect([0, 1, 2].map((row) => hasHiddenText(texts, row, 1))).toEqual([true, false, false]);
    expect(hasHiddenText(texts, 0, 2)).toBe(false);
  });
  it('the hover help names the command of the column under the pointer', () => {
    expect(namedEffectDescription({ ...NAMED, rows }, 0, 'effTyp', 0)?.command).toBe('S0F40');
    expect(namedEffectDescription({ ...NAMED, rows }, 0, 'effTyp', 1)?.command).toBe('A0F');
    expect(namedEffectDescription({ ...NAMED, rows }, 2, 'effTyp', 1)).toBeNull();
  });
});

describe('the cursor and the pointer on the extra columns', () => {
  const at = { charWidth: 10, totalNoteCols: 1, effectCols: 3, effectNotation: 'named' as const, hasAcid: true, hasProb: false, hasOrn: false };
  const effects = 10 * 3 + 4 + 4 + 10 * 2 + 4 + 10 * 2 + 4; // note, instrument, volume
  const cellWidth = 54;
  it('each column is the code, the first two digits and the last two; the marks stand behind the last', () => {
    const hit = (x: number): string => { const h = resolveCellColumn({ ...at, localX: effects + x } as never); return `${h.noteColumnIndex}${h.columnType}${h.digitIndex}`; };
    expect([5, 15, 45].map((x) => hit(cellWidth + x))).toEqual(['1effTyp0', '1effParam0', '1effParam21']);
    expect([5, 25, 35].map((x) => hit(2 * cellWidth + x))).toEqual(['2effTyp0', '2effParam1', '2effParam20']);
    expect(hit(3 * cellWidth + 2)).toBe('0flag10');
  });
  it('the caret stands on the digit the pointer finds', () => {
    const caret = (noteColumnIndex: number, columnType: string, digitIndex: number): number =>
      computeCaretRect({ ...at, noteCols: 1, noteColumnIndex, columnType, digitIndex } as never).offX - effects;
    expect([caret(1, 'effTyp', 0), caret(1, 'effParam', 1), caret(2, 'effParam2', 0), caret(2, 'effParam2', 1)])
      .toEqual([cellWidth, cellWidth + 20, 2 * cellWidth + 30, 2 * cellWidth + 40]);
  });
});

describe('in the pattern editor', () => {
  const cell = (row: number): Cell => { const s = useTrackerStore.getState(); return s.patterns[s.currentPatternIndex].channels[0].rows[row] as unknown as Cell; };
  const extras = (row: number): number[] => ['effTyp', 'eff', 'eff2', 'effTyp3', 'eff3', 'eff4'].map((f) => cell(row)[f] ?? 0);

  it('the cursor walks every column of the track, and the count stops at four and above the ones in use', () => {
    const store = useTrackerStore.getState();
    store.setChannelMeta(0, { effectNotation: 'named', effectCols: 1 });
    store.setChannelEffectCols(0, 2);
    const pattern = (): ReturnType<typeof useTrackerStore.getState>['patterns'][number] => { const s = useTrackerStore.getState(); return s.patterns[s.currentPatternIndex]; };
    expect(channelColumns(pattern(), 0).filter((c) => c.type.startsWith('eff')).map((c) => `${c.nci}${c.type}`))
      .toEqual(['0effTyp', '0effParam', '0effParam2', '1effTyp', '1effParam', '1effParam2', '2effTyp', '2effParam', '2effParam2']);
    store.setChannelEffectCols(0, 8);
    expect(pattern().channels[0].channelMeta?.effectCols).toBe(4);
    store.setCell(0, 1, { effTyp5: 0x17, eff5: 0, eff6: 2 }); // a knob code there would need no effect column: it has the knob column
    store.setChannelEffectCols(0, 1);
    expect(pattern().channels[0].channelMeta?.effectCols).toBe(3);
    store.setCell(0, 1, { effTyp5: 0, eff5: 0, eff6: 0 });
    store.setChannelEffectCols(0, 2);
    useCursorStore.getState().moveCursorToChannelAndColumn(0, 'effParam', 1, 0);
    expect(useCursorStore.getState().cursor).toMatchObject({ columnType: 'effParam', noteColumnIndex: 1 });
    useCursorStore.getState().moveCursorToChannelAndColumn(0, 'effParam', 5, 0);
    expect(useCursorStore.getState().cursor.noteColumnIndex).toBe(2);
  });

  it('a typed command is undone, deleted, copied and pasted with its column', () => {
    const store = useTrackerStore.getState();
    store.setCell(0, 4, { effTyp: 0x17, eff: 0, eff2: 0x0f });
    store.setCell(0, 4, typeInto(cell(4), 1, 'S0F40')!);
    expect(extras(4)).toEqual([0x17, 0, 0x0f, 0x10, 0x0f, 0x40]);
    useTrackerStore.getState().undoEdit();
    expect(extras(4)).toEqual([0x17, 0, 0x0f, 0, 0, 0]);
    store.setCell(0, 4, typeInto(cell(4), 1, 'S0F40')!);

    // Copy the effect columns of row 4, paste them on row 8, undo the paste.
    useCursorStore.setState({ selection: { startChannel: 0, endChannel: 0, startRow: 4, endRow: 4, startColumn: 'effTyp', endColumn: 'effParam2', columnTypes: ['effTyp', 'effParam', 'effParam2'] } });
    useTrackerStore.getState().copySelection();
    useCursorStore.setState({ selection: null, cursor: { ...useCursorStore.getState().cursor, channelIndex: 0, rowIndex: 8, columnType: 'effTyp', noteColumnIndex: 0, digitIndex: 0 } });
    store.setCell(0, 8, { note: 40, effTyp3: 0x11, eff3: 9, eff4: 9 });
    useTrackerStore.getState().paste();
    expect(extras(8)).toEqual([0x17, 0, 0x0f, 0x10, 0x0f, 0x40]);
    expect(cell(8).note).toBe(40);
    useTrackerStore.getState().undoEdit();
    expect(extras(8)).toEqual([0, 0, 0, 0x11, 9, 9]);

    // Delete with the cursor in the knob column: the knob command goes, the first one stays.
    useCursorStore.setState({ cursor: { ...useCursorStore.getState().cursor, channelIndex: 0, rowIndex: 4, columnType: 'effParam2', noteColumnIndex: 0, digitIndex: 0 } });
    const s = useTrackerStore.getState();
    expect(namedClearPatch(s.patterns[s.currentPatternIndex].channels[0], 'effParam2', 0, 4)).toEqual({ effTyp3: 0, eff3: 0, eff4: 0 });
    expect(namedClearPatch(s.patterns[s.currentPatternIndex].channels[0], 'note', 0, 4)).toBeNull();
    clearFieldAtCursor();
    expect(extras(4)).toEqual([0x17, 0, 0x0f, 0, 0, 0]);
    useTrackerStore.getState().undoEdit();
    expect(extras(4)).toEqual([0x17, 0, 0x0f, 0x10, 0x0f, 0x40]);
  });
});

describe('copy, cut and paste of whole commands', () => {
  const FIELDS = ['effTyp', 'eff', 'eff2', 'effTyp3', 'eff3', 'eff4', 'effTyp5', 'eff5', 'eff6'];
  const A = [0x17, 0, 0x0f], B = [0x10, 0x0f, 0x40], C = [0x11, 2, 0xfe], NONE = [0, 0, 0];
  const tracker = (): ReturnType<typeof useTrackerStore.getState> => useTrackerStore.getState();
  const row = (at: number, channel = 0): number[] => {
    const cell = tracker().patterns[tracker().currentPatternIndex].channels[channel].rows[at] as unknown as Cell;
    return FIELDS.map((f) => cell[f] ?? 0);
  };
  const put = (at: number, commands: number[], channel = 0): void =>
    tracker().setCell(channel, at, { note: 0, instrument: 0, volume: 0, effTyp2: 0, ...Object.fromEntries(FIELDS.map((f, i) => [f, commands[i]])) });
  const cursorTo = (rowIndex: number, columnType = 'effTyp', noteColumnIndex = 0): void =>
    useCursorStore.setState((s) => ({ selection: null, cursor: { ...s.cursor, channelIndex: 0, rowIndex, columnType, noteColumnIndex, digitIndex: 0 } }) as never);
  /** Selects row 4 from one command column to another as the keyboard and the mouse do, and copies it. */
  const copyColumns = (from: number, to = from, cut = false): void => {
    cursorTo(4, 'effTyp', from);
    useCursorStore.getState().startSelection();
    useCursorStore.getState().updateSelection(0, 4, 'effParam', to);
    if (cut) tracker().cutSelection(); else tracker().copySelection();
  };
  const copyCell = (): void => {
    useCursorStore.setState({ selection: { startChannel: 0, endChannel: 0, startRow: 4, endRow: 4, startColumn: 'note', endColumn: 'probability', columnTypes: [] } });
    tracker().copySelection();
  };
  const start = (named = true): void => {
    tracker().setChannelMeta(0, { effectNotation: named ? 'named' : undefined, effectCols: 3 });
    for (let at = 0; at < tracker().patterns[tracker().currentPatternIndex].length; at++) put(at, [...NONE, ...NONE, ...NONE]);
    put(4, [...A, ...B, ...NONE]);
  };

  it('Paste Mix fills only empty command columns, and never mixes the bytes of two commands', () => {
    start();
    copyCell();
    put(8, [...C, ...NONE, ...NONE]);
    put(9, [0x04, 0, 0, ...C, ...NONE]);
    cursorTo(8);
    tracker().pasteMix();
    expect(row(8)).toEqual([...C, ...B, ...NONE]);
    cursorTo(9);
    tracker().pasteMix();
    expect(row(9)).toEqual([0x04, 0, 0, ...C, ...NONE]);
  });

  it('Paste Flood and the track paste carry whole commands, empty ones too', () => {
    start();
    copyCell();
    put(9, [...C, ...C, ...C]);
    cursorTo(8);
    tracker().pasteFlood();
    expect([row(8), row(9), row(10)]).toEqual(Array(3).fill([...A, ...B, ...NONE]));
    start();
    tracker().copyTrack(0);
    put(4, [...C, ...NONE, ...C]);
    tracker().pasteTrack(0);
    expect(row(4)).toEqual([...A, ...B, ...NONE]);
  });

  it('the commands-only buffer holds the extra commands', () => {
    start();
    tracker().cutCommands(0);
    expect(row(4)).toEqual([...NONE, ...NONE, ...NONE]);
    tracker().pasteCommands(0);
    expect(row(4)).toEqual([...A, ...B, ...NONE]);
  });

  // Row 4 holds A in the first command place and the knob code S in the second: the grid shows S in the knob column (0), A in effect column 1.
  it('a block of the knob column, or of one effect column, is copied, cut and pasted alone', () => {
    const V = [0x06, 1, 2];
    start();
    put(8, [...V, ...C, ...NONE]);
    copyColumns(0);
    cursorTo(8, 'effTyp', 0); // over the knob code of the row, wherever the file holds it
    tracker().paste();
    expect(row(8)).toEqual([...V, ...B, ...NONE]);
    put(8, [...V, ...NONE, ...NONE]);
    tracker().paste(); // no knob code yet: the first free command place
    expect(row(8)).toEqual([...V, ...B, ...NONE]);
    copyColumns(1);
    put(8, [...C, ...NONE, ...NONE]);
    cursorTo(8, 'effTyp', 1);
    tracker().paste();
    expect(row(8)).toEqual([...C, ...A, ...NONE]);
    put(8, [...C, ...NONE, ...NONE]);
    cursorTo(8, 'note'); // no command column under the cursor: back to its own
    tracker().paste();
    expect(row(8)).toEqual([...C, ...A, ...NONE]);
    copyColumns(0, 0, true);
    expect(row(4)).toEqual([...A, ...NONE, ...NONE]);
  });

  it('a command for a column the row does not have takes the first free place, and a first-column command stays out of the others', () => {
    start();
    put(4, [0x09, 0, 2, ...B, ...NONE]);
    copyColumns(1, 0);
    cursorTo(8, 'effTyp', 1);
    tracker().paste();
    expect(row(8)).toEqual([...B, ...NONE, ...NONE]);
    cursorTo(8, 'effTyp', 4);
    tracker().paste();
    expect(row(8)).toEqual([...B, ...B, ...NONE]);
  });

  it('a first-column command pasted beside a knob code takes the first place, and the knob code stays', () => {
    start();
    put(4, [0x09, 0, 2, ...NONE, ...NONE]);
    copyColumns(1);
    for (const paste of ['paste', 'pasteMix'] as const) {
      put(8, [...B, ...NONE, ...NONE]);
      cursorTo(8, 'effTyp', 1);
      tracker()[paste]();
      expect(row(8)).toEqual([0x09, 0, 2, ...B, ...NONE]);
    }
  });

  it('a channel of another notation keeps its pairs of effect and value', () => {
    start(false);
    copyCell();
    put(8, [...C, 0, 0, 0, ...NONE]);
    cursorTo(8);
    tracker().pasteMix();
    expect(row(8)).toEqual([...C, 0x10, 0x0f, 0x40, ...NONE]);
    useCursorStore.getState().startSelection();
    expect(useCursorStore.getState().selection?.startEffectColumn).toBeUndefined();
    start();
  });
});

describe('the knob column', () => {
  const knob = { effTyp: 0x10, eff: 0x2b, eff2: 0x5c };
  const patch = (typed: ReturnType<typeof hybridTypedGrid>): object | null => (typed && typeof typed === 'object' ? typed.patch : null);
  it('holds the knob code of a row wherever the file has it; the effect columns hold the other commands in file order', () => {
    expect([0, 1, 2, 3, 4].map((column) => hybridGridSlot(knob, column))).toEqual([0, 1, 2, 3, -1]);
    expect([0, 1, 2, 3, 4].map((column) => hybridGridSlot({ effTyp: 0x17, eff2: 1, effTyp5: 0x11, eff5: 2 }, column))).toEqual([2, 0, 1, 3, -1]);
    expect([0, 1].map((column) => hybridGridSlot({ effTyp: 0x17, eff2: 1 }, column))).toEqual([1, 0]);
  });
  it('a code typed in the effect column of a row with a knob code keeps the knob code and takes the next free place', () => {
    expect(patch(hybridTypedGrid(knob, 1, 'effTyp', 0, 'A'))).toEqual({ effTyp3: 0x17, eff3: 0, eff4: 0 });
    expect(patch(hybridTypedGrid({}, 0, 'effTyp', 0, 'S'))).toMatchObject({ effTyp: 0x10 });
    expect(patch(hybridTypedGrid({ effTyp: 0x17, eff2: 1 }, 0, 'effTyp', 0, 'Z'))).toMatchObject({ effTyp3: 0x11 });
  });
  it('says why a key is refused, and never drops a command', () => {
    const full = { ...knob, effTyp3: 0x17, eff4: 1, effTyp5: 0x17, eff6: 1, effTyp7: 0x17, eff8: 1 };
    expect(hybridTypedGrid(full, 4, 'effTyp', 0, 'A')).toMatch(/no free command place/);
    expect(hybridTypedGrid({}, 0, 'effTyp', 0, 'A')).toMatch(/knob column takes S/);
    expect(hybridTypedGrid({}, 1, 'effTyp', 0, 'S')).toMatch(/type them in the knob column/);
    expect(hybridTypedGrid({ effTyp: 0x17, eff2: 1 }, 2, 'effTyp', 0, '3')).toMatch(/first command place/);
    expect(hybridTypedGrid({ ...knob, effTyp3: 0x17, eff4: 1 }, 2, 'effTyp', 0, '3')).toMatch(/first command place/);
  });
  it('a command of the first place goes there beside a knob code, which moves to the next place and stays in its column', () => {
    for (const { command, code } of HYBRID_CODE_ROWS.filter((r) => HYBRID_FIRST_COLUMN_ONLY.has(r.command))) {
      let cell: Cell = { ...knob, effTyp5: 0x17, eff6: 1 };
      for (const [column, digit, key] of [['effTyp', 0, code], ['effParam', 0, '0'], ['effParam', 1, '4']] as const) {
        cell = { ...cell, ...patch(hybridTypedGrid(cell, 1, column, digit, key)) };
      }
      expect(cell).toMatchObject({ effTyp: command, effTyp3: 0x10, eff3: 0x2b, eff4: 0x5c, effTyp5: 0x17, eff6: 1 });
      expect([0, 1, 2].map((column) => hybridGridSlot(cell, column))).toEqual([1, 0, 2]);
    }
    // Typed over the effect that stood beside the knob code: that effect is replaced, the knob code is not.
    expect(patch(hybridTypedGrid({ ...knob, effTyp3: 0x17, eff4: 9 }, 1, 'effTyp', 0, '3'))).toEqual({ effTyp: 0x15, eff: 0, eff2: 9, effTyp3: 0x10, eff3: 0x2b, eff4: 0x5c });
  });
});

describe('room for one more command', () => {
  it('is the first empty column, while accent and slide keep one', () => {
    expect(hybridFreeColumn({})).toBe(0);
    expect(hybridFreeColumn({ effTyp: 0x17, eff2: 1 })).toBe(1);
    expect(hybridFreeColumn({ effTyp: 0x17, eff2: 1, effTyp3: 0x17, eff4: 1, effTyp5: 0x17, eff6: 1 })).toBe(3);
    expect(hybridFreeColumn({ effTyp: 0x17, eff2: 1, effTyp3: 0x17, eff4: 1, effTyp5: 0x17, eff6: 1, flag1: 1 })).toBe(-1);
    expect(hybridFreeColumn({ effTyp: 0x17, eff2: 1, effTyp3: 0x17, eff4: 1, effTyp5: 0x17, eff6: 1, effTyp7: 0x17, eff8: 1 })).toBe(-1);
    expect(hybridFreeColumn({ flag1: 1 })).toBe(0);
  });
});

describe('save and load', { timeout: 60_000 }, () => {
  let restoreFetch = (): void => {};
  beforeAll(() => { restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
  afterAll(() => restoreFetch());
  const template = (): Uint8Array => new Uint8Array(readFileSync(resolve(process.cwd(), 'public/templates/amigaHybrid.hyb')));
  const load = async (bytes: Uint8Array): ReturnType<typeof parseAmigaHybridFile> => {
    const song = await parseAmigaHybridFile(bytes.slice().buffer, 'song.hyb');
    setGridBaseline(baselineOf(song.patterns)); // as applySong does: the exporter writes the cells that differ from it
    return song;
  };
  const columns = (song: Awaited<ReturnType<typeof parseAmigaHybridFile>>): number[][] => song.patterns.map((p) => p.channels.map((c) => c.channelMeta?.effectCols ?? 0));

  it('a song without extra commands has one column per track and is saved as the same file', async () => {
    const song = await load(template());
    expect(new Set(columns(song).flat())).toEqual(new Set([1]));
    expect(Buffer.from((await exportAmigaHybrid(song)).data).equals(Buffer.from(template()))).toBe(true);
  });
  it('a command typed into an extra column comes back in that column, and only that track is wider', async () => {
    const song = await load(template());
    const typed = typeInto({ ...song.patterns[0].channels[1].rows[2], effTyp: 0x17, eff: 0, eff2: 0x0f } as unknown as Cell, 2, 'K05')!;
    Object.assign(song.patterns[0].channels[1].rows[2], typed);
    const saved = await exportAmigaHybrid(song);
    expect(saved.warnings).toEqual([]);
    const back = await load(saved.data);
    expect(back.patterns[0].channels[1].rows[2]).toMatchObject({ effTyp: 0x17, eff2: 0x0f, effTyp3: 0, effTyp5: 0x08, eff5: 0, eff6: 0x05 });
    expect(columns(back).every((tracks) => tracks.every((n, track) => n === (track === 1 ? 3 : 1)))).toBe(true);
    expect(Buffer.from((await exportAmigaHybrid(back)).data).equals(Buffer.from(saved.data))).toBe(true);
  });
  it('a ProTracker slide to the note typed beside a knob code is saved and loaded with the knob code', async () => {
    const song = await load(template());
    const cell = song.patterns[0].channels[1].rows[2];
    Object.assign(cell, { effTyp: 0x10, eff: 0x0f, eff2: 0x40 });
    const typed = hybridTypedGrid(cell as unknown as Cell, 1, 'effTyp', 0, '3');
    expect(typed).toBeTypeOf('object');
    Object.assign(cell, (typed as { patch: object }).patch, { eff2: 0x08 });
    const saved = await exportAmigaHybrid(song);
    expect(saved.warnings).toEqual([]);
    expect((await load(saved.data)).patterns[0].channels[1].rows[2]).toMatchObject({ effTyp: 0x15, eff: 0, eff2: 8, effTyp3: 0x10, eff3: 0x0f, eff4: 0x40 });
  });
});
