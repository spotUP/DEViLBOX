import { describe, it, expect } from 'vitest';
import { computeCaretRect, computeFieldRect, computeFormatCaretRect, type CaretGeometryInput } from '../caretGeometry';

// charWidth = 10: note = 34, group = 34+4 + 20+4 + 20+4 = 86.
// inst field starts at paramBase = 38, vol at 38+24 = 62, effects at noteCols*86.
const base: CaretGeometryInput = {
  columnType: 'note',
  digitIndex: 0,
  noteColumnIndex: 0,
  charWidth: 10,
  noteCols: 1,
  effectCols: 2,
  hasAcid: false,
};

describe('computeCaretRect — per-nibble caret geometry', () => {
  it('note caret covers the three note glyphs so the note sits centred in the block', () => {
    expect(computeCaretRect({ ...base, columnType: 'note' }))
      .toEqual({ offX: 0, width: 30 });
    // Field outline matches the caret: no extra space on the right of the note.
    expect(computeFieldRect({ ...base, columnType: 'note' }))
      .toEqual({ offX: 0, width: 30 });
  });

  it('instrument caret is one char wide and steps per nibble', () => {
    expect(computeCaretRect({ ...base, columnType: 'instrument', digitIndex: 0 }))
      .toEqual({ offX: 38, width: 10 });
    expect(computeCaretRect({ ...base, columnType: 'instrument', digitIndex: 1 }))
      .toEqual({ offX: 48, width: 10 });
  });

  it('volume caret steps per nibble', () => {
    expect(computeCaretRect({ ...base, columnType: 'volume', digitIndex: 0 }))
      .toEqual({ offX: 62, width: 10 });
    expect(computeCaretRect({ ...base, columnType: 'volume', digitIndex: 1 }))
      .toEqual({ offX: 72, width: 10 });
  });

  it('effTyp sits at the effects base; effParam skips the type glyph and steps per nibble', () => {
    // effBase = noteCols(1) * 86 = 86
    expect(computeCaretRect({ ...base, columnType: 'effTyp' }))
      .toEqual({ offX: 86, width: 10 });
    expect(computeCaretRect({ ...base, columnType: 'effParam', digitIndex: 0 }))
      .toEqual({ offX: 96, width: 10 });
    expect(computeCaretRect({ ...base, columnType: 'effParam', digitIndex: 1 }))
      .toEqual({ offX: 106, width: 10 });
  });

  it('second effect column offsets by one effect cell (cw*3+4 = 34)', () => {
    expect(computeCaretRect({ ...base, columnType: 'effTyp2' }))
      .toEqual({ offX: 120, width: 10 });
    expect(computeCaretRect({ ...base, columnType: 'effParam2', digitIndex: 1 }))
      .toEqual({ offX: 140, width: 10 });
  });

  it('acid flags sit after the effect cells; probability shifts when acid present', () => {
    // effBase 86, effectCols*34 = 68 → acidOff = 154
    const acid = { ...base, hasAcid: true };
    expect(computeCaretRect({ ...acid, columnType: 'flag1' }))
      .toEqual({ offX: 154, width: 10 });
    expect(computeCaretRect({ ...acid, columnType: 'flag2' }))
      .toEqual({ offX: 168, width: 10 });
    expect(computeCaretRect({ ...acid, columnType: 'flag4' }))
      .toEqual({ offX: 196, width: 10 });
    // probOff = acidOff(154) + 4 flag columns * (cw+4) (56) = 210
    expect(computeCaretRect({ ...acid, columnType: 'probability', digitIndex: 1 }))
      .toEqual({ offX: 220, width: 10 });
  });

  it('a second note column shifts the caret by one group width', () => {
    expect(computeCaretRect({ ...base, columnType: 'note', noteColumnIndex: 1 }))
      .toEqual({ offX: 86, width: 30 });
  });
});

/**
 * Field outline: entering a column lights a border around the WHOLE field, not
 * just the nibble under the caret, so an effect slot reads as one unit.
 */
describe('computeFieldRect — outline spans the whole field', () => {
  it('effect param outline covers the effect type and both param digits', () => {
    expect(computeFieldRect({ ...base, columnType: 'effParam', digitIndex: 1 }))
      .toEqual({ offX: 86, width: 30 });
  });

  it('second effect slot outline starts at its own effect type', () => {
    expect(computeFieldRect({ ...base, columnType: 'effParam2', digitIndex: 0 }))
      .toEqual({ offX: 120, width: 30 });
  });

  it('instrument and volume outlines cover both nibbles', () => {
    expect(computeFieldRect({ ...base, columnType: 'instrument', digitIndex: 1 }))
      .toEqual({ offX: 38, width: 20 });
    expect(computeFieldRect({ ...base, columnType: 'volume', digitIndex: 1 }))
      .toEqual({ offX: 62, width: 20 });
  });
});

describe('computeFormatCaretRect: data-driven format grid caret', () => {
  // charWidth 10, gap 4: note at 0..30, two hex columns at 34..54 and 58..78.
  const cols = [{ type: 'note', charWidth: 3 }, { type: 'hex', charWidth: 2 }, { type: 'hex', charWidth: 2 }];
  it('covers the whole note, like the tracker cards draw the cursor', () => {
    expect(computeFormatCaretRect(cols, 0, 0, 10, 4)).toEqual({ caret: { offX: 0, width: 30 }, field: { offX: 0, width: 30 } });
  });
  it('sits on one digit of a hex column, never the whole cell, with the field outline around the column', () => {
    expect(computeFormatCaretRect(cols, 1, 0, 10, 4)).toEqual({ caret: { offX: 34, width: 10 }, field: { offX: 34, width: 20 } });
    expect(computeFormatCaretRect(cols, 2, 1, 10, 4)).toEqual({ caret: { offX: 68, width: 10 }, field: { offX: 58, width: 20 } });
  });
  it('clamps the digit to the column', () => {
    expect(computeFormatCaretRect(cols, 1, 9, 10, 4).caret).toEqual({ offX: 44, width: 10 });
  });
});
