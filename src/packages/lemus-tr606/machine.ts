/** The TR-606: its parameters, presets, ROM and rendered hits, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { HitPlan } from '../lemus-shared/hits/plan';
import type { LemusMachine, LemusPreset } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/**
 * Same order as lemus-wasm/src/machines/tr606_params.inc; knobs in the 0 to 10 their readouts show. Upstream takes only CC 7; the
 * others are the ones the TR-808 and TR-909 here have for the same drums. `note`: the drum of the TRACK/INSTRUMENT number a step
 * key has, which the key plays until the CPU's ROM is there.
 */
const PARAMS: readonly PackageParam[] = [
  { key: 'ac_level', name: 'Accent Level', section: 'Levels', min: 0, max: 10, def: 5, continuous: true, cc: 71, hint: 'How much louder an accented strike is.' },
  { key: 'bd_level', name: 'BD Level', section: 'Levels', min: 0, max: 10, def: 7, continuous: true, cc: 24 },
  { key: 'sd_level', name: 'SD Level', section: 'Levels', min: 0, max: 10, def: 7, continuous: true, cc: 29 },
  { key: 'tom_level', name: 'L/H Tom Level', section: 'Levels', min: 0, max: 10, def: 7, continuous: true, cc: 48 },
  { key: 'cy_level', name: 'CY Level', section: 'Levels', min: 0, max: 10, def: 7, continuous: true, cc: 85 },
  { key: 'hh_level', name: 'O/C Hi-Hat Level', section: 'Levels', min: 0, max: 10, def: 7, continuous: true, cc: 63 },
  { key: 'volume', name: 'Power / Volume', section: 'Output', min: 0, max: 10, def: 7, continuous: true, cc: 7, hint: 'At 0 the unit is switched off, as on the front.' },
  { key: 'tempo', name: 'Tempo', section: 'Sequencer', min: 0, max: 10, def: 4.5579635, continuous: true, hint: 'The clock of the unit. It also reaches the open hi-hat, which rings shorter at a fast tempo.' },
  { key: 'tm3', name: 'TM3 Noise Generator', section: 'Service', min: 0, max: 10, def: 5, continuous: true, hint: 'How loud the noise of the snare and the toms is.' },
  { key: 'tm2', name: 'TM2 Tempo Clock', section: 'Service', min: 0, max: 10, def: 4.2432217, continuous: true, hint: 'Trims the clock behind Tempo.' },
  { key: 'mode', name: 'Mode', section: 'Sequencer', min: 0, max: 3, def: 2, choices: ['Track Write', 'Track Play', 'Pattern Play', 'Pattern Write'], needsRom: true },
  { key: 'instrument', name: 'Track / Instrument', section: 'Sequencer', min: 0, max: 7, def: 0, choices: ['1 AC', '2 BD', '3 SD', '4 LT', '5 HT', '6 CY', '7 OH', '8 CH'], needsRom: true },
  { key: 'scale', name: 'Scale', section: 'Sequencer', min: 0, max: 3, def: 0, choices: ['1', '2', '3', '4'], needsRom: true },
  { key: 'tm1', name: 'TM1 INT Clock', section: 'Service', min: 0, max: 10, def: 5, continuous: true, needsRom: true, hint: 'How often the CPU looks at its keys and its clock.' },
  { key: 't1', name: 'T1 CPU Clock', section: 'Service', min: 0, max: 10, def: 5, continuous: true, needsRom: true, hint: 'The speed of the CPU.' },
  { key: 'run', name: 'Run/Stop', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The song\'s clock runs the rhythm, as DIN sync does.' },
  { key: 'key_1', name: 'Step Key 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_2', name: 'Step Key 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'key_3', name: 'Step Key 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'key_4', name: 'Step Key 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 41 },
  { key: 'key_5', name: 'Step Key 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 47 },
  { key: 'key_6', name: 'Step Key 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 49 },
  { key: 'key_7', name: 'Step Key 7', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 46 },
  { key: 'key_8', name: 'Step Key 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'key_9', name: 'Step Key 9', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_10', name: 'Step Key 10', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_11', name: 'Step Key 11', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_12', name: 'Step Key 12', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_13', name: 'Step Key 13', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_14', name: 'Step Key 14', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_15', name: 'Step Key 15', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_16', name: 'Step Key 16', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_clear', name: 'Pattern Clear', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_function', name: 'Function', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_group', name: 'Pattern Group', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tap', name: 'Tap', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
];

/** lemus ships one factory preset, Default. The others are DEViLBOX's own; VOLUME makes them equally loud. */
const PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'Acid Partner', values: { bd_level: 9, sd_level: 6, hh_level: 8.5, cy_level: 5, ac_level: 7, volume: 6.04 } },
  { name: 'Kick Forward', values: { bd_level: 10, sd_level: 6, tom_level: 6, cy_level: 5, hh_level: 5.5, volume: 6.8 } },
  { name: 'Snare Forward', values: { sd_level: 10, bd_level: 6, hh_level: 5.5, tm3: 8, volume: 7.19 } },
  { name: 'Tin Hats', values: { hh_level: 10, cy_level: 8, bd_level: 6, tempo: 7, volume: 6.14 } },
  { name: 'Tom Talk', values: { tom_level: 10, bd_level: 6, sd_level: 5, cy_level: 5, hh_level: 5, volume: 6.44 } },
  { name: 'Quiet Metal', values: { cy_level: 3.5, hh_level: 4, bd_level: 8, sd_level: 8, volume: 7.19 } },
  { name: 'Ride the Cymbal', values: { cy_level: 10, hh_level: 5, bd_level: 7.5, sd_level: 5.5, volume: 6.9 } },
  { name: 'Hard Accents', values: { ac_level: 10, bd_level: 6, sd_level: 6, hh_level: 6, volume: 6.34 } },
  { name: 'No Accents', values: { ac_level: 0, bd_level: 8, hh_level: 7.5, volume: 7.19 } },
  { name: 'Dry Noise', values: { tm3: 0, sd_level: 9, hh_level: 6.5, cy_level: 6, tempo: 9 } },
];

export const TR606: LemusMachine = {
  id: 'tr606',
  params: PARAMS,
  presets: PRESETS,
  roms: {
    store: 'lemus-tr606',
    files: [{ file: 'd650c-128.ic4', size: 2048, sha1: 'ae605ce2b95adc2e0bacde3cd7ed0f39ac88b981', what: 'the CPU program' }],
    missing: 'All voices play without a ROM. The unit\'s own sequencer (step keys, Run/Stop, Mode, Scale) needs the program of its CPU, from a dump of your own unit.',
  },
};

/** The voices in the order of upstream's Voice, then the accent */
export const TR606_VOICES = ['BD', 'SD', 'LT', 'HT', 'CY', 'OH', 'CH'] as const;

const NOISE = ['tm3'];

/**
 * What is rendered ahead. The variants and the fades are measured (thoughts/shared/research/lemus-tr606-parameter-audit-2026-12-30.md).
 * The two hats share an envelope, and the closed hat and the cymbal the metal oscillators (together 2.7 dB louder than two apart),
 * so each pair is a hit of its own. The clock's pulses shut the open hat, so it
 * hears the tempo.
 */
export const TR606_HITS: HitPlan = {
  voices: 7,
  accentBit: 1 << 7,
  shipped: true,
  velocities: [90, 127],
  song: [90, 127],
  accentControls: ['ac_level'],
  hits: [
    { bits: 1 << 5 | 1 << 6, notes: [46, 42], controls: ['hh_level', 'tempo', 'tm2'], variants: 4, seconds: 2 },
    { bits: 1 << 4 | 1 << 6, notes: [49, 42], controls: ['cy_level', 'hh_level'], variants: 4, seconds: 5 },
    { bits: 1 << 0, notes: [36], controls: ['bd_level'], variants: 1, seconds: 2 },
    { bits: 1 << 1, notes: [38], controls: ['sd_level', ...NOISE], variants: 4, seconds: 2 },
    { bits: 1 << 6, notes: [42], controls: ['hh_level'], variants: 4, seconds: 2 },
    { bits: 1 << 5, notes: [46], controls: ['hh_level', 'tempo', 'tm2'], variants: 4, seconds: 3 },
    { bits: 1 << 2, notes: [41], controls: ['tom_level', ...NOISE], variants: 2, seconds: 3 },
    { bits: 1 << 3, notes: [48], controls: ['tom_level', ...NOISE], variants: 2, seconds: 3 },
    { bits: 1 << 4, notes: [49], controls: ['cy_level'], variants: 4, seconds: 5 },
  ],
  fades: { '2>2': 0.005, '5>6': 0.08 },
};

/** lemus_lamps: one name per bit */
export const TR606_LAMPS: readonly string[] = [
  ...Array.from({ length: 16 }, (_, i) => `Step ${i + 1}`), 'Group I', 'Group II', 'Running', ...TR606_VOICES,
];
