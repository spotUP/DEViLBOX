/**
 * upRoughTingSynths.ts - the synth pads of Up Rough Ting: ten sounds of our own and two plain voices, each a patch of the
 * Hybrid's subtractive voice. Block 3 of the core (UR_BLOCK_SYNTH), one index per preset.
 *
 * The two tables below repeat up-rough-ting/core/ur_synths.h; upRoughTingSynthsHeader.test.ts holds them to it.
 */
import { HYBRID_FIRST_WAVETABLE, HYBRID_PARAMS, HYBRID_WAVE_GENERATORS, type HybridWavetable } from '../amigahybrid/amigaHybridParams';
import { UP_ROUGH_TING_BLOCKS, UP_ROUGH_TING_PARAMS, type UpRoughTingConfig, type UpRoughTingParam } from './upRoughTingParams';

/** Presets 1 to 12, in the order of ur_synth_starts. 11 and 12 are the plain voice, for sounds of your own. */
export const TING_SYNTH_NAMES: readonly string[] = [
  'Rust Bass', 'Rubber Bass', 'Wide Lead', 'Wire Acid', 'Hollow Lead', 'Tin Pluck', 'Floor Drop', 'Slow Siren', 'Two Tone Siren', 'Dub Siren', 'Plain Voice 1', 'Plain Voice 2',
];

/** [low, high, start] of the 48 patch bytes: UR_PATCH_RANGES of up-rough-ting/core/ur_synths.h. */
export const TING_SYNTH_RANGES: readonly (readonly [number, number, number])[] = [
  [0, 255, 255], [0, 255, 128], [-128, 127, 0], [-128, 127, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0],
  [0, 255, 0], [0, 255, 0], [0, 255, 255], [0, 255, 0], [0, 7, 0], [0, 8, 0], [0, 255, 128], [0, 4, 0],
  [-128, 127, 0], [-128, 127, 0], [0, 255, 255], [0, 255, 0], [0, 2, 0], [0, 255, 255], [0, 255, 0], [-128, 127, 0],
  [0, 255, 0], [0, 255, 0], [0, 255, 255], [0, 255, 0], [0, 255, 0], [0, 255, 0], [0, 255, 0], [0, 3, 0],
  [0, 255, 0], [0, 255, 0], [0, 255, 0], [-128, 127, 0], [0, 255, 0], [1, 7, 1], [0, 100, 0], [0, 255, 0],
  [0, 255, 0], [0, 255, 0], [-128, 127, 0], [0, 255, 0], [0, 255, 0], [0, 255, 0], [-128, 127, 0], [0, 255, 0],
];
/** [preset from 0, control number, value]: what each of the ten sounds changes in the plain voice, ur_synth_starts of the same file. */
export const TING_SYNTH_STARTS: readonly (readonly [number, number, number])[] = [
  [0, 0, 230], [0, 2, -24], [0, 12, 3], [0, 13, 0], [0, 15, 0], [0, 16, 12], [0, 17, 6], [0, 18, 120], [0, 21, 105], [0, 22, 50], [0, 23, 40], [0, 25, 60], [0, 26, 60], [0, 11, 20], [0, 52, 31], [0, 53, 50], [0, 48, 60],
  [1, 0, 180], [1, 2, -24], [1, 12, 2], [1, 13, 1], [1, 14, 100], [1, 21, 80], [1, 22, 130], [1, 23, 75], [1, 25, 45], [1, 26, 20], [1, 9, 110], [1, 10, 150], [1, 11, 18], [1, 52, 31], [1, 53, 32],
  [2, 0, 255], [2, 12, 2], [2, 13, 0], [2, 37, 5], [2, 38, 28], [2, 39, 170], [2, 21, 175], [2, 22, 20], [2, 28, 90], [2, 8, 8], [2, 11, 55], [2, 52, 31], [2, 53, 24],
  [3, 0, 120], [3, 2, -12], [3, 12, 6], [3, 13, 0], [3, 19, 25], [3, 29, 90], [3, 21, 95], [3, 22, 170], [3, 23, 80], [3, 25, 62], [3, 26, 0], [3, 11, 15], [3, 52, 31], [3, 53, 32],
  [4, 0, 200], [4, 12, 2], [4, 13, 1], [4, 31, 1], [4, 30, 90], [4, 34, 110], [4, 21, 170], [4, 22, 40], [4, 28, 80], [4, 8, 6], [4, 11, 40], [4, 52, 31], [4, 53, 45],
  [5, 0, 210], [5, 12, 1], [5, 13, 3], [5, 15, 3], [5, 16, 19], [5, 18, 40], [5, 40, 90], [5, 9, 80], [5, 10, 0], [5, 11, 60], [5, 52, 22], [5, 53, 9],
  [6, 0, 200], [6, 2, -24], [6, 12, 4], [6, 13, 3], [6, 29, 50], [6, 35, 40], [6, 36, 35], [6, 9, 100], [6, 10, 0], [6, 11, 70], [6, 52, 9], [6, 53, 27],
  [7, 0, 230], [7, 13, 2], [7, 31, 0], [7, 30, 80], [7, 32, 255], [7, 8, 20], [7, 11, 70], [7, 49, 700], [7, 50, 50], [7, 52, 2], [7, 53, 42],
  [8, 0, 220], [8, 12, 2], [8, 13, 1], [8, 21, 190], [8, 31, 3], [8, 30, 122], [8, 32, 144], [8, 11, 40], [8, 49, 500], [8, 50, 40], [8, 52, 2], [8, 53, 42],
  [9, 0, 255], [9, 2, 5], [9, 12, 2], [9, 13, 0], [9, 21, 180], [9, 22, 90], [9, 31, 2], [9, 30, 165], [9, 32, 255], [9, 11, 60], [9, 49, 1200], [9, 50, 40], [9, 52, 2], [9, 53, 42],
];

