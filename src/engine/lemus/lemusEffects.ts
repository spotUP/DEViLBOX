/**
 * The effects of the lemus project (AGPL-3.0, https://github.com/lemus-dev/lemus), by effect type: the single source for the
 * engine, the registry, the MIDI routes, the editor and the drawn panel. The synths are in lemusMachines.ts and src/packages.
 * A machine table's order is the parameter number in the machine's wasm (lemus-wasm/src/machines/<id>_params.inc).
 */
import type { MutableParam } from '@constants/cloudsWarps';
import { A3630_MACHINE_PARAMS, A3630_PARAMS } from './a3630';

/**
 * `fixed`: the unit's own power or bypass switch. The effect list has the switch, so the machine always gets `def` (on),
 * whatever a stored song, preset, automation or MIDI message says (LemusEffect), and no list the user sees holds the entry.
 */
export type LemusMachineParam<K extends string = string> = MutableParam<K> & { fixed?: true };
const shown = <P extends LemusMachineParam>(machine: readonly P[]) => machine.filter((p) => !p.fixed) as Exclude<P, { fixed: true }>[];

/** Knobs in the panel's dots, 1 (MIN) to 9 (MAX). Input is no control of the hardware: lemus puts a gain in front of the unit. */
export const BBE362_MACHINE_PARAMS = [
  { key: 'lo', label: 'Lo Contour', min: 1, max: 9, def: 5 },
  { key: 'process', label: 'Process', min: 1, max: 9, def: 5 },
  { key: 'function', label: 'Function', min: 0, max: 1, def: 1, step: true },
  { key: 'power', label: 'Power', min: 0, max: 1, def: 1, step: true, fixed: true },
  { key: 'input', label: 'Input', min: -12, max: 24, def: 0 },
] as const satisfies readonly LemusMachineParam[];
/** What the user sets: the machine's table without its power switch. */
export const BBE362_PARAMS = shown(BBE362_MACHINE_PARAMS);

export type Bbe362ParamKey = (typeof BBE362_PARAMS)[number]['key'];
export const BBE362_FUNCTION = ['Out', 'In'] as const;

/** Our own settings (lemus ships only Default). Input takes back what the two controls add, so a preset is not simply louder. */
export const BBE362_PRESETS: ReadonlyArray<{ name: string; values: Partial<Record<Bbe362ParamKey, number>> }> = [
  { name: 'Default', values: {} },
  { name: 'Full Mix Polish', values: { lo: 3.5, process: 4, input: 0.5 } },
  { name: 'Gentle Air', values: { lo: 1, process: 4, input: 0.5 } },
  { name: 'Vocal Clarity', values: { lo: 1.5, process: 6, input: 0 } },
  { name: 'Crisp Drums', values: { lo: 5, process: 7.5, input: -1.5 } },
  { name: 'Open Hi-Hats', values: { lo: 2, process: 8.5, input: -1.5 } },
  { name: 'Dull Sample Rescue', values: { lo: 4, process: 9, input: -3 } },
  { name: 'Club Low End', values: { lo: 8, process: 4, input: -2.5 } },
  { name: 'Deep Bass Only', values: { lo: 9, process: 1, input: -3 } },
  { name: 'Small Speaker', values: { lo: 7, process: 7, input: -3 } },
  { name: 'Loud Smile', values: { lo: 9, process: 9, input: -5 } },
];

/** The lamp bits of the machine: brightness 0-1 of the CLIP lamps, and the two colours of the FUNCTION lamp. */
export const bbe362Lamps = (bits: number) => ({
  clipA: (bits & 15) / 15,
  clipB: ((bits >> 4) & 15) / 15,
  functionIn: (bits & 0x100) !== 0,
  functionOut: (bits & 0x200) !== 0,
});

/** Knobs as the pedal turns them, 0 to 10; Filter gets darker to the right. Input is lemus' own gain in front of the pedal. */
export const RAT_MACHINE_PARAMS = [
  { key: 'distortion', label: 'Distortion', min: 0, max: 10, def: 5 },
  { key: 'filter', label: 'Filter', min: 0, max: 10, def: 4 },
  { key: 'volume', label: 'Volume', min: 0, max: 10, def: 5 },
  { key: 'on', label: 'On', min: 0, max: 1, def: 1, step: true, fixed: true },
  { key: 'input', label: 'Input', min: -12, max: 24, def: 0 },
] as const satisfies readonly LemusMachineParam[];
/** What the user sets: the machine's table without the footswitch, a true bypass. */
export const RAT_PARAMS = shown(RAT_MACHINE_PARAMS);

export type RatParamKey = (typeof RAT_PARAMS)[number]['key'];

/** `params`: what the user sets. `machine`: every parameter of the wasm, in its order. */
export const LEMUS_EFFECTS = {
  LemusBbe362: { id: 'bbe362', params: BBE362_PARAMS as readonly MutableParam[], machine: BBE362_MACHINE_PARAMS as readonly LemusMachineParam[] },
  LemusRat: { id: 'rat', params: RAT_PARAMS as readonly MutableParam[], machine: RAT_MACHINE_PARAMS as readonly LemusMachineParam[] },
  LemusA3630: { id: 'a3630', params: A3630_PARAMS as readonly MutableParam[], machine: A3630_MACHINE_PARAMS as readonly LemusMachineParam[] },
} as const;

export type LemusEffectType = keyof typeof LEMUS_EFFECTS;

/** Values as the two units show them. Knob positions run in the units of the printed dots. */
export const lemusKnobText = (value: number) => value.toFixed(2);
export const lemusInputText = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`;
