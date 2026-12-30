/** The R-100: its parameters and ROMs, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/** Same order as lemus-wasm/src/machines/r100_params.inc; knobs in 0 to 10. `note`: what a pad plays until the program is there. */
const PARAMS: readonly PackageParam[] = [
  { key: 'volume', name: 'Stereo Volume', section: 'Output', min: 0, max: 10, def: 10, continuous: true, cc: 7 },
  { key: 'metronome', name: 'Metronome Volume', section: 'Output', min: 0, max: 10, def: 5, continuous: true, cc: 71, needsRom: true, hint: 'The click of the unit\'s own sequencer.' },
  { key: 'kit', name: 'Kit', section: 'Performance', min: 0, max: 2, def: 0, choices: ['Stock', 'Electronic', 'Jazz/Fusion'], needsRom: true, hint: 'Which sound ROM is in the socket. A kit whose ROM is not loaded plays as the stock one.' },
  { key: 'cable', name: 'Metronome Cable', section: 'Output', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'A cable in the METRONOME jack takes the click out of the stereo outputs.' },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ON_OFF },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'Sends the song\'s clock as MIDI clock. The unit follows it once its own clock is set to MIDI.' },
  { key: 'key_group', name: 'Group Select', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_multi', name: 'Multi', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_inst', name: 'Instrument Select', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_erase', name: 'Erase and Note', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd1_up', name: 'Command 1 Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd1_down', name: 'Command 1 Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd2_up', name: 'Command 2 Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd2_down', name: 'Command 2 Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd3_up', name: 'Command 3 Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd3_down', name: 'Command 3 Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd4_up', name: 'Command 4 Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd4_down', name: 'Command 4 Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd5_up', name: 'Command 5 Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd5_down', name: 'Command 5 Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd6_up', name: 'Command 6 Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd6_down', name: 'Command 6 Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd7_up', name: 'Command 7 Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd7_down', name: 'Command 7 Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd8_up', name: 'Command 8 Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cmd8_down', name: 'Command 8 Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_7', name: 'Number 7', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_8', name: 'Number 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_9', name: 'Number 9', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_4', name: 'Number 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_5', name: 'Number 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_6', name: 'Number 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_1', name: 'Number 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_2', name: 'Number 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_3', name: 'Number 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_dec', name: 'Off and Down', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_0', name: 'Number 0', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_inc', name: 'On and Up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tempo', name: 'Tempo', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_timing', name: 'Timing Adjust', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tap', name: 'Tap and Enter', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_start', name: 'Start', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_stop', name: 'Stop and Continue', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'pad_bd', name: 'Pad 1 Bass Drum', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'pad_sd', name: 'Pad 2 Snare Drum', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'pad_tom_hi', name: 'Pad 3 High Tom', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 48 },
  { key: 'pad_tom_mid', name: 'Pad 4 Mid Tom', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 45 },
  { key: 'pad_tom_lo', name: 'Pad 5 Low Tom', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 41 },
  { key: 'pad_hh', name: 'Pad 6 Hi-Hat', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'pad_ride', name: 'Pad 7 Ride', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 51 },
  { key: 'pad_crash', name: 'Pad 8 Crash', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 49 },
];

export const R100: LemusMachine = {
  id: 'r100',
  params: PARAMS,
  // lemus ships one. Levels, tunings, patterns and songs are in the unit's own memory, which the song keeps.
  presets: [{ name: 'Default', values: {} }],
  roms: {
    store: 'lemus-r100',
    program: 2,
    extras: { beside: 'kit', label: 'Load kits' },
    files: [
      { file: 'kawai_6p13c.u18', size: 32768, sha1: 'd47d6c866d19390d781287ae7a69962c4503ce8e', what: 'the program U18, revision C or B', others: ['25d5bcaf4b5146d13c9d75313d3110776dd4e237'] },
      { file: 'kawai_6p14c.u16', size: 32768, sha1: '24331ed8d5842d65ad1b2a472fb708e8c5a140c7', what: 'the program U16, of the same revision', others: ['30fb93afcc2e8738bcc6f991081f269953e49b15'] },
      { file: 'kawai_mn234001kaa.u20', size: 524288, sha1: '5894b4cb03e17a5aa8c2b0c9b1b3d9285009a1c3', what: 'the sound ROM' },
      { file: 'hd44780_a00.bin', size: 4096, sha1: '65cf075a988cdcbb316b9afdd0529b374a1a65ec', what: 'the characters of the display' },
      { file: 'r50e-kab.bin', size: 524288, sha1: '15a5d3923180ce98f8b6c8ff18b47429e2dd774a', what: 'the electronic kit', extra: true },
      { file: 'r50-kac.bin', size: 524288, sha1: '36f556ee27744ac3f193adac203f38e6979ac817', what: 'the jazz/fusion kit', extra: true },
      { file: 'R100.syx', size: 18811, sha1: '8ea0435d318fc4edeae743b24f4b4b3e66805fdb', what: 'the factory patterns and songs', extra: true },
    ],
    missing: 'The drums, the sequencer and the panel are the unit\'s own program, and every sound is a recording in its ROM: it is silent until you load both halves of the program and the sound ROM. The display needs its characters too. All from dumps of your own unit.',
  },
};

/** lemus_lamps: one name per bit. Bit 8 is a line of the CPU, 16 to 22 are the clock, metronome and trigger outputs: no lamps. */
export const R100_LAMPS: readonly string[] = [
  'Function', 'Chain', 'Song', 'Pattern', 'Level', 'Sens', 'Tune', 'Pan', '', 'Record', 'Play Back', 'Instruments 1', 'Instruments 2', 'Instruments 3',
  'Quarter Notes', 'Triplets', '', '', '', '', '', '', '', 'Tempo',
];
