/** The TR-808: its parameters, presets, ROM and rendered hits, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { HitPlan } from '../lemus-shared/hits/plan';
import type { LemusMachine, LemusPreset } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/**
 * Same order as lemus-wasm/src/machines/tr808_params.inc; knobs in the 0 to 10 their dials print. The controller numbers are the
 * TR-8's for the same knobs, as upstream has them. Without the ROM the step keys 2 to 12 play the voices of the INSTRUMENT
 * switch at those numbers.
 */
const PARAMS: readonly PackageParam[] = [
  { key: 'ac_level', name: 'Accent Level', section: 'Output', min: 0, max: 10, def: 7.5, continuous: true, cc: 71, hint: 'Loudness of accented hits. A note at velocity 100 or more is accented.' },
  { key: 'bd_level', name: 'BD Level', section: 'Bass Drum', min: 0, max: 10, def: 7.5, continuous: true, cc: 24 },
  { key: 'bd_tone', name: 'BD Tone', section: 'Bass Drum', min: 0, max: 10, def: 5, continuous: true, cc: 21 },
  { key: 'bd_decay', name: 'BD Decay', section: 'Bass Drum', min: 0, max: 10, def: 5, continuous: true, cc: 23 },
  { key: 'sd_level', name: 'SD Level', section: 'Snare Drum', min: 0, max: 10, def: 7.5, continuous: true, cc: 29 },
  { key: 'sd_tone', name: 'SD Tone', section: 'Snare Drum', min: 0, max: 10, def: 5, continuous: true, cc: 25 },
  { key: 'sd_snappy', name: 'SD Snappy', section: 'Snare Drum', min: 0, max: 10, def: 5, continuous: true, cc: 26 },
  { key: 'lt_level', name: 'LT/LC Level', section: 'Low Tom / Conga', min: 0, max: 10, def: 7.5, continuous: true, cc: 48 },
  { key: 'lt_tuning', name: 'LT/LC Tuning', section: 'Low Tom / Conga', min: 0, max: 10, def: 5, continuous: true, cc: 46 },
  { key: 'mt_level', name: 'MT/MC Level', section: 'Mid Tom / Conga', min: 0, max: 10, def: 7.5, continuous: true, cc: 51 },
  { key: 'mt_tuning', name: 'MT/MC Tuning', section: 'Mid Tom / Conga', min: 0, max: 10, def: 5, continuous: true, cc: 49 },
  { key: 'ht_level', name: 'HT/HC Level', section: 'Hi Tom / Conga', min: 0, max: 10, def: 7.5, continuous: true, cc: 54 },
  { key: 'ht_tuning', name: 'HT/HC Tuning', section: 'Hi Tom / Conga', min: 0, max: 10, def: 5, continuous: true, cc: 52 },
  { key: 'rs_level', name: 'RS/CL Level', section: 'Rim Shot / Claves', min: 0, max: 10, def: 7.5, continuous: true, cc: 57 },
  { key: 'cp_level', name: 'CP/MA Level', section: 'Clap / Maracas', min: 0, max: 10, def: 7.5, continuous: true, cc: 60 },
  { key: 'cb_level', name: 'CB Level', section: 'Cowbell', min: 0, max: 10, def: 7.5, continuous: true, cc: 88 },
  { key: 'cy_level', name: 'CY Level', section: 'Cymbal', min: 0, max: 10, def: 7.5, continuous: true, cc: 85 },
  { key: 'cy_tone', name: 'CY Tone', section: 'Cymbal', min: 0, max: 10, def: 5, continuous: true, cc: 83 },
  { key: 'cy_decay', name: 'CY Decay', section: 'Cymbal', min: 0, max: 10, def: 5, continuous: true, cc: 84 },
  { key: 'oh_level', name: 'OH Level', section: 'Hi-Hats', min: 0, max: 10, def: 7.5, continuous: true, cc: 82 },
  { key: 'oh_decay', name: 'OH Decay', section: 'Hi-Hats', min: 0, max: 10, def: 5, continuous: true, cc: 81 },
  { key: 'ch_level', name: 'CH Level', section: 'Hi-Hats', min: 0, max: 10, def: 7.5, continuous: true, cc: 63 },
  { key: 'volume', name: 'Master Volume', section: 'Output', min: 0, max: 10, def: 7, continuous: true, cc: 7 },
  { key: 'lc', name: 'Low Conga', section: 'Low Tom / Conga', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'mc', name: 'Mid Conga', section: 'Mid Tom / Conga', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'hc', name: 'Hi Conga', section: 'Hi Tom / Conga', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'cl', name: 'Claves', section: 'Rim Shot / Claves', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'ma', name: 'Maracas', section: 'Clap / Maracas', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'revision', name: 'Circuit', section: 'Service', min: 0, max: 1, def: 1, choices: ['Early', 'Late'], hint: 'The two units of the service view: the first boards, or the later one the model is fitted to.' },
  { key: 'bddecaymax', name: 'BD Decay Max', section: 'Service', min: 0.804, max: 1.185, def: 0.804, continuous: true, hint: 'How long the kick rings at full Decay, in seconds; it differs from unit to unit.' },
  { key: 'tm_cp', name: 'TM3 C.P. Offset', section: 'Service', min: 0, max: 10, def: 3.7, continuous: true, hint: 'The offset of the clap: how its first strikes overlap.' },
  { key: 'tm_noise', name: 'TM4 W.N. Level', section: 'Service', min: 0, max: 10, def: 6.5907907, continuous: true },
  { key: 'tm_cb1', name: 'TM1 Cowbell Freq.1', section: 'Service', min: 0, max: 10, def: 9.158062, continuous: true },
  { key: 'tm_cb2', name: 'TM2 Cowbell Freq.2', section: 'Service', min: 0, max: 10, def: 8.1989145, continuous: true },
  { key: 'plug_bd', name: 'BD Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the voice out of the mix, as on the unit. The jack leads nowhere here, so the voice is silent.' },
  { key: 'plug_sd', name: 'SD Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_lt', name: 'LT/LC Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_mt', name: 'MT/MC Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_ht', name: 'HT/HC Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_rs', name: 'RS/CL Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_cp', name: 'CP/MA Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_cb', name: 'CB Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_cy', name: 'CY Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_oh', name: 'OH Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_ch', name: 'CH Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ON_OFF },
  { key: 'tempo', name: 'Tempo', section: 'Sequencer', min: 0, max: 10, def: 6.2893402, continuous: true, needsRom: true },
  { key: 'fine', name: 'Fine', section: 'Sequencer', min: 0, max: 10, def: 5, continuous: true, needsRom: true },
  { key: 'mode', name: 'Mode', section: 'Sequencer', min: 0, max: 5, def: 3, choices: ['Pattern Clear', '1st Part', '2nd Part', 'Manual Play', 'Play', 'Compose'], needsRom: true },
  { key: 'instrument', name: 'Instrument / Rhythm Track', section: 'Sequencer', min: 0, max: 11, def: 0, choices: ['1 AC', '2 BD', '3 SD', '4 LT', '5 MT', '6 HT', '7 RS', '8 CP', '9 CB', '10 CY', '11 OH', '12 CH'], needsRom: true },
  { key: 'autofill', name: 'Auto Fill In', section: 'Sequencer', min: 0, max: 5, def: 0, choices: ['Manual', '16', '12', '8', '4', '2'], needsRom: true },
  { key: 'variation', name: 'Basic Variation', section: 'Sequencer', min: 0, max: 2, def: 0, choices: ['A', 'AB', 'B'], needsRom: true },
  { key: 'ifvariation', name: 'I/F Variation', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ['A', 'B'], needsRom: true },
  { key: 'prescale', name: 'Pre-Scale', section: 'Sequencer', min: 0, max: 3, def: 2, choices: ['1', '2', '3', '4'], needsRom: true },
  { key: 'tm_int', name: 'TM1 INT Clock', section: 'Service', min: 0, max: 10, def: 5, continuous: true, needsRom: true },
  { key: 'tm_tempo', name: 'TM2 Tempo Clock', section: 'Service', min: 0, max: 10, def: 5, continuous: true, needsRom: true },
  { key: 'run', name: 'Start/Stop', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: "The song's clock runs the rhythm, as DIN sync does." },
  { key: 'key_1', name: 'Step Key 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_2', name: 'Step Key 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'key_3', name: 'Step Key 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'key_4', name: 'Step Key 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 41 },
  { key: 'key_5', name: 'Step Key 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 45 },
  { key: 'key_6', name: 'Step Key 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 48 },
  { key: 'key_7', name: 'Step Key 7', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 37 },
  { key: 'key_8', name: 'Step Key 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 39 },
  { key: 'key_9', name: 'Step Key 9', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 56 },
  { key: 'key_10', name: 'Step Key 10', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 49 },
  { key: 'key_11', name: 'Step Key 11', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 46 },
  { key: 'key_12', name: 'Step Key 12', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'key_13', name: 'Step Key 13', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_14', name: 'Step Key 14', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_15', name: 'Step Key 15', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_16', name: 'Step Key 16', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_clear', name: 'Clear', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tap', name: 'Tap / Fill In', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
];

/** lemus ships one factory preset, Default. The others are DEViLBOX's own; MASTER VOLUME makes them equally loud. */
const PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'Long Boom', values: { bd_decay: 10, bd_tone: 2, bddecaymax: 1.185, sd_snappy: 7, ch_level: 6, cy_decay: 8, volume: 5.7 } },
  { name: 'Tight Electro', values: { bd_decay: 1.5, bd_tone: 8, sd_tone: 7, sd_snappy: 8, oh_decay: 2, cy_decay: 2, cp_level: 8.5, volume: 7.8 } },
  { name: 'Congas and Claves', values: { lc: 1, mc: 1, hc: 1, cl: 1, ma: 1, bd_decay: 3, sd_level: 5, rs_level: 9, volume: 7.8 } },
  { name: 'Miami Bass', values: { bd_level: 10, bd_decay: 9, bd_tone: 6, sd_snappy: 9, sd_tone: 3, ch_level: 5, cb_level: 6, volume: 4.4 } },
  { name: 'Low Toms', values: { lt_tuning: 0, mt_tuning: 1, ht_tuning: 2, lt_level: 9.5, mt_level: 9.5, ht_level: 9.5, bd_decay: 6, volume: 6.7 } },
  { name: 'Soft Box', values: { bd_tone: 0, sd_tone: 2, sd_snappy: 3, ch_level: 5, oh_level: 5, cy_tone: 1, cy_level: 6, cp_level: 5.5, ac_level: 4, volume: 8.1 } },
  { name: 'Bright Metal', values: { cy_tone: 10, cy_decay: 10, oh_decay: 10, oh_level: 9, ch_level: 9, cb_level: 9, tm_cb1: 10, tm_cb2: 9.6 } },
  { name: 'Early Board', values: { revision: 0, tm_noise: 7.2776775, sd_snappy: 6, bd_decay: 6, volume: 6.7 } },
  { name: 'Hard Accents', values: { ac_level: 10, bd_tone: 9, sd_tone: 8, sd_snappy: 7, bd_decay: 4 } },
];

export const TR808: LemusMachine = {
  id: 'tr808',
  params: PARAMS,
  presets: PRESETS,
  roms: {
    store: 'lemus-tr808',
    files: [{ file: 'd650c-085.ic4', size: 2048, sha1: 'eddac7af6396c3f220914d9cad2c9e398872b034', what: 'the CPU program' }],
    missing: 'All voices play without a ROM. The unit\'s own sequencer (step keys, Start/Stop, Mode, Tempo) needs the program of its CPU, from a dump of your own unit.',
  },
  // SERVICE sets the trimmers to the unit that is chosen (upstream setUnit)
  alongWith: { revision: [
    { tm_int: 5, tm_tempo: 5, tm_cp: 3.7, tm_noise: 7.2776775, tm_cb1: 9.158062, tm_cb2: 8.1989145 },
    { tm_int: 5, tm_tempo: 5, tm_cp: 3.7, tm_noise: 6.5907907, tm_cb1: 9.158062, tm_cb2: 8.1989145 },
  ] },
};

const NOISE = ['revision', 'tm_noise'];
/** Two of the six oscillators of the hats and the cymbal are the cowbell's */
const METAL = ['tm_cb1', 'tm_cb2'];
/** The voices in the order of upstream's Voice, BD to CH, then the accent */
export const TR808_VOICES = ['BD', 'SD', 'LT/LC', 'MT/MC', 'HT/HC', 'RS/CL', 'CP/MA', 'CB', 'CY', 'OH', 'CH'] as const;

/**
 * What is rendered ahead. The variants and the fades are measured (thoughts/shared/research/lemus-tr808-parameter-audit-2026-12-29.md):
 * the kick and the rim shot strike nearly the same every time, the toms' noise and the metal voices do not. Struck together the
 * two hats share an envelope, so the pair is a hit of its own.
 */
export const TR808_HITS: HitPlan = {
  voices: 11,
  accentBit: 1 << 11,
  shipped: true,
  velocities: [90, 127],
  song: [90, 127],
  accentControls: ['ac_level'],
  hits: [
    { bits: 1 << 9 | 1 << 10, notes: [46, 42], controls: ['oh_level', 'oh_decay', 'ch_level', ...METAL], variants: 4, seconds: 2 },
    { bits: 1 << 0, notes: [36], controls: ['bd_level', 'bd_tone', 'bd_decay', 'bddecaymax', 'revision'], variants: 1, seconds: 6 },
    { bits: 1 << 1, notes: [38], controls: ['sd_level', 'sd_tone', 'sd_snappy', ...NOISE], variants: 4, seconds: 2 },
    { bits: 1 << 10, notes: [42], controls: ['ch_level', ...METAL], variants: 4, seconds: 2 },
    { bits: 1 << 9, notes: [46], controls: ['oh_level', 'oh_decay', ...METAL], variants: 4, seconds: 4 },
    { bits: 1 << 6, notes: [39], controls: ['cp_level', 'ma', 'tm_cp', ...NOISE], variants: 4, seconds: 4 },
    { bits: 1 << 5, notes: [37], controls: ['rs_level', 'cl', 'revision'], variants: 1, seconds: 2 },
    { bits: 1 << 2, notes: [41], controls: ['lt_level', 'lt_tuning', 'lc', ...NOISE], variants: 2, seconds: 4 },
    { bits: 1 << 3, notes: [45], controls: ['mt_level', 'mt_tuning', 'mc', ...NOISE], variants: 2, seconds: 4 },
    { bits: 1 << 4, notes: [48], controls: ['ht_level', 'ht_tuning', 'hc', ...NOISE], variants: 2, seconds: 4 },
    { bits: 1 << 7, notes: [56], controls: ['cb_level', ...METAL], variants: 4, seconds: 4 },
    { bits: 1 << 8, notes: [49], controls: ['cy_level', 'cy_tone', 'cy_decay', ...METAL], variants: 4, seconds: 6 },
  ],
  fades: { '0>0': 0.004, '8>8': 0.25, '9>10': 0.04, '9>9': 0.04 },
};

/** lemus_lamps: one name per bit */
export const TR808_LAMPS: readonly string[] = [
  ...Array.from({ length: 16 }, (_, i) => `Step ${i + 1}`),
  'Variation A', 'Variation B', '1st Part', '2nd Part', 'Running', ...TR808_VOICES,
];
