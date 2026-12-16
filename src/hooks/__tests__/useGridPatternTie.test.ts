import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTrackerStore } from '@stores/useTrackerStore';
import type { TrackerCell } from '@typedefs/tracker';
import { trackerCellsToGrid, gridToTrackerCells, useGridPattern } from '../useGridPattern';
import { stringNoteToXM } from '@/lib/xmConversions';
import { td3StepFlags, TD3_FLAG_TIE } from '@engine/td3Step';

const cell = (note: number, ...flags: number[]): TrackerCell => ({
  note, instrument: note && note !== 97 ? 1 : 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
  flag1: flags[0], flag2: flags[1], flag3: flags[2], flag4: flags[3],
});
const decode = (c: TrackerCell) => ({ note: c.note, ...td3StepFlags(c.flag1, c.flag2, c.flag3, c.flag4) });

describe('useGridPattern TD-3 tie (command 5)', () => {
  // C-3 accent held for three rows (5 on the head and first sustained row, nothing on the last),
  // then D-3 with slide and a tie in flag4, then its one sustained row.
  const C3 = stringNoteToXM('C-3'), D3 = stringNoteToXM('D-3');
  const rows = [cell(C3, 1, 0, TD3_FLAG_TIE), cell(0, 0, 0, 0, TD3_FLAG_TIE), cell(0), cell(D3, 0, 2, 0, TD3_FLAG_TIE), cell(0)];

  it('reads the tie from command 5 on the previous row, not from repeated pitch', () => {
    const steps = trackerCellsToGrid(rows, 3, rows.length).steps;
    expect(steps.map((s) => s.tie)).toEqual([false, true, true, false, true]);
    // Same pitch twice without 5 is two notes, not a tie.
    expect(trackerCellsToGrid([cell(C3), cell(C3)], 3, 2).steps[1].tie).toBe(false);
  });

  it('round-trips rows with 5 through grid read and write', () => {
    const out = gridToTrackerCells(trackerCellsToGrid(rows, 3, rows.length));
    expect(out.map(decode)).toEqual(rows.map(decode));
  });

  it('writes a grid tie by the convention: 5 on the head and every sustained row but the last', () => {
    const { steps, ...rest } = trackerCellsToGrid([cell(C3), cell(0), cell(0), cell(0)], 3, 4);
    steps[1].tie = true; steps[2].tie = true;
    const out = gridToTrackerCells({ ...rest, steps });
    expect(out.map((c) => [decode(c).note, td3StepFlags(c.flag1, c.flag2, c.flag3, c.flag4).tie])).toEqual([
      [C3, true], [0, true], [0, false], [97, false],
    ]);
  });
});

describe('useGridPattern pitch', () => {
  it('keeps exact pitch through grid read and write, below, at and above the base octave', () => {
    const notes = ['B-2', 'C-3', 'F#3', 'B-3', 'C-4', 'A#4'].map(stringNoteToXM);
    const grid = trackerCellsToGrid(notes.map((n) => cell(n)), 3, notes.length);
    expect(grid.steps.map((s) => [s.noteIndex, s.octaveShift])).toEqual([[11, -1], [0, 0], [6, 0], [11, 0], [0, 1], [10, 1]]);
    expect(gridToTrackerCells(grid).map((c) => c.note)).toEqual(notes);
  });
});

describe('useGridPattern toggleTie', () => {
  it('writes command 5 on the previous row (any free column), toggles it off, ignores step 0', () => {
    const C3 = stringNoteToXM('C-3');
    useTrackerStore.getState().setCell(0, 0, { note: C3, instrument: 1, flag1: 1 });
    const { result } = renderHook(() => useGridPattern(0));
    const rows = () => useTrackerStore.getState().patterns[useTrackerStore.getState().currentPatternIndex].channels[0].rows;
    act(() => result.current.toggleTie(0));
    expect(td3StepFlags(rows()[0].flag1, rows()[0].flag2, rows()[0].flag3, rows()[0].flag4).tie).toBe(false);
    act(() => result.current.toggleTie(1));
    expect(rows()[0].flag1).toBe(1); // accent kept
    expect(td3StepFlags(rows()[0].flag1, rows()[0].flag2, rows()[0].flag3, rows()[0].flag4).tie).toBe(true);
    expect(result.current.gridPattern.steps[1].tie).toBe(true);
    act(() => result.current.toggleTie(1));
    expect(td3StepFlags(rows()[0].flag1, rows()[0].flag2, rows()[0].flag3, rows()[0].flag4).tie).toBe(false);
  });
});
