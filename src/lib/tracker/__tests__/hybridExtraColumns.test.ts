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
import { HYBRID_CODE_ROWS, HYBRID_FIRST_COLUMN_ONLY, hybridColumnText, hybridFreeColumn, hybridTypedColumn } from '@/engine/amigahybrid/amigaHybridCommands';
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
  it('one text per column and row, in the codes of the first column', () => {
    expect(namedEffectTexts({ ...NAMED, rows })).toEqual([['A0F', '', ''], ['S0F40', '', ''], ['', 'Z02FE', '']]);
    expect(namedEffectText({ ...NAMED, rows }, 0)).toBe('A0F S0F40');
    expect(hybridColumnText(rows[1], 2)).toBe('Z02FE');
  });
  it('a track without extra commands has one column', () => {
    expect(namedEffectTexts({ channelMeta: { effectNotation: 'named', effectCols: 1 }, rows })).toHaveLength(1);
    expect(namedEffectTexts({ channelMeta: { effectNotation: 'named' }, rows })).toHaveLength(1);
  });
  it('a folded track marks the row whose hidden columns hold a command', () => {
    const texts = namedEffectTexts({ ...NAMED, rows });
    expect([0, 1, 2].map((row) => hasHiddenText(texts, row, 1))).toEqual([true, true, false]);
    expect(hasHiddenText(texts, 0, 2)).toBe(false);
  });
  it('the hover help names the command of the column under the pointer', () => {
    expect(namedEffectDescription({ ...NAMED, rows }, 0, 'effTyp', 1)?.command).toBe('S0F40');
    expect(namedEffectDescription({ ...NAMED, rows }, 0, 'effTyp', 0)?.command).toBe('A0F');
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
      .toEqual(['0effTyp', '0effParam', '0effParam2', '1effTyp', '1effParam', '1effParam2']);
    store.setChannelEffectCols(0, 8);
    expect(pattern().channels[0].channelMeta?.effectCols).toBe(4);
    store.setCell(0, 1, { effTyp5: 0x10, eff5: 1, eff6: 2 });
    store.setChannelEffectCols(0, 1);
    expect(pattern().channels[0].channelMeta?.effectCols).toBe(3);
    store.setCell(0, 1, { effTyp5: 0, eff5: 0, eff6: 0 });
    store.setChannelEffectCols(0, 2);
    useCursorStore.getState().moveCursorToChannelAndColumn(0, 'effParam', 1, 0);
    expect(useCursorStore.getState().cursor).toMatchObject({ columnType: 'effParam', noteColumnIndex: 1 });
    useCursorStore.getState().moveCursorToChannelAndColumn(0, 'effParam', 5, 0);
    expect(useCursorStore.getState().cursor.noteColumnIndex).toBe(1);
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

    // Delete with the cursor in the extra column: that command goes, the first one stays.
    useCursorStore.setState({ cursor: { ...useCursorStore.getState().cursor, channelIndex: 0, rowIndex: 4, columnType: 'effParam2', noteColumnIndex: 1, digitIndex: 0 } });
    const s = useTrackerStore.getState();
    expect(namedClearPatch(s.patterns[s.currentPatternIndex].channels[0], 'effParam2', 1)).toEqual({ effTyp3: 0, eff3: 0, eff4: 0 });
    expect(namedClearPatch(s.patterns[s.currentPatternIndex].channels[0], 'note', 0)).toBeNull();
    clearFieldAtCursor();
    expect(extras(4)).toEqual([0x17, 0, 0x0f, 0, 0, 0]);
    useTrackerStore.getState().undoEdit();
    expect(extras(4)).toEqual([0x17, 0, 0x0f, 0x10, 0x0f, 0x40]);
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
    const typed = typeInto({ ...song.patterns[0].channels[1].rows[2], effTyp: 0x17, eff: 0, eff2: 0x0f } as unknown as Cell, 2, 'S0F40')!;
    Object.assign(song.patterns[0].channels[1].rows[2], typed);
    const saved = await exportAmigaHybrid(song);
    expect(saved.warnings).toEqual([]);
    const back = await load(saved.data);
    expect(back.patterns[0].channels[1].rows[2]).toMatchObject({ effTyp: 0x17, eff2: 0x0f, effTyp3: 0, effTyp5: 0x10, eff5: 0x0f, eff6: 0x40 });
    expect(columns(back).every((tracks) => tracks.every((n, track) => n === (track === 1 ? 3 : 1)))).toBe(true);
    expect(Buffer.from((await exportAmigaHybrid(back)).data).equals(Buffer.from(saved.data))).toBe(true);
  });
});
