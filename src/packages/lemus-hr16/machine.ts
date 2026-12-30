/**
 * The HR-16 and the HR-16:B: their parameters and ROMs, the single source for the synths, both views, the knob page and the MIDI
 * routes. Two units with one board: the ROMs make the difference, so they share a module, a panel and this table.
 */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/** Same order as lemus-wasm/src/machines/hr16_params.inc; sliders in 0 to 10. `note`: what a pad plays until the program is there. */
const PARAMS: readonly PackageParam[] = [
  { key: 'volume', name: 'Volume', section: 'Output', min: 0, max: 10, def: 8, continuous: true, cc: 7 },
  { key: 'slider', name: 'Select', section: 'Sequencer', min: 0, max: 10, def: 5, continuous: true, cc: 71, needsRom: true, hint: 'The data slider: it picks a page, a drum, a value, whatever the display asks for.' },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ON_OFF },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The song\'s clock runs the pattern, as MIDI clock does.' },
  { key: 'key_copy', name: 'Copy', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_offset', name: 'Offset', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_swing', name: 'Swing', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_quant', name: 'Quantize', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_length', name: 'Length', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_pattern', name: 'Pattern', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_midi_util', name: 'MIDI/Utility', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tempo', name: 'Tempo', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_delete', name: 'Delete', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_insert', name: 'Insert', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_song', name: 'Song', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_1', name: 'Number 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_2', name: 'Number 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_3', name: 'Number 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_4', name: 'Number 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_5', name: 'Number 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_erase', name: 'Erase', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tape', name: 'Tape', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_fill', name: 'Fill', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_6', name: 'Number 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_7', name: 'Number 7', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_8', name: 'Number 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_9', name: 'Number 9', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_0', name: 'Number 0', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_play', name: 'Play', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_stop', name: 'Stop/Continue', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_record', name: 'Record', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_down', name: 'Minus (Down)', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_up', name: 'Plus (Up)', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_voice', name: 'Voice', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tune', name: 'Tune', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_mix', name: 'Mix', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'pad_kick', name: 'Kick Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'pad_snare', name: 'Snare Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'pad_closed_hat', name: 'Closed Hat Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'pad_mid_hat', name: 'Mid Hat Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 44 },
  { key: 'pad_open_hat', name: 'Open Hat Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 46 },
  { key: 'pad_claps', name: 'Claps Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 39 },
  { key: 'pad_perc_3', name: 'Perc 3 Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 56 },
  { key: 'pad_perc_4', name: 'Perc 4 Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 60 },
  { key: 'pad_tom_1', name: 'Tom 1 Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 48 },
  { key: 'pad_tom_2', name: 'Tom 2 Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 45 },
  { key: 'pad_tom_3', name: 'Tom 3 Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 43 },
  { key: 'pad_tom_4', name: 'Tom 4 Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 41 },
  { key: 'pad_ride', name: 'Ride Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 51 },
  { key: 'pad_crash', name: 'Crash Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 49 },
  { key: 'pad_perc_1', name: 'Perc 1 Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 37 },
  { key: 'pad_perc_2', name: 'Perc 2 Pad', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 54 },
];

const MISSING = 'The drums, the sequencer and the panel are the unit\'s own program, and every sound is a recording in its ROMs: it is silent until you load the program and both sound ROMs. The display needs its characters too. All from dumps of your own unit.';
const DISPLAY = { file: 'hd44780_a00.bin', size: 4096, sha1: '65cf075a988cdcbb316b9afdd0529b374a1a65ec', what: 'the characters of the display' };

export const HR16: LemusMachine = {
  id: 'hr16',
  params: PARAMS,
  // lemus ships one. Sounds, tunings and mixes of the unit are drum sets in its own memory, which the song keeps.
  presets: [{ name: 'Default', values: {} }],
  roms: {
    store: 'lemus-hr16',
    files: [
      {
        file: 'hr16-v2.0.bin', size: 32768, sha1: '4c94be7e94e5a1d86443571cd4d375158a6e7b65', what: 'the program, version 2.00, 1.09, 1.07 or 1.06',
        others: ['229b4230c7b5380efbfd42fa95645723d3fd6d55', 'f1f135335578c938be63b37ed207e82b7a0e13be', 'f21cd87af15ad5a0bfec992e38131c4f4e4c5102'],
      },
      { file: '2-27-0004.u16', size: 524288, sha1: '092e1cf649fbef171cfaf91e20707d89998b7a1e', what: 'sound ROM U16' },
      { file: '2-27-0003.u15', size: 524288, sha1: '89728cb38ae172b5e347a03018617c94a087dce0', what: 'sound ROM U15' },
      DISPLAY,
    ],
    missing: MISSING,
  },
};

export const HR16B: LemusMachine = {
  ...HR16,
  id: 'hr16b',
  module: 'hr16',
  roms: {
    store: 'lemus-hr16b',
    files: [
      { file: '2-19-0256-v200.u11', size: 32768, sha1: 'f8b3786b32d68e3627a654b8b3916befbe9bc540', what: 'the program, version 2.00' },
      { file: '2-27-0008.u16', size: 524288, sha1: '2f57fdd02f9b2146a551370a74cab1fa800145ab', what: 'sound ROM U16' },
      { file: '2-27-0007.u15', size: 524288, sha1: '46b32a3ab2fbad67fb4566f607f578a2e9defd63', what: 'sound ROM U15' },
      DISPLAY,
    ],
    missing: MISSING,
  },
};

/** lemus_lamps: one name per bit */
export const HR16_LAMPS: readonly string[] = ['Song', 'Play', 'Record', 'Voice', 'Tune', 'Mix', 'Tempo', 'MIDI', 'Pattern'];
