/** The TR-707: its parameters, presets and ROMs, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine, LemusPreset } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/**
 * Same order as lemus-wasm/src/machines/tr707_params.inc; the sliders on a 0 to 10 scale (the unit prints none), the resonator as
 * a share of its nominal clock. The controller numbers are the ones the TR-909 here has for the same drums. `note`: the drum
 * printed over a step key, which the key plays until the CPU's program is there.
 */
const PARAMS: readonly PackageParam[] = [
  { key: 'accent', name: 'Accent', section: 'Sequencer', min: 0, max: 10, def: 5, continuous: true, cc: 71, needsRom: true, hint: 'How much the accents of the unit\'s own sequencer add. A note has its loudness from its velocity.' },
  { key: 'bd_level', name: 'BD Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 24 },
  { key: 'sd_level', name: 'SD Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 29 },
  { key: 'lt_level', name: 'LT Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 48 },
  { key: 'mt_level', name: 'MT Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 51 },
  { key: 'ht_level', name: 'HT Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 54 },
  { key: 'rim_level', name: 'RIM/COW Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 57 },
  { key: 'hcp_level', name: 'HCP/TAMB Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 60 },
  { key: 'hh_level', name: 'HH Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 63 },
  { key: 'crash_level', name: 'Crash Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 85 },
  { key: 'ride_level', name: 'Ride Level', section: 'Levels', min: 0, max: 10, def: 7.5, continuous: true, cc: 88 },
  { key: 'volume', name: 'Volume', section: 'Output', min: 0, max: 10, def: 7.5, continuous: true, cc: 7 },
  { key: 'tempo', name: 'Tempo', section: 'Sequencer', min: 0, max: 10, def: 3.5023593, continuous: true, needsRom: true, hint: 'The unit\'s own tempo; with Sync to Song on, the song\'s counts.' },
  { key: 'tm1', name: 'TM-1 Tempo', section: 'Service', min: 0, max: 10, def: 3.375, continuous: true, needsRom: true },
  { key: 'tm2', name: 'TM-2 Accent Min', section: 'Service', min: 0, max: 10, def: 6.631, continuous: true, needsRom: true },
  { key: 'tm3', name: 'TM-3 Accent Max', section: 'Service', min: 0, max: 10, def: 3.486, continuous: true, needsRom: true },
  { key: 'resonator', name: 'X2 Resonator', section: 'Service', min: 0.995, max: 1.005, def: 1, continuous: true, hint: 'The clock of the sounds, half a percent either way: their pitch and length.' },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ON_OFF },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The song\'s clock runs the rhythm, as MIDI clock does.' },
  { key: 'cartridge', name: 'M-64C Cartridge', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The memory cartridge in its slot. Its contents are kept in the song.' },
  { key: 'foot', name: 'Start/Stop Foot Switch', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The foot switch at the Start/Stop jack on the rear.' },
  { key: 'plug_bd', name: 'BD Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the voice out of the mix, as on the unit. The jack leads nowhere here, so the voice is silent.' },
  { key: 'plug_sd', name: 'SD Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_lt', name: 'LT Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_mt', name: 'MT Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_ht', name: 'HT Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_rim', name: 'RIM/COW Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_hcp', name: 'HCP/TAMB Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_hh', name: 'HH Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_crash', name: 'Crash Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'plug_ride', name: 'Ride Out Cable', section: 'Multi Out', min: 0, max: 1, def: 0, choices: ON_OFF },
  { key: 'key_1', name: 'Step Key 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 35 },
  { key: 'key_2', name: 'Step Key 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'key_3', name: 'Step Key 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'key_4', name: 'Step Key 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 40 },
  { key: 'key_5', name: 'Step Key 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 43 },
  { key: 'key_6', name: 'Step Key 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 47 },
  { key: 'key_7', name: 'Step Key 7', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 50 },
  { key: 'key_8', name: 'Step Key 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 37 },
  { key: 'key_9', name: 'Step Key 9', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 56 },
  { key: 'key_10', name: 'Step Key 10', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 39 },
  { key: 'key_11', name: 'Step Key 11', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 54 },
  { key: 'key_12', name: 'Step Key 12', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'key_13', name: 'Step Key 13', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'key_14', name: 'Step Key 14', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 46 },
  { key: 'key_15', name: 'Step Key 15', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 49 },
  { key: 'key_16', name: 'Step Key 16', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 51 },
  { key: 'key_start', name: 'Start', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_stop', name: 'Stop/Cont', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_enter', name: 'Enter', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_shift', name: 'Shift', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_clear', name: 'Pattern Clear', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_scale', name: 'Scale', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_last', name: 'Last Step', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_inst', name: 'Instrument/Guide', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tempo', name: 'Tempo/Measure', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_track', name: 'Track', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_pattern', name: 'Pattern', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_shuffle', name: 'Shuffle/Flam', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_a', name: 'Group A', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_b', name: 'Group B', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_c', name: 'Group C', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_d', name: 'Group D', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
];

/** lemus ships one factory preset, Default. The others are DEViLBOX's own mixes; the unit has no other tone controls. */
const PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'House Mix', values: { bd_level: 9, hcp_level: 9, hh_level: 8.5, ht_level: 5, mt_level: 5, lt_level: 5 } },
  { name: 'Kick Forward', values: { bd_level: 10, sd_level: 6.5, crash_level: 6, ride_level: 6, volume: 8.13 } },
  { name: 'Snare Forward', values: { sd_level: 10, bd_level: 6.5, hh_level: 6.5 } },
  { name: 'Tom Talk', values: { lt_level: 10, mt_level: 10, ht_level: 10, bd_level: 6, sd_level: 6, volume: 7.15 } },
  { name: 'Latin Top', values: { rim_level: 10, hcp_level: 9.5, hh_level: 8.5, crash_level: 5, sd_level: 6, volume: 8.13 } },
  { name: 'Quiet Cymbals', values: { crash_level: 4, ride_level: 4, hh_level: 6, bd_level: 8.5, volume: 9.38 } },
  { name: 'Loud Cymbals', values: { crash_level: 9.5, ride_level: 9.5, hh_level: 9.5, bd_level: 6, volume: 6.56 } },
  { name: 'Slow Clock', values: { resonator: 0.995 } },
  { name: 'Fast Clock', values: { resonator: 1.005 } },
];

export const TR707: LemusMachine = {
  id: 'tr707',
  params: PARAMS,
  presets: PRESETS,
  roms: {
    store: 'lemus-tr707',
    files: [
      { file: 'os_rom_firmware.ic13', size: 16384, sha1: 'f5d57a79abf49131bd9832ae4e2dbced914ea523', what: 'the CPU program' },
      { file: 'hn61256p_c71_15179694.ic34', size: 32768, sha1: 'fd2bfe67d4d03d2b2134aa7feebe9167c44b1f8d', what: 'the drums, first half' },
      { file: 'hn61256p_c72_15179695.ic35', size: 32768, sha1: '5cc866f345906d817147ae2a61bc36d7be926511', what: 'the drums, second half' },
      { file: 'hn61256p_c73_15179696.ic19', size: 32768, sha1: '965e23ad71e1f95d56307fa67272725dff46ba67', what: 'the crash' },
      { file: 'hn61256p_c74_15179697.ic22', size: 32768, sha1: '6c7c0f002ed66e4ccf182a4538d9bb239623ac43', what: 'the ride' },
    ],
    missing: 'Every sound of this unit is a recording in its ROMs, so it is silent until you load the four sound ROMs. Its own sequencer, display and keys need the CPU program too. All from dumps of your own unit.',
  },
};

/** lemus_lamps: one name per bit */
export const TR707_LAMPS: readonly string[] = [
  'Step 1', 'Step 2', 'Step 3', 'Step 4', 'Scale 1', 'Scale 2', 'Step 5', 'Step 6', 'Step 7', 'Step 8', 'Scale 3', 'Scale 4',
  'Step 9', 'Step 10', 'Step 11', 'Step 12', 'Group A', 'Group B', 'Step 13', 'Step 14', 'Step 15', 'Step 16', 'Group C', 'Group D',
  'Cartridge Red', 'Cartridge Green', 'Running',
];
