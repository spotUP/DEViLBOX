/**
 * quartetStEffectGlyphs.ts - Quartet ST (.4v / qts.*) private effect ids and glyphs.
 *
 * A slide record stores its speed as a signed long; every song's fits 16 bits, shown as two effects. The ids are in the
 * GLOBAL space every format's display path shares (xmEffectToString + TrackerGLRenderer + TrackerCanvas2DRenderer):
 * 0x504..0x505, right after Beathoven's 0x500..0x503.
 *
 * ZERO imports on purpose - imported by the renderer workers.
 */
export const QST_FX = {
  /** I, J: high and low byte of the slide speed added to the frequency each tick (signed; the letters of Jesper Olsen's slide). */
  slideHigh: 0x504,
  slideLow: 0x505,
} as const;

export const QST_EFFECT_GLYPH: Record<number, string> = {
  [QST_FX.slideHigh]: 'I',
  [QST_FX.slideLow]: 'J',
};

/** A Quartet ST private effect as a 3-char grid token, or null outside the block. */
export function quartetStEffectToString(effTyp: number, eff: number): string | null {
  const glyph = QST_EFFECT_GLYPH[effTyp];
  if (glyph === undefined) return null;
  return `${glyph}${(eff & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}
