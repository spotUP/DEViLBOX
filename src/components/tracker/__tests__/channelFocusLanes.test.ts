/**
 * Channel focus view (ChannelFocusLanes): which rows a preset goes on, and the room the focus button takes in a channel header.
 */
import { describe, it, expect } from 'vitest';
import { presetRows, writeFocusRows } from '../ChannelFocusLanes';
import { channelHeaderShowsAllButtons, channelHeaderButtonsFit } from '../channelHeaderFit';

describe('channel focus view', () => {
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
