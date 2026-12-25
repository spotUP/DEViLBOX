/**
 * Full-height channel overlay strengths for the pattern grid, shared by the
 * WebGL renderer and the Canvas2D fallback so both draw the same picture.
 * Every overlay is drawn after the opaque row backgrounds and before the cell
 * text, in this order: stripe, cursor-channel tint, channel colour, mute dim.
 */

/** Every second channel gets a black wash this strong, so channel boundaries read at a glance. */
export const CHANNEL_STRIPE_ALPHA = 0.07;
/** The cursor channel gets the accent hue this strong, so it never reads as one of the stripes. */
export const CURSOR_CHANNEL_TINT_ALPHA = 0.05;
/** A channel with its own colour gets that colour this strong. */
export const CHANNEL_COLOR_TINT_ALPHA = 0.03;
/** A muted (or non-soloed) channel gets a black wash this strong. */
export const MUTED_OVERLAY_ALPHA = 0.2;
/** And its cell text is drawn at this alpha. */
export const MUTED_TEXT_ALPHA = 0.55;

/** Auto Dub part tint (lib/dub/partTints): the part colour over the rows a note holds its lane... */
export const PART_HOLD_TINT_ALPHA = 0.025;
/** ...and this strong on the note's own row. */
export const PART_ONSET_TINT_ALPHA = 0.075;

/** The stripe in a coloured channel's own colour at its left edge. */
export const CHANNEL_EDGE_ALPHA = 0.4;
/** Accent tint of a highlighted cell, and of the cell a dragged instrument is over. */
export const HIGHLIGHT_TINT_ALPHA = 0.2;
export const DRAG_OVER_TINT_ALPHA = 0.4;

/** Whether channel `ch` (0-based) carries the stripe. */
export const isStripedChannel = (ch: number): boolean => ch % 2 === 1;

/** Instrument Colors: empty cells draw at this share of the carried instrument colour (PT2.3FC: about 30-40%). */
export const EMPTY_INSTRUMENT_ALPHA = 0.35;

const carriedTables = new WeakMap<object, Uint16Array>();
/**
 * Instrument number in force at `row`: the last one set at or above it in `rows` (0 = none yet).
 * shortcut: starts at none on row 0, so dashes before a pattern's first instrument stay themed; carry it across the order list if that is wanted.
 */
export function carriedInstrument(rows: readonly ({ instrument?: number | null } | undefined)[], row: number): number {
  let table = carriedTables.get(rows);
  if (!table) {
    table = new Uint16Array(rows.length);
    for (let r = 0, last = 0; r < rows.length; r++) table[r] = last = rows[r]?.instrument || last;
    carriedTables.set(rows, table);
  }
  return table[row] ?? 0;
}
