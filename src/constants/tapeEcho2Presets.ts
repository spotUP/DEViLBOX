/**
 * Tape Echo 2 factory presets, transcribed from upstream
 * juce-wasm/tape-echo2/ported/dpf-plugin/TapeEchoParams.hpp (kFactoryPresets,
 * Dusk Audio Tape Echo 2 via athousanddetails/schwung-tape-echo2, GPL-3.0).
 * Upstream field order: mode, rate, intensity, echo, reverb, bass, treble,
 * input, wow, dry, (sync, division: skipped), age (0/.5/1 -> 0/1/2 here),
 * then optional outputVolume, echoPan, reverbPan (defaults 0.5). inputSend
 * and mix are upstream defaults (On, 0.5) for every preset.
 */
/**
 * Tape Echo 2 parameters, in WASM id order (must match
 * juce-wasm/tape-echo2/TapeEcho2Effect.cpp). Values are the DSP's own units:
 * mode 1-12, bass/treble -1..1, tapeAge 0 New / 1 Used / 2 Old, toggles 0/1,
 * everything else 0..1. Defaults are the upstream Move shell defaults.
 */
export const TAPE_ECHO_2_PARAMS = [
  { key: 'mode',         min: 1,  max: 12, def: 3 },
  { key: 'repeatRate',   min: 0,  max: 1,  def: 0.414888 },
  { key: 'intensity',    min: 0,  max: 1,  def: 0.44 },
  { key: 'echoLevel',    min: 0,  max: 1,  def: 1 },
  { key: 'reverbLevel',  min: 0,  max: 1,  def: 0.35 },
  { key: 'dryLevel',     min: 0,  max: 1,  def: 1 },
  { key: 'bass',         min: -1, max: 1,  def: 0 },
  { key: 'treble',       min: -1, max: 1,  def: 0 },
  { key: 'inputGain',    min: 0,  max: 1,  def: 0.5 },
  { key: 'wowFlutter',   min: 0,  max: 1,  def: 0 },
  { key: 'tapeAge',      min: 0,  max: 2,  def: 1 },
  { key: 'outputVolume', min: 0,  max: 1,  def: 0.5 },
  { key: 'echoPan',      min: 0,  max: 1,  def: 0.5 },
  { key: 'reverbPan',    min: 0,  max: 1,  def: 0.5 },
  { key: 'inputSend',    min: 0,  max: 1,  def: 1 },
  { key: 'mix',          min: 0,  max: 1,  def: 0.5 },
  { key: 'pingPong',     min: 0,  max: 1,  def: 0 },
  { key: 'stereoWidth',  min: 0,  max: 1,  def: 0 },
] as const;

export type TapeEcho2ParamKey = typeof TAPE_ECHO_2_PARAMS[number]['key'];

export function getTapeEcho2Defaults(): Record<TapeEcho2ParamKey, number> {
  return Object.fromEntries(TAPE_ECHO_2_PARAMS.map((p) => [p.key, p.def])) as Record<TapeEcho2ParamKey, number>;
}


export interface TapeEcho2Preset {
  name: string;
  params: Partial<Record<TapeEcho2ParamKey, number>>;
}

type Row = [string, number, number, number, number, number, number, number, number, number, number, number, number?, number?, number?];

// name, mode, rate, int, echo, rev, bass, treb, input, wow, dry, age(0..1), out, echoPan, revPan
const ROWS: Row[] = [
  ['Default',            1, 0,          0,          0.5,        0,          0,           0,           0.5,        0, 1, 0.5],
  ['Slapback Vocal',     1, 0.45498657, 0.42501831, 1,          0,          0.11999512,  -0.08996582, 0.51000977, 0, 1, 0.5, 0.48663175, 0.5, 0.49499512],
  ['Rockabilly Guitar',  1, 1,          0.28646851, 1,          0,          -0.42553711, -0.5925293,  0.5,        0, 1, 0.5, 0.50108422, 0.5, 0.51315308],
  ['Classic Tape Echo',  6, 0.50497437, 0.39001465, 0.28500366, 0,          0.01000977,  0.02001953,  0.51000977, 0, 1, 0.5, 0.47127065],
  ['Dub Throw',          6, 1,          0.52313232, 1,          0,          -0.42553711, -0.5925293,  0.5,        0, 1, 0.5, 0.46571655, 0.5, 0.51315308],
  ['Synced 1/8 Dub',     6, 0.3999939,  0.43499756, 0.11499023, 0.04000854, 0,           0,           0.29000854, 0, 1, 0.5, 0.66342163],
  ['Multi-Head Bounce',  9, 0.53500366, 0.48001099, 0.5,        0.25997925, 0.66998291,  0,           0.5,        0, 1, 0,   0.49356983, 1.0],
  ['Orbital Echo',       8, 0.3999939,  0.45001221, 0.5,        0.66000366, 0.80999756,  -0.40997314, 0.5,        0, 1, 0.5, 0.43145752, 0.28500366, 0.73001099],
  ['Full Wash',         11, 0.81033325, 0.61618042, 0.53720093, 0.58779907, -1,          0.21356201,  0.47543335, 0, 1, 1,   0.49737567, 0.48483276, 0.5456543],
  ['Ambient Trails',     7, 0.81033325, 0.57254028, 0.53720093, 0.58779907, -0.07104492, -0.57696533, 0.47543335, 0, 1, 1,   0.44742326, 0, 1],
  ['Worn Tape',          2, 0.20483398, 0.61618042, 0.53720093, 0,          -1,          0.21356201,  0.47543335, 0, 1, 1,   0.47920631, 0.48483276, 0.5456543],
  ['Runaway Drone',     10, 0,          0.59866333, 1,          0,          0.66699219,  -0.49353027, 0.30581665, 0, 1, 0,   0.58150547, 0.53262329, 0.5],
  ['Spring Only',       12, 0,          0,          0.5,        0.91986084, 0,           0,           0.5,        0, 1, 0.5, 0.41722554],
];

export const TAPE_ECHO_2_PRESETS: TapeEcho2Preset[] = ROWS.map(
  ([name, mode, repeatRate, intensity, echoLevel, reverbLevel, bass, treble, inputGain, wowFlutter, dryLevel, age, out = 0.5, echoPan = 0.5, reverbPan = 0.5]) => ({
    name,
    params: {
      mode, repeatRate, intensity, echoLevel, reverbLevel, bass, treble, inputGain, wowFlutter, dryLevel,
      tapeAge: Math.round(age * 2), outputVolume: out, echoPan, reverbPan, inputSend: 1, mix: 0.5,
    },
  }),
);
