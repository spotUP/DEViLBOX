import { describe, expect, it } from 'vitest';
import { positionHex, positionTableChannels } from '../positionTable';

describe('positionTableChannels', () => {
  it('draws each voice list as text, short lists padded to the longest', () => {
    const channels = positionTableChannels({
      voices: [
        { label: 'Track 1', columns: ['Pattern'], rows: [['000'], ['012'], ['END']] },
        { label: 'Track 2', columns: ['Pattern'], rows: [['003']] },
      ],
    });
    expect(channels.map((c) => [c.label, c.patternLength])).toEqual([['Track 1', 3], ['Track 2', 3]]);
    const text = (ch: number, row: number): string => {
      const column = channels[ch].columns![0];
      return column.formatter(channels[ch].rows[row][column.key]);
    };
    expect([text(0, 0), text(0, 2), text(1, 0), text(1, 2)]).toEqual(['000', 'END', '003', '   ']);
  });

  it('formats hex of a given width, masking negatives', () => {
    expect([positionHex(10), positionHex(-1), positionHex(0x1f, 1)]).toEqual(['0A', 'FF', 'F']);
  });
});
