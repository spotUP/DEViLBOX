/**
 * voices8EffectGlyphs.ts - the 8 Voices commands as grid effects.
 *
 * SINGLE SOURCE OF TRUTH for the effTyp of an 8 Voices command. The song stores the editor's key number (0x0D d, 0x0F f,
 * 0x1B r, 0x1C s, 0x1E u); effTyp is a GLOBAL id space shared by every format's display path, where 0x0D is Pattern
 * Break and 0x0F is Speed, so the number sits in its own block: 0x700 + the byte. Meanings: readRow and tick in
 * voices8-wasm/src/voices8.cpp. The player ignores every other byte, so those have no glyph.
 * ZERO imports on purpose - imported by the renderer workers.
 */
export const V8_FX_BASE = 0x700;

export const V8_EFFECTS: Record<number, { name: string; meaning: string }> = {
  [V8_FX_BASE + 0x0d]: { name: 'Slide Down', meaning: 'lowers the pitch by the value on every tick of the row' },
  [V8_FX_BASE + 0x0f]: { name: 'LED Filter', meaning: 'switches the Amiga low-pass filter: 00 is off, any other value is on' },
  [V8_FX_BASE + 0x1b]: { name: 'Reverse', meaning: 'plays the sample of this note backwards: 00 is backwards only, 01 forwards then backwards, 02 backwards then forwards' },
  [V8_FX_BASE + 0x1c]: { name: 'Speed', meaning: 'sets the ticks per row from the low digit; 00 is ignored' },
  [V8_FX_BASE + 0x1e]: { name: 'Slide Up', meaning: 'raises the pitch by the value on every tick of the row' },
};

/** Grid glyph per 8 Voices effTyp: the editor's key letter, read by both pattern renderers. */
export const V8_EFFECT_GLYPH: Record<number, string> = Object.fromEntries(
  Object.keys(V8_EFFECTS).map((id) => [id, String.fromCharCode(Number(id) - V8_FX_BASE + 55)]),
);

/** Grid id of a typed effect letter (base 36): a command of this player in an 8 Voices song, else unchanged. */
export function voices8TypedEffect(sourceFormat: string | undefined, effTyp: number): number {
  return sourceFormat === '8 Voices' && V8_EFFECTS[V8_FX_BASE + effTyp] ? V8_FX_BASE + effTyp : effTyp;
}

/** An 8 Voices command as a 3-char grid token, or null for any other effect. */
export function voices8EffectToString(effTyp: number, eff: number): string | null {
  const glyph = V8_EFFECT_GLYPH[effTyp];
  if (glyph === undefined) return null;
  return `${glyph}${(eff & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}
