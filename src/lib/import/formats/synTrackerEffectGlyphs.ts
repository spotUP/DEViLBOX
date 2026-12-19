/**
 * synTrackerEffectGlyphs.ts - the SynTracker command letters as grid effects.
 *
 * SINGLE SOURCE OF TRUTH for the effTyp of a SynTracker command. The module stores an ASCII letter; effTyp is a
 * GLOBAL id space shared by every format's display path, so the letter sits in its own block: 0x600 + the byte.
 * Letters and meanings: apply_effect in third-party/nuade/players/syntracker/syntracker.c. The player ignores every
 * other byte, so those have no glyph. ZERO imports on purpose - imported by the renderer workers.
 */
export const STK_FX_BASE = 0x600;

const letter = (c: string): number => STK_FX_BASE + c.charCodeAt(0);

export const STK_EFFECTS: Record<number, { name: string; meaning: string }> = {
  [letter('A')]: { name: 'Arpeggio', meaning: 'adds two notes: the low digit is the first semitone offset, the high digit the second' },
  [letter('B')]: { name: 'Position Jump', meaning: 'jumps to this song position; 00 goes to the next position' },
  [letter('D')]: { name: 'Slide Down', meaning: 'adds the value to the period once, down to the lowest note' },
  [letter('E')]: { name: 'Portamento', meaning: 'slides from this note to the next note of the voice' },
  [letter('F')]: { name: 'LED Filter', meaning: 'switches the Amiga low-pass filter' },
  [letter('G')]: { name: 'Volume Decay', meaning: 'lowers the volume on every tick; with no instrument on the row the volume restarts from full' },
  [letter('L')]: { name: 'Volume', meaning: 'sets the volume of the voice' },
  [letter('M')]: { name: 'Morph Speed', meaning: 'sets the speed of the waveform morph' },
  [letter('O')]: { name: 'Arpeggio Speed', meaning: 'sets the arpeggio speed; 00 is ignored' },
  [letter('S')]: { name: 'Speed', meaning: 'sets the ticks per row; 00 is ignored' },
  [letter('U')]: { name: 'Slide Up', meaning: 'subtracts the value from the period once, while the period stays at 57 or above' },
  [letter('V')]: { name: 'Vibrato', meaning: 'starts the vibrato: the high digit is the speed, the low digit the depth' },
};

/** Grid glyph per SynTracker effTyp: the letter of the module, read by both pattern renderers. */
export const STK_EFFECT_GLYPH: Record<number, string> = Object.fromEntries(
  Object.keys(STK_EFFECTS).map((id) => [id, String.fromCharCode(Number(id) - STK_FX_BASE)]),
);

/** A SynTracker command as a 3-char grid token, or null for any other effect. */
export function synTrackerEffectToString(effTyp: number, eff: number): string | null {
  const glyph = STK_EFFECT_GLYPH[effTyp];
  if (glyph === undefined) return null;
  return `${glyph}${(eff & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}
