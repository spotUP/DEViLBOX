/**
 * Accent and slide marks beside other commands on an Amiga Hybrid row: the marks are one command of the file, a row holds
 * four. What fits is kept, shown and saved; what does not fit is refused with a message, never dropped without a word.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { notify } from '@/stores/useNotificationStore';
import type { TrackerCell } from '@typedefs';

const PLACES = [['effTyp', 'eff', 'eff2'], ['effTyp3', 'eff3', 'eff4'], ['effTyp5', 'eff5', 'eff6'], ['effTyp7', 'eff7', 'eff8']] as const;
const A = [0x17, 0, 0x0f], B = [0x10, 0x0f, 0x40], C = [0x17, 0, 0x02], D = [0x17, 0, 0x03], E = [0x17, 0, 0x04], NONE = [0, 0, 0];
/** The fields of a cell with these commands, in file order; the places behind them are emptied. */
const commands = (...list: number[][]): Partial<TrackerCell> =>
  Object.fromEntries(PLACES.flatMap((fields, place) => fields.map((f, i) => [f, (list[place] ?? NONE)[i]])));
const commandsOf = (cell: TrackerCell): number[][] => PLACES.map((fields) => fields.map((f) => cell[f] ?? 0));

const tracker = (): ReturnType<typeof useTrackerStore.getState> => useTrackerStore.getState();
const pattern = (): ReturnType<typeof tracker>['patterns'][number] => tracker().patterns[tracker().currentPatternIndex];
const cell = (row: number): TrackerCell => pattern().channels[0].rows[row];
const marks = (row: number): number[] => [cell(row).flag1 ?? 0, cell(row).flag2 ?? 0];
const cursorTo = (rowIndex: number, columnType = 'note', noteColumnIndex = 0): void =>
  useCursorStore.setState((s) => ({ selection: null, cursor: { ...s.cursor, channelIndex: 0, rowIndex, columnType, noteColumnIndex, digitIndex: 0 } }) as never);
const copyRow = (row: number, columnTypes: string[] = [], effects: object = {}): void => {
  useCursorStore.setState({ selection: { startChannel: 0, endChannel: 0, startRow: row, endRow: row, startColumn: 'note', endColumn: 'probability', columnTypes, ...effects } } as never);
  tracker().copySelection();
};
const warning = vi.spyOn(notify, 'warning');
const warned = (text: RegExp): void => {
  expect(warning.mock.calls.map(([message]) => message)).toEqual([expect.stringMatching(text)]);
};

beforeEach(() => {
  tracker().setChannelMeta(0, { effectNotation: 'named', effectCols: 1 });
  tracker().clearPattern();
  tracker().setChannelMeta(0, { effectCols: 1 });
  warning.mockClear();
});

describe('an edit of a full row', () => {
  it('a mark on a row of four commands is refused with a message', () => {
    tracker().setCell(0, 4, commands(A, B, C, D));
    tracker().setCell(0, 4, { flag1: 1 });
    expect(marks(4)).toEqual([0, 0]);
    warned(/four commands/);
  });
  it('a fourth command on a row with a mark is refused with a message, and the mark stays', () => {
    tracker().setCell(0, 4, { ...commands(A, B, C), flag2: 2 });
    tracker().setCell(0, 4, { effTyp7: 0x17, eff7: 0, eff8: 1 });
    expect(commandsOf(cell(4))).toEqual([A, B, C, NONE]);
    expect(marks(4)).toEqual([0, 2]);
    warned(/four commands/);
  });
  it('a mark the player does not have is refused with a message', () => {
    tracker().setCell(0, 4, { flag1: 3 });
    expect(marks(4)).toEqual([0, 0]);
    warned(/accent and slide/);
  });
  it('both marks beside three commands are taken without a message', () => {
    tracker().setCell(0, 4, { ...commands(A, B, C), flag1: 1, flag2: 2 });
    expect(marks(4)).toEqual([1, 2]);
    expect(warning).not.toHaveBeenCalled();
  });
  it('a track of another format takes a mark beside anything', () => {
    tracker().setChannelMeta(0, { effectNotation: undefined });
    tracker().setCell(0, 4, { ...commands(A, B, C, D), flag1: 3 });
    expect(marks(4)).toEqual([3, 0]);
    expect(warning).not.toHaveBeenCalled();
  });
});

