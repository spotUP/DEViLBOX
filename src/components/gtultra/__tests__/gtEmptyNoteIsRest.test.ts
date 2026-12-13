/**
 * GoatTracker's empty note byte is REST 0xBD (gtultra-wasm/src/gcommon.h), not 0.
 * Deleting a note must write REST, and a REST row must draw as empty (dimmed),
 * which the grid decides by `value === column.emptyValue`.
 */
import { describe, it, expect, vi } from 'vitest';
import { GTU_COLUMNS, GT_REST, gtNoteToString } from '../gtuAdapter';
import { gtDelete } from '../GTBlockOperations';
import { useGTUltraStore } from '../../../stores/useGTUltraStore';
import { toColumnSpec } from '@/components/shared/format-editor-types';

describe('GoatTracker empty note', () => {
  it('Delete writes the REST byte into the note column', () => {
    const setPatternCell = vi.fn();
    useGTUltraStore.setState({
      engine: { setPatternCell, requestPatternData: vi.fn() } as never,
      orderData: [Uint8Array.of(0, 0xff)],
      orderCursor: 0,
      cursor: { ...useGTUltraStore.getState().cursor, channel: 0, row: 3 },
      selection: { ...useGTUltraStore.getState().selection, active: false },
    });
    gtDelete();
    expect(setPatternCell).toHaveBeenCalledWith(0, 3, 0, GT_REST);
    expect(setPatternCell).toHaveBeenCalledWith(0, 3, 1, 0);
  });

  it('a REST row formats and colours as empty', () => {
    const note = GTU_COLUMNS[0];
    expect(note.emptyValue).toBe(GT_REST); // shared editor's Delete writes this
    expect(gtNoteToString(GT_REST)).toBe('...');
    expect(toColumnSpec(note).emptyValue).toBe(GT_REST); // renderer: val === emptyValue -> emptyColor
  });
});
