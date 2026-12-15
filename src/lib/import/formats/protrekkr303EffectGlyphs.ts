/**
 * ProTrekkr track commands that drive the two built-in 303 units (protrekkr-wasm replay.cpp: Fire303 2841-2852,
 * live303 6610-6745). They sit in any track's effect columns; odd numbers drive unit 1, even numbers unit 2.
 * Single source for the 303 channel mirror (engine/protrekkr/protrekkr303Projection.ts) and the effect help topic.
 */
export const PTK303_FX_BASE = 0x31;

const KNOBS = ['fire pattern', 'cutoff', 'resonance', 'env mod', 'decay', 'accent', 'tune', 'scale', 'volume'] as const;
const MEANINGS = [
  '00 = the selected 303 pattern, A1-A8 / B1-B8 / C1-C8 / D1-D8 = bank and pattern; the firing track becomes the unit\'s home track',
  'cutoff = value / 2', 'resonance = value / 2', 'env mod = value / 2', 'decay = value / 2', 'accent = value / 2',
  'tune = value / 2', 'rows per 303 step, 1-16', 'volume = value / 255 (ramped)',
] as const;

/** Names in id order from 0x31: unit 1 and unit 2 of each knob in turn. */
export const PTK303_EFFECT_NAMES: readonly string[] = KNOBS.flatMap((k) => [`303 unit 1 ${k}`, `303 unit 2 ${k}`]);
export const ptk303EffectMeaning = (effTyp: number): string | undefined => MEANINGS[(effTyp - PTK303_FX_BASE) >> 1];
/** The grid writes ProTrekkr numbers as hex (effectNotation 'furnace'). */
export const PTK303_EFFECT_GLYPH: Record<number, string> = Object.fromEntries(
  PTK303_EFFECT_NAMES.map((_, i) => [PTK303_FX_BASE + i, (PTK303_FX_BASE + i).toString(16).toUpperCase()]));

/** The unit (0 or 1) a command drives, or -1 when it is not a 303 command. */
export const ptk303CommandUnit = (effTyp: number): number =>
  effTyp >= PTK303_FX_BASE && effTyp < PTK303_FX_BASE + PTK303_EFFECT_NAMES.length ? (effTyp - PTK303_FX_BASE) & 1 : -1;

/** DB303 per-row columns and the unit-1 command each one is (unit 2 = +1). */
export const PTK303_LANE_COMMANDS = [['cutoff', 0x33], ['resonance', 0x35], ['envMod', 0x37]] as const;