/** The sections of the patch, by the group of a Hybrid row. */
export const TING_SYNTH_GROUPS: Record<string, string> = {
  voice: 'Voice', oscillator1: 'Oscillator 1', wavetable: 'Wavetable', oscillator2: 'Oscillator 2', phaseModulation: 'Phase modulation', unison: 'Unison', pitch: 'Pitch',
  filter: 'Filter', filterEnvelope: 'Filter envelope', drive: 'Drive', lfo: 'Low frequency oscillator', sends: 'Sends', amplitude: 'Amplitude envelope', vowel: 'Vowel',
  pad: 'Pad',
};

/** UR_PATCH of ur_core.h: the six controls of the table (Age, pressure, Knob X, Knob Y) come after the patch bytes. */
const PATCH_BYTES = 48;
const NO_SEND = 'the Effect Send of the group sends a synth pad to the effects';
const UNUSED: Record<string, string> = {
  sendDelay1: NO_SEND, sendDelay2: NO_SEND, sendReverb: NO_SEND, sendChorus: NO_SEND,
};

export interface TingSynthControl extends UpRoughTingParam {
  /** the number the core knows the control by; the three switches share number 12 */
  id: number;
  /** a switch: its bit in control 12 */
  bit?: number;
  group: string;
  /** why the control changes nothing in the sound; such a control is shown, and cannot be turned */
  unused?: string;
}

