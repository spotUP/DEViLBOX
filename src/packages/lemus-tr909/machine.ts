/** The TR-909: its parameters, presets, ROMs and rendered hits, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { HitPlan, HitSpec } from '../lemus-shared/hits/plan';
import type { LemusMachine, LemusPreset } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/**
 * Same order as lemus-wasm/src/machines/tr909_params.inc; knobs in the 0 to 10 their dials print. The controller numbers are the
 * TR-8's for the same knobs, as upstream has them. `note`: the drum printed over a step key, which the key plays until the CPU's
 * ROM is there.
 */
const PARAMS: readonly PackageParam[] = [
  { key: 'bd_tune', name: 'BD Tune', section: 'Bass Drum', min: 0, max: 10, def: 5, continuous: true, cc: 20 },
  { key: 'bd_level', name: 'BD Level', section: 'Bass Drum', min: 0, max: 10, def: 7.5, continuous: true, cc: 24 },
  { key: 'bd_attack', name: 'BD Attack', section: 'Bass Drum', min: 0, max: 10, def: 5, continuous: true, cc: 21 },
  { key: 'bd_decay', name: 'BD Decay', section: 'Bass Drum', min: 0, max: 10, def: 5, continuous: true, cc: 23 },
  { key: 'sd_tune', name: 'SD Tune', section: 'Snare Drum', min: 0, max: 10, def: 5, continuous: true, cc: 25 },
  { key: 'sd_level', name: 'SD Level', section: 'Snare Drum', min: 0, max: 10, def: 7.5, continuous: true, cc: 29 },
  { key: 'sd_tone', name: 'SD Tone', section: 'Snare Drum', min: 0, max: 10, def: 5, continuous: true, cc: 28 },
  { key: 'sd_snappy', name: 'SD Snappy', section: 'Snare Drum', min: 0, max: 10, def: 5, continuous: true, cc: 26 },
  { key: 'lt_tune', name: 'LT Tune', section: 'Low Tom', min: 0, max: 10, def: 5, continuous: true, cc: 46 },
  { key: 'lt_level', name: 'LT Level', section: 'Low Tom', min: 0, max: 10, def: 7.5, continuous: true, cc: 48 },
  { key: 'lt_decay', name: 'LT Decay', section: 'Low Tom', min: 0, max: 10, def: 5, continuous: true, cc: 47 },
  { key: 'mt_tune', name: 'MT Tune', section: 'Mid Tom', min: 0, max: 10, def: 5, continuous: true, cc: 49 },
  { key: 'mt_level', name: 'MT Level', section: 'Mid Tom', min: 0, max: 10, def: 7.5, continuous: true, cc: 51 },
  { key: 'mt_decay', name: 'MT Decay', section: 'Mid Tom', min: 0, max: 10, def: 5, continuous: true, cc: 50 },
  { key: 'ht_tune', name: 'HT Tune', section: 'Hi Tom', min: 0, max: 10, def: 5, continuous: true, cc: 52 },
  { key: 'ht_level', name: 'HT Level', section: 'Hi Tom', min: 0, max: 10, def: 7.5, continuous: true, cc: 54 },
  { key: 'ht_decay', name: 'HT Decay', section: 'Hi Tom', min: 0, max: 10, def: 5, continuous: true, cc: 53 },
  { key: 'rs_level', name: 'RS Level', section: 'Rim Shot / Hand Clap', min: 0, max: 10, def: 7.5, continuous: true, cc: 57 },
  { key: 'hc_level', name: 'HC Level', section: 'Rim Shot / Hand Clap', min: 0, max: 10, def: 7.5, continuous: true, cc: 60 },
  { key: 'hh_level', name: 'HH Level', section: 'Hi-Hats', min: 0, max: 10, def: 7.5, continuous: true, cc: 63 },
  { key: 'ch_decay', name: 'CH Decay', section: 'Hi-Hats', min: 0, max: 10, def: 5, continuous: true, cc: 62 },
  { key: 'oh_decay', name: 'OH Decay', section: 'Hi-Hats', min: 0, max: 10, def: 5, continuous: true, cc: 81 },
  { key: 'cr_level', name: 'Crash Level', section: 'Cymbals', min: 0, max: 10, def: 7.5, continuous: true, cc: 85 },
  { key: 'cr_tune', name: 'Crash Tune', section: 'Cymbals', min: 0, max: 10, def: 5, continuous: true, cc: 83 },
  { key: 'rd_level', name: 'Ride Level', section: 'Cymbals', min: 0, max: 10, def: 7.5, continuous: true, cc: 88 },
  { key: 'rd_tune', name: 'Ride Tune', section: 'Cymbals', min: 0, max: 10, def: 5, continuous: true, cc: 86 },
  { key: 'accent', name: 'Total Accent', section: 'Sequencer', min: 0, max: 10, def: 5, continuous: true, cc: 71, needsRom: true, hint: 'How much the accents of the unit\'s own sequencer add. A note has its own velocity.' },
  { key: 'volume', name: 'Master Volume', section: 'Output', min: 0, max: 10, def: 7, continuous: true, cc: 7 },
  { key: 'tm', name: 'Clap Trim (TM)', section: 'Service', min: 0, max: 10, def: 3, continuous: true, hint: 'The trimmer on the voicing board that sets how the claps overlap.' },
  { key: 'bdpitch', name: 'BD Pitch', section: 'Service', min: 49.35, max: 54.19, def: 49.35, continuous: true, hint: 'The pitch the kick settles on; it differs from unit to unit.' },
  { key: 'age', name: 'Circuit', section: 'Service', min: 0, max: 2, def: 2, choices: ['Early', 'Middle', 'Late'], hint: 'The first units, those before the wider TUNE range of the kick, and the late boards the model is fitted to.' },
  { key: 'plug_bd', name: 'BD Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the voice out of the mix, as on the unit. The jack leads nowhere here, so the voice is silent.' },
  { key: 'plug_sd', name: 'SD Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_lt', name: 'LT Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_mt', name: 'MT Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_ht', name: 'HT Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_rs', name: 'RS Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_hc', name: 'HC Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_hh', name: 'HH Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_cr', name: 'Crash Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_rd', name: 'Ride Multi Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ON_OFF },
  { key: 'tempo', name: 'Tempo', section: 'Sequencer', min: 0, max: 10, def: 3.2941176, continuous: true, needsRom: true, hint: 'The unit\'s own tempo; with Sync to Song on, the song\'s counts.' },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The song\'s clock runs the rhythm, as MIDI clock does.' },
  { key: 'key_1', name: 'Step Key 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'key_2', name: 'Step Key 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'key_3', name: 'Step Key 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'key_4', name: 'Step Key 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'key_5', name: 'Step Key 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 43 },
  { key: 'key_6', name: 'Step Key 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 43 },
  { key: 'key_7', name: 'Step Key 7', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 47 },
  { key: 'key_8', name: 'Step Key 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 47 },
  { key: 'key_9', name: 'Step Key 9', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 50 },
  { key: 'key_10', name: 'Step Key 10', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 50 },
  { key: 'key_11', name: 'Step Key 11', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 37 },
  { key: 'key_12', name: 'Step Key 12', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 39 },
  { key: 'key_13', name: 'Step Key 13', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'key_14', name: 'Step Key 14', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'key_15', name: 'Step Key 15', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 49 },
  { key: 'key_16', name: 'Step Key 16', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 51 },
  { key: 'key_shift', name: 'Shift', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_scale', name: 'Scale', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_inst', name: 'Instrument Select', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_shuffle', name: 'Shuffle / Flam', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_last', name: 'Last Step', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_stop', name: 'Stop / Cont', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_start', name: 'Start', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_clear', name: 'Clear', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_track1', name: 'Track 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_track2', name: 'Track 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_track3', name: 'Track 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_track4', name: 'Track 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_pattern1', name: 'Pattern 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_pattern2', name: 'Pattern 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_pattern3', name: 'Pattern 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_enter', name: 'Enter / Total Accent', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tapesync', name: 'Tempo Mode / Tape Sync', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cycle', name: 'Cycle / Guide', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_avail', name: 'Available Measures', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_fwd', name: 'Forward', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_back', name: 'Back', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tempokey', name: 'Tempo Key', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_ext', name: 'External Instrument', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
];

/** lemus ships one factory preset, Default. The others are DEViLBOX's own; MASTER VOLUME makes them equally loud. */
const PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'House Kick', values: { bd_tune: 3, bd_attack: 7, bd_decay: 7, bd_level: 9, hc_level: 8.5, ch_decay: 3 } },
  { name: 'Hard Techno', values: { bd_tune: 7, bd_attack: 10, bd_decay: 6, bd_level: 10, sd_tune: 6, sd_snappy: 8, ch_decay: 2, rd_level: 9 } },
  { name: 'Long Sub', values: { bd_tune: 0, bd_attack: 2, bd_decay: 10, sd_level: 6, hh_level: 6 } },
  { name: 'Tight Garage', values: { bd_decay: 2, bd_attack: 6, sd_tune: 8, sd_tone: 7, sd_snappy: 4, ch_decay: 1, oh_decay: 3, rs_level: 9 } },
  { name: 'Snare Rush', values: { sd_level: 10, sd_tune: 4, sd_tone: 8, sd_snappy: 10, bd_level: 6 } },
  { name: 'Low Toms', values: { lt_tune: 0, mt_tune: 2, ht_tune: 4, lt_decay: 9, mt_decay: 9, ht_decay: 9, lt_level: 9, mt_level: 9, ht_level: 9 } },
  { name: 'Short Toms', values: { lt_tune: 7, mt_tune: 8, ht_tune: 10, lt_decay: 1, mt_decay: 1, ht_decay: 1, bd_decay: 3 } },
  { name: 'Bright Cymbals', values: { cr_tune: 9, rd_tune: 9, cr_level: 9, rd_level: 9, hh_level: 9, oh_decay: 9, volume: 6.5 } },
  { name: 'Dark Cymbals', values: { cr_tune: 1, rd_tune: 1, oh_decay: 4, hh_level: 6, bd_tune: 4, sd_tone: 3 } },
  { name: 'First Units', values: { age: 0, bd_tune: 6, bd_attack: 6, sd_snappy: 6, volume: 5 } },
];

export const TR909: LemusMachine = {
  id: 'tr909',
  params: PARAMS,
  presets: PRESETS,
  roms: {
    store: 'lemus-tr909',
    files: [
      { file: 'tr909_v4.ic609', size: 8192, sha1: 'b94374e2cd6b5a6c405da4fa7793c98c0a6015c4', what: 'the CPU program, version 4' },
      { file: 'hn61256p__c43.ic69', size: 32768, sha1: '22a34d603e78673bb096f5e56a8971afe14d8fee', what: 'the hi-hats' },
      { file: 'hn61256p__c42.ic62', size: 32768, sha1: 'bc730107b0c391f4879c9777a3e85f3e57f3aad6', what: 'the crash' },
      { file: 'hn61256p__c44.ic54', size: 32768, sha1: 'daa54c58c7e3ae3398f125568537ec82d5bd1dfd', what: 'the ride' },
      { file: 'tr909_v1.ic609', size: 8192, sha1: 'bcd754900574d1861034af8056574ffa77db3067', what: 'the CPU program, version 1, only for the factory patterns' },
    ],
    missing: 'Bass drum, snare drum, toms, rim shot and hand clap play without a ROM. The hi-hats, crash and ride are samples in the unit and stay silent until you load their ROMs; its own sequencer needs the CPU program. All from dumps of your own unit.',
  },
};

/** The strikes in the order of lemus_strikes, then a lamp for the running sequencer */
export const TR909_VOICES = ['BD', 'SD', 'LT', 'MT', 'HT', 'RS', 'HC', 'CH', 'OH', 'Crash', 'Ride'] as const;
export const TR909_LAMPS: readonly string[] = [...TR909_VOICES, 'Running'];

const hit = (voice: number, note: number, controls: string[], variants: number, seconds: number, rom?: number): HitSpec =>
  ({ bits: 1 << voice, notes: [note], controls, variants, seconds, ...(rom !== undefined && { rom }) });

/** What is rendered ahead, measured in thoughts/shared/research/lemus-tr909-parameter-audit-2026-12-29.md */
export const TR909_HITS: HitPlan = {
  voices: 11,
  stereo: true,
  // The firmware plays a plain step like a note at velocity 50 and an accented one like 80 (upstream voiceModeNote)
  shipped: true,
  velocities: [20, 50, 80, 104, 127],
  song: [50, 80],
  first: [1, 2],
  accentControls: [],
  hits: [
    hit(0, 36, ['bd_tune', 'bd_level', 'bd_attack', 'bd_decay', 'bdpitch', 'age'], 1, 3),
    hit(1, 38, ['sd_tune', 'sd_level', 'sd_tone', 'sd_snappy', 'age'], 3, 2),
    hit(7, 42, ['hh_level', 'ch_decay', 'oh_decay', 'age'], 1, 2, 1),
    hit(8, 46, ['hh_level', 'oh_decay', 'age'], 1, 3, 1),
    hit(6, 39, ['hc_level', 'tm', 'age'], 3, 2),
    hit(5, 37, ['rs_level', 'age'], 1, 1),
    hit(2, 43, ['lt_tune', 'lt_level', 'lt_decay', 'age'], 2, 3),
    hit(3, 47, ['mt_tune', 'mt_level', 'mt_decay', 'age'], 2, 3),
    hit(4, 50, ['ht_tune', 'ht_level', 'ht_decay', 'age'], 2, 3),
    hit(9, 49, ['cr_level', 'cr_tune', 'age'], 1, 4, 2),
    hit(10, 51, ['rd_level', 'rd_tune', 'age'], 1, 4, 3),
  ],
  // One circuit each: a new strike takes the place of the ringing one, and the two hats share theirs
  fades: Object.fromEntries([...[0, 1, 2, 3, 4, 5, 6, 9, 10].map((v) => [`${v}>${v}`, 0.002]), ...['7>7', '7>8', '8>7', '8>8'].map((k) => [k, 0.002])]),
};
