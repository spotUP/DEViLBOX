/** The firmware-free DX7: its parameter table and the reading of stored values, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageConfig, PackageParam } from '@engine/registry/SynthDescriptor';

declare module '@typedefs/instrument/defaults' {
  interface InstrumentConfig {
    retroDx7?: PackageConfig;
  }
}

/** `at`: the byte of the 155 byte voice (VCED) the row is stored in, `bias`: what is added to the value there. Without `at` the row is no part of a voice. */
export interface Dx7Param extends PackageParam { at?: number; bias?: number }

export const OPERATORS = [1, 2, 3, 4, 5, 6] as const;
const ON_OFF = ['Off', 'On'];
const CURVES = ['-LIN', '-EXP', '+EXP', '+LIN'];
export const LFO_WAVES = ['Triangle', 'Sawtooth Down', 'Sawtooth Up', 'Square', 'Sine', 'Sample and Hold'];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Break point 0 is A-1, 39 is C3, 99 is C8 */
export const breakPointName = (value: number): string => { const n = Math.round(value) + 9; return `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`; };

/** The operators of a voice: operator 1 is the last block of the voice data */
const operator = (o: number): Dx7Param[] => {
  const base = (6 - o) * 21, section = `Operator ${o}`, name = (text: string) => `${section} ${text}`;
  const row = (key: string, text: string, at: number, max: number, def: number, more: Partial<Dx7Param> = {}): Dx7Param =>
    ({ key: `op${o}_${key}`, name: name(text), section, min: 0, max, def, at: base + at, ...more });
  return [
    ...[1, 2, 3, 4].map((s) => row(`rate${s}`, `EG Rate ${s}`, s - 1, 99, 99)),
    ...[1, 2, 3, 4].map((s) => row(`level${s}`, `EG Level ${s}`, s + 3, 99, s === 4 ? 0 : 99)),
    row('break', 'Break Point', 8, 99, 39),
    row('left_depth', 'Left Depth', 9, 99, 0),
    row('right_depth', 'Right Depth', 10, 99, 0),
    row('left_curve', 'Left Curve', 11, 3, 0, { choices: CURVES }),
    row('right_curve', 'Right Curve', 12, 3, 0, { choices: CURVES }),
    row('rate_scaling', 'Rate Scaling', 13, 7, 0),
    row('ams', 'Amplitude Modulation Sensitivity', 14, 3, 0),
    row('velocity', 'Key Velocity Sensitivity', 15, 7, 0),
    row('output', 'Output Level', 16, 99, o === 1 ? 99 : 0),
    row('mode', 'Oscillator Mode', 17, 1, 0, { choices: ['Ratio', 'Fixed'] }),
    row('coarse', 'Frequency Coarse', 18, 31, 1),
    row('fine', 'Frequency Fine', 19, 99, 0),
    row('detune', 'Detune', 20, 7, 0, { min: -7, bias: 7 }),
    { key: `op${o}_on`, name: name('On'), section, min: 0, max: 1, def: 1, choices: ON_OFF },
  ];
};

const voice = (key: string, name: string, section: string, at: number, max: number, def: number, more: Partial<Dx7Param> = {}): Dx7Param =>
  ({ key, name, section, min: 0, max, def, at, ...more });

/** The four controllers of the function mode, in the order of their function numbers */
export const CONTROLLERS = [['wheel', 'Modulation Wheel'], ['foot', 'Foot Controller'], ['breath', 'Breath Controller'], ['aftertouch', 'Aftertouch']] as const;
export const FUNCTION_SECTION = 'Function';
export const PERFORMANCE_SECTION = 'Performance';

// The wheel bends the pitch with the LFO; the other targets are off. The unit that upstream measured had all three targets
// of all four controllers on, which mutes every operator with amplitude modulation sensitivity until a controller moves.
const controller = ([key, name]: readonly [string, string], i: number): Dx7Param[] => [
  { key: `${key}_range`, name: `${name} Range`, section: name, min: 0, max: 99, def: 99 },
  { key: `${key}_pitch`, name: `${name} to Pitch`, section: name, min: 0, max: 1, def: i === 0 ? 1 : 0, choices: ON_OFF },
  { key: `${key}_amp`, name: `${name} to Amplitude`, section: name, min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: `${key}_bias`, name: `${name} to EG Bias`, section: name, min: 0, max: 1, def: 0, choices: ON_OFF },
];

