/** The Minimoog: its parameters and presets, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine, LemusPreset } from '../lemus-shared/machine';

const RANGES = ['LO', "32'", "16'", "8'", "4'", "2'"];
const WAVES = ['Triangle', 'Shark tooth', 'Sawtooth', 'Square', 'Wide rectangle', 'Narrow rectangle'];
const WAVES_3 = ['Triangle', 'Reverse sawtooth', 'Sawtooth', 'Square', 'Wide rectangle', 'Narrow rectangle'];

/** Same order as lemus-wasm/src/machines/minimoog_params.inc; knobs in the units their dials print */
const PARAMS: readonly PackageParam[] = [
  { key: 'tune', name: 'Tune', section: 'Controllers', min: -5, max: 5, def: 0, continuous: true },
  { key: 'glide', name: 'Glide', section: 'Controllers', min: 0, max: 10, def: 0, continuous: true },
  { key: 'mod_mix', name: 'Modulation Mix', section: 'Controllers', min: 0, max: 10, def: 0, continuous: true },
  { key: 'osc_mod', name: 'Oscillator Modulation', section: 'Controllers', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'osc3_control', name: 'Oscillator 3 Control', section: 'Controllers', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
  { key: 'range1', name: 'Oscillator 1 Range', section: 'Oscillator 1', min: 0, max: 5, def: 3, choices: RANGES },
  { key: 'range2', name: 'Oscillator 2 Range', section: 'Oscillator 2', min: 0, max: 5, def: 3, choices: RANGES },
  { key: 'range3', name: 'Oscillator 3 Range', section: 'Oscillator 3', min: 0, max: 5, def: 3, choices: RANGES },
  { key: 'freq2', name: 'Oscillator 2 Frequency', section: 'Oscillator 2', min: -7, max: 7, def: 0, continuous: true },
  { key: 'freq3', name: 'Oscillator 3 Frequency', section: 'Oscillator 3', min: -7, max: 7, def: 0, continuous: true },
  { key: 'wave1', name: 'Oscillator 1 Waveform', section: 'Oscillator 1', min: 0, max: 5, def: 2, choices: WAVES },
  { key: 'wave2', name: 'Oscillator 2 Waveform', section: 'Oscillator 2', min: 0, max: 5, def: 2, choices: WAVES },
  { key: 'wave3', name: 'Oscillator 3 Waveform', section: 'Oscillator 3', min: 0, max: 5, def: 2, choices: WAVES_3 },
  { key: 'vol1', name: 'Oscillator 1 Volume', section: 'Mixer', min: 0, max: 10, def: 10, continuous: true },
  { key: 'on1', name: 'Oscillator 1 On', section: 'Mixer', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
  { key: 'vol_ext', name: 'External Input Volume', section: 'Mixer', min: 0, max: 10, def: 0, continuous: true },
  { key: 'on_ext', name: 'External Input On', section: 'Mixer', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'vol2', name: 'Oscillator 2 Volume', section: 'Mixer', min: 0, max: 10, def: 0, continuous: true },
  { key: 'on2', name: 'Oscillator 2 On', section: 'Mixer', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'vol_noise', name: 'Noise Volume', section: 'Mixer', min: 0, max: 10, def: 0, continuous: true },
  { key: 'on_noise', name: 'Noise On', section: 'Mixer', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'noise', name: 'Noise Colour', section: 'Mixer', min: 0, max: 1, def: 0, choices: ['White', 'Pink'] },
  { key: 'vol3', name: 'Oscillator 3 Volume', section: 'Mixer', min: 0, max: 10, def: 0, continuous: true },
  { key: 'on3', name: 'Oscillator 3 On', section: 'Mixer', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'filter_mod', name: 'Filter Modulation', section: 'Filter', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'kbd1', name: 'Keyboard Control 1', section: 'Filter', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'kbd2', name: 'Keyboard Control 2', section: 'Filter', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'cutoff', name: 'Cutoff Frequency', section: 'Filter', min: -5, max: 5, def: 0, continuous: true, cc: 74 },
  { key: 'emphasis', name: 'Emphasis', section: 'Filter', min: 0, max: 10, def: 0, continuous: true, cc: 71 },
  { key: 'amount', name: 'Amount of Contour', section: 'Filter', min: 0, max: 10, def: 0, continuous: true },
  { key: 'f_attack', name: 'Filter Attack Time', section: 'Filter Contour', min: 0, max: 10, def: 0, continuous: true },
  { key: 'f_decay', name: 'Filter Decay Time', section: 'Filter Contour', min: 0, max: 10, def: 4, continuous: true },
  { key: 'f_sustain', name: 'Filter Sustain Level', section: 'Filter Contour', min: 0, max: 10, def: 5, continuous: true },
  { key: 'l_attack', name: 'Loudness Attack Time', section: 'Loudness Contour', min: 0, max: 10, def: 0, continuous: true, cc: 73 },
  { key: 'l_decay', name: 'Loudness Decay Time', section: 'Loudness Contour', min: 0, max: 10, def: 4, continuous: true },
  { key: 'l_sustain', name: 'Loudness Sustain Level', section: 'Loudness Contour', min: 0, max: 10, def: 10, continuous: true },
  { key: 'volume', name: 'Volume', section: 'Output', min: 0, max: 10, def: 7, continuous: true },
  { key: 'main_out', name: 'Main Output', section: 'Output', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
  { key: 'a440', name: 'A-440', section: 'Output', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'phones', name: 'Phones Volume', section: 'Output', min: 0, max: 10, def: 5, continuous: true },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
  { key: 'phones_to_ext', name: 'Phones to External Input Cable', section: 'Output', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'decay', name: 'Decay', section: 'Left-Hand Controller', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'glide_on', name: 'Glide On', section: 'Left-Hand Controller', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'pitch_wheel', name: 'Pitch Wheel', section: 'Left-Hand Controller', min: -1, max: 1, def: 0, continuous: true },
  { key: 'mod_wheel', name: 'Modulation Wheel', section: 'Left-Hand Controller', min: 0, max: 1, def: 0, continuous: true, cc: 1 },
];

/**
 * lemus ships one factory preset, Default. The others are the patches its own benchmark plays
 * (machines/minimoog/tools/bench/main.cpp), under the benchmark's names.
 */
const PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'Two Oscillators', values: { on2: 1, vol2: 8, emphasis: 6 } },
  { name: 'Pulses', values: { wave1: 3, on2: 1, wave2: 4, vol2: 8, on3: 1, wave3: 5, vol3: 8, freq2: 0.28, freq3: -0.42, cutoff: 2 } },
  { name: 'Hard', values: { range1: 5, cutoff: 5 } },
  { name: 'Emphasis 10', values: { on2: 1, on3: 1, vol2: 10, vol3: 10, freq2: 0.28, freq3: -0.42, emphasis: 10, cutoff: 1 } },
  { name: 'Filter Contour', values: { cutoff: -3, emphasis: 5, amount: 10, f_decay: 2.5, f_sustain: 0 } },
  { name: 'Oscillator 3 Sweep', values: { filter_mod: 1, osc3_control: 0, range3: 0, freq3: 2.8, cutoff: -1, emphasis: 6, mod_wheel: 1 } },
  { name: 'Noise Sweep', values: { filter_mod: 1, mod_mix: 10, cutoff: -1, emphasis: 6, mod_wheel: 1 } },
  { name: 'Phones to External Input', values: { phones_to_ext: 1, on_ext: 1, vol_ext: 6, phones: 7, emphasis: 3 } },
  { name: 'Feedback', values: { phones_to_ext: 1, on_ext: 1, vol_ext: 10, phones: 10, cutoff: 3.5, emphasis: 10, kbd1: 1, kbd2: 1, l_decay: 3, volume: 10 } },
  { name: 'Bass', values: { range1: 1, on2: 1, vol2: 8, freq2: 0.42, cutoff: -2, emphasis: 5.5, amount: 7, f_decay: 3.5, f_sustain: 1, l_sustain: 6, kbd1: 1 } },
];

/** The module is public/lemus/minimoog.js + .wasm */
export const MINIMOOG: LemusMachine = { id: 'minimoog', params: PARAMS, presets: PRESETS };
