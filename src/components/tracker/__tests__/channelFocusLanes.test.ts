/**
 * Channel focus view (ChannelFocusLanes): where a pointer is in a lane, how handles follow it,
 * which rows a preset goes on, and the room the focus button takes in a channel header.
 */
import { describe, it, expect } from 'vitest';
import { focusPointer, pulledHandles, draggedHandle, presetRows, writeFocusRows } from '../ChannelFocusLanes';
import { channelHeaderShowsAllButtons, channelHeaderButtonsFit } from '../channelHeaderFit';

const rect = { left: 100, top: 50, width: 200 };

describe('channel focus view', () => {
  it('reads row and value under the pointer; the value stays inside 0..1', () => {
    expect(focusPointer(200, 50 + 3 * 20 + 10, rect, 20)).toEqual({ row: 3, rowAt: 3, value: 0.5 });
    expect(focusPointer(0, 50, rect, 20).value).toBe(0);
    expect(focusPointer(999, 50, rect, 20).value).toBe(1);
  });

  it('pulls two handles out in one line; the one that points down the pattern is the outgoing one', () => {
    const p = { row: 8, value: 0.5 };
    expect(pulledHandles(p, 10, 0.75)).toEqual({ handleOut: { row: 2, value: 0.25 }, handleIn: { row: -2, value: -0.25 }, corner: false });
    expect(pulledHandles(p, 5, 0.25)).toEqual({ handleIn: { row: -3, value: -0.25 }, handleOut: { row: 3, value: 0.25 }, corner: false });
  });

  it('a dragged handle never points back in time and takes the other one along', () => {
    const p = { row: 8, value: 0.5 };
    expect(draggedHandle(p, 'out', 6, 1, false)).toEqual({ handleOut: { row: 0, value: 0.5 }, handleIn: { row: 0, value: -0.5 } });
    expect(draggedHandle(p, 'in', 12, 0.5, false).handleIn?.row).toBe(0);
    expect(draggedHandle(p, 'out', 10, 0.75, false)).toEqual({ handleOut: { row: 2, value: 0.25 }, handleIn: { row: -2, value: -0.25 } });
  });

  it('Alt breaks the handles into a corner, and a corner stays broken', () => {
    const p = { row: 8, value: 0.5 };
    expect(draggedHandle(p, 'out', 10, 0.75, true)).toEqual({ handleOut: { row: 2, value: 0.25 }, corner: true });
    expect(draggedHandle({ ...p, corner: true }, 'in', 6, 0.25, false)).toEqual({ handleIn: { row: -2, value: -0.25 } });
  });

  it('a preset goes on the selected rows, or on the whole lane without a selection', () => {
    expect(presetRows(null, 64)).toEqual([0, 63]);
    expect(presetRows({ startRow: 40, endRow: 16 }, 64)).toEqual([16, 40]);
    expect(presetRows({ startRow: 60, endRow: 90 }, 64)).toEqual([60, 63]);
  });

  it('moves the rows by CSS variables and writes only on change', () => {
    let writes = 0;
    const el = { dataset: {} as Record<string, string>, style: { setProperty: () => { writes++; } } } as unknown as HTMLElement;
    writeFocusRows(el, -120, 300);
    writeFocusRows(el, -120, 300);
    expect(writes).toBe(2);
    writeFocusRows(el, -140, 300);
    expect(writes).toBe(4);
    writeFocusRows(null, 0, 0);
  });

  it('the focus button counts as one more button in the header', () => {
    let w = 0;
    while (!channelHeaderButtonsFit(w, 6, 40)) w++;
    expect(channelHeaderShowsAllButtons(w, 40, true)).toBe(true);
    expect(channelHeaderShowsAllButtons(w, 40, true, true)).toBe(false);
  });
});
