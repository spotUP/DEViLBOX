import { describe, it, expect, beforeEach } from 'vitest';
import { useTrackerStore } from '../useTrackerStore';
import { useCursorStore } from '../useCursorStore';
import { resetStore } from './_harness';
import { markBlock } from '@engine/keyboard/commands/cursor';

/**
 * FT2 rule: an UNMODIFIED cursor move (plain arrow / nav) discards the block
 * mark. A Shift/Alt+move — which builds a selection — must keep it. Before this
 * fix moveCursor never touched `selection`, so a stale block survived plain
 * navigation and the next Ctrl+C/paste/transpose operated on a block the user
 * thought they had abandoned.
 */
describe('useCursorStore — moveCursor selection clearing (M1)', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useCursorStore.setState({
      cursor: { channelIndex: 0, rowIndex: 4, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 },
      selection: null,
    });
  });

  it('an unmodified move discards the block mark', () => {
    useCursorStore.getState().startSelection();
    expect(useCursorStore.getState().selection).not.toBeNull();

    useCursorStore.getState().moveCursor('down');

    expect(useCursorStore.getState().selection).toBeNull();
  });

  it('a selecting move (preserveSelection) keeps the mark', () => {
    useCursorStore.getState().startSelection();
    useCursorStore.getState().moveCursor('down', { preserveSelection: true });

    expect(useCursorStore.getState().selection).not.toBeNull();
  });
});

/**
 * FT2 rule: a keyboard Shift+select must build the same multi-column span as a
 * mouse drag over the same cells. endSelection used to update only end
 * row/channel/column and leave `columnTypes` frozen at the start column, so
 * Shift-selecting note->volume yielded a 1-column clipboard shape while
 * dragging the same span yielded 3 columns.
 */
describe('useCursorStore — keyboard selection spans columns like the mouse (M4)', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useCursorStore.setState({
      cursor: { channelIndex: 0, rowIndex: 2, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 },
      selection: null,
    });
  });

  it('endSelection recomputes columnTypes across the note->instrument->volume span', () => {
    // Mark at the note column, then extend the cursor to the volume column.
    useCursorStore.getState().startSelection();
    expect(useCursorStore.getState().selection?.columnTypes).toEqual(['note']);

    useCursorStore.setState({
      cursor: { channelIndex: 0, rowIndex: 5, noteColumnIndex: 0, columnType: 'volume', digitIndex: 0 },
    });
    useCursorStore.getState().endSelection();

    const sel = useCursorStore.getState().selection;
    expect(sel?.endRow).toBe(5);
    expect(sel?.endColumn).toBe('volume');
    // Same span the mouse-drag path (updateSelection) produces.
    expect(sel?.columnTypes).toEqual(['note', 'instrument', 'volume']);
  });

  it('a note-to-note drag across channels takes whole cells, so a cut also clears effect commands', () => {
    // Owner: "cutting a block doesnt cut effect commands" (mouse drag across channels).
    useCursorStore.getState().startSelection();
    useCursorStore.getState().updateSelection(1, 5, 'note');
    const types = useCursorStore.getState().selection?.columnTypes ?? [];
    expect(types).toEqual(expect.arrayContaining(['note', 'effTyp', 'effParam', 'effTyp2', 'effParam2', 'flag1']));

    // Back inside the start channel the column mask applies again.
    useCursorStore.getState().updateSelection(0, 5, 'note');
    expect(useCursorStore.getState().selection?.columnTypes).toEqual(['note']);
  });
});

/**
 * Option+Left/Right jumps a whole field at a time: an effect type and its
 * params are one field, so the jump never lands on a param digit. Left from
 * inside a field goes to the field start first, like Option+Left in text.
 */
describe('useCursorStore — moveCursorByField (Option+Left/Right)', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useCursorStore.setState({
      cursor: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 },
      selection: null,
    });
  });

  const at = () => {
    const c = useCursorStore.getState().cursor;
    return `${c.channelIndex}:${c.columnType}:${c.digitIndex}`;
  };

  // A new song's channel has effectCols 2 (createEmptyPattern), so the grid draws both effect slots.
  it('right steps note, instrument, volume, both drawn effect slots, then the next channel', () => {
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      useCursorStore.getState().moveCursorByField('right');
      seen.push(at());
    }
    expect(seen).toEqual(['0:instrument:0', '0:volume:0', '0:effTyp:0', '0:effTyp2:0', '1:note:0', '1:instrument:0']);
  });

  it('left from an effect param digit goes to its effect type', () => {
    useCursorStore.setState({
      cursor: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'effParam', digitIndex: 1 },
    });
    useCursorStore.getState().moveCursorByField('left');
    expect(at()).toBe('0:effTyp:0');
  });

  it('left from an effect type goes to the volume field', () => {
    useCursorStore.setState({
      cursor: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'effTyp', digitIndex: 0 },
    });
    useCursorStore.getState().moveCursorByField('left');
    expect(at()).toBe('0:volume:0');
  });
});

/**
 * FT2 Option+Shift+arrows (mark_block_*) extend the block mark one step per
 * press. The handlers used to call moveCursor without preserveSelection, which
 * discarded the mark they had just started, so the block never grew.
 */
describe('mark_block commands extend the block mark', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useCursorStore.setState({
      cursor: { channelIndex: 0, rowIndex: 2, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 },
      selection: null,
    });
  });

  it('two presses down mark three rows from the starting cell', () => {
    markBlock('down');
    markBlock('down');

    const sel = useCursorStore.getState().selection;
    expect(sel).not.toBeNull();
    expect(sel?.startRow).toBe(2);
    expect(sel?.endRow).toBe(4);
  });

  it('a press right extends the mark across columns', () => {
    markBlock('right');

    const sel = useCursorStore.getState().selection;
    expect(sel?.startColumn).toBe('note');
    expect(sel?.endColumn).not.toBe('note');
  });
});