/** Same order as retrodx7-wasm/src/params.inc. The voice defaults are the unit's own INIT VOICE (clean/Patch.cpp initVoice). */
export const PARAMS: readonly Dx7Param[] = [
  ...OPERATORS.flatMap(operator),
  ...[1, 2, 3, 4].map((s) => voice(`peg_rate${s}`, `Pitch EG Rate ${s}`, 'Pitch EG', 125 + s, 99, 99)),
  ...[1, 2, 3, 4].map((s) => voice(`peg_level${s}`, `Pitch EG Level ${s}`, 'Pitch EG', 129 + s, 99, 50)),
  voice('algorithm', 'Algorithm', 'Voice', 134, 32, 1, { min: 1, bias: -1 }),
  voice('feedback', 'Feedback', 'Voice', 135, 7, 0),
  voice('osc_sync', 'Oscillator Key Sync', 'Voice', 136, 1, 1, { choices: ON_OFF }),
  voice('lfo_speed', 'LFO Speed', 'LFO', 137, 99, 35),
  voice('lfo_delay', 'LFO Delay', 'LFO', 138, 99, 0),
  voice('lfo_pmd', 'LFO Pitch Modulation Depth', 'LFO', 139, 99, 0),
  voice('lfo_amd', 'LFO Amplitude Modulation Depth', 'LFO', 140, 99, 0),
  voice('lfo_sync', 'LFO Key Sync', 'LFO', 141, 1, 1, { choices: ON_OFF }),
  voice('lfo_wave', 'LFO Wave', 'LFO', 142, 5, 0, { choices: LFO_WAVES }),
  voice('pms', 'Pitch Modulation Sensitivity', 'LFO', 143, 7, 3),
  voice('transpose', 'Key Transpose', 'Voice', 144, 24, 0, { min: -24, bias: 24 }),
  { key: 'mono', name: 'Poly / Mono', section: FUNCTION_SECTION, min: 0, max: 1, def: 0, choices: ['Poly', 'Mono'] },
  { key: 'bend_range', name: 'Pitch Bend Range', section: FUNCTION_SECTION, min: 0, max: 12, def: 2 },
  { key: 'bend_step', name: 'Pitch Bend Step', section: FUNCTION_SECTION, min: 0, max: 12, def: 0 },
  { key: 'porta_mode', name: 'Portamento Mode', section: FUNCTION_SECTION, min: 0, max: 1, def: 0, choices: ['Retain (Mono: Fingered)', 'Follow (Mono: Full Time)'] },
  { key: 'glissando', name: 'Glissando', section: FUNCTION_SECTION, min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'porta_time', name: 'Portamento Time', section: FUNCTION_SECTION, min: 0, max: 99, def: 0 },
  ...CONTROLLERS.flatMap(controller),
  { key: 'tune', name: 'Master Tune', section: FUNCTION_SECTION, min: -256, max: 255, def: 0 },
  { key: 'bend', name: 'Pitch Bend Wheel', section: PERFORMANCE_SECTION, min: -1, max: 1, def: 0, continuous: true },
  { key: 'wheel', name: 'Modulation Wheel', section: PERFORMANCE_SECTION, min: 0, max: 127, def: 0, cc: 1 },
  { key: 'breath', name: 'Breath Controller', section: PERFORMANCE_SECTION, min: 0, max: 127, def: 0, cc: 2 },
  { key: 'foot', name: 'Foot Controller', section: PERFORMANCE_SECTION, min: 0, max: 127, def: 0, cc: 4 },
  { key: 'aftertouch', name: 'Aftertouch', section: PERFORMANCE_SECTION, min: 0, max: 127, def: 0 },
  { key: 'sustain', name: 'Sustain Pedal', section: PERFORMANCE_SECTION, min: 0, max: 1, def: 0, choices: ON_OFF, cc: 64 },
  { key: 'porta_pedal', name: 'Portamento Pedal', section: PERFORMANCE_SECTION, min: 0, max: 1, def: 1, choices: ON_OFF, cc: 65 },
  { key: 'volume', name: 'Volume', section: PERFORMANCE_SECTION, min: 0, max: 127, def: 127, cc: 7 },
  { key: 'expression', name: 'Expression', section: PERFORMANCE_SECTION, min: 0, max: 127, def: 127, cc: 11 },
];

const INDEX = new Map(PARAMS.map((p, i) => [p.key, i]));
export const at = (key: string): number => {
  const index = INDEX.get(key);
  if (index === undefined) throw new Error(`no DX7 parameter ${key}`);
  return index;
};

/** Full vector: defaults where the instrument stores nothing, the rest inside the control's range */
export const dx7Values = (params: readonly (number | null | undefined)[] = []): number[] =>
  PARAMS.map((p, i) => {
    const v = params[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return p.def;
    const inRange = Math.min(p.max, Math.max(p.min, v));
    return p.continuous ? inRange : Math.round(inRange);
  });

/** A value as the panel and the editor print it */
export const printValue = (p: PackageParam, value: number): string => {
  if (p.choices) return p.choices[Math.round(value) - p.min] ?? String(value);
  if (p.continuous) return value.toFixed(2);
  const v = Math.round(value);
  if (p.key.endsWith('_break')) return breakPointName(v);
  // 4096 steps of the key word are an octave (clean/Pitch.h)
  if (p.key === 'tune') return `${((v * 1200) / 4096).toFixed(1)} cents`;
  return p.min < 0 && v > 0 ? `+${v}` : String(v);
};

export const NAME_LENGTH = 10;
const VOICE_BYTES = 155;

/** The rows of a 155 byte voice (VCED); every other row is null, so that a loaded voice leaves it as it is */
export function voiceToParams(vced: ArrayLike<number>): (number | null)[] {
  return PARAMS.map((p) => (p.at === undefined ? (p.key.endsWith('_on') ? 1 : null) : Math.min(p.max, Math.max(p.min, vced[p.at] - (p.bias ?? 0)))));
}

/** The name of a voice as the numbers an instrument stores (`state`), and back */
export const voiceNameOf = (vced: ArrayLike<number>): number[] => Array.from({ length: NAME_LENGTH }, (_, i) => vced[145 + i] & 0x7f);
export const nameToState = (name: string): number[] => Array.from({ length: NAME_LENGTH }, (_, i) => { const c = name.charCodeAt(i); return c >= 32 && c < 127 ? c : 32; });
export const stateToName = (state: readonly number[] | undefined): string =>
  (state ?? []).slice(0, NAME_LENGTH).map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();

/** The voice of an instrument as the 155 bytes a DX7 takes, name included */
export function paramsToVoice(params: readonly number[], state?: readonly number[]): Uint8Array {
  const vced = new Uint8Array(VOICE_BYTES).fill(32, 145);
  PARAMS.forEach((p, i) => { if (p.at !== undefined) vced[p.at] = Math.round(params[i]) + (p.bias ?? 0); });
  (state ?? nameToState('INIT VOICE')).slice(0, NAME_LENGTH).forEach((c, i) => { vced[145 + i] = c & 0x7f; });
  return vced;
}
