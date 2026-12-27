/**
 * upRoughTingParams.ts - the controls of Up Rough Ting: one table for the editor, the front, the MIDI routes and the tests.
 *
 * Rows and reasons: thoughts/shared/research/up-rough-ting-parameter-audit-2026-12-26.md. The core's list is
 * up-rough-ting/core/ur_params.h; upRoughTingParams.test.ts compares the two.
 */

import type { UpRoughTingVoice } from './upRoughTingVoice';

export type UpRoughTingBlock = 'pad' | 'group' | 'master' | 'synth';

export interface UpRoughTingParam {
  key: string;
  label: string;
  min: number;
  max: number;
  def: number;
  unit: string;
  /** A choice: the names of values `min` and up. */
  options?: readonly string[];
}

/** How many of each block an instrument has. */
export const UP_ROUGH_TING_BLOCKS: Readonly<Record<UpRoughTingBlock, number>> = { pad: 48, group: 4, master: 1, synth: 12 };

const row = (key: string, label: string, min: number, max: number, def: number, unit: string, options?: readonly string[]): UpRoughTingParam =>
  ({ key, label, min, max, def, unit, ...(options && { options }) });

/** The index in a list is the core's number of the control. A synth preset also has the patch of `HYBRID_PARAMS[1]`. */
export const UP_ROUGH_TING_PARAMS: Readonly<Record<UpRoughTingBlock, readonly UpRoughTingParam[]>> = {
  pad: [
    row('sound', 'Sound', 0, 999, 0, 'number, 0 = empty'),
    row('amplitude', 'Amplitude', 0, 200, 100, 'fader byte, 100 = the sound as it is'),
    row('pitch', 'Pitch', -1200, 1200, 0, 'cents'),
    row('playMode', 'Play Mode', 0, 3, 0, 'choice', ['Oneshot', 'Key', 'Legato', 'Loop']),
    row('pan', 'Pan', -16, 16, 0, 'left to right'),
    row('trimStart', 'Trim Start', 0, 2147483647, 0, 'sample frames'),
    row('trimLength', 'Trim Length', 0, 2147483647, 0, 'sample frames, 0 = to the end'),
    row('attack', 'Attack', 0, 255, 0, 'byte'),
    row('release', 'Release', 0, 255, 255, 'byte, 255 = plays through'),
    row('timeMode', 'Time Mode', 0, 3, 0, 'choice', ['Off', 'Tempo', 'Bars', 'Reverse']),
    row('sampleTempo', 'Sample Tempo', 6000, 18000, 12000, 'hundredths of BPM'),
    row('bars', 'Bars', 1, 16, 1, 'bars'),
    row('slices', 'Beat Slices', 0, 64, 0, 'slices, 0 = fit by pitch'),
    row('rootNote', 'Root Note', 0, 127, 60, 'MIDI note'),
    row('muteGroup', 'Mute Group', 0, 1, 0, 'choice', ['Off', 'On']),
    row('source', 'Source', 0, 1, 0, 'choice', ['Sample', 'Synth']),
    row('synthPreset', 'Synth Preset', 1, 12, 1, 'number'),
  ],
  group: [
    row('level', 'Level', 0, 255, 255, 'fader byte, squared'),
    row('pitch', 'Pitch', -1200, 1200, 0, 'cents'),
    row('time', 'Time', 0, 255, 255, 'byte, share of the sample length'),
    row('lowPass', 'Low Pass', 0, 255, 255, 'byte, cutoff'),
    row('highPass', 'High Pass', 0, 255, 0, 'byte, cutoff'),
    row('effectSend', 'Effect Send', 0, 255, 0, 'byte'),
    row('attack', 'Attack', 0, 255, 0, 'byte, added to the pad'),
    row('release', 'Release', 0, 255, 255, 'byte, cap on the pad'),
    row('pan', 'Pan', -128, 127, 0, 'added to the pad'),
    row('tune', 'Tune', -100, 100, 0, 'cents'),
    row('velocity', 'Velocity', 0, 255, 255, 'byte, how much velocity counts'),
    row('modulation', 'Modulation', 0, 255, 0, 'byte, vibrato depth'),
    row('faderTarget', 'Fader Target', 0, 11, 0, 'choice', ['Level', 'Pitch', 'Time', 'Low Pass', 'High Pass', 'Effect Send', 'Attack', 'Release', 'Pan', 'Tune', 'Velocity', 'Modulation']),
  ],
  master: [
    row('volume', 'Volume', 0, 255, 255, 'byte'),
    row('tempo', 'Tempo', 4000, 30000, 12000, 'hundredths of BPM, set by the tracker'),
    row('effect', 'Effect', 0, 7, 0, 'choice', ['Off', 'Delay', 'Reverb', 'Distortion', 'Chorus', 'Filter', 'Compressor', 'Phaser']),
    row('delayTime', 'Delay Time', 0, 255, 128, 'byte'),
    row('delayFeedback', 'Delay Feedback', 0, 255, 128, 'byte'),
    row('reverbSize', 'Reverb Size', 0, 255, 128, 'byte'),
    row('reverbColour', 'Reverb Colour', 0, 255, 128, 'byte'),
    row('distortionDrive', 'Distortion Drive', 0, 255, 128, 'byte'),
    row('distortionColour', 'Distortion Colour', 0, 255, 128, 'byte'),
    row('chorusRate', 'Chorus Rate', 0, 255, 128, 'byte'),
    row('chorusFeedback', 'Chorus Feedback', 0, 255, 128, 'byte'),
    row('filterCutoff', 'Filter Cutoff', 0, 255, 128, 'byte'),
    row('filterResonance', 'Filter Resonance', 0, 255, 128, 'byte'),
    row('compressorDrive', 'Compressor Drive', 0, 255, 128, 'byte'),
    row('compressorSpeed', 'Compressor Speed', 0, 255, 128, 'byte'),
    row('phaserRate', 'Phaser Rate', 0, 255, 128, 'byte'),
    row('phaserFeedback', 'Phaser Feedback', 0, 255, 128, 'byte'),
    row('effectSolo', 'Effect Solo', 0, 1, 0, 'choice', ['Off', 'On']),
    row('masterDrive', 'Master Compressor Drive', 0, 255, 0, 'byte'),
    row('masterSpeed', 'Master Compressor Speed', 0, 255, 128, 'byte'),
    row('duckSource', 'Duck Source', 0, 48, 0, 'pad, 0 = off'),
    row('duckTargets', 'Duck Targets', 0, 15, 0, 'one bit per group'),
    row('duckLength', 'Duck Length', 0, 255, 64, 'byte'),
    row('duckShape', 'Duck Shape', 0, 255, 128, 'byte'),
    // How a loop leaves that the hand switches off. Plate: Output of UpRoughTingDesktop.tsx, a small choice switch.
    row('layerOut', 'Layer Out', 0, 3, 0, 'choice', ['Echo Out', 'Tape Stop', 'Fade', 'Cut']),
    row('effects', 'Effects On', 0, 127, 0, 'one bit per effect: Delay, Reverb, Distortion, Chorus, Filter, Compressor, Phaser'),
  ],
  synth: [
    row('age', 'Age', 0, 255, 0, 'byte'),
    row('pressureToPitch', 'Pressure to Pitch', -2400, 2400, 0, 'cents'),
    row('pressureToRate', 'Pressure to Rate', 0, 255, 0, 'byte, onto the LFO rate'),
    row('pressureToCutoff', 'Pressure to Cutoff', 0, 255, 0, 'byte'),
    row('knobX', 'Knob X Moves', 0, 53, 31, 'synth control'),
    row('knobY', 'Knob Y Moves', 0, 53, 32, 'synth control'),
  ],
};

