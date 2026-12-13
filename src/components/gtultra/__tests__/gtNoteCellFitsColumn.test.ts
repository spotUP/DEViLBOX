/**
 * The grid draws a GoatTracker note byte (0x60 = C-0 .. 0xBC) as the note the adapter's formatter names, in at most
 * the column's three glyphs. The renderers indexed the XM note table (1 = C-0) by the raw byte, so F#4 (0x96) drew
 * as "F-12", four glyphs over the instrument digits (owner, 2026-12-13).
 */
import { describe, it, expect } from 'vitest';
import { GTU_COLUMNS, gtNoteToString } from '../gtuAdapter';
import { toColumnSpec } from '@/components/shared/format-editor-types';
import { getNoteTable } from '@/engine/renderer/TrackerGLRenderer';
import { formatNoteText } from '@/lib/tracker/noteValue';

describe('GoatTracker note cell text', () => {
  const col = GTU_COLUMNS.find((c) => c.type === 'note')!;
  const spec = toColumnSpec(col);
  const table = getNoteTable(0);

  it('every byte draws as the formatter text, no wider than the column', () => {
    for (let v = 0; v < 256; v++) {
      const text = formatNoteText(spec, v, table);
      expect(text.length, `byte 0x${v.toString(16)} "${text}"`).toBeLessThanOrEqual(col.charWidth);
      if (v >= 0x60 && v <= 0xbf) expect(text, `byte 0x${v.toString(16)}`).toBe(gtNoteToString(v));
    }
  });
});
