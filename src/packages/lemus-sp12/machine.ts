/** The SP-12: its parameters, presets and ROMs, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine, LemusPreset } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/**
 * Same order as lemus-wasm/src/machines/sp12_params.inc; knobs and sliders in 0 to 10. `note`: the sound of the unit's first bank
 * that a play button plays until the program is there.
 */
const PARAMS: readonly PackageParam[] = [
  { key: 'mix', name: 'Mix Volume', section: 'Output', min: 0, max: 10, def: 8.5, continuous: true, cc: 7 },
  { key: 'metronome', name: 'Metronome Volume', section: 'Output', min: 0, max: 10, def: 5, continuous: true, cc: 24, needsRom: true, hint: 'The click of the unit\'s own sequencer.' },
  { key: 'slider_1', name: 'Slider 1', section: 'Sliders', min: 0, max: 10, def: 0, continuous: true, cc: 71, needsRom: true },
  { key: 'slider_2', name: 'Slider 2', section: 'Sliders', min: 0, max: 10, def: 0, continuous: true, cc: 72, needsRom: true },
  { key: 'slider_3', name: 'Slider 3', section: 'Sliders', min: 0, max: 10, def: 0, continuous: true, cc: 73, needsRom: true },
  { key: 'slider_4', name: 'Slider 4', section: 'Sliders', min: 0, max: 10, def: 0, continuous: true, cc: 74, needsRom: true },
  { key: 'slider_5', name: 'Slider 5', section: 'Sliders', min: 0, max: 10, def: 0, continuous: true, cc: 75, needsRom: true },
  { key: 'slider_6', name: 'Slider 6', section: 'Sliders', min: 0, max: 10, def: 0, continuous: true, cc: 76, needsRom: true },
  { key: 'slider_7', name: 'Slider 7', section: 'Sliders', min: 0, max: 10, def: 0, continuous: true, cc: 77, needsRom: true },
  { key: 'slider_8', name: 'Slider 8', section: 'Sliders', min: 0, max: 10, def: 0, continuous: true, cc: 78, needsRom: true },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ON_OFF },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'The song\'s clock runs the unit: it is set to MIDI sync with its own keys once its sequencer stops.' },
  { key: 'plug_1', name: 'Out 1 Cable', section: 'Channel Outputs', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the channel out of the mix: toms 1 and 3 and their electronic twins.' },
  { key: 'plug_2', name: 'Out 2 Cable', section: 'Channel Outputs', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the channel out of the mix: toms 2 and 4 and their electronic twins.' },
  { key: 'plug_3', name: 'Out 3 Cable', section: 'Channel Outputs', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the channel out of the mix: the basses.' },
  { key: 'plug_4', name: 'Out 4 Cable', section: 'Channel Outputs', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the channel out of the mix: the snares and the rim.' },
  { key: 'plug_5', name: 'Out 5 Cable', section: 'Channel Outputs', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the channel out of the mix: the claps.' },
  { key: 'plug_6', name: 'Out 6 Cable', section: 'Channel Outputs', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the channel out of the mix: the cowbell.' },
  { key: 'plug_7', name: 'Out 7 Cable', section: 'Channel Outputs', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the channel out of the mix: the hi-hats.' },
  { key: 'plug_8', name: 'Out 8 Cable', section: 'Channel Outputs', min: 0, max: 1, def: 0, choices: ON_OFF, hint: 'A cable takes the channel out of the mix: the rides and the crash.' },
  { key: 'foot_run', name: 'Run/Stop Foot Switch', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'foot_step', name: 'Step/End Repeat Foot Switch', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'foot_tap', name: 'Tap/Auto Repeat Foot Switch', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_set_up', name: 'Set-up', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_cass_disk', name: 'Cassette/Disk', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_sync', name: 'Sync Key', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_sample', name: 'Sample', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tempo', name: 'Tempo', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_left', name: 'Left', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_right', name: 'Right', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_enter', name: 'Enter', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_0', name: 'Key 0', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_1', name: 'Key 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_2', name: 'Key 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_3', name: 'Key 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_4', name: 'Key 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_5', name: 'Key 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_6', name: 'Key 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_7', name: '7 / No', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_8', name: 'Key 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_9', name: '9 / Yes', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_song_segment', name: 'Song/Segment', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_prog_trigger', name: 'Trigger / Metronome', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_prog_repeat', name: 'Repeat / Swing', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_prog_subsong', name: 'Subsong / Copy', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_prog_end', name: 'End / Time Signature', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_prog_insert', name: 'Insert / Segment Length', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_prog_delete', name: 'Delete / Erase', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_prog_tempo_change', name: 'Tempo Change / Auto Correct', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_prog_mix_change', name: 'Mix Change / Step Program', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_slider_function', name: 'Slider Function', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_bank_select', name: 'Bank Select', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_play_1', name: 'Play 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'key_play_2', name: 'Play 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 35 },
  { key: 'key_play_3', name: 'Play 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'key_play_4', name: 'Play 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 40 },
  { key: 'key_play_5', name: 'Play 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 57 },
  { key: 'key_play_6', name: 'Play 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 58 },
  { key: 'key_play_7', name: 'Play 7', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 37 },
  { key: 'key_play_8', name: 'Play 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 56 },
  { key: 'key_tap_repeat', name: 'Tap/Repeat', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_run_stop', name: 'Run/Stop', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_record_edit', name: 'Record/Edit', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
];

/**
 * lemus ships one factory preset, Default. The others are DEViLBOX's own: without its program the unit has nothing to set but
 * the outputs, so they are mixes with channels pulled out; Mix Volume makes them equally loud.
 */
const PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'No Hi-hats', values: { plug_7: 1 } },
  { name: 'No Ride or Crash', values: { plug_8: 1 } },
  { name: 'No Claps', values: { plug_5: 1 } },
  { name: 'No Cowbell', values: { plug_6: 1 } },
  { name: 'No Toms', values: { plug_1: 1, plug_2: 1 } },
  { name: 'No Bass', values: { plug_3: 1 } },
  { name: 'No Snares', values: { plug_4: 1 } },
  { name: 'No Metal', values: { plug_7: 1, plug_8: 1 } },
  { name: 'Bass, Snare, Hats', values: { plug_1: 1, plug_2: 1, plug_5: 1, plug_6: 1, plug_8: 1 } },
];

export const SP12: LemusMachine = {
  id: 'sp12',
  params: PARAMS,
  presets: PRESETS,
  roms: {
    store: 'lemus-sp12',
    program: 2,
    files: [
      { file: 'sp12_a_v26.ic114', size: 16384, sha1: '3824b5b2f557bc57147b688731341c12ca5c3726', what: 'the program, version 2.6, first half' },
      { file: 'sp12_b2_v26.ic115', size: 8192, sha1: '6bb648b9eddf63778ea7eb7adbb218dbbea4fc13', what: 'the program, version 2.6, second half' },
      { file: 'sp12_ms1.ic9', size: 32768, sha1: '9e57aca435d472bb97f48494bcb3c6d8cd9f8e1c', what: 'sound ROM MS1' },
      { file: 'sp12_ms2.ic27', size: 32768, sha1: '99859040a30cae197ee80ac292588daf1525b449', what: 'sound ROM MS2' },
      { file: 'sp12_ms3.ic10', size: 32768, sha1: '21e4465681bcd4e3ab817b18b94889828a7b0d61', what: 'sound ROM MS3' },
      { file: 'sp12_ms4.ic28', size: 32768, sha1: '281b1a659a3e9d339fcb7d51fbdf2ad3c72d8843', what: 'sound ROM MS4' },
      { file: 'sp12_ls12.ic58', size: 32768, sha1: 'ed75f46969ea60e6eb1d70b6fe83aaa0412dfbb3', what: 'sound ROM LS12' },
      { file: 'sp12_ls34.ic59', size: 32768, sha1: 'b9751364a2040cbbe6bee0ea4cf057b5e7f46c08', what: 'sound ROM LS34' },
      { file: 'sp12_d2log.ic88', size: 32, sha1: '584c81b5351e37fbfc797be56ad07f5a3cc270c2', what: 'the level PROM' },
      { file: 'hd44780_a00.bin', size: 4096, sha1: '65cf075a988cdcbb316b9afdd0529b374a1a65ec', what: 'the characters of the display' },
    ],
    missing: 'Every sound of this unit is a recording in its ROMs, so it is silent until you load the six sound ROMs and the level PROM. Its own sequencer, display, sliders and keys need the two program ROMs and the characters of the display too. All from dumps of your own unit.',
  },
};

/** lemus_lamps: one name per bit, docs/panel.json's names of the two LED latches; an empty one has no lamp */
export const SP12_LAMPS: readonly string[] = [
  'Tune/Decay', 'Segment', 'Song', '', 'Sample', 'Sync', 'Cassette/Disk', 'Set-up',
  'Record', 'Run/Stop', 'Select 1', 'Select 2', 'Select 3', 'Select 4', 'Multi Mode', 'Mix',
];
