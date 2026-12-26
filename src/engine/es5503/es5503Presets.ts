import type { InstrumentPreset } from '@typedefs/instrument';

/**
 * Sounds of the Ensoniq DOC. What the chip has here (wasm/chip-players/mame-wasm/es5503/ES5503Synth.cpp): eight
 * computed waves of 256 bytes side by side in wave memory, a table size that makes one cycle run over 1, 2, 4 or 8 of
 * them, four oscillator modes (free run, one shot, sync and amplitude modulation between a pair, swap between a pair),
 * the number of running oscillators, which sets the chip's output rate, and an attack and release per key.
 */
const WAVE = { sine: 0, saw: 1, square: 2, triangle: 3, noise: 4, pulse25: 5, pulse12: 6, organ: 7 } as const;
const MODE = { free: 0, oneShot: 1, syncAm: 2, swap: 3 } as const;
/** Table size: cycles of 1, 2, 4 or 8 neighbouring waves */
const SIZE = { one: 0, two: 1, four: 2, eight: 3 } as const;

/**
 * Resolution per number of oscillators. The pitch register has 16 bits, and the default resolution 7 fills it at F-4
 * with 8 oscillators: every key above plays the same pitch. These keep the register in range up to C-7.
 */
const RESOLUTION: Record<number, number> = { 8: 4, 32: 2 };

/** Name, wave, table size, mode, oscillators, attack, release, volume. The volumes are measured: chipPresetsDiffer.test.ts. */
const SOUNDS: Array<[string, number, number, number, number, number, number, number]> = [
  ['Sine Flute', WAVE.sine, SIZE.one, MODE.free, 8, 0.05, 0.2, 0.83],
  ['Saw Strings', WAVE.saw, SIZE.one, MODE.free, 8, 0.4, 0.9, 0.85],
  ['Square Lead', WAVE.square, SIZE.one, MODE.free, 8, 0.005, 0.1, 0.59],
  ['Thin Reed', WAVE.pulse12, SIZE.one, MODE.free, 8, 0.03, 0.15, 0.59],
  ['Drawbar Organ', WAVE.organ, SIZE.one, MODE.free, 8, 0.005, 0.04, 1],
  ['Noise Buzz', WAVE.noise, SIZE.one, MODE.free, 8, 0.001, 0.1, 0.84],
  ['Sine Saw Pad', WAVE.sine, SIZE.two, MODE.free, 8, 0.7, 1.4, 0.84],
  ['Square Triangle Bass', WAVE.square, SIZE.two, MODE.free, 8, 0.002, 0.12, 0.72],
  ['Pulse Organ Pair', WAVE.pulse12, SIZE.two, MODE.free, 8, 0.01, 0.3, 0.7],
  ['Noise Pulse Organ Cycle', WAVE.noise, SIZE.four, MODE.free, 8, 0.01, 0.3, 0.73],
  ['Eight Wave Drone', WAVE.sine, SIZE.eight, MODE.free, 8, 0.3, 1, 0.77],
  ['Sync Square Bell', WAVE.square, SIZE.one, MODE.syncAm, 8, 0.001, 1.5, 0.83],
  ['Swap Sine Saw', WAVE.sine, SIZE.one, MODE.swap, 8, 0.004, 0.3, 0.8],
  ['Swap Pulse', WAVE.pulse25, SIZE.one, MODE.swap, 8, 0.004, 0.2, 0.59],
  ['One Shot Noise Hit', WAVE.noise, SIZE.four, MODE.oneShot, 8, 0.001, 0.05, 0.8],
  ['One Shot Click', WAVE.square, SIZE.one, MODE.oneShot, 8, 0.001, 0.05, 0.8],
  ['32 Oscillator Saw', WAVE.saw, SIZE.one, MODE.free, 32, 0.005, 0.2, 0.83],
];

export const ES5503_PRESETS: InstrumentPreset['config'][] = SOUNDS.map(([name, waveform, wave_size, osc_mode, num_oscillators, attack_time, release_time, volume]) => ({
  type: 'synth',
  name: `ES5503 ${name}`,
  synthType: 'MAMEES5503',
  parameters: { waveform, wave_size, osc_mode, num_oscillators, attack_time, release_time, volume, resolution: RESOLUTION[num_oscillators] },
  effects: [],
  volume: -10,
  pan: 0,
}));
