/**
 * Mutable Instruments Clouds and Warps: parameter tables, defaults and presets.
 * The table order is the WASM parameter id (clouds-warps-wasm/src/{clouds,warps}_unit.cc). The tables feed the
 * effect class, the registry, the editors, the faceplates and the MIDI routes.
 * Inventory: thoughts/shared/research/{clouds,warps}-parameter-audit-2026-12-23.md.
 */
export interface MutableParam<K extends string = string> {
  key: K;
  label: string;
  min: number;
  max: number;
  def: number;
  /** whole numbers only: a switch, a mode or a memory number */
  step?: true;
}

const table = <K extends string>(params: readonly MutableParam<K>[]) => params;

export const CLOUDS_PARAMS = table([
  { key: 'position', label: 'Position', min: 0, max: 1, def: 0.5 },
  { key: 'size', label: 'Size', min: 0, max: 1, def: 0.5 },
  { key: 'pitch', label: 'Pitch', min: -24, max: 24, def: 0 },
  // Granular mode makes no grains at 0.5 (noon), so the default sits above it.
  { key: 'density', label: 'Density', min: 0, max: 1, def: 0.7 },
  { key: 'texture', label: 'Texture', min: 0, max: 1, def: 0.5 },
  { key: 'dryWet', label: 'Dry/Wet', min: 0, max: 1, def: 0.5 },
  { key: 'stereoSpread', label: 'Stereo Spread', min: 0, max: 1, def: 0.3 },
  { key: 'feedback', label: 'Feedback', min: 0, max: 1, def: 0 },
  { key: 'reverb', label: 'Reverb', min: 0, max: 1, def: 0.2 },
  { key: 'freeze', label: 'Freeze', min: 0, max: 1, def: 0, step: true },
  { key: 'trigger', label: 'Trigger', min: 0, max: 1, def: 0, step: true },
  { key: 'playbackMode', label: 'Playback Mode', min: 0, max: 3, def: 0, step: true },
  { key: 'quality', label: 'Quality', min: 0, max: 3, def: 0, step: true },
  { key: 'transpose', label: 'Transpose', min: -24, max: 24, def: 0, step: true },
  { key: 'inputGain', label: 'Input Gain', min: 0, max: 2, def: 1 },
  { key: 'memory', label: 'Memory', min: 0, max: 3, def: 0, step: true },
  { key: 'save', label: 'Save', min: 0, max: 1, def: 0, step: true },
  { key: 'load', label: 'Load', min: 0, max: 1, def: 0, step: true },
] as const);

export const WARPS_PARAMS = table([
  { key: 'algorithm', label: 'Algorithm', min: 0, max: 1, def: 0.25 },
  { key: 'timbre', label: 'Timbre', min: 0, max: 1, def: 0.5 },
  { key: 'level1', label: 'Level 1', min: 0, max: 1, def: 0.5 },
  { key: 'level2', label: 'Level 2', min: 0, max: 1, def: 0.7 },
  { key: 'carrierShape', label: 'Internal Oscillator', min: 0, max: 3, def: 1, step: true },
  { key: 'frequencyShifter', label: 'Frequency Shifter', min: 0, max: 1, def: 0, step: true },
  { key: 'transpose', label: 'Transpose', min: -24, max: 24, def: 0, step: true },
  { key: 'inputRouting', label: 'Input Routing', min: 0, max: 1, def: 0, step: true },
  { key: 'outputRouting', label: 'Output Routing', min: 0, max: 2, def: 0, step: true },
] as const);

export type CloudsParamKey = (typeof CLOUDS_PARAMS)[number]['key'];
export type WarpsParamKey = (typeof WARPS_PARAMS)[number]['key'];

const defaultsOf = <K extends string>(params: readonly MutableParam<K>[]): Record<K, number> =>
  Object.fromEntries(params.map((p) => [p.key, p.def])) as Record<K, number>;

export const getCloudsDefaults = (): Record<CloudsParamKey, number> => defaultsOf<CloudsParamKey>(CLOUDS_PARAMS);
export const getWarpsDefaults = (): Record<WarpsParamKey, number> => defaultsOf<WarpsParamKey>(WARPS_PARAMS);

/** A 0..1 controller value in the range of the parameter. */
export const fromNormalized = (p: MutableParam, n: number): number => {
  const v = p.min + n * (p.max - p.min);
  return p.step ? Math.round(v) : v;
};

export const CLOUDS_MODES = ['Granular', 'Stretch', 'Looping Delay', 'Spectral'] as const;
export const CLOUDS_QUALITIES = [
  '16-bit Stereo, 1 Second', '16-bit Mono, 2 Seconds', '8-bit Stereo, 4 Seconds', '8-bit Mono, 8 Seconds',
] as const;
export const CLOUDS_MEMORIES = ['Memory 1', 'Memory 2', 'Memory 3', 'Memory 4'] as const;
/** The four functions of the BLEND knob, in the order of the MODE button. */
export const CLOUDS_BLEND = ['dryWet', 'stereoSpread', 'feedback', 'reverb'] as const satisfies readonly CloudsParamKey[];

