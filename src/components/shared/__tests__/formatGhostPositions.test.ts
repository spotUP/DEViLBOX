import { describe, it, expect } from 'vitest';
import {
  adjacentFormatPositions,
  formatPatternSnapshots,
  type ColumnDef,
  type FormatChannel,
} from '../format-editor-types';

const COLUMNS: ColumnDef[] = [{ key: 'note', label: 'Note', charWidth: 3, type: 'note', color: '#fff', emptyColor: '#000', emptyValue: 0 } as ColumnDef];

/** One channel per position whose first row's note is the position number, so each ghost names its source. */
const build = (pos: number): FormatChannel[] => [{ label: `P${pos}`, patternLength: 2 + pos, rows: [{ note: pos + 1 }] }];

describe('format ghost positions', () => {
  it('takes prev/next from the same per-position builder, wrapping at both song ends', () => {
    expect(adjacentFormatPositions(2, 5, build)).toEqual({ prev: build(1), next: build(3) });
    expect(adjacentFormatPositions(0, 5, build)).toEqual({ prev: build(4), next: build(1) });
    expect(adjacentFormatPositions(4, 5, build)).toEqual({ prev: build(3), next: build(0) });
    expect(adjacentFormatPositions(0, 1, build)).toEqual({ prev: build(0), next: build(0) });
    expect(adjacentFormatPositions(0, 0, build)).toBeUndefined();
  });

  it('orders worker patterns current, next, prev so the renderer finds them at index +1 and -1 (wrapped)', () => {
    const snaps = formatPatternSnapshots(build(2), COLUMNS, adjacentFormatPositions(2, 5, build));
    const firstNote = (i: number) => snaps[i].channels[0].rows[0].note;
    expect(snaps).toHaveLength(3);
    expect(firstNote(0)).toBe(3);                    // current: position 2
    expect(firstNote(1)).toBe(4);                    // patterns[0 + 1]: next, position 3
    expect(firstNote(snaps.length - 1)).toBe(2);     // patterns[0 - 1] wraps to last: prev, position 1
    expect(snaps.map((s) => s.length)).toEqual([4, 5, 3]);
    expect(formatPatternSnapshots(build(2), COLUMNS)).toHaveLength(1);
  });
});
