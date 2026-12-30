/** The Drumulator: its parameters, presets and ROMs, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine, LemusPreset } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/**
 * Same order as lemus-wasm/src/machines/drumulator_params.inc; knobs, slider and trimmers on a 0 to 10 scale (the unit prints
 * none). `note`: the drum a key plays until the CPU's program is there: the lower print of keys 1 to 7, and on the four pads the
 * two drums and the two hats, a choice made here (the program assigns the pads on the unit).
 */
const PARAMS: readonly PackageParam[] = [
  { key: 'mix', name: 'Mix Volume', section: 'Output', min: 0, max: 10, def: 7.5, continuous: true, cc: 7 },
  { key: 'metronome', name: 'Metronome Volume', section: 'Output', min: 0, max: 10, def: 5, continuous: true, cc: 24, hint: 'The click at note 60, and the metronome of the unit\'s own sequencer.' },
  { key: 'slider', name: 'Slider', section: 'Sequencer', min: 0, max: 10, def: 5, continuous: true, cc: 71, needsRom: true, hint: 'Tempo, level or accent, whichever key is on: the value the display shows.' },
  { key: 'rt4', name: 'RT4 Lo Tom IF Trim', section: 'Service', min: 0, max: 10, def: 4.69202557, continuous: true, cc: 48, hint: 'The rest of the low tom\'s filter: how far it opens.' },
  { key: 'rt3', name: 'RT3 Mid Tom IF Trim', section: 'Service', min: 0, max: 10, def: 4.69202557, continuous: true, cc: 51, hint: 'The rest of the mid and high toms\' filter: how far it opens.' },
  { key: 'osc_lt', name: 'LT OSC Jumper', section: 'Service', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'The test point of the low tom\'s filter bridged: the filter rings on its own.' },
  { key: 'osc_mt', name: 'MT OSC Jumper', section: 'Service', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'The test point of the mid and high toms\' filter bridged: the filter rings on its own.' },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ON_OFF },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The song\'s clock at the unit\'s clock input. Press External Clock, then Run/Stop.' },
  { key: 'key_play_a', name: 'Pad A', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'key_play_b', name: 'Pad B', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'key_play_c', name: 'Pad C', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'key_play_d', name: 'Pad D', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 46 },
  { key: 'key_run', name: 'Run/Stop', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_foot1', name: 'Foot Switch 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The foot switch at the Run/Stop jack on the rear.' },
  { key: 'key_foot2', name: 'Foot Switch 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The foot switch at the Repeat jack on the rear.' },
  { key: 'key_cassette', name: 'Cassette', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_extclock', name: 'External Clock', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tempo', name: 'Tempo', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_accent', name: 'Accent', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_level', name: 'Level', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_song', name: 'Song / Segment', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_perc', name: 'Percussion / Drums', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_select', name: 'Select / Auto Correct', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_repeat', name: 'Repeat / Swing', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_end', name: 'End / Copy', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_meas', name: 'Down / Measure Length', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_seg', name: 'Up / Segment Length', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_insert', name: 'Insert / Erase', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_delete', name: 'Delete / Record', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_enter', name: 'Enter', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_1', name: '1 Clave / Bass', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'key_2', name: '2 Cowbell / Snare', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'key_3', name: '3 Claps / Rim', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 37 },
  { key: 'key_4', name: '4 Hi-Hat Open / Hi Tom', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 48 },
  { key: 'key_5', name: '5 Hi-Hat Closed / Mid Tom', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 45 },
  { key: 'key_6', name: '6 Cymbal / Lo Tom', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 41 },
  { key: 'key_7', name: '7 Load / Metronome', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 60 },
  { key: 'key_8', name: '8 Save / Memory', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
];

/** lemus ships one factory preset, Default. The others are DEViLBOX's own: the unit's only tone controls are the toms' trimmers. */
const PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'Dark Toms', values: { rt4: 3.3, rt3: 3.3 } },
  { name: 'Bright Toms', values: { rt4: 6.7, rt3: 6.3 } },
  { name: 'Dark Low Tom', values: { rt4: 2 } },
  { name: 'Bright Low Tom', values: { rt4: 7.4 } },
  { name: 'Dark High Toms', values: { rt3: 2 } },
  { name: 'Bright High Toms', values: { rt3: 7.4 } },
  { name: 'Low Up High Down', values: { rt4: 6.4, rt3: 3.3 } },
  { name: 'Low Down High Up', values: { rt4: 3.3, rt3: 6.3 } },
  { name: 'Loud Click', values: { metronome: 8.5 } },
];

export const DRUMULATOR: LemusMachine = {
  id: 'drumulator',
  params: PARAMS,
  presets: PRESETS,
  roms: {
    store: 'lemus-drumulator',
    files: [
      { file: 'drumulator_os_v3.00.12k', size: 8192, sha1: 'ba412a5eaafbf7a5eacd44954368edda7f8e9aaf', what: 'the operating system, version 3.00' },
      { file: '32401.1e', size: 16384, sha1: '2ec46910571f5474dd7c66b2b0af60c39a90463e', what: 'the ride cymbal' },
      { file: '32412.3e', size: 16384, sha1: 'e109ee600072a41906cb9996df742cd88932272a', what: 'the mid and low toms' },
      { file: '32403.4e', size: 16384, sha1: 'aae8551910b37f814552ad5f95dbb6f3838a2b78', what: 'the hi-hats, snare and clave' },
      { file: '32404.5e', size: 16384, sha1: '59c957edb41c6777789e6f27ffefc586af222251', what: 'the high tom, bass, rim, claps and cowbell' },
    ],
    missing: 'Every sound of this unit is a recording in its ROMs, so it is silent until you load the four sound ROMs; only the metronome plays. Its own sequencer, display and keys need the operating system too. All from dumps of your own unit.',
  },
};

/** lemus_lamps: one name per bit; the names of the LED latch are docs/panel.json's */
export const DRUMULATOR_LAMPS: readonly string[] = [
  'Run/Stop', 'Drums', 'Percussion', 'Segment', '', 'External Clock', 'Song', 'Cassette', 'MIDI Mode',
];