describe('paste', () => {
  it('marks pasted on a full row are refused with a message', () => {
    tracker().setCell(0, 4, { flag1: 1 });
    tracker().setCell(0, 8, commands(A, B, C, D));
    copyRow(4, ['flag1']);
    cursorTo(8, 'flag1');
    tracker().paste();
    expect(commandsOf(cell(8))).toEqual([A, B, C, D]);
    expect(marks(8)).toEqual([0, 0]);
    warned(/four commands/);
  });
  it('Paste Mix, Paste Flood and the track paste carry the marks', () => {
    tracker().setCell(0, 4, { ...commands(A), note: 40, instrument: 1, flag1: 1, flag2: 2 });
    copyRow(4);
    cursorTo(8);
    tracker().pasteMix();
    expect(marks(8)).toEqual([1, 2]);
    cursorTo(12);
    tracker().pasteFlood();
    expect([marks(12), marks(13)]).toEqual([[1, 2], [1, 2]]);
    tracker().copyTrack(0);
    tracker().setCell(0, 4, { flag1: 0, flag2: 0 });
    tracker().pasteTrack(0);
    expect(marks(4)).toEqual([1, 2]);
  });
  it('a command for a column behind the last one takes a free place, and the row that has none is named', () => {
    tracker().setCell(0, 4, commands(A, C));
    copyRow(4, ['effTyp', 'effParam', 'effParam2'], { startEffectColumn: 1, endEffectColumn: 2 });
    tracker().setCell(0, 8, commands(D));
    cursorTo(8, 'effTyp', 4);
    tracker().paste();
    expect(commandsOf(cell(8))).toEqual([D, C, NONE, A]);
    expect(warning).not.toHaveBeenCalled();
    tracker().setCell(0, 8, { ...commands(D, E, B), flag1: 1 });
    tracker().paste();
    expect(commandsOf(cell(8))).toEqual([D, E, B, NONE]);
    expect(marks(8)).toEqual([1, 0]);
    warned(/2 commands were not pasted/);
  });
  it('a command of the first place goes there when that is empty, else the paste names it', () => {
    tracker().setCell(0, 4, commands([0x09, 0, 2]));
    copyRow(4, ['effTyp', 'effParam', 'effParam2'], { startEffectColumn: 1, endEffectColumn: 1 });
    cursorTo(8, 'effTyp', 2);
    tracker().paste();
    expect(commandsOf(cell(8))[0]).toEqual([0x09, 0, 2]);
    expect(warning).not.toHaveBeenCalled();
    tracker().setCell(0, 9, commands(A));
    cursorTo(9, 'effTyp', 2);
    tracker().paste();
    expect(commandsOf(cell(9))).toEqual([A, NONE, NONE, NONE]);
    warned(/1 command was not pasted/);
  });
  it('a pasted or written command is shown: the track gets the column', () => {
    tracker().setCell(0, 4, commands(A, C));
    expect(pattern().channels[0].channelMeta?.effectCols).toBe(2);
    copyRow(4);
    tracker().setCell(0, 4, commands());
    tracker().setChannelEffectCols(0, 1);
    cursorTo(8);
    tracker().paste();
    expect(pattern().channels[0].channelMeta?.effectCols).toBe(2);
  });
});

describe('save and load', { timeout: 60_000 }, () => {
  let restoreFetch = (): void => {};
  beforeAll(() => { restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
  afterAll(() => restoreFetch());
  const load = async (bytes: Uint8Array): ReturnType<typeof parseAmigaHybridFile> => {
    const song = await parseAmigaHybridFile(bytes.slice().buffer, 'song.hyb');
    setGridBaseline(baselineOf(song.patterns));
    return song;
  };
  const template = (): Promise<Awaited<ReturnType<typeof parseAmigaHybridFile>>> => load(new Uint8Array(readFileSync(resolve(process.cwd(), 'public/templates/amigaHybrid.hyb'))));

  it('marks beside one, two and three commands come back with every command', async () => {
    const song = await template();
    const rows = song.patterns[0].channels[1].rows;
    Object.assign(rows[1], commands(A), { flag1: 1 });
    Object.assign(rows[2], commands(A, B), { flag2: 2 });
    Object.assign(rows[3], commands(A, B, C), { flag1: 1, flag2: 2 });
    const saved = await exportAmigaHybrid(song);
    expect(saved.warnings).toEqual([]);
    const back = await load(saved.data);
    const got = back.patterns[0].channels[1].rows;
    expect([1, 2, 3].map((r) => commandsOf(got[r]))).toEqual([[A, NONE, NONE, NONE], [A, B, NONE, NONE], [A, B, C, NONE]]);
    expect([1, 2, 3].map((r) => [got[r].flag1 ?? 0, got[r].flag2 ?? 0])).toEqual([[1, 0], [0, 2], [1, 2]]);
    expect(Buffer.from((await exportAmigaHybrid(back)).data).equals(Buffer.from(saved.data))).toBe(true);
  });
  it('a row with more than fits loses only that part, and the save says so', async () => {
    const song = await template();
    const rows = song.patterns[0].channels[1].rows;
    Object.assign(rows[1], commands(A, B, C, D), { flag1: 1 });
    Object.assign(rows[2], commands([0x0b, 0, 0xff], A, B), { flag1: 1 }); // a jump behind the last order
    const saved = await exportAmigaHybrid(song);
    expect(saved.warnings).toEqual([expect.stringMatching(/^2 cell/)]);
    const got = (await load(saved.data)).patterns[0].channels[1].rows;
    expect(commandsOf(got[1])).toEqual([A, B, C, D]);
    expect(commandsOf(got[2])).toEqual([NONE, A, B, NONE]);
    expect(got[2].flag1).toBe(1);
  });
});
