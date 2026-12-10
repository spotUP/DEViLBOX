/**
 * daveLoweEffectGlyphs.ts - the Dave Lowe volume-envelope command (word 12) as a grid effect.
 *
 * SINGLE SOURCE OF TRUTH for the effTyp integer a Dave Lowe SET_VOL_ENV command occupies in the tracker grid.
 * effTyp is a GLOBAL id space shared by every format's display path; 0x400 is above every other format's block
 * (Sound Factory ends at 0x322). The argument byte is the 1-based index into the song's list of distinct envelope
 * pointers (first use order), 0 = none. ZERO imports on purpose - imported by the renderer workers.
 */
export const DL_FX_VOL_ENV = 0x400;

/**
 * The stream commands kept verbatim in a cell's dlCmds (DL_RAW_COMMAND_ARGS in DaveLoweParser.ts), shown in the
 * second effect column by their first command word. Clearing that column drops the cell's commands on re-encode.
 */
export const DL_FX_PORTAMENTO = 0x401;     // word 16, lbC00A492
export const DL_FX_VIBRATO = 0x402;        // word 20, lbC00A49E
export const DL_FX_PORTAMENTO_OFF = 0x403; // word 24, lbC00A4B4
export const DL_FX_VIBRATO_OFF = 0x404;    // word 28, lbC00A4BC
export const DL_FX_FILTER = 0x405;         // words 44 (param 0 = LED filter on) and 48 (param 1 = off)
export const DL_FX_FLAG = 0x406;           // word 52, lbC00A57C: sets channel byte $42 to 1

/** Command word -> effTyp of the second effect column. */
export const DL_COMMAND_EFFECT: Record<number, number> = {
  16: DL_FX_PORTAMENTO, 20: DL_FX_VIBRATO, 24: DL_FX_PORTAMENTO_OFF, 28: DL_FX_VIBRATO_OFF,
  44: DL_FX_FILTER, 48: DL_FX_FILTER, 52: DL_FX_FLAG,
};

/** Grid glyph per Dave Lowe effTyp, read by both pattern renderers (they show '?' for an effTyp with no glyph). */
export const DL_EFFECT_GLYPH: Record<number, string> = {
  [DL_FX_VOL_ENV]: 'E', [DL_FX_PORTAMENTO]: 'P', [DL_FX_VIBRATO]: 'V', [DL_FX_PORTAMENTO_OFF]: 'p',
  [DL_FX_VIBRATO_OFF]: 'v', [DL_FX_FILTER]: 'F', [DL_FX_FLAG]: 'G',
};

/** The envelope command as a 3-char grid token, or null for any other effect. */
export function daveLoweEffectToString(effTyp: number, eff: number): string | null {
  const glyph = DL_EFFECT_GLYPH[effTyp];
  if (glyph === undefined) return null;
  return `${glyph}${(eff & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}
