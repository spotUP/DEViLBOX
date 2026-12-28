/**
 * Entry in a named effect cell with the keyboard alone: a key opens the list, a search finds the command,
 * the values are typed, Enter writes the cell; Escape leaves it as it was. A cell of another notation opens nothing.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { songBuffer } from '@/engine/__tests__/workletHarness';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { useCursorStore } from '@/stores/useCursorStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { NamedEffectPicker } from '../NamedEffectPicker';
import { closeNamedEffectPicker, openNamedEffectPicker, useNamedEffectPicker } from '../namedEffectPickerStore';

let restoreFetch = (): void => {};
beforeAll(() => { restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
afterAll(() => restoreFetch());
afterEach(() => { closeNamedEffectPicker(); cleanup(); });

const cell = (row: number) => useTrackerStore.getState().patterns[0].channels[0].rows[row];
const cursorAt = (rowIndex: number, columnType: string): void =>
  useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0, rowIndex, columnType, noteColumnIndex: 1, digitIndex: 0 } }) as never); // 0 is the knob column

/** Opens the test song and returns a row of track 1 that holds no command. */
async function open(): Promise<number> {
  const song = await parseAmigaHybridFile(songBuffer('public/data/songs/amiga-hybrid/test-song.hyb'), 'test.hyb');
  useFormatStore.setState({
    amigaHybridFileData: song.amigaHybridFileData as ArrayBuffer, uadeEditableFileData: song.uadeEditableFileData as ArrayBuffer,
    uadeEditableFileName: 'test.hyb', uadePatternLayout: song.uadePatternLayout, songFormat: 'AmigaHybrid',
  } as never);
  useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions, currentPatternIndex: 0 } as never);
  useInstrumentStore.setState({ instruments: song.instruments, currentInstrumentId: 1 } as never);
  return song.patterns[0].channels[0].rows.findIndex((r) => !r.effTyp && !r.eff);
}

describe('NamedEffectPicker', () => {
  it('opens only on a named effect cell', async () => {
    const row = await open();
    cursorAt(row, 'note');
    expect(openNamedEffectPicker('v')).toBe(false);
    cursorAt(row, 'effTyp');
    expect(openNamedEffectPicker('v')).toBe(true);
    expect(useNamedEffectPicker.getState()).toMatchObject({ open: true, typed: 'v', channelIndex: 0, rowIndex: row });
  });

  it('search, pick, type the values, Enter writes the cell', async () => {
    const row = await open();
    cursorAt(row, 'effTyp');
    openNamedEffectPicker('v');
    render(<NamedEffectPicker />);
    const search = screen.getByLabelText('Search commands and knobs') as HTMLInputElement;
    expect(search.value).toBe('v');
    fireEvent.change(search, { target: { value: 'vibrato' } });
    expect(screen.getAllByRole('option')[0].textContent).toBe('Vibrato');
    fireEvent.keyDown(search, { key: 'Enter' });
    const [rate, depth] = screen.getAllByRole('textbox') as HTMLInputElement[];
    fireEvent.change(rate, { target: { value: '7' } });
    fireEvent.keyDown(rate, { key: 'Enter' });
    fireEvent.change(depth, { target: { value: '12' } });
    fireEvent.keyDown(depth, { key: 'ArrowUp' });
    expect(depth.value).toBe('13');
    fireEvent.keyDown(depth, { key: 'Enter' });
    expect(cell(row)).toMatchObject({ effTyp: 0x04, eff: 7, effTyp2: 0, eff2: 13 });
    expect(useNamedEffectPicker.getState().open).toBe(false);
  });

  it('opens on an extra column, writes that command only, and does not offer one the player reads in the first column', async () => {
    const row = await open();
    useTrackerStore.getState().setCell(0, row, { effTyp: 0x17, eff: 0, eff2: 0x0f });
    cursorAt(row, 'effTyp');
    useCursorStore.setState((s) => ({ cursor: { ...s.cursor, noteColumnIndex: 2 } }));
    expect(openNamedEffectPicker('v')).toBe(true);
    render(<NamedEffectPicker />);
    const search = screen.getByLabelText('Search commands and knobs');
    fireEvent.change(search, { target: { value: 'delay' } });
    expect(screen.queryAllByRole('option').map((o) => o.textContent)).not.toContain('Note Delay');
    fireEvent.change(search, { target: { value: 'vibrato' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    const [rate, depth] = screen.getAllByRole('textbox');
    fireEvent.change(rate, { target: { value: '7' } });
    fireEvent.keyDown(rate, { key: 'Enter' });
    fireEvent.change(depth, { target: { value: '12' } });
    fireEvent.keyDown(depth, { key: 'Enter' });
    expect(cell(row)).toMatchObject({ effTyp: 0x17, eff: 0, eff2: 0x0f, effTyp3: 0x04, eff3: 7, eff4: 12 });
  });

  it('offers a first-column command beside a knob code, and keeps the knob code', async () => {
    const row = await open();
    // A Note Delay needs a note: the store refuses one on a row without it.
    useTrackerStore.getState().setCell(0, row, { note: 49, instrument: 1, effTyp: 0x10, eff: 0x0f, eff2: 0x40 });
    cursorAt(row, 'effTyp');
    openNamedEffectPicker('v');
    render(<NamedEffectPicker />);
    const search = screen.getByLabelText('Search commands and knobs');
    fireEvent.change(search, { target: { value: 'note delay' } });
    expect(screen.getAllByRole('option')[0].textContent).toBe('Note Delay');
    fireEvent.keyDown(search, { key: 'Enter' });
    const [ticks] = screen.getAllByRole('textbox');
    fireEvent.change(ticks, { target: { value: '2' } });
    fireEvent.keyDown(ticks, { key: 'Enter' });
    expect(cell(row)).toMatchObject({ effTyp: 0x09, eff: 0, eff2: 2, effTyp3: 0x10, eff3: 0x0f, eff4: 0x40 });
  });

  it('Escape leaves the cell as it was', async () => {
    const row = await open();
    const before = { ...cell(row) };
    cursorAt(row, 'effTyp');
    openNamedEffectPicker();
    render(<NamedEffectPicker />);
    fireEvent.keyDown(screen.getByLabelText('Search commands and knobs'), { key: 'Escape' });
    expect(useNamedEffectPicker.getState().open).toBe(false);
    expect(cell(row)).toEqual(before);
  });
});
