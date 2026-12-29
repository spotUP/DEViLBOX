/**
 * The Alesis 3630 of the lemus project: its parameter table, what its knobs say, and its lamps. Everything is per channel,
 * A (left) and B (right), but Stereo Link and Power. Order and defaults: lemus-wasm/src/machines/a3630_params.inc.
 */
import type { MutableParam } from '@constants/cloudsWarps';
import type { LemusMachineParam } from './lemusEffects';

export const A3630_CHANNELS = ['a', 'b'] as const;
export type A3630Channel = (typeof A3630_CHANNELS)[number];

/** Knob positions, 0 = fully left, 1 = fully right. `marks` = what the panel prints: degrees from 12 o'clock and the value there. */
export const A3630_KNOBS = [
  { name: 'threshold', label: 'Threshold', def: 1, unit: 'dB', marks: [[-150, -40], [-100, -30], [-50, -20], [0, -10], [50, 0], [100, 10], [150, 20]] },
  { name: 'ratio', label: 'Ratio', def: 0.5, unit: ':1', marks: [[-150, 1], [-50, 2], [0, 4], [50, 6], [100, 10], [150, Infinity]] },
  { name: 'attack', label: 'Attack', def: 0.5, unit: 's', marks: [[-150, 0.0001], [-80, 0.005], [0, 0.05], [80, 0.15], [150, 0.2]] },
  { name: 'release', label: 'Release', def: 0.5, unit: 's', marks: [[-150, 0.05], [-80, 0.15], [0, 0.5], [80, 2], [150, 3]] },
  { name: 'output', label: 'Output', def: 0.5, unit: 'dB', marks: [[-150, -20], [-80, -10], [0, 0], [80, 10], [150, 20]] },
  { name: 'gate', label: 'Gate Threshold', def: 0, unit: 'dB', marks: [[-150, -Infinity], [-95, -45], [-35, -30], [35, -25], [95, -15], [150, -10]] },
  { name: 'rate', label: 'Gate Rate', def: 0.5, unit: 's', marks: [[-150, 0.02], [-80, 0.1], [0, 0.3], [80, 1.5], [150, 2]] },
] as const;
export type A3630Knob = (typeof A3630_KNOBS)[number]['name'];

/** The two positions of each switch: out, and pressed in. Level and Side Chain are on the rear. */
export const A3630_SWITCHES = [
  { name: 'peak', label: 'Peak/RMS', names: ['RMS', 'Peak'] },
  { name: 'knee', label: 'Hard/Soft Knee', names: ['Soft', 'Hard'] },
  { name: 'meter', label: 'Input/Output', names: ['Output', 'Input'] },
  { name: 'bypass', label: 'Bypass/Comp', names: ['Comp', 'Bypass'] },
  { name: 'level', label: 'In/Out Level', names: ['+4 dBu', '-10 dBV'] },
  { name: 'sidechain', label: 'Side Chain', names: ['No plug', 'Plug in'] },
] as const;
export type A3630Switch = (typeof A3630_SWITCHES)[number]['name'];

export const A3630_LINK = ['Dual mono', 'Stereo link'] as const;

export type A3630ParamKey = `${A3630Channel}_${A3630Knob | A3630Switch}` | 'link';

export const A3630_PARAMS: readonly MutableParam<A3630ParamKey>[] = [
  ...A3630_CHANNELS.flatMap((ch): MutableParam<A3630ParamKey>[] => [
    ...A3630_KNOBS.map(({ name, label, def }) => ({ key: `${ch}_${name}` as const, label: `${ch.toUpperCase()} ${label}`, min: 0, max: 1, def })),
    ...A3630_SWITCHES.map(({ name, label }) => ({ key: `${ch}_${name}` as const, label: `${ch.toUpperCase()} ${label}`, min: 0, max: 1, def: 0, step: true as const })),
  ]),
  { key: 'link', label: 'Stereo Link', min: 0, max: 1, def: 0, step: true },
];
/** The wasm's table: Power is its last parameter, held on (LemusMachineParam). */
export const A3630_MACHINE_PARAMS: readonly LemusMachineParam[] = [...A3630_PARAMS, { key: 'power', label: 'Power', min: 0, max: 1, def: 1, step: true, fixed: true }];

/** The knobs turn 300 degrees. */
export const A3630_SWEEP = 300;

/** Between two marks the scale runs evenly in dB, in the logarithm of a time, and in 1 / ratio (lemus a3630/plugin/Scales.cpp). */
export function a3630Value(knob: A3630Knob, position: number): number {
  const { marks, unit } = A3630_KNOBS.find((k) => k.name === knob)!;
  const angle = (Math.min(1, Math.max(0, position)) - 0.5) * A3630_SWEEP;
  const next = marks.findIndex(([at], i) => i > 0 && angle <= at);
  const [[from, low], [to, high]] = [marks[next - 1], marks[next]];
  if (low === -Infinity) return angle <= from ? -Infinity : NaN; // nothing is printed between Off and -45
  const t = (angle - from) / (to - from);
  const between = (a: number, b: number) => a + t * (b - a);
  if (unit === 's') return Math.exp(between(Math.log(low), Math.log(high)));
  if (unit === ':1') return 1 / between(1 / low, 1 / high);
  return between(low, high);
}

export function a3630Text(knob: A3630Knob, position: number): string {
  const v = a3630Value(knob, position);
  if (Number.isNaN(v)) return 'between Off and -45 dB';
  switch (A3630_KNOBS.find((k) => k.name === knob)!.unit) {
    case 's': return v < 0.995 ? `${Number((v * 1000).toPrecision(3))} ms` : `${v.toFixed(2)} s`;
    case ':1': return v > 99 ? '\u221e:1' : `${v.toFixed(1)}:1`;
    default: return v === -Infinity ? 'Off' : `${v > 0.05 ? '+' : ''}${v.toFixed(1)} dB`;
  }
}

/** What stands under the lamps, in the order of the machine's list (lemus_levels): Gain Reduction from -1, Input/Output from -30. */
export const A3630_REDUCTION_DB = [-1, -2, -3, -4, -5, -6, -9, -12, -15, -20, -25, -30] as const;
export const A3630_LEVEL_DB = [-30, -25, -20, -15, -10, -6, -4, -2, 0, 2, 4, 6] as const;

export interface A3630Lamps { reduction: readonly number[]; level: readonly number[]; open: number; close: number }

const PER_CHANNEL = 26;
/** The light of each lamp of a channel, 0-1. All dark while nothing runs. */
export function a3630Lamps(levels: readonly number[], channel: A3630Channel): A3630Lamps {
  const at = A3630_CHANNELS.indexOf(channel) * PER_CHANNEL;
  const light = Array.from({ length: PER_CHANNEL }, (_, i) => levels[at + i] ?? 0);
  return { reduction: light.slice(0, 12), level: light.slice(12, 24), open: light[24], close: light[25] };
}
