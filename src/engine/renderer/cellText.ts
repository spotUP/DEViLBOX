/** Number text of the pattern grid, the same in both renderers. */
import type { ThemeSnapshot, UIStateSnapshot } from './worker-types';

// All 256 byte strings, computed once
export const HEX_TABLE: string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).toUpperCase().padStart(2, '0'));
export const DEC_TABLE: string[] = Array.from({ length: 256 }, (_, i) => i.toString(10).padStart(2, '0'));

/**
 * Row number text. Base: the user's Number Format setting (Settings > Number Format), always.
 * Digit count: the design card's `grid` format (hex2/dec2/dec3/hex4, which also sizes the gutter), else 2.
 */
export function rowNumberText(rowNum: number, card: ThemeSnapshot['rowNumber'], useHex: boolean): string {
  if (rowNum < 0) return `-${rowNumberText(-rowNum, card, useHex)}`; // SunVox lines before line 0
  const digits = card ? Number(card.slice(-1)) : 2;
  if (digits === 2 && rowNum < 256) return (useHex ? HEX_TABLE : DEC_TABLE)[rowNum];
  return rowNum.toString(useHex ? 16 : 10).toUpperCase().padStart(digits, '0');
}

/** The text of a row in the gutter: beat and tick, or the row number. */
export function rowLabel(rowNum: number, ui: Pick<UIStateSnapshot, 'showBeatLabels' | 'useHex'>, card: ThemeSnapshot['rowNumber'], beat: number): string {
  return ui.showBeatLabels ? `${Math.floor(rowNum / beat) + 1}.${rowNum % beat + 1}` : rowNumberText(rowNum, card, ui.useHex);
}

/** An instrument number in a column of `digits`; two digits read the byte tables. */
export function instrumentGlyphs(inst: number, digits: number, useHex: boolean): string {
  if (digits === 2) return (useHex ? HEX_TABLE : DEC_TABLE)[inst & 0xFF];
  // shortcut: a decimal number above 9999 is one glyph wider than four digits; add a fifth when a song has such a module.
  return inst.toString(useHex ? 16 : 10).toUpperCase().padStart(digits, '0');
}
