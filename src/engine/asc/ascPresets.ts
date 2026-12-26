import type { InstrumentPreset } from '@typedefs/instrument';

/** The sounds of the chip's eight programs, as in presets_ of wasm/chip-players/mame-wasm/asc/ASCSynth.cpp: attack, decay, sustain, release. Program n plays wave n. */
const ASC_PROGRAMS = [
  [0.01042, 0.04167, 0.8, 0.02083],
  [0.002083, 0.01042, 0.6, 0.006944],
  [0.001042, 0.006944, 0.5, 0.004167],
  [0.0004167, 0.02083, 0.7, 0.01042],
  [0.0006944, 0.01042, 0.6, 0.005208],
  [0.002604, 0.06944, 0.9, 0.02083],
  [0.0004167, 0.005208, 0.3, 0.01042],
  [0.02083, 0.04167, 0.85, 0.02083],
] as const;

/** Knob values of a program, so the panel shows what plays and a knob turned earlier does not outlive the choice */
export function ascPresetParameters(index: number): Record<string, number> {
  const [attack, decay, sustain, release] = ASC_PROGRAMS[index] ?? ASC_PROGRAMS[0];
  return { waveform: ASC_PROGRAMS[index] ? index : 0, attack, decay, sustain, release };
}

/** The chip's computed waves, in the order of generateWavetables in wasm/chip-players/mame-wasm/asc/ASCSynth.cpp */
export const ASC_WAVE_NAMES = [
  'Sine', 'Triangle', 'Saw', 'Square', 'Pulse 25%', 'Organ', 'Piano', 'Strings',
  'Electric Piano', 'Bell', 'Choir Ah', 'Choir Oo', 'Brass', 'Plucked String', 'Round Bass', 'Clarinet',
  'Clavinet', 'Vibraphone', 'Full Organ', 'Soft Saw', 'Glass', 'Harpsichord', 'Oboe', 'Noise',
] as const;
const wave = (name: typeof ASC_WAVE_NAMES[number]) => ASC_WAVE_NAMES.indexOf(name);

/** How the chip voices of one key are spread, in the order of STACKS in the C++ */
export const ASC_STACK_NAMES = ['Unison', 'Octave Above', 'Octave Below', 'Fifths', 'Organ Stops', 'Octaves'] as const;
const stack = (name: typeof ASC_STACK_NAMES[number]) => ASC_STACK_NAMES.indexOf(name);

/**
 * Name, wave (0 sine, 1 triangle, 2 saw, 3 square, 4 pulse, 5 organ, 6 piano, 7 strings), octave, attack, decay,
 * sustain, release, detune, volume. One chip voice per key, the wave stays. The volumes are measured: see LEVEL below.
 */
const ASC_SOUNDS: Array<[string, number, number, number, number, number, number, number, number]> = [
  ['Bell', 6, 2, 0.0005, 2, 0, 1.8, 0, 0.29],
  ['Organ', 5, 0, 0.003, 0.07, 1, 0.03, 0, 0.26],
  ['Pluck Bass', 2, -2, 0.0005, 0.35, 0, 0.08, 0, 0.20],
  ['Soft Pad', 1, 0, 0.8, 1, 0.8, 1.5, 0.3, 0.18],
  ['Square Lead', 3, 0, 0.002, 0.3, 0.75, 0.06, 0, 0.15],
  ['Piano', 6, 0, 0.001, 1.2, 0, 0.25, 0, 0.29],
  ['Strings', 7, 1, 0.35, 0.5, 0.85, 0.6, 0.4, 0.23],
  ['Click Percussion', 4, 3, 0.0002, 0.03, 0, 0.01, 0, 0.33],
  ['Flute', 0, 1, 0.07, 0.3, 0.8, 0.12, 0, 0.16],
  ['Sub Bass', 0, -2, 0.005, 0.5, 0.9, 0.08, 0, 0.16],
  ['Reed', 4, -1, 0.04, 0.2, 0.7, 0.08, 0, 0.23],
  ['Brass', 2, 0, 0.09, 0.4, 0.65, 0.15, 0.1, 0.20],
];

