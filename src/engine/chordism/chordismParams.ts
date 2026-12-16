/**
 * Chordism parameter table: index order = the param enum in chordism-wasm (chd.c), read back through
 * chordism_param_name/min/max/default. Values are the engine's integers; 0..10000 maps to 0..1.
 * Choice labels come from the upstream chd.c enums and MANUAL.md (charlesvestal/fm1-chordism).
 * Append only: saved instruments store values by index.
 */

export type ChordismGroup =
  | 'chord' | 'chordMap' | 'oscillators' | 'fm' | 'morph' | 'shapeLfo' | 'vibrato' | 'sweep' | 'glide'
  | 'filter' | 'filterEnvelope' | 'filterLfo' | 'amp' | 'tremolo' | 'morphLfo' | 'panMorphLfo'
  | 'lofi' | 'delay' | 'reverb' | 'arpeggiator' | 'control';

export interface ChordismParamDef {
  key: string;
  label: string;
  group: ChordismGroup;
  min: number;
  max: number;
  def: number;
  /** Labelled choice list (CustomSelect / Toggle) */
  choices?: readonly string[];
  /** Four-bit voice mask, shown as four toggles */
  voiceMask?: boolean;
}

const CHORDS = ['Octaves', 'Fifth', 'Minor', 'Minor 7th', 'Minor 9th', 'Minor 11th', 'Major', 'Major 7th', 'Major 9th',
  'Suspended 4th', '6/9', 'Minor 6th', '10th', 'Dominant 7th', '7 Flat 9', 'Half Diminished'] as const;
const SCALES = ['Chromatic', 'Major', 'Minor', 'Harmonic Minor', 'Pentatonic Major', 'Pentatonic Minor', 'Diminished',
  'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Locrian', 'Blues Major', 'Blues Minor', 'Arabic', 'Arabic Mix',
  'Hijaz', 'Iwato', 'Pelog', 'Slendro', 'Folk', 'Japanese', 'Hungarian Minor', 'Flamenco', 'Whole Tone'] as const;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const WAVES = ['Off', 'Sine', 'Triangle', 'Saw', 'Square', 'Pulse', 'Wavetable'] as const;
const LFO_SHAPES = ['Triangle', 'Ramp Up', 'Ramp Down', 'Square'] as const;
const LFO_MODES = ['Free', 'Retrigger', 'One Shot'] as const;
const ENV_MODES = ['Attack Decay', 'Attack Sustain Release', 'Loop'] as const;
const OFF_ON = ['Off', 'On'] as const;

const p = (key: string, label: string, group: ChordismGroup, min = 0, max = 10000, def = 0,
  choices?: readonly string[]): ChordismParamDef => ({ key, label, group, min, max, def, choices });
const c = (key: string, label: string, group: ChordismGroup, choices: readonly string[], def = 0): ChordismParamDef =>
  p(key, label, group, 0, choices.length - 1, def, choices);
const voices = (prefix: string, label: string, group: ChordismGroup, def: number | number[], min = 0, max = 10000,
  choices?: readonly string[]): ChordismParamDef[] =>
  [1, 2, 3, 4].map((v, i) => p(`${prefix}_${v}`, `${label} ${v}`, group, min, max, Array.isArray(def) ? def[i] : def, choices));

