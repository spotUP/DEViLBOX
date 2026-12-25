/**
 * cmfEffectGlyphs.ts - Creative Music File (.cmf) private effect ids and glyphs: the bytes a note is played with that are
 * neither its note nor its instrument. The ids are in the GLOBAL space every format's display path shares
 * (xmEffectToString + TrackerGLRenderer + TrackerCanvas2DRenderer): 0x518..0x51E and 0x52B..0x52E.
 * HSC-Tracker (.hsc, hscGrid.ts) shows its effect byte with HSC_EFFECT.
 * Visual Composer songs (.rol, rolGrid.ts) show channelVolume, bendHigh, bendLow (0000-7F7F is 0 to 2 times the player's pitch
 * variation), noteByte and the tempo pair.
 * LucasArts AdLib songs (.laa, lucasGrid.ts) show velocity, noteByte and keyOff too, and channelVolume.
 * Ken Silverman songs (.ksm, ksmGrid.ts) show velocity (01 normal, 02 quieter, 03 louder) and channelVolume (the volume of the track, 00-3F).
 * Bob's Adlib Music songs (.bam, bamGrid.ts) show noteByte and keyOff.
 *
 * ZERO imports on purpose - imported by the renderer workers.
 */
export const CMF_FX = {
  /** Velocity of a drum, 01-7F: its level. The player plays every other note at the instrument's own level. */
  velocity: 0x518,
  /** Pitch bend of the MIDI channel, 7 bits each: high byte (40 = none) and low byte; 0000-7F7F is -1 to +1 semitone. */
  bendHigh: 0x519,
  bendLow: 0x51a,
  /** Controllers 68 and 69: the channel tuned up or down, in 1/256 semitone. */
  tuneUp: 0x51b,
  tuneDown: 0x51c,
  /** The stored note byte of a note above the grid and the chip. */
  noteByte: 0x51d,
  /** The note ends in the same player step it starts in. */
  keyOff: 0x51e,
  /** LucasArts: the volume (controller 7, 00-7F) of the MIDI channel when the note starts. */
  channelVolume: 0x52b,
  /** Visual Composer: the tempo multiplier from here on, whole part and 1/256 part (01 00 = the song's own tempo). */
  tempoWhole: 0x52d,
  tempoPart: 0x52e,
} as const;

/** HSC-Tracker: the whole effect byte; its high digit is the command, so 1x, Fx and the rest are read from the two digits. */
export const HSC_EFFECT = 0x52c;

export const CMF_EFFECT_GLYPH: Record<number, string> = {
  [CMF_FX.velocity]: 'V',
  [CMF_FX.bendHigh]: 'B',
  [CMF_FX.bendLow]: 'C',
  [CMF_FX.tuneUp]: 'U',
  [CMF_FX.tuneDown]: 'D',
  [CMF_FX.noteByte]: 'N',
  [CMF_FX.keyOff]: 'K',
  [CMF_FX.channelVolume]: 'L',
  [HSC_EFFECT]: 'H',
  [CMF_FX.tempoWhole]: 'T',
  [CMF_FX.tempoPart]: 'M',
};

/** A Creative Music File private effect as a 3-char grid token, or null outside the block. */
export function cmfEffectToString(effTyp: number, eff: number): string | null {
  const glyph = CMF_EFFECT_GLYPH[effTyp];
  if (glyph === undefined) return null;
  return `${glyph}${(eff & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}
