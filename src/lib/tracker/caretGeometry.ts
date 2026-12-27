/**
 * Per-nibble caret geometry for the fixed-column (Note/Inst/Vol/Eff) grid.
 *
 * Returns the caret box offset + width RELATIVE to a channel's content origin,
 * for a given cursor column and nibble. The GL renderer already highlighted the
 * exact nibble; the Canvas2D fallback drew one box across the whole channel,
 * ignoring columnType/digitIndex. Extracting the math here makes both renderers
 * draw the identical caret from one source (and lets it be unit-tested without
 * a canvas — jsdom has no layout, Playwright is forbidden here).
 *
 * Layout (matches both renderers):
 *   note(cw*3+4) | 4 | inst(cw*2) | 4 | vol(cw*2) | 4   ×noteCols
 *   then effectCols × effect(cw*3+4), then optional acid flags, then probability.
 * In Furnace effect notation an effect cell is 4 chars (cw*4+4): a 2-digit type, a 2-digit value.
 */
import { mixColumnWidth, type MixColumn } from './mixColumns';
import { effectCellWidth, effectTypeDigits, type EffectNotation } from './effectNotation';
import { td3FlagBlockWidth } from '@engine/td3Step';

export interface CaretGeometryInput {
  columnType: string;
  digitIndex: number;
  noteColumnIndex: number;
  charWidth: number;
  noteCols: number;
  effectCols: number;
  /** The channel's effect notation (default 'tracker'); 'furnace' widens the type field to 2 digits. */
  effectNotation?: EffectNotation;
  /** Whether acid-flag columns are present (shifts the probability column). */
  hasAcid: boolean;
  /** Whether the probability column is shown (shifts the ornament column). */
  hasProb?: boolean;
  /** The mix columns drawn, and the offset of their block (they stand last). */
  mixOff?: number;
  mixColumns?: readonly MixColumn[];
  /** Whether the volume column is shown (default true); a format without one drops the slot. */
  hasVolume?: boolean;
  /** Digits of the instrument column (channelMeta.instrumentDigits, default 2). */
  instrumentDigits?: number;
}

/** Width of one note column group: note | instrument | volume, the volume slot dropped when hidden. */
export function noteColGroupWidth(charWidth: number, hasVolume = true, instrumentDigits = 2): number {
  return charWidth * 3 + 4 + 4 + charWidth * instrumentDigits + 4 + (hasVolume ? charWidth * 2 + 4 : 0);
}

/**
 * Characters a data-driven column advances by: its data glyphs, or more when its header is a full word
 * (`headerChars`). The one width source for layout, hit-test, header, caret offset and both renderers.
 */
export function columnChars(col: { charWidth: number; headerChars?: number }): number {
  return Math.max(col.charWidth, col.headerChars ?? 0);
}

/** `headerChars` for a header label: the 9px uppercase header font is about 0.55 of a grid character cell. */
export function headerChars(label: string): number {
  return Math.ceil(label.length * 0.55);
}

export interface CaretRect {
  offX: number;
  width: number;
}