export const CHORDISM_PARAMS: readonly ChordismParamDef[] = [
  c('chord_type', 'Chord', 'chord', CHORDS, 6),
  p('chord_spread', 'Spread', 'chord', 0, 10000, 5000),
  p('chord_rotation', 'Rotation', 'chord'),
  p('detune', 'Detune', 'chord'),
  p('width', 'Width', 'chord', 0, 10000, 10000),
  c('tuning_mode', 'Tuning Mode', 'chord', ['Chord', 'Interval', 'Map']),
  p('interval_1', 'Interval 1', 'chord', -24, 24, 4),
  p('interval_2', 'Interval 2', 'chord', -24, 24, 7),
  p('interval_3', 'Interval 3', 'chord', -24, 24, 12),
  c('scale_index', 'Scale', 'chord', SCALES),
  c('scale_root', 'Scale Root', 'chord', NOTES),
  ...NOTES.map((n, i) => c(`chord_pc_${i}`, `Chord on ${n}`, 'chordMap', CHORDS, 6)),
  ...voices('wave', 'Wave', 'oscillators', 1, 0, 6, WAVES),
  ...voices('shape', 'Shape', 'oscillators', 0),
  ...voices('mix', 'Level', 'oscillators', 10000),
  c('fm_modulator', 'Modulator', 'fm', ['Voice 1', 'Voice 2', 'Voice 3', 'Voice 4']),
  p('fm_amount', 'Amount', 'fm'),
  c('fm_position', 'Position', 'fm', ['Before Morph', 'After Morph']),
  ...voices('fm_amount', 'Amount Voice', 'fm', 5000),
  p('morph_index', 'Morph', 'morph'),
  p('morph_intensity', 'Morph Intensity', 'morph'),
  p('pan_morph_index', 'Pan Morph', 'morph'),
  p('pan_morph_intensity', 'Pan Morph Intensity', 'morph'),
  p('lfo_rate', 'Rate', 'shapeLfo'),
  p('lfo_depth', 'Depth', 'shapeLfo'),
  c('lfo_shape', 'Shape', 'shapeLfo', LFO_SHAPES),
  c('shape_lfo_mode', 'Mode', 'shapeLfo', LFO_MODES),
  ...voices('lfo_phase', 'Phase Voice', 'shapeLfo', [0, 2500, 5000, 7500]),
  p('vib_speed', 'Speed', 'vibrato', 0, 10000, 5000),
  p('vib_depth', 'Depth', 'vibrato'),
  p('vib_delay', 'Delay', 'vibrato', 0, 10000, 2000),
  c('vib_stray', 'Stray', 'vibrato', OFF_ON),
  { ...p('vib_osc_enable', 'Voices', 'vibrato', 0, 15, 15), voiceMask: true },
  p('sweep_amount', 'Amount', 'sweep', -10000, 10000, 0),
  p('sweep_rate', 'Rate', 'sweep', 0, 10000, 5000),
  { ...p('sweep_osc_enable', 'Voices', 'sweep', 0, 15, 15), voiceMask: true },
  p('glide_rate', 'Rate', 'glide'),
  c('glide_legato', 'Legato', 'glide', OFF_ON),
  p('filter_cutoff', 'Cutoff', 'filter', 0, 10000, 10000),
  p('filter_resonance', 'Resonance', 'filter'),
  c('filter_mode', 'Mode', 'filter', ['Low Pass', 'High Pass', 'Band Pass']),
  c('filter_slope', 'Slope', 'filter', ['12 dB', '24 dB']),
  p('drive', 'Drive', 'filter'),
  p('filter_env_attack', 'Attack', 'filterEnvelope'),
  p('filter_env_decay', 'Decay', 'filterEnvelope', 0, 10000, 3000),
  p('filter_env_depth', 'Depth', 'filterEnvelope', -10000, 10000, 0),
  c('fenv_mode', 'Mode', 'filterEnvelope', ENV_MODES),
  c('fenv_hard_reset', 'Hard Reset', 'filterEnvelope', OFF_ON),
  p('filter_lfo_rate', 'Rate', 'filterLfo'),
  p('filter_lfo_depth', 'Depth', 'filterLfo'),
  p('filter_lfo_spread', 'Spread', 'filterLfo'),
  c('filter_lfo_shape', 'Shape', 'filterLfo', LFO_SHAPES),
  c('filter_lfo_mode', 'Mode', 'filterLfo', LFO_MODES),
  p('attack', 'Attack', 'amp', 0, 10000, 500),
  p('release', 'Release', 'amp', 0, 10000, 3000),
  p('volume', 'Volume', 'amp', 0, 10000, 8000),
  c('vca_mode', 'Mode', 'amp', ENV_MODES, 1),
  c('vca_hard_reset', 'Hard Reset', 'amp', OFF_ON),
  c('vca_drone', 'Drone', 'amp', OFF_ON),
  p('amp_lfo_rate', 'Rate', 'tremolo'),
  p('amp_lfo_depth', 'Depth', 'tremolo'),
  c('amp_lfo_shape', 'Shape', 'tremolo', LFO_SHAPES),
  p('lm_lfo_rate', 'Rate', 'morphLfo'),
  p('lm_lfo_depth', 'Depth', 'morphLfo'),
  c('lm_lfo_shape', 'Shape', 'morphLfo', LFO_SHAPES),
  c('lm_lfo_mode', 'Mode', 'morphLfo', LFO_MODES),
  p('pm_lfo_rate', 'Rate', 'panMorphLfo'),
  p('pm_lfo_depth', 'Depth', 'panMorphLfo'),
  c('pm_lfo_shape', 'Shape', 'panMorphLfo', LFO_SHAPES),
  c('pm_lfo_mode', 'Mode', 'panMorphLfo', LFO_MODES),
  p('reverb_mix', 'Mix', 'reverb'),
  p('reverb_decay', 'Decay', 'reverb', 0, 10000, 5000),
  p('reverb_damp', 'Damping', 'reverb', 0, 10000, 3000),
  p('reverb_shimmer', 'Shimmer', 'reverb', 0, 10000, 5000),
  p('reverb_lowcut', 'Low Cut', 'reverb'),
  p('reverb_size', 'Size', 'reverb', 0, 10000, 5000),
  p('reverb_mod_rate', 'Modulation Rate', 'reverb'),
  p('reverb_mod_depth', 'Modulation Depth', 'reverb'),
  p('grind', 'Grind', 'lofi'),
  p('bit_shift', 'Shift', 'lofi'),
  p('decimator', 'Decimate', 'lofi'),
  c('quality_position', 'Position', 'lofi', ['After Filter', 'Before Filter']),
  p('delay_mix', 'Mix', 'delay'),
  p('delay_time', 'Time', 'delay', 0, 10000, 3000),
  p('delay_feedback', 'Feedback', 'delay', 0, 10000, 4000),
  p('delay_tone', 'Tone', 'delay', 0, 10000, 7000),
  c('delay_mode', 'Mode', 'delay', ['Stereo', 'Ping-Pong', 'Flip-Flop', 'Long', 'Zenith', 'Interval']),
  p('delay_mod_depth', 'Modulation Depth', 'delay'),
  c('arp_enabled', 'Arpeggiator', 'arpeggiator', OFF_ON),
  p('arp_tempo', 'Tempo', 'arpeggiator', 0, 10000, 4000),
  c('arp_direction', 'Direction', 'arpeggiator', ['Up', 'Down', 'Up and Down', 'Random']),
  c('arp_hold', 'Hold', 'arpeggiator', OFF_ON),
  p('arp_euclid_steps', 'Steps', 'arpeggiator', 1, 16, 16),
  p('arp_euclid_beats', 'Beats', 'arpeggiator', 0, 16, 0),
  p('arp_variation_interval', 'Variation Interval', 'arpeggiator', -12, 12, 0),
  p('arp_variations', 'Variations', 'arpeggiator', 1, 8, 1),
  c('arp_clock_sync', 'Clock', 'arpeggiator', ['Own', 'MIDI']),
  c('arp_clock_division', 'Clock Division', 'arpeggiator',
    ['1/4', '1/4 Triplet', '1/8', '1/8 Triplet', '1/16', '1/32'], 2),
  c('ctrl_source', 'Source', 'control', ['Pressure', 'Random', 'Coin Toss', 'MIDI CC', 'Velocity']),
  p('ctrl_cc', 'MIDI CC Number', 'control', 0, 127, 1),
  p('ctrl_to_cutoff', 'To Cutoff', 'control'),
  p('ctrl_to_morph', 'To Morph', 'control'),
  p('ctrl_to_vib', 'To Vibrato', 'control'),
  p('ctrl_to_shape', 'To Shape', 'control'),
  p('ctrl_to_fm', 'To FM', 'control'),
];

export const CHORDISM_NUM_PARAMS = CHORDISM_PARAMS.length;

export interface ChordismConfig {
  /** Engine integers, index order = CHORDISM_PARAMS */
  params: number[];
  /** Factory preset last loaded (-1 = none); the values live in params */
  preset: number;
}

export const DEFAULT_CHORDISM: ChordismConfig = {
  params: CHORDISM_PARAMS.map(d => d.def),
  preset: -1,
};

export const clampChordismParam = (index: number, value: number): number => {
  const d = CHORDISM_PARAMS[index];
  return Math.min(d.max, Math.max(d.min, Math.round(value)));
};
