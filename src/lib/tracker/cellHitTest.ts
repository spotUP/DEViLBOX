/**
 * Pattern-grid cell hit-test: map a horizontal pixel offset inside a channel's
 * content box to the precise column AND nibble the user clicked.
 *
 * The old click path stopped at the column (note/instrument/volume/effTyp) and
 * always parked digitIndex at 0 — so you could never click the SECOND hex
 * nibble of an instrument/param, and clicking anywhere on an effect cell landed
 * on the type char even when you meant a param nibble. This decider fixes both:
 * it returns the exact `digitIndex` for multi-nibble fields and resolves the
 * effect cell's three glyphs (type, param-hi, param-lo) to effTyp/effParam.
 *
 * Kept pure (pixel math only, no canvas/DOM) so it can be unit-tested — jsdom
 * has no layout and Playwright is forbidden in this project.
 *
 * Layout mirrors the GL renderer (TrackerGLRenderer) exactly:
 *   note(charWidth*3+4) | 4px | inst(charWidth*2) | 4px | vol(charWidth*2) | 4px
 * repeated `totalNoteCols` times, then `effectCols` effect cells of
 * (charWidth*3+4) each, then optional acid flags and probability. In Furnace effect
 * notation an effect cell is 4 glyphs (two type digits, two value digits).
 */
import { mixColumnWidth, type MixColumn } from './mixColumns';
import { noteColGroupWidth } from './caretGeometry';
import { effectCellWidth, effectTypeDigits, type EffectNotation } from './effectNotation';
import { td3FlagBlockWidth, td3FlagColumnAt } from '@engine/td3Step';

export type CellColumnType =
  | 'note'
  | 'instrument'
  | 'volume'
  | 'effTyp'
  | 'effParam'
  | 'effTyp2'
  | 'effParam2'
  | 'flag1'
  | 'flag2'
  | 'flag3'
  | 'flag4'
  | 'probability'
  | 'ornament'
  | MixColumn;

export interface CellHitInput {
  /** X offset (px) relative to the start of the channel's centered content box. */
  localX: number;
  charWidth: number;
  totalNoteCols: number;
  effectCols: number;
  /** The channel's effect notation (default 'tracker'). */
  effectNotation?: EffectNotation;
  hasAcid: boolean;
  hasProb: boolean;
  /** PT3 ornament column present (one digit after probability). */
  hasOrn?: boolean;
  /** Volume column shown (default true); hidden = the slot is gone and a click never lands on it. */
  hasVolume?: boolean;
  /** Digits of the instrument column (channelMeta.instrumentDigits, default 2). */
  instrumentDigits?: number;
  /** The mix columns drawn, and where their block starts (they stand last). */
  mixStart?: number;
  mixColumns?: readonly MixColumn[];
}

export interface CellHit {
  columnType: CellColumnType;
  noteColumnIndex: number;
  digitIndex: number;
  /** Effect columns only: 0-based index of the effect column hit (columnType collapses columns 1.. into 'effTyp2'). */
  effectColumnIndex?: number;
}

