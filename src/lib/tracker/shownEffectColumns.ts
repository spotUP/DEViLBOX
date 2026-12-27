/**
 * Songs with many effect columns: only the channel with the cursor shows all of them (owner 2026-12-22). The other
 * channels keep their first effect column, and a row whose hidden columns hold a command gets a small mark.
 * This is the one rule; the layout, both grid renderers and the pointer hit test read it.
 */

/** From this many effect columns in one channel the rule applies to the song. */
export const FOLD_FROM_EFFECT_COLUMNS = 3;

/** Side of the mark, px at scale 1. */
export const HIDDEN_EFFECT_MARK_PX = 3;

export const EFFECT_FIELDS = [
  ['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'],
  ['effTyp5', 'eff5'], ['effTyp6', 'eff6'], ['effTyp7', 'eff7'], ['effTyp8', 'eff8'],
] as const;

type EffectCells = { [K in (typeof EFFECT_FIELDS)[number][number]]?: number };

export const effectTypeAt = (cell: EffectCells, col: number): number => (EFFECT_FIELDS[col] ? cell[EFFECT_FIELDS[col][0]] ?? 0 : 0);
export const effectValueAt = (cell: EffectCells, col: number): number => (EFFECT_FIELDS[col] ? cell[EFFECT_FIELDS[col][1]] ?? 0 : 0);

/** Whether a song with these effect column counts (one per channel) folds its other channels. */
export const foldsEffectColumns = (totals: readonly number[]): boolean => totals.some((n) => n >= FOLD_FROM_EFFECT_COLUMNS);

/** Effect columns drawn per channel: all of them in `openChannel`, the first one elsewhere. */
export const shownEffectColumns = (totals: readonly number[], openChannel: number): number[] =>
  totals.map((n, ch) => (ch === openChannel ? n : Math.min(n, 1)));

/** Effect columns drawn per text column (ChannelData.laneEffectCols) of a channel that shows `shown` columns. */
export const shownLaneEffectColumns = (laneEffectCols: number[] | undefined, shown: number): number[] | undefined =>
  (laneEffectCols?.some((n) => n > shown) ? laneEffectCols.map((n) => Math.min(n, shown)) : laneEffectCols);

/** Whether a command sits in one of the columns `shown` .. `total` - 1 of this cell. */
export function hasHiddenEffect(cell: EffectCells, shown: number, total: number): boolean {
  for (let col = shown; col < total; col++) if (effectTypeAt(cell, col) !== 0 || effectValueAt(cell, col) !== 0) return true;
  return false;
}

/** The same for a channel written by name, whose columns are texts ([column][row], lib/tracker/namedEffectColumn). */
export const hasHiddenText = (texts: readonly (readonly string[])[] | undefined, row: number, shown: number): boolean =>
  !!texts?.some((column, i) => i >= shown && !!column[row]);

/**
 * Channel widths with the channel open whose opening adds the most. The text size is fitted to these, so it
 * stays the same whichever channel the cursor is in.
 */
export function widestOpenWidths(folded: readonly number[], open: readonly number[]): number[] {
  let widest = 0;
  for (let ch = 1; ch < folded.length; ch++) if (open[ch] - folded[ch] > open[widest] - folded[widest]) widest = ch;
  return folded.map((w, ch) => (ch === widest ? open[ch] : w));
}