/** A sound that uses more than one chip voice per key, or a wave that changes while the key sounds */
interface AscSound {
  name: string;
  waveform: number;
  octave?: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  detune?: number;
  /** Chip voices per key, 1 to 4 */
  voices?: number;
  stack?: number;
  /** The wave changes into this one over wave_time seconds; wave_loop 1 = back and forth */
  wave_end?: number;
  wave_time?: number;
  wave_loop?: number;
  volume: number;
}

const ASC_INSTRUMENTS: AscSound[] = [
  { name: 'Pipe Organ', waveform: wave('Sine'), voices: 4, stack: stack('Organ Stops'), attack: 0.01, decay: 0.1, sustain: 1, release: 0.08, volume: 0.09 },
  { name: 'Full Organ', waveform: wave('Full Organ'), voices: 2, stack: stack('Octave Below'), detune: 0.05, attack: 0.005, decay: 0.1, sustain: 1, release: 0.05, volume: 0.23 },
  { name: 'Electric Piano', waveform: wave('Electric Piano'), wave_end: wave('Sine'), wave_time: 0.6, voices: 2, detune: 0.08, attack: 0.002, decay: 1.5, sustain: 0, release: 0.3, volume: 0.19 },
  { name: 'Tine Piano', waveform: wave('Bell'), wave_end: wave('Electric Piano'), wave_time: 0.6, attack: 0.001, decay: 1.2, sustain: 0, release: 0.4, volume: 0.28 },
  { name: 'Vibraphone', waveform: wave('Vibraphone'), wave_end: wave('Sine'), wave_time: 0.8, voices: 2, detune: 0.04, octave: 1, attack: 0.001, decay: 2, sustain: 0, release: 1.2, volume: 0.19 },
  { name: 'Music Box', waveform: wave('Vibraphone'), voices: 2, stack: stack('Octave Above'), octave: 2, attack: 0.0005, decay: 0.7, sustain: 0, release: 0.5, volume: 0.20 },
  { name: 'Glass Bells', waveform: wave('Glass'), voices: 2, stack: stack('Fifths'), octave: 1, attack: 0.001, decay: 1.4, sustain: 0, release: 1.4, volume: 0.26 },
  { name: 'Church Bell', waveform: wave('Bell'), voices: 4, stack: stack('Octaves'), octave: -1, detune: 0.12, attack: 0.001, decay: 2, sustain: 0, release: 2, volume: 0.16 },
  { name: 'Choir Ah', waveform: wave('Choir Ah'), voices: 4, detune: 0.18, attack: 0.25, decay: 0.5, sustain: 0.9, release: 0.5, volume: 0.10 },
  { name: 'Choir Oo', waveform: wave('Choir Oo'), voices: 3, detune: 0.15, attack: 0.3, decay: 0.5, sustain: 0.9, release: 0.6, volume: 0.08 },
  { name: 'Changing Choir', waveform: wave('Choir Oo'), wave_end: wave('Choir Ah'), wave_time: 1.5, wave_loop: 1, voices: 4, detune: 0.2, attack: 0.4, decay: 0.5, sustain: 1, release: 0.8, volume: 0.07 },
  { name: 'String Ensemble', waveform: wave('Soft Saw'), voices: 4, detune: 0.25, attack: 0.12, decay: 0.4, sustain: 0.85, release: 0.35, volume: 0.08 },
  { name: 'Slow Strings', waveform: wave('Soft Saw'), voices: 4, stack: stack('Octave Above'), detune: 0.3, attack: 1.2, decay: 0.5, sustain: 0.9, release: 1.2, volume: 0.10 },
  { name: 'Brass Section', waveform: wave('Sine'), wave_end: wave('Brass'), wave_time: 0.12, voices: 3, stack: stack('Octave Below'), detune: 0.1, attack: 0.04, decay: 0.3, sustain: 0.8, release: 0.12, volume: 0.11 },
  { name: 'Soft Horn', waveform: wave('Round Bass'), wave_end: wave('Brass'), wave_time: 0.4, octave: -1, attack: 0.08, decay: 0.3, sustain: 0.8, release: 0.2, volume: 0.22 },
  { name: 'Plucked String', waveform: wave('Plucked String'), wave_end: wave('Sine'), wave_time: 0.5, attack: 0.0005, decay: 0.9, sustain: 0, release: 0.3, volume: 0.25 },
  { name: 'Harp', waveform: wave('Plucked String'), wave_end: wave('Triangle'), wave_time: 0.8, voices: 2, stack: stack('Octave Above'), attack: 0.001, decay: 0.7, sustain: 0, release: 0.7, volume: 0.26 },
  { name: 'Harpsichord', waveform: wave('Harpsichord'), voices: 2, stack: stack('Octave Above'), attack: 0.0005, decay: 0.8, sustain: 0, release: 0.12, volume: 0.31 },
  { name: 'Clavinet', waveform: wave('Clavinet'), wave_end: wave('Pulse 25%'), wave_time: 0.2, octave: -1, attack: 0.0005, decay: 0.5, sustain: 0.15, release: 0.05, volume: 0.32 },
  { name: 'Fat Bass', waveform: wave('Saw'), voices: 3, detune: 0.2, octave: -2, attack: 0.002, decay: 0.4, sustain: 0.6, release: 0.08, volume: 0.20 },
  { name: 'Rubber Bass', waveform: wave('Square'), wave_end: wave('Sine'), wave_time: 0.18, octave: -2, attack: 0.001, decay: 0.3, sustain: 0.5, release: 0.08, volume: 0.16 },
  { name: 'Octave Bass', waveform: wave('Round Bass'), voices: 2, stack: stack('Octave Above'), octave: -2, attack: 0.002, decay: 0.6, sustain: 0.7, release: 0.1, volume: 0.20 },
  { name: 'Clarinet', waveform: wave('Sine'), wave_end: wave('Clarinet'), wave_time: 0.25, octave: -1, attack: 0.05, decay: 0.2, sustain: 0.85, release: 0.1, volume: 0.16 },
  { name: 'Oboe', waveform: wave('Oboe'), attack: 0.04, decay: 0.2, sustain: 0.8, release: 0.1, volume: 0.33 },
  { name: 'Sweep Pad', waveform: wave('Sine'), wave_end: wave('Saw'), wave_time: 2, wave_loop: 1, voices: 4, detune: 0.3, attack: 0.6, decay: 0.5, sustain: 1, release: 1.2, volume: 0.08 },
  { name: 'Glass Pad', waveform: wave('Glass'), wave_end: wave('Choir Oo'), wave_time: 3, wave_loop: 1, voices: 4, stack: stack('Octave Above'), detune: 0.2, attack: 0.9, decay: 0.5, sustain: 1, release: 1.5, volume: 0.16 },
  { name: 'Fifth Lead', waveform: wave('Square'), voices: 2, stack: stack('Fifths'), attack: 0.003, decay: 0.2, sustain: 0.8, release: 0.08, volume: 0.14 },
  { name: 'Octave Saw Lead', waveform: wave('Saw'), voices: 4, stack: stack('Octave Above'), detune: 0.3, octave: 1, attack: 0.003, decay: 0.2, sustain: 0.9, release: 0.1, volume: 0.10 },
  { name: 'Noise Drum', waveform: wave('Noise'), octave: -1, attack: 0.0002, decay: 0.12, sustain: 0, release: 0.05, volume: 0.33 },
];