export function resolveCellColumn(input: CellHitInput): CellHit {
  const CW = input.charWidth;
  const noteWidth = CW * 3 + 4;
  const instDigits = input.instrumentDigits ?? 2;
  const instWidth = CW * instDigits;
  const NOTE_COL_GROUP_W = noteColGroupWidth(CW, input.hasVolume, instDigits);
  const effWidth = effectCellWidth(CW, input.effectNotation);
  const typDigits = effectTypeDigits(input.effectNotation);
  const paramBase = noteWidth + 4; // where the instrument field starts in a group

  const localX = Math.max(0, input.localX);
  const totalNoteCols = Math.max(1, input.totalNoteCols);
  const allNoteColsEnd = NOTE_COL_GROUP_W * totalNoteCols;

  // Clamp a pixel offset within a field to a nibble index [0 .. count-1].
  const nibbleOf = (offset: number, count: number) =>
    Math.min(count - 1, Math.max(0, Math.floor(offset / CW)));

  if (input.mixColumns?.length && input.mixStart !== undefined && localX >= input.mixStart) {
    const w = mixColumnWidth(input.charWidth);
    const i = Math.min(input.mixColumns.length - 1, Math.floor((localX - input.mixStart) / w));
    return { columnType: input.mixColumns[i], noteColumnIndex: 0, digitIndex: nibbleOf(localX - input.mixStart - i * w, 2) };
  }

  if (localX < allNoteColsEnd) {
    const noteColumnIndex = Math.min(totalNoteCols - 1, Math.max(0, Math.floor(localX / NOTE_COL_GROUP_W)));
    const xInGroup = localX - noteColumnIndex * NOTE_COL_GROUP_W;
    if (xInGroup < paramBase) {
      return { columnType: 'note', noteColumnIndex, digitIndex: 0 };
    }
    const instStart = paramBase;
    const volStart = instStart + instWidth + 4;
    if (xInGroup < volStart || input.hasVolume === false) {
      return { columnType: 'instrument', noteColumnIndex, digitIndex: nibbleOf(xInGroup - instStart, instDigits) };
    }
    return { columnType: 'volume', noteColumnIndex, digitIndex: nibbleOf(xInGroup - volStart, 2) };
  }

  // Past all note columns → effects, flags, probability.
  const xInParams = localX - allNoteColsEnd;
  const effectsWidth = input.effectCols * effWidth;
  if (input.effectCols > 0 && xInParams < effectsWidth) {
    const effCol = Math.floor(xInParams / effWidth);
    const xInEff = xInParams - effCol * effWidth;
    // A named cell (effectNotation.ts): the command, then the first two digits (effParam) and the last two (effParam2) of the one cell.
    // Each further effect column is such a cell again; noteColumnIndex counts them (useCursorStore channelColumns).
    if (input.effectNotation === 'named') {
      if (xInEff >= CW * 3) return { columnType: 'effParam2', noteColumnIndex: effCol, digitIndex: nibbleOf(xInEff - CW * 3, 2), effectColumnIndex: effCol };
      return xInEff < CW * typDigits
        ? { columnType: 'effTyp', noteColumnIndex: effCol, digitIndex: nibbleOf(xInEff, typDigits), effectColumnIndex: effCol }
        : { columnType: 'effParam', noteColumnIndex: effCol, digitIndex: nibbleOf(xInEff - CW * typDigits, 2), effectColumnIndex: effCol };
    }
    // Glyphs 0..typDigits-1 = the type, the next two = the two param nibbles.
    const onType = xInEff < CW * typDigits;
    const typeDigit = nibbleOf(xInEff, typDigits);
    const paramDigit = nibbleOf(xInEff - CW * typDigits, 2);
    if (effCol === 0) {
      return onType
        ? { columnType: 'effTyp', noteColumnIndex: 0, digitIndex: typeDigit, effectColumnIndex: 0 }
        : { columnType: 'effParam', noteColumnIndex: 0, digitIndex: paramDigit, effectColumnIndex: 0 };
    }
    return onType
      ? { columnType: 'effTyp2', noteColumnIndex: 0, digitIndex: typeDigit, effectColumnIndex: effCol }
      : { columnType: 'effParam2', noteColumnIndex: 0, digitIndex: paramDigit, effectColumnIndex: effCol };
  }

  if (input.hasAcid && xInParams < effectsWidth + td3FlagBlockWidth(CW)) {
    return { columnType: td3FlagColumnAt(xInParams - effectsWidth, CW), noteColumnIndex: 0, digitIndex: 0 };
  }
  const ornStart = effectsWidth + (input.hasAcid ? td3FlagBlockWidth(CW) : 0) + (input.hasProb ? CW * 2 + 4 : 0);
  if (input.hasOrn && xInParams >= ornStart) {
    return { columnType: 'ornament', noteColumnIndex: 0, digitIndex: 0 };
  }
  if (input.hasProb) {
    return { columnType: 'probability', noteColumnIndex: 0, digitIndex: nibbleOf(xInParams - effectsWidth, 2) };
  }
  return { columnType: 'effTyp', noteColumnIndex: 0, digitIndex: 0 };
}
