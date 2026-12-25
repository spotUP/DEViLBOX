/**
 * adplugEffectGlyphs.ts - own effect ids and glyphs for the commands of AdPlug's shared module player (CmodPlayer, protrack.cpp:
 * AdLib Tracker 2, AMUSIC, BoomTracker, DeFy, Digital-FM, Faust, Mlat, Master Tracker, Surprise! Adlib Tracker) that have no
 * grid equal. The parameter is the player's own byte. The ids are in the GLOBAL space every format's display path shares
 * (xmEffectToString + TrackerGLRenderer + TrackerCanvas2DRenderer): 0x800 + the player's command number, 0x800..0x81F.
 *
 * ZERO imports on purpose - imported by the renderer workers.
 */
export const ADPLUG_FX = {
  /** Tempo in a unit that is not beats per minute (timer ticks per second), or in a song whose timer never changes. */
  tempo: 0x807,
  /** 9: high digit x 7 = carrier level, else low digit x 7 = modulator level. */
  operatorLevel: 0x809,
  /** 14: a sub-command without an Exy equal: 0y / 1y tremolo and vibrato depth of the chip, 3F retrigger, the rest ignored. */
  extended: 0x80e,
  /** 15: 00 ends the song, 20 and up is a tempo or nothing. */
  speedOrTempo: 0x80f,
  /** 18: 00 and 32 up is the tempo in timer ticks per second. */
  amusicTempo: 0x812,
  /** 19: a row lasts 32 ticks or more (F20 and up is a tempo in the grid). */
  longSpeed: 0x813,
  volumeSlide: 0x814,
  modulatorVolume: 0x815,
  carrierVolume: 0x816,
  /** 23 / 24: a slide of 16 or more steps, once per row (E1x and E2x hold up to 15). */
  slideUpOnce: 0x817,
  slideDownOnce: 0x818,
  /** 25: waveform of carrier (high digit) and modulator (low digit), F = unchanged. */
  waveform: 0x819,
  chipDepth: 0x81b,
  /** 28: high digit = steps up, low digit = steps down, one per tick. */
  countedSlide: 0x81c,
  /** 29: the row lasts this many ticks longer. */
  tickDelay: 0x81d,
  /** A command the player reads and does nothing with. */
  ignored: 0x81f,
} as const;

export const ADPLUG_EFFECT_GLYPH: Record<number, string> = {
  [ADPLUG_FX.tempo]: 'T',
  [ADPLUG_FX.operatorLevel]: 'V',
  [ADPLUG_FX.extended]: 'X',
  [ADPLUG_FX.speedOrTempo]: 'S',
  [ADPLUG_FX.amusicTempo]: 'P',
  [ADPLUG_FX.longSpeed]: 'Q',
  [ADPLUG_FX.volumeSlide]: 'R',
  [ADPLUG_FX.modulatorVolume]: 'M',
  [ADPLUG_FX.carrierVolume]: 'N',
  [ADPLUG_FX.slideUpOnce]: 'U',
  [ADPLUG_FX.slideDownOnce]: 'J',
  [ADPLUG_FX.waveform]: 'W',
  [ADPLUG_FX.chipDepth]: 'Y',
  [ADPLUG_FX.countedSlide]: 'G',
  [ADPLUG_FX.tickDelay]: 'Z',
  [ADPLUG_FX.ignored]: 'I',
};

/** An own command of AdPlug's module player as a 3-char grid token, or null outside the block. */
export function adplugEffectToString(effTyp: number, eff: number): string | null {
  const glyph = ADPLUG_EFFECT_GLYPH[effTyp];
  if (glyph === undefined) return null;
  return `${glyph}${(eff & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}
