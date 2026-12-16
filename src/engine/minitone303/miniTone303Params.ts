/**
 * miniTone303Params.ts - the Mini-Tone TB-303 engine parameter table (eng_tb303.c by Stephane Schmitz, Mini-Tone open
 * firmware, GPL-3.0). Index = the shim's param enum in minitone303-wasm/src/minitone303_shim.c: P_E0..P_E7 are the
 * engine edits (tb303_params in eng_tb303.c), then the voice-host params of core.h (amp ADSR, glide, legato).
 * Every value is the firmware's raw 0..127 knob. Single source for the config, the knobs, the MIDI routes, the
 * presets and the curve models.
 */

export interface MiniTone303ParamInfo {
  /** config key and the `miniTone303.<id>` paramKey */
  id: string;
  label: string;
  lo: number;
  hi: number;
  def: number;
  /** 0 = continuous, n = n choices (2 = on/off switch) */
  steps: number;
}

export const MINITONE303_PARAMS: readonly MiniTone303ParamInfo[] = [
  { id: 'wave', label: 'Wave', lo: 0, hi: 1, def: 0, steps: 2 },
  { id: 'cutoff', label: 'Cutoff', lo: 0, hi: 127, def: 50, steps: 128 },
  { id: 'resonance', label: 'Resonance', lo: 0, hi: 127, def: 80, steps: 128 },
  { id: 'envMod', label: 'Envelope Mod', lo: 0, hi: 127, def: 80, steps: 128 },
  { id: 'decay', label: 'Decay', lo: 0, hi: 127, def: 80, steps: 128 },
  { id: 'accent', label: 'Accent', lo: 0, hi: 127, def: 100, steps: 128 },
  { id: 'drive', label: 'Drive', lo: 0, hi: 127, def: 0, steps: 128 },
  { id: 'pulseWidth', label: 'Pulse Width', lo: 0, hi: 127, def: 64, steps: 128 },
  { id: 'attack', label: 'Attack', lo: 0, hi: 127, def: 0, steps: 128 },
  { id: 'ampDecay', label: 'Amp Decay', lo: 0, hi: 127, def: 60, steps: 128 },
  { id: 'sustain', label: 'Sustain', lo: 0, hi: 127, def: 127, steps: 128 },
  { id: 'release', label: 'Release', lo: 0, hi: 127, def: 25, steps: 128 },
  { id: 'glide', label: 'Glide', lo: 0, hi: 127, def: 0, steps: 128 },
  { id: 'legato', label: 'Legato Slide', lo: 0, hi: 1, def: 1, steps: 2 },
];

export const MINITONE303_WAVES = ['Saw', 'Square'] as const;

export type MiniTone303Config = Record<string, number>;

export const DEFAULT_MINITONE303: MiniTone303Config = Object.fromEntries(MINITONE303_PARAMS.map((p) => [p.id, p.def]));

export const miniTone303ParamIndex = (id: string): number => MINITONE303_PARAMS.findIndex((p) => p.id === id);
export const miniTone303Param = (id: string): MiniTone303ParamInfo | undefined => MINITONE303_PARAMS.find((p) => p.id === id);
