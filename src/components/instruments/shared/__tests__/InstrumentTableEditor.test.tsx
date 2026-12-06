/**
 * The instrument step table is a separate editor beside the pattern editor, as wide as its columns.
 * Owner reports 2026-12-06 (Future Composer): the step table took no edits (it shared the tracker cursor and its keys
 * went to the pattern editor), and the table spread across the full panel width.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

const canvasProps: Record<string, unknown>[] = [];
vi.mock('@components/tracker/PatternEditorCanvas', () => ({
  PatternEditorCanvas: (props: Record<string, unknown>) => { canvasProps.push(props); return null; },
}));

import { InstrumentTableEditor } from '../InstrumentTableEditor';
import { formatGridWidth } from '@components/tracker/formatChannelLayout';
import { formatKeyOwnedBy, POSITION_MATRIX_ATTR } from '@components/tracker/formatKeyboard';
import { FC_STEP_COLUMNS } from '@/components/fc/fcAdapter';

describe('InstrumentTableEditor', () => {
  it('takes typed edits as its own editor: own cursor and keys while focused', () => {
    canvasProps.length = 0;
    render(<InstrumentTableEditor label="Steps" columns={FC_STEP_COLUMNS} rows={[]} onCellChange={() => {}} />);
    expect(canvasProps.at(-1)?.formatSeparateEditor).toBe(true);

    // The canvas marks a separate editor; with focus inside it the table owns the keys and the pattern editor does not.
    const pattern = document.createElement('div');
    const table = document.createElement('div');
    table.setAttribute(POSITION_MATRIX_ATTR, 'true');
    const cell = document.createElement('span');
    table.appendChild(cell);
    expect(formatKeyOwnedBy(table, true, cell)).toBe(true);
    expect(formatKeyOwnedBy(pattern, false, cell)).toBe(false);
    expect(formatKeyOwnedBy(table, true, pattern)).toBe(false);
    expect(formatKeyOwnedBy(pattern, false, pattern)).toBe(true);
  });

  it('is a compact column as wide as its columns, not the full panel width', () => {
    const { container } = render(<InstrumentTableEditor label="Steps" columns={FC_STEP_COLUMNS} rows={[]} onCellChange={() => {}} />);
    // FC: gutter 40 + 4 two-digit columns and one four-digit column (12 chars * 10 + 4 gaps * 4) + pad 40 = 216.
    expect(formatGridWidth(FC_STEP_COLUMNS)).toBe(216);
    expect((container.firstElementChild as HTMLElement).style.width).toBe('218px');
  });
});
