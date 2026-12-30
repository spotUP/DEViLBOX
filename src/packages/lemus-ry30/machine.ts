/** The RY30: its parameters and ROMs, the single source for the synth, both views, the knob page and the MIDI routes. */
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import type { LemusMachine } from '../lemus-shared/machine';

const ON_OFF = ['Off', 'On'];

/** Same order as lemus-wasm/src/machines/ry30_params.inc; sliders in 0 to 10. `note`: what a pad plays until the program is there. */
const PARAMS: readonly PackageParam[] = [
  { key: 'volume', name: 'Volume', section: 'Output', min: 0, max: 10, def: 8, continuous: true, cc: 7 },
  { key: 'data', name: 'Data', section: 'Performance', min: 0, max: 10, def: 5, continuous: true, cc: 71, needsRom: true, hint: 'The data slider: the value the display asks for.' },
  { key: 'wheel', name: 'Control Wheel', section: 'Performance', min: -5, max: 5, def: 0, continuous: true, cc: 72, needsRom: true, hint: 'The control wheel. On the panel it springs back to its middle.' },
  { key: 'selector', name: 'Parameter Selector', section: 'Performance', min: 0, max: 4, def: 0, choices: ['Pitch', 'Decay', 'Pan', 'Filter', 'Balance'], needsRom: true, hint: 'What the control wheel changes.' },
  { key: 'power', name: 'Power', section: 'Output', min: 0, max: 1, def: 1, choices: ON_OFF },
  { key: 'sync', name: 'Sync to Song', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, hint: 'Sends the song\'s clock as MIDI clock. The unit follows it once its own Sync Clock is set to MIDI: Utility, page 4, job 01.' },
  { key: 'foot', name: 'Foot Switch', section: 'Sequencer', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_pattern', name: 'Pattern', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_song', name: 'Song', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_utility', name: 'Utility', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_7', name: 'Number 7', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_8', name: 'Number 8', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_9', name: 'Number 9', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_tempo', name: 'Tempo', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_pad_bank', name: 'Pad Bank', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_voice_edit', name: 'Voice Edit', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_4', name: 'Number 4', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_5', name: 'Number 5', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_6', name: 'Number 6', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_macro_rec', name: 'Macro Record', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_page_minus', name: 'Page -', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_page_plus', name: 'Page +', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_1', name: 'Number 1', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_2', name: 'Number 2', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_3', name: 'Number 3', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_macro', name: 'Macro', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_exit', name: 'Exit', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_enter', name: 'Enter', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_page', name: 'Page', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_0', name: 'Number 0', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_minus', name: 'Minus / Space', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_rec', name: 'Record', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_stop', name: 'Stop/Continue', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_start', name: 'Start', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_dec', name: 'Decrease', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_inc', name: 'Increase', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_left', name: 'Cursor Left', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_right', name: 'Cursor Right', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_sense', name: 'Sense', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'key_clear', name: 'Clear', section: 'Panel Keys', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true },
  { key: 'pad_a', name: 'Pad A Tom 1', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 50 },
  { key: 'pad_b', name: 'Pad B Tom 2', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 48 },
  { key: 'pad_c', name: 'Pad C Tom 3', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 45 },
  { key: 'pad_d', name: 'Pad D Open Hi-hat', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 46 },
  { key: 'pad_e', name: 'Pad E Ride', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 51 },
  { key: 'pad_f', name: 'Pad F Percussion 1', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 37 },
  { key: 'pad_g', name: 'Pad G Bass Drum', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 36 },
  { key: 'pad_h', name: 'Pad H Snare Drum', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 38 },
  { key: 'pad_i', name: 'Pad I Tom 4', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 41 },
  { key: 'pad_j', name: 'Pad J Closed Hi-hat', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 42 },
  { key: 'pad_k', name: 'Pad K Crash', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 49 },
  { key: 'pad_l', name: 'Pad L Percussion 2', section: 'Pads', min: 0, max: 1, def: 0, choices: ON_OFF, needsRom: true, button: true, note: 39 },
];

export const RY30: LemusMachine = {
  id: 'ry30',
  params: PARAMS,
  // lemus ships one. Voices, pad banks and patterns are in the unit's own memory, which the song keeps.
  presets: [{ name: 'Default', values: {} }],
  roms: {
    store: 'lemus-ry30',
    files: [
      { file: 'yamaha_ry30_prog.bin', size: 131072, sha1: 'b7e00547c73b626ba2b775168cacc80ec2b5933b', what: 'the program, version 1.10' },
      { file: 'yamaha_ry30_wave_XJ293A00.bin', size: 1048576, sha1: '896fe53da12590f3f0bbd002f85721bc2c820f8f', what: 'wave ROM XJ293A0' },
      { file: 'yamaha_ry30_wave_XJ294B00.bin', size: 1048576, sha1: '54610aabb4b8ad1ccc826665034e7d98671ea1ee', what: 'wave ROM XJ294B0' },
      { file: 'hd44780_a00.bin', size: 4096, sha1: '65cf075a988cdcbb316b9afdd0529b374a1a65ec', what: 'the characters of the display' },
    ],
    missing: 'The drums, the sequencer and the panel are the unit\'s own program, and every sound is a recording in its ROMs: it is silent until you load the program and both wave ROMs. The display needs its characters too. All from dumps of your own unit.',
  },
};

/** lemus_lamps: one name per bit; the third is on the display, not a lamp */
export const RY30_LAMPS: readonly string[] = ['Beat', 'Sense', 'Running'];