export function computeCaretRect(input: CaretGeometryInput): CaretRect {
  const cw = input.charWidth;
  const noteWidth = cw * 3 + 4;
  const NOTE_COL_GROUP_W = noteColGroupWidth(cw, input.hasVolume, input.instrumentDigits);
  const paramBase = noteWidth + 4;

  const noteCols = Math.max(1, input.noteCols);
  const noteColOffset = Math.max(0, input.noteColumnIndex) * NOTE_COL_GROUP_W;
  const effBase = noteCols * NOTE_COL_GROUP_W;
  const effW = effectCellWidth(cw, input.effectNotation);
  const typW = effectTypeDigits(input.effectNotation) * cw;
  const acidOff = effBase + input.effectCols * effW;
  const probOff = acidOff + (input.hasAcid ? td3FlagBlockWidth(cw) : 0);
  const ornOff = probOff + (input.hasProb ? cw * 2 + 4 : 0);
  const d = input.digitIndex;
  // A named cell holds both parameter bytes: effParam2 is its last two digits, not a second cell.
  // Each further effect column is such a cell again, counted by noteColumnIndex.
  if (input.effectNotation === 'named' && (input.columnType === 'effTyp' || input.columnType === 'effParam' || input.columnType === 'effParam2')) {
    const cell = effBase + Math.max(0, input.noteColumnIndex) * effW;
    if (input.columnType === 'effTyp') return { offX: cell + (typW > cw ? d * cw : 0), width: cw };
    return { offX: cell + typW + (input.columnType === 'effParam2' ? 2 + d : d) * cw, width: cw };
  }

  switch (input.columnType) {
    // The note slot is noteWidth wide, but its last 4px are a spacer after the
    // three left-aligned note glyphs. Covering the spacer left the note text
    // off-centre in the block, so the caret spans the glyphs only.
    case 'note':       return { offX: noteColOffset, width: cw * 3 };
    case 'instrument': return { offX: noteColOffset + paramBase + d * cw, width: cw };
    case 'volume':     return { offX: noteColOffset + paramBase + (cw * (input.instrumentDigits ?? 2) + 4) + d * cw, width: cw };
    case 'effTyp':     return { offX: effBase + (typW > cw ? d * cw : 0), width: cw };
    case 'effParam':   return { offX: effBase + typW + d * cw, width: cw };
    case 'effTyp2':    return { offX: effBase + effW + (typW > cw ? d * cw : 0), width: cw };
    case 'effParam2':  return { offX: effBase + effW + typW + d * cw, width: cw };
    case 'flag1':      return { offX: acidOff, width: cw };
    case 'flag2':      return { offX: acidOff + cw + 4, width: cw };
    case 'flag3':      return { offX: acidOff + 2 * (cw + 4), width: cw };
    case 'flag4':      return { offX: acidOff + 3 * (cw + 4), width: cw };
    case 'probability':return { offX: probOff + d * cw, width: cw };
    case 'ornament':   return { offX: ornOff, width: cw };
    case 'mixPan':
    case 'sendA':
    case 'sendB':
      return { offX: (input.mixOff ?? ornOff) + Math.max(0, (input.mixColumns ?? []).indexOf(input.columnType)) * mixColumnWidth(cw) + d * cw, width: cw };
    default:           return { offX: effBase, width: cw };
  }
}

/**
 * The whole field (note, instrument, volume, one effect slot, flag, probability)
 * the caret sits in. Both renderers outline it so the field being edited stays
 * visible even when blank-empty-cells mode draws nothing for empty fields; the
 * per-nibble caret alone gave no hint of which field a digit belonged to.
 */
export function computeFieldRect(input: CaretGeometryInput): CaretRect {
  const cw = input.charWidth;
  const effW = effectCellWidth(cw, input.effectNotation) - 4;
  const caret = computeCaretRect({ ...input, digitIndex: 0 });
  switch (input.columnType) {
    case 'instrument':  return { offX: caret.offX, width: cw * (input.instrumentDigits ?? 2) };
    case 'volume':
    case 'probability':
    case 'mixPan':
    case 'sendA':
    case 'sendB': return { offX: caret.offX, width: cw * 2 };
    case 'effTyp':
    case 'effParam':    return { offX: computeCaretRect({ ...input, columnType: 'effTyp', digitIndex: 0 }).offX, width: effW };
    case 'effTyp2':
    case 'effParam2':   return { offX: computeCaretRect({ ...input, columnType: input.effectNotation === 'named' ? 'effTyp' : 'effTyp2', digitIndex: 0 }).offX, width: effW };
    default:            return caret;
  }
}

/**
 * Caret and field of a data-driven (format) column, relative to the channel's content origin. A note column's caret
 * is the whole note; a hex column's caret is the one digit typed next (`digitIndex`, held inside the column) and the
 * field is the whole column, the same shape the fixed columns draw.
 */
export function computeFormatCaretRect(
  columns: ReadonlyArray<{ charWidth: number; headerChars?: number; type?: string }>,
  colIdx: number, digitIndex: number, charWidth: number, colGap: number,
): { caret: CaretRect; field: CaretRect } {
  let offX = 0;
  for (let ci = 0; ci < colIdx && ci < columns.length; ci++) offX += columnChars(columns[ci]) * charWidth + colGap;
  const col = columns[colIdx];
  const chars = col?.charWidth ?? 1;
  const field = { offX, width: chars * charWidth };
  if (!col || col.type === 'note' || chars < 2) return { caret: field, field };
  const d = Math.min(Math.max(digitIndex, 0), chars - 1);
  return { caret: { offX: offX + d * charWidth, width: charWidth }, field };
}

/** Shared look of the field outline: border and fill alpha over the theme accent, outline padding in px. */
export const FIELD_OUTLINE_STYLE = { borderAlpha: 0.85, fillAlpha: 0.12, pad: 1 } as const;