/** Oscillator 1 by name: its waves, then the wavetables of up-rough-ting/core/ur_waves.h. Position and its two amounts move only a wavetable. */
const waveOptions = (options: readonly string[]): readonly string[] => [...options.slice(0, HYBRID_FIRST_WAVETABLE), ...HYBRID_WAVE_GENERATORS.map((g) => g.label)];
/** The wavetable a value of Oscillator 1 Wave plays, undefined = one of the plain waves. */
const tables = new Map<number, HybridWavetable>();
export function tingWavetable(wave: number): HybridWavetable | undefined {
  const made = HYBRID_WAVE_GENERATORS[wave - HYBRID_FIRST_WAVETABLE];
  if (made && !tables.has(wave)) tables.set(wave, made.make());
  return tables.get(wave);
}
const patch: TingSynthControl[] = HYBRID_PARAMS[1].map((p) => {
  const [min, max, def] = p.bit === undefined ? TING_SYNTH_RANGES[p.offset] : [0, 1, 0];
  return {
    key: p.key, label: p.label, min, max, def, unit: String(p.unit), id: p.offset, group: p.group,
    ...(p.options && { options: (p.key === 'oscillator1Wave' ? waveOptions(p.options) : p.options).slice(0, max - min + 1) }), ...(p.bit !== undefined && { bit: p.bit }), ...(UNUSED[p.key] && { unused: UNUSED[p.key] }),
  };
});
const extra: TingSynthControl[] = UP_ROUGH_TING_PARAMS.synth.map((p, i) => ({ ...p, id: PATCH_BYTES + i, group: 'pad', ...(UNUSED[p.key] && { unused: UNUSED[p.key] }) }));
/** A control with its section, as Knob X and Knob Y name it: 'Filter: Cutoff'. */
const fullName = (c: TingSynthControl): string => (c.group === 'pad' || c.label.startsWith(TING_SYNTH_GROUPS[c.group]) ? c.label : `${TING_SYNTH_GROUPS[c.group]}: ${c.label}`);
/** What Knob X and Knob Y can move: the patch rows in their order, then Age and the three pressure amounts. The value is the place in this list. */
const places = [...patch, ...extra.filter((c) => !c.key.startsWith('knob'))].map(fullName);

/** Every control of a synth preset: the patch in the order of HYBRID_PARAMS, then the six of the table. */
export const TING_SYNTH_CONTROLS: readonly TingSynthControl[] = [...patch, ...extra.map((c) => (c.key.startsWith('knob') ? { ...c, options: places } : c))];

export const tingSynthControl = (key: string): TingSynthControl | undefined => TING_SYNTH_CONTROLS.find((c) => c.key === key);

/** The control Knob X ('knobX') or Knob Y ('knobY') of a preset moves. */
export const tingSynthKnob = (config: UpRoughTingConfig, preset: number, knob: 'knobX' | 'knobY'): TingSynthControl =>
  TING_SYNTH_CONTROLS[tingSynthValue(config, preset, knob)] ?? TING_SYNTH_CONTROLS[0];

/** The values each preset starts with, by key: the plain voice with what the sound changes. Sending the plain voice instead would erase the ten sounds. */
const starts: Record<string, number>[] = Array.from({ length: UP_ROUGH_TING_BLOCKS.synth }, () => Object.fromEntries(TING_SYNTH_CONTROLS.map((c) => [c.key, c.def])));
for (const [preset, id, value] of TING_SYNTH_STARTS) {
  for (const c of TING_SYNTH_CONTROLS) if (c.id === id) starts[preset][c.key] = c.bit === undefined ? value : value >> c.bit & 1;
}

/** `preset` from 0. What the instrument stores for the control, or what the preset starts with. */
export function tingSynthValue(config: UpRoughTingConfig, preset: number, key: string): number {
  return config.synth?.[preset]?.[key] ?? starts[preset]?.[key] ?? 0;
}

/** Every control of every preset for the core: [preset from 0, control number, value]. The three switches travel as one number. */
export function tingSynthValues(config: UpRoughTingConfig): [index: number, id: number, value: number][] {
  return starts.flatMap((_, preset) => {
    const byId = new Map<number, number>();
    for (const c of TING_SYNTH_CONTROLS) {
      const stored = tingSynthValue(config, preset, c.key);
      const value = Number.isFinite(stored) ? Math.min(c.max, Math.max(c.min, Math.round(stored))) : c.def;
      byId.set(c.id, c.bit === undefined ? value : (byId.get(c.id) ?? 0) | value << c.bit);
    }
    return [...byId].sort((a, b) => a[0] - b[0]).map(([id, value]): [number, number, number] => [preset, id, value]);
  });
}

/** The synth sounds in the sound list take the numbers after the samples (1 to 999): 1000 is preset 1. */
export const TING_FIRST_SYNTH_NUMBER = 1000;
