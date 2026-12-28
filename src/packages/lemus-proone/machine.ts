/** The Pro-One: its parameters and presets, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine, LemusPreset } from '../lemus-shared/machine';

/** Same order as lemus-wasm/src/machines/proone_params.inc */
const PARAMS: readonly PackageParam[] = [
  { key: 'osca_freq', name: 'Oscillator A Frequency', section: 'Oscillator A', min: 0, max: 10, def: 0, continuous: true },
  { key: 'osca_octave', name: 'Oscillator A Octave', section: 'Oscillator A', min: 0, max: 3, def: 1, choices: ['1', '2', '3', '4'] },
  { key: 'osca_saw', name: 'Oscillator A Sawtooth', section: 'Oscillator A', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
  { key: 'osca_pulse', name: 'Oscillator A Pulse', section: 'Oscillator A', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'osca_pw', name: 'Oscillator A Pulse Width', section: 'Oscillator A', min: 0, max: 10, def: 5, continuous: true },
  { key: 'osca_sync', name: 'Oscillator A Sync', section: 'Oscillator A', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'oscb_freq', name: 'Oscillator B Frequency', section: 'Oscillator B', min: 0, max: 10, def: 0, continuous: true },
  { key: 'oscb_octave', name: 'Oscillator B Octave', section: 'Oscillator B', min: 0, max: 3, def: 1, choices: ['1', '2', '3', '4'] },
  { key: 'oscb_saw', name: 'Oscillator B Sawtooth', section: 'Oscillator B', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'oscb_tri', name: 'Oscillator B Triangle', section: 'Oscillator B', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'oscb_pulse', name: 'Oscillator B Pulse', section: 'Oscillator B', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'oscb_pw', name: 'Oscillator B Pulse Width', section: 'Oscillator B', min: 0, max: 10, def: 5, continuous: true },
  { key: 'oscb_lofreq', name: 'Oscillator B Low Frequency', section: 'Oscillator B', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'oscb_kybd', name: 'Oscillator B Keyboard', section: 'Oscillator B', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
  { key: 'glide', name: 'Glide Rate', section: 'Glide', min: 0, max: 10, def: 0, continuous: true },
  { key: 'glide_auto', name: 'Glide Auto', section: 'Glide', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'mix_a', name: 'Mixer Oscillator A', section: 'Mixer', min: 0, max: 10, def: 7, continuous: true },
  { key: 'mix_b', name: 'Mixer Oscillator B', section: 'Mixer', min: 0, max: 10, def: 0, continuous: true },
  { key: 'mix_noise', name: 'Mixer Noise / External', section: 'Mixer', min: 0, max: 10, def: 0, continuous: true },
  { key: 'cutoff', name: 'Filter Cutoff', section: 'Filter', min: 0, max: 10, def: 6, continuous: true, cc: 74 },
  { key: 'resonance', name: 'Filter Resonance', section: 'Filter', min: 0, max: 10, def: 0, continuous: true, cc: 71 },
  { key: 'filt_env', name: 'Filter Envelope Amount', section: 'Filter', min: 0, max: 10, def: 3, continuous: true },
  { key: 'filt_kbd', name: 'Filter Keyboard Amount', section: 'Filter', min: 0, max: 10, def: 5, continuous: true },
  { key: 'filt_a', name: 'Filter Attack', section: 'Filter Envelope', min: 0, max: 10, def: 0, continuous: true },
  { key: 'filt_d', name: 'Filter Decay', section: 'Filter Envelope', min: 0, max: 10, def: 4, continuous: true },
  { key: 'filt_s', name: 'Filter Sustain', section: 'Filter Envelope', min: 0, max: 10, def: 3, continuous: true },
  { key: 'filt_r', name: 'Filter Release', section: 'Filter Envelope', min: 0, max: 10, def: 3, continuous: true },
  { key: 'amp_a', name: 'Amplifier Attack', section: 'Amplifier Envelope', min: 0, max: 10, def: 0, continuous: true, cc: 73 },
  { key: 'amp_d', name: 'Amplifier Decay', section: 'Amplifier Envelope', min: 0, max: 10, def: 4, continuous: true },
  { key: 'amp_s', name: 'Amplifier Sustain', section: 'Amplifier Envelope', min: 0, max: 10, def: 8, continuous: true },
  { key: 'amp_r', name: 'Amplifier Release', section: 'Amplifier Envelope', min: 0, max: 10, def: 3, continuous: true, cc: 72 },
  { key: 'lfo_freq', name: 'LFO Frequency', section: 'LFO', min: 0, max: 10, def: 5, continuous: true },
  { key: 'lfo_saw', name: 'LFO Sawtooth', section: 'LFO', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'lfo_tri', name: 'LFO Triangle', section: 'LFO', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
  { key: 'lfo_square', name: 'LFO Square', section: 'LFO', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'mod_fenv', name: 'Filter Envelope Amount', section: 'Modulation', min: 0, max: 10, def: 0, continuous: true },
  { key: 'route_fenv', name: 'Filter Envelope Route', section: 'Modulation', min: 0, max: 1, def: 1, choices: ['Wheel', 'Direct'] },
  { key: 'mod_oscb', name: 'Oscillator B Amount', section: 'Modulation', min: 0, max: 10, def: 0, continuous: true },
  { key: 'route_oscb', name: 'Oscillator B Route', section: 'Modulation', min: 0, max: 1, def: 1, choices: ['Wheel', 'Direct'] },
  { key: 'mod_lfo', name: 'LFO Amount', section: 'Modulation', min: 0, max: 10, def: 0, continuous: true },
  { key: 'route_lfo', name: 'LFO Route', section: 'Modulation', min: 0, max: 1, def: 0, choices: ['Wheel', 'Direct'] },
  { key: 'dest_osca_freq', name: 'To Oscillator A Frequency', section: 'Modulation', min: 0, max: 2, def: 1, choices: ['Wheel', 'Off', 'Direct'] },
  { key: 'dest_osca_pw', name: 'To Oscillator A Pulse Width', section: 'Modulation', min: 0, max: 2, def: 1, choices: ['Wheel', 'Off', 'Direct'] },
  { key: 'dest_oscb_freq', name: 'To Oscillator B Frequency', section: 'Modulation', min: 0, max: 2, def: 1, choices: ['Wheel', 'Off', 'Direct'] },
  { key: 'dest_oscb_pw', name: 'To Oscillator B Pulse Width', section: 'Modulation', min: 0, max: 2, def: 1, choices: ['Wheel', 'Off', 'Direct'] },
  { key: 'dest_filter', name: 'To Filter', section: 'Modulation', min: 0, max: 2, def: 1, choices: ['Wheel', 'Off', 'Direct'] },
  { key: 'retrig', name: 'Retrigger', section: 'Mode', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'repeat', name: 'Repeat / External', section: 'Mode', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'drone', name: 'Drone', section: 'Mode', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'seq', name: 'Sequence', section: 'Sequencer and Arpeggiator', min: 0, max: 2, def: 1, choices: ['Sequence 1', 'Off', 'Sequence 2'] },
  { key: 'record', name: 'Record', section: 'Sequencer and Arpeggiator', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'arp', name: 'Arpeggiator', section: 'Sequencer and Arpeggiator', min: 0, max: 2, def: 1, choices: ['Up', 'Off', 'Up-Down'] },
  { key: 'volume', name: 'Volume', section: 'Output', min: 0, max: 10, def: 7, continuous: true },
  { key: 'tune', name: 'Master Tune', section: 'Output', min: 0, max: 10, def: 5, continuous: true },
  { key: 'pitch_wheel', name: 'Pitch Wheel', section: 'Performance', min: -1, max: 1, def: 0, continuous: true },
  { key: 'mod_wheel', name: 'Modulation Wheel', section: 'Performance', min: 0, max: 1, def: 0, continuous: true, cc: 1 },
  { key: 'power', name: 'Power', section: 'Performance', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
];

/**
 * lemus ships one factory preset, Default. The others are the patches its own benchmark plays
 * (machines/proone/tools/bench/main.cpp), under the benchmark's names.
 */
const PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'Bass', values: { osca_pulse: 1, resonance: 6, filt_env: 6, filt_d: 3 } },
  { name: 'Sync Sweep', values: { osca_sync: 1, mod_fenv: 7, route_fenv: 1, dest_osca_freq: 2, filt_a: 6, filt_d: 7, cutoff: 8 } },
  { name: 'Everything', values: {
    osca_pulse: 1, oscb_saw: 1, oscb_tri: 1, oscb_pulse: 1, mix_b: 7, mix_noise: 4, resonance: 9, glide: 4, lfo_square: 1, mod_lfo: 5,
    dest_oscb_pw: 2, route_lfo: 1, mod_oscb: 3, dest_filter: 2, arp: 2, lfo_freq: 7,
  } },
  { name: 'Drone Resonance', values: { drone: 1, mix_a: 0, resonance: 10, cutoff: 5 } },
];

/** The module is public/lemus/proone.js + .wasm */
export const PRO_ONE: LemusMachine = { id: 'proone', params: PARAMS, presets: PRESETS };