export const WARPS_CARRIERS = ['Off (Carrier Input)', 'Sine', 'Triangle', 'Sawtooth'] as const;
/** What the same button gives in the vocoder zone. */
export const WARPS_VOCODER_CARRIERS = ['Off (Carrier Input)', 'Sawtooth', 'Pulse', 'Noise'] as const;
export const WARPS_ALGORITHMS = [
  'Crossfade', 'Crossfolding', 'Diode Ring Modulation', 'Digital Ring Modulation', 'Bitwise XOR',
  'Comparison and Rectification', 'Vocoder', 'Vocoder', 'Vocoder',
] as const;
export const WARPS_INPUTS = ['Stereo Effect', 'Left Carrier, Right Modulator'] as const;
export const WARPS_OUTPUTS = ['Modulator Output', 'Auxiliary Output', 'Left Modulator, Right Auxiliary'] as const;

export const CLOUDS_PRESETS: { name: string; params: Partial<Record<CloudsParamKey, number>> }[] = [
  { name: 'Soft Cloud', params: { position: 0.3, size: 0.7, density: 0.8, texture: 0.7, dryWet: 0.5, stereoSpread: 0.8, reverb: 0.4 } },
  { name: 'Octave Shimmer', params: { position: 0.2, size: 0.75, pitch: 12, density: 0.85, texture: 0.8, dryWet: 0.45, stereoSpread: 0.7, feedback: 0.4, reverb: 0.6 } },
  { name: 'Sub Octave Dust', params: { position: 0.4, size: 0.4, pitch: -12, density: 0.3, texture: 0.4, dryWet: 0.5, stereoSpread: 0.5, reverb: 0.3 } },
  { name: 'Regular Grains', params: { position: 0.1, size: 0.25, density: 0.25, texture: 0.2, dryWet: 0.6, stereoSpread: 0.6, reverb: 0.15 } },
  { name: 'Time Stretch', params: { playbackMode: 1, position: 0.5, size: 0.6, density: 0.6, texture: 0.5, dryWet: 0.6, reverb: 0.25 } },
  { name: 'Looping Delay', params: { playbackMode: 2, position: 0.4, size: 0.5, density: 0.3, texture: 0.6, dryWet: 0.45, stereoSpread: 0.3, feedback: 0.5, reverb: 0.2 } },
  { name: 'Reverse Pitch Delay', params: { playbackMode: 2, position: 0.6, size: 0.35, pitch: 7, density: 0.5, texture: 0.7, dryWet: 0.4, stereoSpread: 0.5, feedback: 0.35, reverb: 0.35 } },
  { name: 'Spectral Wash', params: { playbackMode: 3, position: 0.3, size: 0.5, density: 0.7, texture: 0.5, dryWet: 0.6, feedback: 0.2, reverb: 0.5 } },
  { name: 'Spectral Warp', params: { playbackMode: 3, position: 0.6, size: 0.8, density: 0.4, texture: 0.2, dryWet: 0.7, reverb: 0.3 } },
  { name: 'Eight Second Tape', params: { quality: 3, position: 0.8, size: 0.6, density: 0.75, texture: 0.6, dryWet: 0.5, feedback: 0.3, reverb: 0.3 } },
];

export const WARPS_PRESETS: { name: string; params: Partial<Record<WarpsParamKey, number>> }[] = [
  { name: 'Oscillator Crossfade', params: { algorithm: 0, timbre: 0.3, level1: 0.4, level2: 0.7 } },
  { name: 'Sine Folder', params: { algorithm: 0.125, timbre: 0.5, level1: 0.35, level2: 0.75 } },
  { name: 'Diode Ring', params: { algorithm: 0.25, timbre: 0.5, level1: 0.55, level2: 0.75, carrierShape: 1 } },
  { name: 'Digital Ring', params: { algorithm: 0.375, timbre: 0.6, level1: 0.7, level2: 0.7, carrierShape: 2 } },
  { name: 'Broken Logic', params: { algorithm: 0.5, timbre: 0.5, level1: 0.4, level2: 0.7, carrierShape: 3 } },
  { name: 'Octave Rectifier', params: { algorithm: 0.625, timbre: 0.6, level1: 0.45, level2: 0.8, carrierShape: 1 } },
  { name: 'Sawtooth Vocoder', params: { algorithm: 0.85, timbre: 0.5, level1: 0.4, level2: 0.8, carrierShape: 1 } },
  { name: 'Whisper Vocoder', params: { algorithm: 0.9, timbre: 0.6, level1: 0.5, level2: 0.85, carrierShape: 3 } },
  { name: 'Self Folding', params: { algorithm: 0.125, timbre: 0.7, level1: 0.8, level2: 0.8, carrierShape: 0 } },
  { name: 'Slow Frequency Shift', params: { frequencyShifter: 1, algorithm: 0.62, timbre: 0, level1: 0.3, level2: 0.8, carrierShape: 1 } },
  { name: 'Barber Pole', params: { frequencyShifter: 1, algorithm: 0.56, timbre: 0, level1: 0.8, level2: 0.7, carrierShape: 1 } },
];
