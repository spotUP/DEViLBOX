/** The Matrix-1000: its parameter table and the reading of stored values, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageConfig, PackageParam } from '@engine/registry/SynthDescriptor';

declare module '@typedefs/instrument/defaults' {
  interface InstrumentConfig {
    matrix1000?: PackageConfig;
  }
}

/** `at`: the byte of the unit's 134 byte patch the row is stored in. Without it the row is no part of a patch. */
export interface MatrixParam extends PackageParam { at?: number }

const ON_OFF = ['Off', 'On'];
const WAVE_1 = ['Off', 'Pulse', 'Wave', 'Pulse and Wave'];
const WAVE_2 = [...WAVE_1, 'Noise', 'Noise, Pulse Off', 'Wave and Noise', 'Wave and Noise, Pulse Off'];
const LEVERS = ['Off', 'Bend', 'Vibrato', 'Both'];
const KEYS = ['Off', 'Portamento', 'Keyboard', 'Both'];
const SYNC = ['Off', 'Soft', 'Medium', 'Hard'];
const ENV_TRIGGER = ['Single', 'Single Reset', 'Multi', 'Multi Reset', 'External Single', 'External Single Reset', 'External Multi', 'External Multi Reset'];
const ENV_MODE = ['Normal', 'No Sustain', 'Free Run', 'Free Run, No Sustain'];
// clean/env.cpp: codes 1 and 3 behave alike
const ENV_LFO = ['Off', 'With Key', 'Always', 'With Key (3)'];
export const LFO_WAVE = ['Triangle', 'Up Sawtooth', 'Down Sawtooth', 'Square', 'Random', 'Noise', 'Sampled'];
const LFO_TRIGGER = ['Off', 'Single', 'Multi', 'External'];
const RAMP_TRIGGER = ['Single', 'Multi', 'External', 'Gated External'];
const PORTA_MODE = ['Constant Speed', 'Constant Time', 'Exponential 1', 'Exponential 2'];
const KEY_MODE = ['Reassign', 'Rotate', 'Unison', 'Reassign, Rob'];
const VIB_SOURCE = ['Off', 'Lever 2', 'Pedal 1'];
const DIVISIONS = ['Off', '4/1', '2/1', '1/1', '1/2 Dotted', '1/2', '1/2 Triplet', '1/4 Dotted', '1/4', '1/4 Triplet', '1/8 Dotted', '1/8', '1/8 Triplet', '1/16 Dotted', '1/16', '1/16 Triplet', '1/32'];
export const SOURCES = [
  'Off', 'Envelope 1', 'Envelope 2', 'Envelope 3', 'LFO 1', 'LFO 2', 'Vibrato', 'Ramp 1', 'Ramp 2', 'Keyboard', 'Portamento', 'Tracking',
  'Key Gate', 'Velocity', 'Release Velocity', 'Pressure', 'Pedal 1', 'Pedal 2', 'Lever 1', 'Lever 2', 'Lever 3',
] as const;
const stages = (e: number) => [`Envelope ${e} Delay`, `Envelope ${e} Attack`, `Envelope ${e} Decay`, `Envelope ${e} Release`, `Envelope ${e} Amplitude`];
export const DESTINATIONS: readonly string[] = [
  'Off', 'Oscillator 1 Frequency', 'Oscillator 1 Pulse Width', 'Oscillator 1 Wave Shape', 'Oscillator 2 Frequency', 'Oscillator 2 Pulse Width',
  'Oscillator 2 Wave Shape', 'Oscillator Mix', 'Filter Modulation', 'Filter Frequency', 'Filter Resonance', 'Amplifier 1', 'Amplifier 2',
  ...stages(1), ...stages(2), ...stages(3), 'LFO 1 Speed', 'LFO 1 Amplitude', 'LFO 2 Speed', 'LFO 2 Amplitude', 'Portamento Time',
];