const ALL_SOUNDS: AscSound[] = [
  ...ASC_SOUNDS.map(([name, waveform, octave, attack, decay, sustain, release, detune, volume]) => ({ name, waveform, octave, attack, decay, sustain, release, detune, volume })),
  ...ASC_INSTRUMENTS,
];

/**
 * The presets of the dropdown. Each sets every knob, so nothing of the sound before it stays.
 * LEVEL: the chip volume of each is set so that one key at full velocity peaks at 0.24 at most (four keys cannot
 * reach the chip's output limit) and all presets are equally loud within 6 dB; the instrument volume makes up for it.
 */
export const ASC_PRESETS: InstrumentPreset['config'][] = ALL_SOUNDS.map((s) => ({
  type: 'synth',
  name: `ASC ${s.name}`,
  synthType: 'MAMEASC',
  parameters: {
    _program: Math.min(s.waveform, 7), volume: s.volume, waveform: s.waveform, octave: s.octave ?? 0,
    attack: s.attack, decay: s.decay, sustain: s.sustain, release: s.release, detune: s.detune ?? 0, stereo_width: 0.5,
    voices: s.voices ?? 1, stack: s.stack ?? 0, wave_end: s.wave_end ?? 0, wave_time: s.wave_time ?? 0, wave_loop: s.wave_loop ?? 0,
  },
  effects: [],
  volume: 0,
  pan: 0,
}));
