/**
 * Monk Vocal Synth parameter table: index order = the P_* enum in monk-wasm/src/monk_shim.c. Values are engine
 * integers: Unison is the voice count 1..10, every other parameter is 0..10000 for the upstream normalized 0..1.
 * Labels and defaults follow the upstream plugin controller (JonET/monksynth, plugins/vst3/source/controller.cpp);
 * "Breath" is the aspiration noise, "Head Size" the formant scale.
 * Append only: saved instruments store values by index.
 */

export type MonkGroup = 'voice' | 'pitch' | 'envelope' | 'unison' | 'delay' | 'output';

export interface MonkParamDef {
  key: string;
  label: string;
  group: MonkGroup;
  min: number;
  max: number;
  def: number;
}

const p = (key: string, label: string, group: MonkGroup, def = 0, min = 0, max = 10000): MonkParamDef =>
  ({ key, label, group, min, max, def });

export const MONK_PARAMS: readonly MonkParamDef[] = [
  p('vowel', 'Vowel', 'voice', 5000),
  p('head_size', 'Head Size', 'voice', 5000),
  p('glide', 'Glide', 'pitch', 5000),
  p('vibrato', 'Vibrato', 'pitch'),
  p('vibrato_rate', 'Vibrato Rate', 'pitch', 5000),
  p('breath', 'Breath', 'voice', 5000),
  p('attack', 'Attack', 'envelope'),
  p('decay', 'Decay', 'envelope'),
  p('sustain', 'Sustain', 'envelope', 10000),
  p('release', 'Release', 'envelope'),
  p('unison', 'Unison Voices', 'unison', 1, 1, 10),
  p('unison_detune', 'Unison Detune', 'unison'),
  p('voice_spread', 'Voice Spread', 'unison'),
  p('delay_mix', 'Delay Mix', 'delay', 8000),
  p('delay_rate', 'Delay Rate', 'delay', 5000),
  p('level', 'Level', 'output', 10000),
  p('pitch_bend', 'Pitch Bend', 'pitch', 5000),
];

export const MONK_NUM_PARAMS = MONK_PARAMS.length;

export const monkParamIndex = (key: string): number => MONK_PARAMS.findIndex(d => d.key === key);

export interface MonkConfig {
  /** Engine integers, index order = MONK_PARAMS */
  params: number[];
  /** Singer preset last loaded (-1 = none); the values live in params */
  preset: number;
}

export const DEFAULT_MONK: MonkConfig = {
  params: MONK_PARAMS.map(d => d.def),
  preset: -1,
};

export const clampMonkParam = (index: number, value: number): number => {
  const d = MONK_PARAMS[index];
  return Math.min(d.max, Math.max(d.min, Math.round(value)));
};

/** Engine units of a table value, as monk_shim.c maps them (seconds, cents, semitones) */
export const monkEngineValue = (key: string, value: number): number => {
  const v = value / 10000;
  switch (key) {
    case 'attack': case 'decay': case 'release': return v * 5;
    case 'unison': return value;
    case 'unison_detune': return v * 50;
    case 'voice_spread': return v * 0.5;
    case 'pitch_bend': return (v - 0.5) * 24;
    default: return v;
  }
};