export const BUS_COUNT = 10;
export const MATRIX_SECTION = 'Matrix Modulation';
const BUSES: readonly MatrixParam[] = Array.from({ length: BUS_COUNT }, (_, i): MatrixParam[] => [
  { key: `mod${i + 1}_source`, name: `Modulation ${i + 1} Source`, section: MATRIX_SECTION, min: 0, max: 20, def: 0, choices: SOURCES, at: 104 + 3 * i },
  { key: `mod${i + 1}_amount`, name: `Modulation ${i + 1} Amount`, section: MATRIX_SECTION, min: -63, max: 63, def: 0, at: 105 + 3 * i },
  { key: `mod${i + 1}_dest`, name: `Modulation ${i + 1} Destination`, section: MATRIX_SECTION, min: 0, max: 32, def: 0, choices: DESTINATIONS, at: 106 + 3 * i },
]).flat();

/** Same order as matrix1000-wasm/src/params.inc. The defaults are the unit's own INIT patch (clean/patch.cpp makeInitPatch). */
export const PARAMS: readonly MatrixParam[] = [
  { key: 'osc1_freq', name: 'Oscillator 1 Frequency', section: 'Oscillator 1', min: 0, max: 63, def: 0, at: 9 },
  { key: 'osc1_wave', name: 'Oscillator 1 Wave Select', section: 'Oscillator 1', min: 0, max: 3, def: 2, choices: WAVE_1, at: 13 },
  { key: 'osc1_shape', name: 'Oscillator 1 Wave Shape', section: 'Oscillator 1', min: 0, max: 63, def: 0, at: 10 },
  { key: 'osc1_width', name: 'Oscillator 1 Pulse Width', section: 'Oscillator 1', min: 0, max: 63, def: 31, at: 11 },
  { key: 'osc1_freq_lfo1', name: 'Oscillator 1 Frequency by LFO 1', section: 'Oscillator 1', min: -63, max: 63, def: 0, at: 86 },
  { key: 'osc1_width_lfo2', name: 'Oscillator 1 Pulse Width by LFO 2', section: 'Oscillator 1', min: -63, max: 63, def: 0, at: 87 },
  { key: 'osc1_levers', name: 'Oscillator 1 Levers', section: 'Oscillator 1', min: 0, max: 3, def: 1, choices: LEVERS, at: 12 },
  { key: 'osc1_porta', name: 'Oscillator 1 Portamento', section: 'Oscillator 1', min: 0, max: 1, def: 0, choices: ON_OFF, at: 21 },
  { key: 'osc1_click', name: 'Oscillator 1 Click', section: 'Oscillator 1', min: 0, max: 1, def: 0, choices: ON_OFF, at: 22 },
  { key: 'osc2_freq', name: 'Oscillator 2 Frequency', section: 'Oscillator 2', min: 0, max: 63, def: 0, at: 14 },
  { key: 'osc2_detune', name: 'Oscillator 2 Detune', section: 'Oscillator 2', min: -31, max: 31, def: 0, at: 19 },
  { key: 'osc2_wave', name: 'Oscillator 2 Wave Select', section: 'Oscillator 2', min: 0, max: 7, def: 0, choices: WAVE_2, at: 18 },
  { key: 'osc2_shape', name: 'Oscillator 2 Wave Shape', section: 'Oscillator 2', min: 0, max: 63, def: 0, at: 15 },
  { key: 'osc2_width', name: 'Oscillator 2 Pulse Width', section: 'Oscillator 2', min: 0, max: 63, def: 31, at: 16 },
  { key: 'osc2_freq_lfo1', name: 'Oscillator 2 Frequency by LFO 1', section: 'Oscillator 2', min: -63, max: 63, def: 0, at: 88 },
  { key: 'osc2_width_lfo2', name: 'Oscillator 2 Pulse Width by LFO 2', section: 'Oscillator 2', min: -63, max: 63, def: 0, at: 89 },
  { key: 'osc2_levers', name: 'Oscillator 2 Levers', section: 'Oscillator 2', min: 0, max: 3, def: 1, choices: LEVERS, at: 17 },
  { key: 'osc2_keys', name: 'Oscillator 2 Keyboard', section: 'Oscillator 2', min: 0, max: 3, def: 2, choices: KEYS, at: 23 },
  { key: 'osc2_click', name: 'Oscillator 2 Click', section: 'Oscillator 2', min: 0, max: 1, def: 0, choices: ON_OFF, at: 24 },
  { key: 'sync', name: 'Oscillator Sync', section: 'Mixer', min: 0, max: 3, def: 0, choices: SYNC, at: 25 },
  { key: 'mix', name: 'Oscillator Mix', section: 'Mixer', min: 0, max: 63, def: 63, at: 20 },
  { key: 'cutoff', name: 'Filter Frequency', section: 'Filter', min: 0, max: 127, def: 127, cc: 74, at: 26 },
  { key: 'resonance', name: 'Filter Resonance', section: 'Filter', min: 0, max: 63, def: 0, cc: 71, at: 27 },
  { key: 'filter_env1', name: 'Filter by Envelope 1', section: 'Filter', min: -63, max: 63, def: 0, at: 90 },
  { key: 'filter_pressure', name: 'Filter by Pressure', section: 'Filter', min: -63, max: 63, def: 0, at: 91 },
  { key: 'filter_levers', name: 'Filter Levers', section: 'Filter', min: 0, max: 3, def: 0, choices: LEVERS, at: 28 },
  { key: 'filter_keys', name: 'Filter Keyboard', section: 'Filter', min: 0, max: 3, def: 0, choices: KEYS, at: 29 },
  { key: 'fm', name: 'Filter Frequency Modulation', section: 'Filter', min: 0, max: 63, def: 0, at: 30 },
  { key: 'fm_env3', name: 'Frequency Modulation by Envelope 3', section: 'Filter', min: -63, max: 63, def: 0, at: 100 },
  { key: 'fm_pressure', name: 'Frequency Modulation by Pressure', section: 'Filter', min: -63, max: 63, def: 0, at: 101 },
  { key: 'vca1', name: 'Amplifier 1 Level', section: 'Amplifier', min: 0, max: 63, def: 63, at: 31 },
  { key: 'vca1_velocity', name: 'Amplifier 1 by Velocity', section: 'Amplifier', min: -63, max: 63, def: 0, at: 92 },
  { key: 'vca2_env2', name: 'Amplifier 2 by Envelope 2', section: 'Amplifier', min: -63, max: 63, def: 63, at: 93 },
  { key: 'env1_delay', name: 'Envelope 1 Delay', section: 'Envelope 1', min: 0, max: 63, def: 0, at: 50 },
  { key: 'env1_attack', name: 'Envelope 1 Attack', section: 'Envelope 1', min: 0, max: 63, def: 0, at: 51 },
  { key: 'env1_decay', name: 'Envelope 1 Decay', section: 'Envelope 1', min: 0, max: 63, def: 0, at: 52 },
  { key: 'env1_sustain', name: 'Envelope 1 Sustain', section: 'Envelope 1', min: 0, max: 63, def: 63, at: 53 },
  { key: 'env1_release', name: 'Envelope 1 Release', section: 'Envelope 1', min: 0, max: 63, def: 0, at: 54 },
  { key: 'env1_amount', name: 'Envelope 1 Amplitude', section: 'Envelope 1', min: 0, max: 63, def: 0, at: 55 },
  { key: 'env1_velocity', name: 'Envelope 1 Amplitude by Velocity', section: 'Envelope 1', min: -63, max: 63, def: 0, at: 94 },
  { key: 'env1_trigger', name: 'Envelope 1 Trigger', section: 'Envelope 1', min: 0, max: 7, def: 0, choices: ENV_TRIGGER, at: 49 },
  { key: 'env1_mode', name: 'Envelope 1 Mode', section: 'Envelope 1', min: 0, max: 3, def: 0, choices: ENV_MODE, at: 57 },
  { key: 'env1_lfo', name: 'Envelope 1 LFO 1 Trigger', section: 'Envelope 1', min: 0, max: 3, def: 0, choices: ENV_LFO, at: 56 },
  { key: 'env2_delay', name: 'Envelope 2 Delay', section: 'Envelope 2', min: 0, max: 63, def: 0, at: 59 },
  { key: 'env2_attack', name: 'Envelope 2 Attack', section: 'Envelope 2', min: 0, max: 63, def: 0, cc: 73, at: 60 },
  { key: 'env2_decay', name: 'Envelope 2 Decay', section: 'Envelope 2', min: 0, max: 63, def: 0, at: 61 },
  { key: 'env2_sustain', name: 'Envelope 2 Sustain', section: 'Envelope 2', min: 0, max: 63, def: 63, at: 62 },
  { key: 'env2_release', name: 'Envelope 2 Release', section: 'Envelope 2', min: 0, max: 63, def: 0, cc: 72, at: 63 },
  { key: 'env2_amount', name: 'Envelope 2 Amplitude', section: 'Envelope 2', min: 0, max: 63, def: 63, at: 64 },
  { key: 'env2_velocity', name: 'Envelope 2 Amplitude by Velocity', section: 'Envelope 2', min: -63, max: 63, def: 0, at: 95 },
  { key: 'env2_trigger', name: 'Envelope 2 Trigger', section: 'Envelope 2', min: 0, max: 7, def: 0, choices: ENV_TRIGGER, at: 58 },
  { key: 'env2_mode', name: 'Envelope 2 Mode', section: 'Envelope 2', min: 0, max: 3, def: 0, choices: ENV_MODE, at: 66 },
  { key: 'env2_lfo', name: 'Envelope 2 LFO 1 Trigger', section: 'Envelope 2', min: 0, max: 3, def: 0, choices: ENV_LFO, at: 65 },
  { key: 'env3_delay', name: 'Envelope 3 Delay', section: 'Envelope 3', min: 0, max: 63, def: 0, at: 68 },
  { key: 'env3_attack', name: 'Envelope 3 Attack', section: 'Envelope 3', min: 0, max: 63, def: 0, at: 69 },
  { key: 'env3_decay', name: 'Envelope 3 Decay', section: 'Envelope 3', min: 0, max: 63, def: 0, at: 70 },
  { key: 'env3_sustain', name: 'Envelope 3 Sustain', section: 'Envelope 3', min: 0, max: 63, def: 63, at: 71 },
  { key: 'env3_release', name: 'Envelope 3 Release', section: 'Envelope 3', min: 0, max: 63, def: 0, at: 72 },
  { key: 'env3_amount', name: 'Envelope 3 Amplitude', section: 'Envelope 3', min: 0, max: 63, def: 0, at: 73 },
  { key: 'env3_velocity', name: 'Envelope 3 Amplitude by Velocity', section: 'Envelope 3', min: -63, max: 63, def: 0, at: 96 },
  { key: 'env3_trigger', name: 'Envelope 3 Trigger', section: 'Envelope 3', min: 0, max: 7, def: 0, choices: ENV_TRIGGER, at: 67 },
  { key: 'env3_mode', name: 'Envelope 3 Mode', section: 'Envelope 3', min: 0, max: 3, def: 0, choices: ENV_MODE, at: 75 },
  { key: 'env3_lfo', name: 'Envelope 3 LFO 1 Trigger', section: 'Envelope 3', min: 0, max: 3, def: 0, choices: ENV_LFO, at: 74 },
  { key: 'lfo1_speed', name: 'LFO 1 Speed', section: 'LFO 1', min: 0, max: 63, def: 0, at: 35 },
  { key: 'lfo1_speed_mod', name: 'LFO 1 Speed by Pressure', section: 'LFO 1', min: -63, max: 63, def: 0, at: 102 },
  { key: 'lfo1_amount', name: 'LFO 1 Amplitude', section: 'LFO 1', min: 0, max: 63, def: 0, at: 41 },
  { key: 'lfo1_ramp', name: 'LFO 1 Amplitude by Ramp 1', section: 'LFO 1', min: -63, max: 63, def: 0, at: 97 },
  { key: 'lfo1_wave', name: 'LFO 1 Wave', section: 'LFO 1', min: 0, max: 6, def: 0, choices: LFO_WAVE, at: 38 },
  { key: 'lfo1_sample', name: 'LFO 1 Sample Source', section: 'LFO 1', min: 0, max: 20, def: 0, choices: SOURCES, at: 40 },
  { key: 'lfo1_trigger', name: 'LFO 1 Trigger', section: 'LFO 1', min: 0, max: 3, def: 0, choices: LFO_TRIGGER, at: 36 },
  { key: 'lfo1_retrigger', name: 'LFO 1 Retrigger Point', section: 'LFO 1', min: 0, max: 31, def: 0, at: 39 },
  { key: 'lfo1_lag', name: 'LFO 1 Lag', section: 'LFO 1', min: 0, max: 1, def: 0, choices: ON_OFF, at: 37 },
  { key: 'lfo1_sync', name: 'LFO 1 Tempo Sync', section: 'LFO 1', min: 0, max: 16, def: 0, choices: DIVISIONS },
  { key: 'lfo2_speed', name: 'LFO 2 Speed', section: 'LFO 2', min: 0, max: 63, def: 0, at: 42 },
  { key: 'lfo2_speed_mod', name: 'LFO 2 Speed by Keyboard', section: 'LFO 2', min: -63, max: 63, def: 0, at: 103 },
  { key: 'lfo2_amount', name: 'LFO 2 Amplitude', section: 'LFO 2', min: 0, max: 63, def: 0, at: 48 },
  { key: 'lfo2_ramp', name: 'LFO 2 Amplitude by Ramp 2', section: 'LFO 2', min: -63, max: 63, def: 0, at: 98 },
  { key: 'lfo2_wave', name: 'LFO 2 Wave', section: 'LFO 2', min: 0, max: 6, def: 0, choices: LFO_WAVE, at: 45 },
  { key: 'lfo2_sample', name: 'LFO 2 Sample Source', section: 'LFO 2', min: 0, max: 20, def: 0, choices: SOURCES, at: 47 },
  { key: 'lfo2_trigger', name: 'LFO 2 Trigger', section: 'LFO 2', min: 0, max: 3, def: 0, choices: LFO_TRIGGER, at: 43 },
  { key: 'lfo2_retrigger', name: 'LFO 2 Retrigger Point', section: 'LFO 2', min: 0, max: 31, def: 0, at: 46 },
  { key: 'lfo2_lag', name: 'LFO 2 Lag', section: 'LFO 2', min: 0, max: 1, def: 0, choices: ON_OFF, at: 44 },
  { key: 'lfo2_sync', name: 'LFO 2 Tempo Sync', section: 'LFO 2', min: 0, max: 16, def: 0, choices: DIVISIONS },
  { key: 'ramp1_rate', name: 'Ramp 1 Rate', section: 'Ramps', min: 0, max: 63, def: 0, at: 82 },
  { key: 'ramp1_trigger', name: 'Ramp 1 Trigger', section: 'Ramps', min: 0, max: 3, def: 0, choices: RAMP_TRIGGER, at: 83 },
  { key: 'ramp2_rate', name: 'Ramp 2 Rate', section: 'Ramps', min: 0, max: 63, def: 0, at: 84 },
  { key: 'ramp2_trigger', name: 'Ramp 2 Trigger', section: 'Ramps', min: 0, max: 3, def: 0, choices: RAMP_TRIGGER, at: 85 },
  { key: 'track_input', name: 'Tracking Input', section: 'Tracking Generator', min: 0, max: 20, def: 9, choices: SOURCES, at: 76 },
  { key: 'track_1', name: 'Tracking Point 1', section: 'Tracking Generator', min: 0, max: 63, def: 0, at: 77 },
  { key: 'track_2', name: 'Tracking Point 2', section: 'Tracking Generator', min: 0, max: 63, def: 15, at: 78 },
  { key: 'track_3', name: 'Tracking Point 3', section: 'Tracking Generator', min: 0, max: 63, def: 31, at: 79 },
  { key: 'track_4', name: 'Tracking Point 4', section: 'Tracking Generator', min: 0, max: 63, def: 47, at: 80 },
  { key: 'track_5', name: 'Tracking Point 5', section: 'Tracking Generator', min: 0, max: 63, def: 63, at: 81 },
  { key: 'key_mode', name: 'Keyboard Mode', section: 'Keyboard', min: 0, max: 3, def: 0, choices: KEY_MODE, at: 8 },
  { key: 'porta_rate', name: 'Portamento Rate', section: 'Keyboard', min: 0, max: 63, def: 0, at: 32 },
  { key: 'porta_velocity', name: 'Portamento by Velocity', section: 'Keyboard', min: -63, max: 63, def: 0, at: 99 },
  { key: 'porta_mode', name: 'Portamento Mode', section: 'Keyboard', min: 0, max: 3, def: 0, choices: PORTA_MODE, at: 33 },
  { key: 'legato', name: 'Legato Portamento', section: 'Keyboard', min: 0, max: 1, def: 0, choices: ON_OFF, at: 34 },
  ...BUSES,
  { key: 'vib_speed', name: 'Vibrato Speed', section: 'Vibrato', min: 0, max: 63, def: 40 },
  { key: 'vib_speed_source', name: 'Vibrato Speed Modulation Source', section: 'Vibrato', min: 0, max: 2, def: 0, choices: VIB_SOURCE },
  { key: 'vib_speed_mod', name: 'Vibrato Speed Modulation', section: 'Vibrato', min: 0, max: 63, def: 0 },
  { key: 'vib_wave', name: 'Vibrato Wave', section: 'Vibrato', min: 0, max: 6, def: 0, choices: LFO_WAVE },
  { key: 'vib_amount', name: 'Vibrato Amplitude', section: 'Vibrato', min: 0, max: 63, def: 0 },
  { key: 'vib_amount_source', name: 'Vibrato Amplitude Modulation Source', section: 'Vibrato', min: 0, max: 2, def: 1, choices: VIB_SOURCE },
  { key: 'vib_amount_mod', name: 'Vibrato Amplitude Modulation', section: 'Vibrato', min: 0, max: 63, def: 63 },
  { key: 'tune', name: 'Master Tune', section: 'Unit', min: -31, max: 31, def: 0 },
  { key: 'transpose', name: 'Master Transpose', section: 'Unit', min: -24, max: 24, def: 0 },
  { key: 'bend_range', name: 'Bend Range', section: 'Unit', min: 0, max: 24, def: 2 },
  { key: 'unison', name: 'Unison', section: 'Unit', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'timing', name: 'Controller Timing', section: 'Unit', min: 0, max: 1, def: 0, choices: ['Original', 'Smooth'] },
  { key: 'spread', name: 'Analog Spread', section: 'Unit', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'spread_amount', name: 'Analog Spread Amount', section: 'Unit', min: 0, max: 2, def: 1, continuous: true },
  { key: 'spread_unit', name: 'Analog Spread Unit', section: 'Unit', min: 1, max: 999, def: 1 },
  { key: 'spread_filter', name: 'Analog Spread Filter Table', section: 'Unit', min: 0, max: 1, def: 0, choices: ['Drawn per Unit', 'Measured Unit'] },
  { key: 'bend', name: 'Pitch Bend (Lever 1)', section: 'Performance', min: -1, max: 1, def: 0, continuous: true },
  { key: 'lever2', name: 'Modulation (Lever 2)', section: 'Performance', min: 0, max: 127, def: 0, cc: 1 },
  { key: 'lever3', name: 'Lever 3', section: 'Performance', min: 0, max: 127, def: 0, cc: 2 },
  { key: 'pedal1', name: 'Pedal 1', section: 'Performance', min: 0, max: 127, def: 0, cc: 4 },
  { key: 'pedal2', name: 'Pedal 2', section: 'Performance', min: 0, max: 127, def: 0 },
  { key: 'pressure', name: 'Pressure', section: 'Performance', min: 0, max: 127, def: 0 },
  { key: 'volume', name: 'Volume', section: 'Performance', min: 0, max: 127, def: 127, cc: 7 },
];

const INDEX = new Map(PARAMS.map((p, i) => [p.key, i]));
export const at = (key: string): number => {
  const index = INDEX.get(key);
  if (index === undefined) throw new Error(`no Matrix-1000 parameter ${key}`);
  return index;
};

/** Full vector: defaults where the instrument stores nothing, the rest inside the control's range */
export const matrixValues = (params: readonly (number | null | undefined)[] = []): number[] =>
  PARAMS.map((p, i) => {
    const v = params[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return p.def;
    const inRange = Math.min(p.max, Math.max(p.min, v));
    return p.continuous ? inRange : Math.round(inRange);
  });

/** A value as the panel and the editor print it */
export const printValue = (p: PackageParam, value: number): string =>
  p.choices ? p.choices[Math.round(value) - p.min] ?? String(value) : p.continuous ? value.toFixed(2) : String(Math.round(value));
