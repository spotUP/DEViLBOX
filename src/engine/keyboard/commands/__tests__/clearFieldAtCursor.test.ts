import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CursorPosition } from '@typedefs/tracker';

const setCell = vi.fn();
const clearCell = vi.fn();
const moveCursorToRow = vi.fn();
let cursor: Partial<CursorPosition> = {};

vi.mock('@stores/useTrackerStore', () => ({
  useTrackerStore: { getState: () => ({ setCell, clearCell, patterns: [{ length: 64, channels: [] }], currentPatternIndex: 0 }) },
}));
vi.mock('@/stores/useCursorStore', () => ({
  useCursorStore: { getState: () => ({ cursor, moveCursorToRow }) },
}));
vi.mock('@stores/useEditorStore', () => ({
  useEditorStore: { getState: () => ({ activeBehavior: { advanceOnDelete: false }, editStep: 1 }) },
}));
// Pass the per-note-column patch straight through so the test sees which fields are cleared.
vi.mock('@/lib/tracker/columnPatchAt', () => ({
  columnPatchAt: (_c: number, _r: number, _n: number, values: Record<string, number>) => values,
}));

import { isOriginalScheme } from '@/lib/tracker/formatModeKeyOwnership';
import { clearFieldAtCursor, clearCellAtCursor, backspaceField } from '../edit';

const at = (columnType: CursorPosition['columnType']): void => {
  cursor = { channelIndex: 2, rowIndex: 5, columnType, noteColumnIndex: 0 };
};

describe('clearFieldAtCursor (Delete / Backspace)', () => {
  beforeEach(() => { setCell.mockClear(); clearCell.mockClear(); });

  it('note column clears note + instrument only, never volume or effects', () => {
    at('note');
    clearFieldAtCursor();
    expect(setCell).toHaveBeenCalledWith(2, 5, { note: 0, instrument: 0 });
    expect(clearCell).not.toHaveBeenCalled();
  });

  it('volume column clears volume only', () => {
    at('volume');
    clearFieldAtCursor();
    expect(setCell).toHaveBeenCalledWith(2, 5, { volume: 0 });
  });

  it('effect columns clear only their own slot', () => {
    at('effParam');
    clearFieldAtCursor();
    expect(setCell).toHaveBeenLastCalledWith(2, 5, { effTyp: 0, eff: 0, effect: '' });
    at('effTyp2');
    clearFieldAtCursor();
    expect(setCell).toHaveBeenLastCalledWith(2, 5, { effTyp2: 0, eff2: 0, effect2: '' });
    expect(clearCell).not.toHaveBeenCalled();
  });

  it('Shift+Backspace clears the whole cell of the channel', () => {
    at('note');
    clearCellAtCursor();
    expect(clearCell).toHaveBeenCalledWith(2, 5);
  });

  it('Backspace and Shift+Backspace move down by the edit step', () => {
    at('note');
    moveCursorToRow.mockClear();
    backspaceField();
    expect(moveCursorToRow).toHaveBeenLastCalledWith(6);
    clearCellAtCursor();
    expect(moveCursorToRow).toHaveBeenCalledTimes(2);
  });
});

// The original schemes of the native editors keep the keys of those programs.
describe('keyboard schemes bind Backspace / Delete / Shift+Backspace the same way', () => {
  const dir = join(process.cwd(), 'public/keyboard-schemes');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && !isOriginalScheme(f.slice(0, -5)))) {
    it(file, () => {
      const text = readFileSync(join(dir, file), 'utf8');
      const bound = (key: string): string[] =>
        [...text.matchAll(new RegExp(`"${key.replace('+', '\\+')}": "([^"]+)"`, 'g'))].map((m) => m[1]);
      expect(bound('Backspace')).not.toHaveLength(0);
      expect(new Set(bound('Backspace'))).toEqual(new Set(['backspace_field']));
      expect(new Set(bound('Delete'))).toEqual(new Set(['delete_note']));
      expect(new Set(bound('Shift+Backspace'))).toEqual(new Set(['clear_cell']));
    });
  }
});