/** The punch effects, 0 to 9 in the order of the front and of the core. They are held, not stored: `UpRoughTingSynth.punch`. */
export const UP_ROUGH_TING_PUNCHES = ['Stutter', 'Pitch Fall', 'Bit Reduction', 'Low Pass', 'High Pass', 'Main Effect', 'Beat Repeat', 'Tape Slow', 'Pan Sweep', 'Octave Shift'] as const;

/** Stored and shown, but not in the sound yet: up-rough-ting/core/ur_kit.c does not read them. The synth block is left out: no voice reads it. */
export const UP_ROUGH_TING_SILENT: ReadonlySet<string> = new Set([
  ...['source', 'synthPreset'].map((k) => `pad.${k}`),
  ...['time', 'lowPass', 'highPass', 'modulation'].map((k) => `group.${k}`),
  ...['effectSolo', 'masterDrive', 'masterSpeed', 'duckSource', 'duckTargets', 'duckLength', 'duckShape'].map((k) => `master.${k}`),
]);

/** A sound of the kit, by its number (pad control Sound). The frames are little-endian 16 bit in base64, so any save keeps them. */
export interface UpRoughTingSound { number: number; name: string; rate: number; channels: 1 | 2; pcm: string }

/** What an instrument stores: only the controls that were moved, `config.pad[3].amplitude`. */
export type UpRoughTingConfig = Partial<Record<UpRoughTingBlock, Record<number, Record<string, number>>>> & {
  sounds?: UpRoughTingSound[]; voice?: UpRoughTingVoice;
  /** Keys mode, read by `tingKeys`; the core never sees it. */
  keys?: Partial<Record<'on' | 'pad' | 'scale' | 'key' | 'octave', number>>;
};

/** The first note of the 48 pads, C-2 in MIDI numbers 36. */
export const UP_ROUGH_TING_FIRST_NOTE = 36;
