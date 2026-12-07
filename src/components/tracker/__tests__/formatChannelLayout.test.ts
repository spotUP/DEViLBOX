/**
 * Format-mode channel headers fill the canvas (owner, 2026-10-04, F36):
 * MusicLine's one-channel canvases showed a header two thirds across the
 * column. Content never shrinks below its columns.
 */
import { describe, it, expect } from 'vitest';
import { formatChannelLayout } from '../formatChannelLayout';
import { columnChars, headerChars } from '@/lib/tracker/caretGeometry';
import type { ColumnDef, FormatChannel } from '@/components/shared/format-editor-types';

const col = (charWidth: number): ColumnDef => ({ key: `c${charWidth}`, label: '', charWidth } as ColumnDef);
const ch = (columns?: ColumnDef[]): FormatChannel => ({ label: '', patternLength: 0, rows: [], columns } as FormatChannel);
const base = { formatColumns: [col(3), col(2)], charWidth: 8, leftEdge: 40, columnGap: 4, channelPad: 40 };

describe('formatChannelLayout', () => {
  it('one channel in a wide canvas is as wide as the canvas', () => {
    const l = formatChannelLayout({ ...base, formatChannels: [ch()], availableWidth: 660 });
    expect(l.channelOffsets).toEqual([40]);
    expect(l.channelWidths).toEqual([620]);
    expect(l.totalChannelsWidth).toBe(660);
  });
  it('shares the spare width between channels and keeps them contiguous', () => {
    const l = formatChannelLayout({ ...base, formatChannels: [ch(), ch([col(4)])], availableWidth: 400 });
    expect(l.totalChannelsWidth).toBe(400);
    expect(l.channelOffsets[1]).toBe(40 + l.channelWidths[0]);
  });
  it('a full-word header widens its column: Instrument over two hex digits', () => {
    const wide = { ...col(2), headerChars: headerChars('Instrument') } as ColumnDef;
    expect(columnChars(wide)).toBe(6);
    expect(columnChars(col(9))).toBe(9);
    const l = formatChannelLayout({ ...base, formatColumns: [col(3), wide], formatChannels: [ch()], availableWidth: 50 });
    expect(l.channelWidths).toEqual([3 * 8 + 4 + 6 * 8 + 40]);
  });
  it('never shrinks columns: a narrow canvas keeps the content width', () => {
    const l = formatChannelLayout({ ...base, formatChannels: [ch()], availableWidth: 50 });
    expect(l.channelWidths).toEqual([3 * 8 + 4 + 2 * 8 + 40]);
    expect(l.totalChannelsWidth).toBe(40 + 84);
  });
  it('a canvas that is filled by its channels needs no scrollbar once the gutter is counted once', () => {
    // allChannelsFit adds the row-number gutter to the total; a total that already holds it counted it twice and
    // showed a horizontal scrollbar on the klystrack program table.
    const l = formatChannelLayout({ ...base, gutter: 40, formatChannels: [ch()], availableWidth: 660 });
    expect(l.totalChannelsWidth).toBe(620);
    expect(40 + l.totalChannelsWidth).toBeLessThanOrEqual(660);
  });
});
