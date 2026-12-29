/**
 * Chip Parameter Metadata for MAME Chip Synths
 *
 * Defines the parameter layout, ranges, types, and display formatting
 * for every MAME chip synth in the system. Used by the unified instrument
 * editor to dynamically build parameter UIs.
 *
 * IMPORTANT: The `key` field in each ChipParameterDef must exactly match
 * the string keys used in each synth's setParam() paramMap.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ChipParamType = 'knob' | 'select' | 'toggle' | 'text' | 'vowelEditor';

export interface ChipParameterDef {
  key: string;
  label: string;
  group: string;
  type: ChipParamType;
  min?: number;
  max?: number;
  step?: number;
  default: number;
  defaultText?: string;        // Default text value (for 'text' type)
  placeholder?: string;        // Placeholder text (for 'text' type)
  unit?: string;
  formatValue?: string; // 'percent' | 'hz' | 'int' | 'db' | 'seconds' - resolved in component
  options?: { value: number; label: string }[];
  logarithmic?: boolean;
  bipolar?: boolean;
}

export interface RomConfig {
  requiredZip: string;    // Display text for expected ROM file
  bankCount: number;      // Number of individual ROM banks
  romType: string;        // Identifier for ToneEngine dispatch ('rsa', 'swp30', etc.)
}

import { ASC_STACK_NAMES, ASC_WAVE_NAMES, ascPresetParameters } from '../engine/asc/ascPresets';
import { CHIP_PROGRAM_PARAMETERS, SN76477_PROGRAM_NAMES } from './chipProgramParameters';
import { CZ101_PRESET_NAMES, cz101PresetParameters, CZ101_KNOB_NEUTRAL } from '../engine/cz101/cz101Presets';

export interface ChipSynthDef {
  synthType: string;
  name: string;
  subtitle: string;
  color: string;
  parameters: ChipParameterDef[];
  presetCount: number;
  presetNames?: string[];
  /** Knob values a preset implies, so choosing it moves the editor's controls to match (optional). */
  presetParameters?: (index: number) => Record<string, number>;
  operatorCount?: number;
  operatorParams?: ChipParameterDef[];
  romConfig?: RomConfig;
}

// ---------------------------------------------------------------------------
// Definitions
// ---------------------------------------------------------------------------

const CZ_WAVEFORM_OPTIONS = [
  { value: 0, label: 'Sawtooth' }, { value: 1, label: 'Square' }, { value: 2, label: 'Pulse' }, { value: 3, label: 'Silent' },
  { value: 4, label: 'Double Sine' }, { value: 5, label: 'Saw Pulse' }, { value: 6, label: 'Resonance' }, { value: 7, label: 'Double Pulse' },
];

export const CHIP_SYNTH_DEFS: Record<string, ChipSynthDef> = {

  // =========================================================================
  // MAMEAstrocade - Bally Astrocade Custom I/O (1977)
  // =========================================================================
  MAMEAstrocade: {
    synthType: 'MAMEAstrocade',
    name: 'Astrocade',
    subtitle: 'Bally Astrocade Custom I/O (1977)',
    color: '#a855f7',
    presetCount: 8,
    presetNames: [
      'Clean Square', 'Vibrato Square', 'Wide Vibrato', 'Fast Vibrato',
      'Noise+Tone', 'Noise Modulated', 'Arcade Siren', 'Pure Noise',
    ],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEAstrocade,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'vibrato_speed', label: 'Vibrato Speed', group: 'Vibrato', type: 'select', min: 0, max: 3, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Fastest' }, { value: 1, label: 'Fast' }, { value: 2, label: 'Slow' }, { value: 3, label: 'Slowest' },
      ]},
      { key: 'vibrato_depth', label: 'Vibrato Depth', group: 'Vibrato', type: 'knob', min: 0, max: 63, step: 1, default: 0, formatValue: 'int' },
      { key: 'noise_am', label: 'Noise AM', group: 'Noise', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'noise_mod', label: 'Noise Mod', group: 'Noise', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'noise_vol', label: 'Noise Volume', group: 'Noise', type: 'knob', min: 0, max: 255, step: 1, default: 0, formatValue: 'int' },
      { key: 'master_freq', label: 'Master Freq', group: 'Oscillator', type: 'knob', min: 0, max: 255, step: 1, default: 128, formatValue: 'int' },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMESN76477 - TI Complex Sound Generator (1978)
  // =========================================================================
  MAMESN76477: {
    synthType: 'MAMESN76477',
    name: 'SN76477',
    subtitle: 'TI Complex Sound Generator (1978)',
    color: '#ef4444',
    presetCount: SN76477_PROGRAM_NAMES.length,
    presetNames: SN76477_PROGRAM_NAMES,
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMESN76477,
    parameters: [
      { key: 'vco_tune', label: 'VCO Tune', group: 'VCO', type: 'knob', min: -24, max: 24, step: 0.1, default: 0, bipolar: true, unit: 'st' },
      { key: 'slf_freq', label: 'SLF Freq', group: 'SLF', type: 'knob', min: 0.1, max: 100, step: 0.1, default: 88.5, unit: 'Hz', formatValue: 'hz', logarithmic: true },
      { key: 'noise_freq', label: 'Noise Freq', group: 'Noise', type: 'knob', min: 580, max: 97800, step: 1, default: 12757, unit: 'Hz', formatValue: 'hz', logarithmic: true },
      { key: 'vco_duty_cycle', label: 'VCO Duty', group: 'VCO', type: 'knob', min: 0.18, max: 1.0, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'mixer_mode', label: 'Mixer Mode', group: 'Mixer', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'VCO' }, { value: 1, label: 'SLF' }, { value: 2, label: 'Noise' },
        { value: 3, label: 'VCO+Noise' }, { value: 4, label: 'SLF+Noise' },
        { value: 5, label: 'SLF+VCO+Noise' }, { value: 6, label: 'SLF+VCO' }, { value: 7, label: 'Inhibit' },
      ]},
      { key: 'envelope_mode', label: 'Envelope Mode', group: 'Envelope', type: 'select', min: 0, max: 3, default: 2, formatValue: 'int', options: [
        { value: 0, label: 'VCO' }, { value: 1, label: 'One-Shot' }, { value: 2, label: 'Mixer Only' }, { value: 3, label: 'VCO Alt' },
      ]},
      { key: 'attack_time', label: 'Attack', group: 'Envelope', type: 'knob', min: 0.001, max: 10, step: 0.001, default: 0.005, unit: 's', formatValue: 'seconds', logarithmic: true },
      { key: 'decay_time', label: 'Decay', group: 'Envelope', type: 'knob', min: 0.001, max: 10, step: 0.001, default: 0.1, unit: 's', formatValue: 'seconds', logarithmic: true },
      { key: 'one_shot_time', label: 'One-Shot', group: 'Envelope', type: 'knob', min: 0.001, max: 10, step: 0.001, default: 0.2, unit: 's', formatValue: 'seconds', logarithmic: true },
      { key: 'noise_filter_freq', label: 'Noise Filter', group: 'Noise', type: 'knob', min: 100, max: 10000, step: 1, default: 3446, unit: 'Hz', formatValue: 'hz', logarithmic: true },
      { key: 'amplitude', label: 'Amplitude', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'vco_mode', label: 'VCO Mode', group: 'VCO', type: 'select', min: 0, max: 1, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'External' }, { value: 1, label: 'SLF Modulates' },
      ]},
      { key: 'enable', label: 'Inhibit', group: 'Output', type: 'toggle', min: 0, max: 1, default: 0 },
    ],
  },

  // =========================================================================
  // MAMEASC - Apple Sound Chip (1987)
  // =========================================================================
  MAMEASC: {
    synthType: 'MAMEASC',
    name: 'ASC',
    subtitle: 'Apple Sound Chip (1987)',
    color: '#10b981',
    presetCount: 8,
    presetNames: [
      'Sine Pad', 'Triangle Lead', 'Saw Bass', 'Square Retro',
      'Pulse Nasal', 'Organ', 'Piano', 'Strings',
    ],
    presetParameters: ascPresetParameters,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'waveform', label: 'Waveform', group: 'Oscillator', type: 'select', min: 0, max: ASC_WAVE_NAMES.length - 1, default: 0, formatValue: 'int', options: ASC_WAVE_NAMES.map((label, value) => ({ value, label })) },
      { key: 'octave', label: 'Octave', group: 'Oscillator', type: 'knob', min: -3, max: 3, step: 1, default: 0, formatValue: 'int', bipolar: true },
      { key: 'attack', label: 'Attack', group: 'Envelope', type: 'knob', min: 0.0002, max: 2, step: 0.0001, default: 0.0021, unit: 's', formatValue: 'seconds', logarithmic: true },
      { key: 'decay', label: 'Decay', group: 'Envelope', type: 'knob', min: 0.0002, max: 2, step: 0.0001, default: 0.0002, unit: 's', formatValue: 'seconds', logarithmic: true },
      { key: 'sustain', label: 'Sustain', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.7, formatValue: 'percent' },
      { key: 'release', label: 'Release', group: 'Envelope', type: 'knob', min: 0.0002, max: 2, step: 0.0001, default: 0.0002, unit: 's', formatValue: 'seconds', logarithmic: true },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'detune', label: 'Detune', group: 'Oscillator', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      // The chip has four voices: a key can play up to all four, spread by Detune and by the intervals
      { key: 'voices', label: 'Voices per Key', group: 'Voices', type: 'knob', min: 1, max: 4, step: 1, default: 1, formatValue: 'int' },
      { key: 'stack', label: 'Voice Intervals', group: 'Voices', type: 'select', min: 0, max: ASC_STACK_NAMES.length - 1, default: 0, formatValue: 'int', options: ASC_STACK_NAMES.map((label, value) => ({ value, label })) },
      // The wave memory can be rewritten while it plays: the wave turns into a second one
      { key: 'wave_end', label: 'Second Waveform', group: 'Wave Change', type: 'select', min: 0, max: ASC_WAVE_NAMES.length - 1, default: 0, formatValue: 'int', options: ASC_WAVE_NAMES.map((label, value) => ({ value, label })) },
      { key: 'wave_time', label: 'Wave Change Time', group: 'Wave Change', type: 'knob', min: 0, max: 4, step: 0.01, default: 0, unit: 's', formatValue: 'seconds' },
      { key: 'wave_loop', label: 'Back and Forth', group: 'Wave Change', type: 'toggle', min: 0, max: 1, default: 0 },
    ],
  },

  // =========================================================================
  // MAMEES5503 - Ensoniq DOC 32-Voice Wavetable (1986)
  // =========================================================================
  MAMEES5503: {
    synthType: 'MAMEES5503',
    name: 'ES5503',
    subtitle: 'Ensoniq DOC 32-Voice Wavetable (1986)',
    color: '#3b82f6',
    presetCount: 0,
    romConfig: {
      requiredZip: 'es5503.zip (Ensoniq Mirage wavetable ROM)',
      bankCount: 1,
      romType: 'es5503',
    },
    parameters: [
      { key: 'waveform', label: 'Waveform', group: 'Oscillator', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Sine' }, { value: 1, label: 'Saw' }, { value: 2, label: 'Square' },
        { value: 3, label: 'Triangle' }, { value: 4, label: 'Noise' }, { value: 5, label: 'Pulse 25%' },
        { value: 6, label: 'Pulse 12%' }, { value: 7, label: 'Organ' },
      ]},
      { key: 'wave_size', label: 'Wave Size', group: 'Oscillator', type: 'select', min: 0, max: 7, default: 2, formatValue: 'int', options: [
        { value: 0, label: '256' }, { value: 1, label: '512' }, { value: 2, label: '1024' },
        { value: 3, label: '2048' }, { value: 4, label: '4096' }, { value: 5, label: '8192' },
        { value: 6, label: '16384' }, { value: 7, label: '32768' },
      ]},
      { key: 'resolution', label: 'Resolution', group: 'Oscillator', type: 'select', min: 0, max: 7, default: 7, formatValue: 'int', options: [
        { value: 0, label: 'Coarse' }, { value: 1, label: '1' }, { value: 2, label: '2' },
        { value: 3, label: '3' }, { value: 4, label: '4' }, { value: 5, label: '5' },
        { value: 6, label: '6' }, { value: 7, label: 'Fine' },
      ]},
      { key: 'osc_mode', label: 'Osc Mode', group: 'Oscillator', type: 'select', min: 0, max: 3, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Free Run' }, { value: 1, label: 'One Shot' },
        { value: 2, label: 'Sync/AM' }, { value: 3, label: 'Swap' },
      ]},
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'num_oscillators', label: 'Oscillators', group: 'Oscillator', type: 'knob', min: 1, max: 32, step: 1, default: 8, formatValue: 'int' },
      { key: 'attack_time', label: 'Attack', group: 'Envelope', type: 'knob', min: 0.001, max: 5, step: 0.001, default: 0.01, unit: 's', formatValue: 'seconds', logarithmic: true },
      { key: 'release_time', label: 'Release', group: 'Envelope', type: 'knob', min: 0.001, max: 5, step: 0.001, default: 0.3, unit: 's', formatValue: 'seconds', logarithmic: true },
    ],
  },

  // =========================================================================
  // MAMEMEA8000 - Philips MEA8000 LPC Speech
  // =========================================================================
  MAMEMEA8000: {
    synthType: 'MAMEMEA8000',
    name: 'MEA8000',
    subtitle: 'Philips MEA8000 LPC Speech Synthesizer',
    color: '#f59e0b',
    presetCount: 8,
    presetNames: ['AH', 'EE', 'IH', 'OH', 'OO', 'AE', 'UH', 'ER'],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEMEA8000,
    parameters: [
      { key: 'sing_mode', label: 'Sing Mode', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'syllable_mode', label: 'One Syllable a Note', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'speechText', label: 'Speech Text', group: 'Speech', type: 'text', default: 0, defaultText: 'HELLO WORLD', placeholder: 'Type text and press Speak' },
      { key: 'vowelSequence', label: 'Vowel Editor', group: 'Speech', type: 'vowelEditor', default: 0 },
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'noise_mode', label: 'Noise Mode', group: 'Excitation', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'f1_index', label: 'F1 Index', group: 'Formants', type: 'knob', min: 0, max: 31, step: 1, default: 27, formatValue: 'int' },
      { key: 'f2_index', label: 'F2 Index', group: 'Formants', type: 'knob', min: 0, max: 31, step: 1, default: 16, formatValue: 'int' },
      { key: 'f3_index', label: 'F3 Index', group: 'Formants', type: 'knob', min: 0, max: 7, step: 1, default: 5, formatValue: 'int' },
      { key: 'bw_index', label: 'Bandwidth', group: 'Formants', type: 'select', min: 0, max: 3, default: 2, formatValue: 'int', options: [
        { value: 0, label: 'Wide (726Hz)' }, { value: 1, label: 'Medium (309Hz)' },
        { value: 2, label: 'Narrow (125Hz)' }, { value: 3, label: 'V.Narrow (50Hz)' },
      ]},
      { key: 'amplitude', label: 'Amplitude', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'interp_time', label: 'Interp Time', group: 'Formants', type: 'knob', min: 0.1, max: 10, step: 0.1, default: 1.0, unit: 's', formatValue: 'seconds', logarithmic: true },
    ],
  },

  // =========================================================================
  // MAMEMSM5232 - OKI MSM5232 8-Voice Organ
  // =========================================================================
  MAMEMSM5232: {
    synthType: 'MAMEMSM5232',
    name: 'MSM5232',
    subtitle: 'OKI MSM5232 8-Voice Organ',
    color: '#8b5cf6',
    presetCount: 8,
    presetNames: [
      'Full Organ', "Flute 8'", "Principal 16'", 'Piccolo',
      'Percussive', 'Strings', 'Noise Perc', "Bass 16'",
    ],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEMSM5232,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'feet_mix', label: 'Feet Mix', group: 'Voicing', type: 'select', min: 0, max: 3, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'All Feet' }, { value: 1, label: "8'+16'" },
        { value: 2, label: "8' Only" }, { value: 3, label: "16' Only" },
      ]},
      { key: 'attack_rate', label: 'Attack Rate', group: 'Envelope', type: 'knob', min: 0, max: 7, step: 1, default: 4, formatValue: 'int' },
      { key: 'decay_rate', label: 'Decay Rate', group: 'Envelope', type: 'knob', min: 0, max: 15, step: 1, default: 8, formatValue: 'int' },
      { key: 'noise_enable', label: 'Noise', group: 'Voicing', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'arm_mode', label: 'ARM Mode', group: 'Voicing', type: 'toggle', min: 0, max: 1, default: 1 },
      // The two groups on their own; attack, decay and ARM above drive group 1, and group 2 while it follows.
      { key: 'voice_assign', label: 'Keys Play', group: 'Voicing', type: 'select', min: 0, max: 3, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'In Turn' }, { value: 1, label: 'Group 1' }, { value: 2, label: 'Group 2' }, { value: 3, label: 'Both' },
      ]},
      { key: 'group1_foot_16', label: "Foot 16'", group: 'Group 1', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Feet Mix' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group1_foot_8', label: "Foot 8'", group: 'Group 1', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Feet Mix' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group1_foot_4', label: "Foot 4'", group: 'Group 1', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Feet Mix' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group1_foot_2', label: "Foot 2'", group: 'Group 1', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Feet Mix' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group1_level_16', label: "Level 16'", group: 'Group 1', type: 'knob', min: 0, max: 1, step: 0.01, default: 1, formatValue: 'percent' },
      { key: 'group1_level_8', label: "Level 8'", group: 'Group 1', type: 'knob', min: 0, max: 1, step: 0.01, default: 1, formatValue: 'percent' },
      { key: 'group1_level_4', label: "Level 4'", group: 'Group 1', type: 'knob', min: 0, max: 1, step: 0.01, default: 1, formatValue: 'percent' },
      { key: 'group1_level_2', label: "Level 2'", group: 'Group 1', type: 'knob', min: 0, max: 1, step: 0.01, default: 1, formatValue: 'percent' },
      { key: 'group1_noise', label: 'Noise Voices', group: 'Group 1', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'group2_foot_16', label: "Foot 16'", group: 'Group 2', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Feet Mix' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group2_foot_8', label: "Foot 8'", group: 'Group 2', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Feet Mix' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group2_foot_4', label: "Foot 4'", group: 'Group 2', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Feet Mix' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group2_foot_2', label: "Foot 2'", group: 'Group 2', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Feet Mix' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group2_level_16', label: "Level 16'", group: 'Group 2', type: 'knob', min: 0, max: 1, step: 0.01, default: 1, formatValue: 'percent' },
      { key: 'group2_level_8', label: "Level 8'", group: 'Group 2', type: 'knob', min: 0, max: 1, step: 0.01, default: 1, formatValue: 'percent' },
      { key: 'group2_level_4', label: "Level 4'", group: 'Group 2', type: 'knob', min: 0, max: 1, step: 0.01, default: 1, formatValue: 'percent' },
      { key: 'group2_level_2', label: "Level 2'", group: 'Group 2', type: 'knob', min: 0, max: 1, step: 0.01, default: 1, formatValue: 'percent' },
      { key: 'group2_attack_rate', label: 'Attack Rate', group: 'Group 2', type: 'knob', min: -1, max: 7, step: 1, default: -1, options: [
        { value: -1, label: 'Same' }, { value: 0, label: '0' }, { value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }, { value: 5, label: '5' }, { value: 6, label: '6' }, { value: 7, label: '7' },
      ]},
      { key: 'group2_decay_rate', label: 'Decay Rate', group: 'Group 2', type: 'knob', min: -1, max: 15, step: 1, default: -1, options: [
        { value: -1, label: 'Same' }, { value: 0, label: '0' }, { value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }, { value: 5, label: '5' }, { value: 6, label: '6' }, { value: 7, label: '7' }, { value: 8, label: '8' }, { value: 9, label: '9' }, { value: 10, label: '10' }, { value: 11, label: '11' }, { value: 12, label: '12' }, { value: 13, label: '13' }, { value: 14, label: '14' }, { value: 15, label: '15' },
      ]},
      { key: 'group2_arm_mode', label: "ARM Mode", group: 'Group 2', type: 'select', min: -1, max: 1, default: -1, formatValue: 'int', options: [
        { value: -1, label: 'Same' }, { value: 0, label: 'Off' }, { value: 1, label: 'On' },
      ]},
      { key: 'group2_noise', label: 'Noise Voices', group: 'Group 2', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'solo_8', label: "Solo 8'", group: 'Solo', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'solo_16', label: "Solo 16'", group: 'Solo', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMESNKWave - SNK Programmable Waveform
  // =========================================================================
  MAMESNKWave: {
    synthType: 'MAMESNKWave',
    name: 'SNK Wave',
    subtitle: 'SNK Programmable Waveform Generator',
    color: '#06b6d4',
    presetCount: 8,
    presetNames: [
      'Sine', 'Sawtooth', 'Square', 'Triangle',
      'Pulse 25%', 'Organ', 'Buzz', 'Soft Bell',
    ],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMESNKWave,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'waveform', label: 'Waveform', group: 'Oscillator', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Sine' }, { value: 1, label: 'Saw' }, { value: 2, label: 'Square' },
        { value: 3, label: 'Triangle' }, { value: 4, label: 'Pulse 25%' }, { value: 5, label: 'Organ' },
        { value: 6, label: 'Buzz' }, { value: 7, label: 'Soft Bell' },
      ]},
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'detune', label: 'Detune', group: 'Oscillator', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMESP0250 - GI SP0250 Speech
  // =========================================================================
  MAMESP0250: {
    synthType: 'MAMESP0250',
    name: 'SP0250',
    subtitle: 'GI SP0250 Digital LPC Speech Synthesizer',
    color: '#f97316',
    presetCount: 8,
    presetNames: ['AH', 'EE', 'IH', 'OH', 'OO', 'NN', 'ZZ', 'HH'],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMESP0250,
    parameters: [
      { key: 'sing_mode', label: 'Sing Mode', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'syllable_mode', label: 'One Syllable a Note', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'speechText', label: 'Speech Text', group: 'Speech', type: 'text', default: 0, defaultText: 'HELLO WORLD', placeholder: 'Type text and press Speak' },
      { key: 'vowelSequence', label: 'Vowel Editor', group: 'Speech', type: 'vowelEditor', default: 0 },
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'vowel', label: 'Vowel', group: 'Formants', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'AH' }, { value: 1, label: 'EE' }, { value: 2, label: 'IH' },
        { value: 3, label: 'OH' }, { value: 4, label: 'OO' }, { value: 5, label: 'NN' },
        { value: 6, label: 'ZZ' }, { value: 7, label: 'HH' },
      ]},
      { key: 'voiced', label: 'Voiced', group: 'Excitation', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'brightness', label: 'Brightness', group: 'Formants', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMETMS36XX - TI TMS36XX Organ
  // =========================================================================
  MAMETMS36XX: {
    synthType: 'MAMETMS36XX',
    name: 'TMS36XX',
    subtitle: 'TI TMS36XX Tone Matrix Organ',
    color: '#84cc16',
    presetCount: 8,
    presetNames: [
      'Full Organ', "Flute 8'", 'Principal', 'Mixture',
      'Foundation', 'Bright', 'Diapason', 'Percussive',
    ],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMETMS36XX,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'stop_enable', label: 'Stop Enable', group: 'Voicing', type: 'knob', min: 0, max: 63, step: 1, default: 63, formatValue: 'int' },
      { key: 'decay_rate', label: 'Decay Rate', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'octave', label: 'Octave', group: 'Oscillator', type: 'knob', min: -2, max: 2, step: 1, default: 0, formatValue: 'int', bipolar: true },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'detune', label: 'Detune', group: 'Oscillator', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMEVotrax - SC-01 Formant Speech (64 phonemes)
  // =========================================================================
  MAMEVotrax: {
    synthType: 'MAMEVotrax',
    name: 'Votrax SC-01',
    subtitle: 'Votrax SC-01 Formant Speech (64 Phonemes)',
    color: '#ec4899',
    presetCount: 8,
    presetNames: ['EH3', 'EH2', 'EH1', 'PA0', 'DT', 'A1', 'A2', 'ZH'],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEVotrax,
    parameters: [
      { key: 'sing_mode', label: 'Sing Mode', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'syllable_mode', label: 'One Syllable a Note', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'speechText', label: 'Speech Text', group: 'Speech', type: 'text', default: 0, defaultText: 'HELLO WORLD', placeholder: 'Type text and press Speak' },
      { key: 'vowelSequence', label: 'Vowel Editor', group: 'Speech', type: 'vowelEditor', default: 0 },
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'phoneme', label: 'Phoneme', group: 'Speech', type: 'knob', min: 0, max: 63, step: 1, default: 0, formatValue: 'int' },
      { key: 'inflection', label: 'Inflection', group: 'Speech', type: 'select', min: 0, max: 3, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Normal' }, { value: 1, label: 'Rising' },
        { value: 2, label: 'Falling' }, { value: 3, label: 'Emphasis' },
      ]},
      { key: 'master_clock', label: 'Master Clock (kHz)', group: 'Voice', type: 'knob', min: 400, max: 1200, step: 1, default: 720, formatValue: 'int' },
      { key: 'voice_pitch', label: 'Voice Pitch (Semitones)', group: 'Voice', type: 'knob', min: 0, max: 24, step: 1, default: 0, formatValue: 'int' },
      { key: 'f1_override', label: 'F1 Override', group: 'Formants', type: 'knob', min: -1, max: 15, step: 1, default: -1, formatValue: 'int' },
      { key: 'f2_override', label: 'F2 Override', group: 'Formants', type: 'knob', min: -1, max: 15, step: 1, default: -1, formatValue: 'int' },
      { key: 'f3_override', label: 'F3 Override', group: 'Formants', type: 'knob', min: -1, max: 15, step: 1, default: -1, formatValue: 'int' },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMEYMOPQ - Yamaha YM3806 4-Op FM
  // =========================================================================
  MAMEYMOPQ: {
    synthType: 'MAMEYMOPQ',
    name: 'YM3806 OPQ',
    subtitle: 'Yamaha YM3806 4-Operator FM Synthesizer',
    color: '#3b82f6',
    presetCount: 8,
    presetNames: ['E.Piano', 'Brass', 'Strings', 'Bass', 'Organ', 'Lead', 'Pad', 'Bell'],
    operatorCount: 4,
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEYMOPQ,
    parameters: [
      { key: 'algorithm', label: 'Algorithm', group: 'FM', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Serial' }, { value: 1, label: '(1+2)->3->4' },
        { value: 2, label: '(1+(2->3))->4' }, { value: 3, label: '((1->2)+3)->4' },
        { value: 4, label: 'Dual Serial' }, { value: 5, label: 'Branching' },
        { value: 6, label: '(1->2)+3+4' }, { value: 7, label: 'All Carriers' },
      ]},
      { key: 'feedback', label: 'Feedback', group: 'FM', type: 'knob', min: 0, max: 7, step: 1, default: 0, formatValue: 'int' },
      { key: 'lfo_rate', label: 'LFO Rate', group: 'LFO', type: 'knob', min: 0, max: 7, step: 1, default: 0, formatValue: 'int' },
      { key: 'lfo_pm_sens', label: 'LFO PM Sens', group: 'LFO', type: 'knob', min: 0, max: 7, step: 1, default: 0, formatValue: 'int' },
      { key: 'lfo_am_sens', label: 'LFO AM Sens', group: 'LFO', type: 'knob', min: 0, max: 3, step: 1, default: 0, formatValue: 'int' },
      { key: 'reverb', label: 'Reverb', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'pan', label: 'Pan', group: 'Output', type: 'knob', min: 0, max: 127, step: 1, default: 64, formatValue: 'int' },
    ],
    operatorParams: [
      { key: 'total_level', label: 'Total Level', group: 'Operator', type: 'knob', min: 0, max: 127, step: 1, default: 0, formatValue: 'int' },
      { key: 'attack_rate', label: 'Attack Rate', group: 'Operator', type: 'knob', min: 0, max: 31, step: 1, default: 31, formatValue: 'int' },
      { key: 'decay_rate', label: 'Decay Rate', group: 'Operator', type: 'knob', min: 0, max: 31, step: 1, default: 0, formatValue: 'int' },
      { key: 'sustain_rate', label: 'Sustain Rate', group: 'Operator', type: 'knob', min: 0, max: 31, step: 1, default: 0, formatValue: 'int' },
      { key: 'sustain_level', label: 'Sustain Level', group: 'Operator', type: 'knob', min: 0, max: 15, step: 1, default: 0, formatValue: 'int' },
      { key: 'release_rate', label: 'Release Rate', group: 'Operator', type: 'knob', min: 0, max: 15, step: 1, default: 7, formatValue: 'int' },
      { key: 'multiple', label: 'Multiple', group: 'Operator', type: 'knob', min: 0, max: 15, step: 1, default: 1, formatValue: 'int' },
      { key: 'detune', label: 'Detune', group: 'Operator', type: 'knob', min: 0, max: 63, step: 1, default: 32, formatValue: 'int' },
      { key: 'waveform', label: 'Waveform', group: 'Operator', type: 'select', min: 0, max: 1, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Sine' }, { value: 1, label: 'Half Sine' },
      ]},
      { key: 'ksr', label: 'Key Scale Rate', group: 'Operator', type: 'knob', min: 0, max: 3, step: 1, default: 0, formatValue: 'int' },
      { key: 'am_enable', label: 'AM Enable', group: 'Operator', type: 'toggle', min: 0, max: 1, default: 0 },
    ],
  },

  // =========================================================================
  // MAMETIA - Atari 2600 TIA
  // =========================================================================
  MAMETIA: {
    synthType: 'MAMETIA',
    name: 'TIA',
    subtitle: 'Atari 2600 Television Interface Adaptor',
    color: '#f59e0b',
    presetCount: 8,
    presetNames: [
      'Constant', 'Poly4 Buzz', 'Div31 Rumble', 'Poly5+4 Noise',
      'Pure Square', 'Pure Alt', 'Div31 Bass', 'Engine Rumble',
    ],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMETIA,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'audc_mode', label: 'AUDC Mode', group: 'Oscillator', type: 'knob', min: 0, max: 15, step: 1, default: 4, formatValue: 'int' },
      { key: 'audf_fine', label: 'Freq Fine', group: 'Oscillator', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'detune', label: 'Detune', group: 'Oscillator', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'poly_reset', label: 'Poly Reset', group: 'Oscillator', type: 'toggle', min: 0, max: 1, default: 1 },
    ],
  },

  // =========================================================================
  // MAMEUPD931 - NEC uPD931 Casio Keyboard Voice
  // =========================================================================
  MAMEUPD931: {
    synthType: 'MAMEUPD931',
    name: 'uPD931',
    subtitle: 'NEC uPD931 Casio Keyboard Voice (1981)',
    color: '#14b8a6',
    presetCount: 8,
    presetNames: ['Organ', 'Piano', 'Strings', 'Brass', 'Reed', 'Bell', 'Bass', 'Synth Lead'],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEUPD931,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'wave_a', label: 'Wave A', group: 'Oscillator', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Sine' }, { value: 1, label: 'Saw' }, { value: 2, label: 'Square' },
        { value: 3, label: 'Triangle' }, { value: 4, label: 'Pulse 25%' }, { value: 5, label: 'Pulse 12%' },
        { value: 6, label: 'Organ' }, { value: 7, label: 'Noise' },
      ]},
      { key: 'wave_b', label: 'Wave B', group: 'Oscillator', type: 'select', min: 0, max: 7, default: 1, formatValue: 'int', options: [
        { value: 0, label: 'Sine' }, { value: 1, label: 'Saw' }, { value: 2, label: 'Square' },
        { value: 3, label: 'Triangle' }, { value: 4, label: 'Pulse 25%' }, { value: 5, label: 'Pulse 12%' },
        { value: 6, label: 'Organ' }, { value: 7, label: 'Noise' },
      ]},
      { key: 'mirror', label: 'Mirror', group: 'Oscillator', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'invert', label: 'Invert', group: 'Oscillator', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'mode_a', label: 'Mode A', group: 'Oscillator', type: 'select', min: 0, max: 3, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Always' }, { value: 1, label: 'Alternating' },
        { value: 2, label: 'Attack Only' }, { value: 3, label: 'Sustain Only' },
      ]},
      { key: 'mode_b', label: 'Mode B', group: 'Oscillator', type: 'select', min: 0, max: 3, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Always' }, { value: 1, label: 'Alternating' },
        { value: 2, label: 'Attack Only' }, { value: 3, label: 'Sustain Only' },
      ]},
      { key: 'key_scaling', label: 'Key Scaling', group: 'Oscillator', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMEUPD933 - NEC uPD933 CZ Phase Distortion
  // =========================================================================
  MAMEUPD933: {
    synthType: 'MAMEUPD933',
    name: 'uPD933',
    subtitle: 'NEC uPD933 CZ Phase Distortion Synthesis',
    color: '#6366f1',
    presetCount: 8,
    presetNames: ['Brass', 'Strings', 'E.Piano', 'Bass', 'Organ', 'Pad', 'Lead', 'Bell'],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEUPD933,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'waveform1', label: 'Waveform 1', group: 'Oscillator', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Sawtooth' }, { value: 1, label: 'Square' }, { value: 2, label: 'Pulse' },
        { value: 3, label: 'Silent' }, { value: 4, label: 'Double Sine' }, { value: 5, label: 'Saw+Pulse' },
        { value: 6, label: 'Resonance' }, { value: 7, label: 'Double Pulse' },
      ]},
      { key: 'waveform2', label: 'Waveform 2', group: 'Oscillator', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Sawtooth' }, { value: 1, label: 'Square' }, { value: 2, label: 'Pulse' },
        { value: 3, label: 'Silent' }, { value: 4, label: 'Double Sine' }, { value: 5, label: 'Saw+Pulse' },
        { value: 6, label: 'Resonance' }, { value: 7, label: 'Double Pulse' },
      ]},
      { key: 'window', label: 'Window', group: 'Oscillator', type: 'select', min: 0, max: 5, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'None' }, { value: 1, label: 'Sawtooth' }, { value: 2, label: 'Triangle' },
        { value: 3, label: 'Trapezoid' }, { value: 4, label: 'Pulse' }, { value: 5, label: 'Double Sawtooth' },
      ]},
      { key: 'dcw_depth', label: 'DCW Depth', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'dca_rate', label: 'DCA Rate', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'dcw_rate', label: 'DCW Rate', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'dco_rate', label: 'DCO Rate', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'dco_depth', label: 'DCO Depth', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'ring_mod', label: 'Ring Mod', group: 'Oscillator', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMETMS5220 - TI TMS5220 Speak & Spell
  // =========================================================================
  MAMETMS5220: {
    synthType: 'MAMETMS5220',
    name: 'Speak & Spell TMS5220',
    subtitle: 'TI TMS5220 — Speak & Spell (1978)',
    color: '#d946ef',
    presetCount: 8,
    presetNames: ['AH', 'EE', 'IH', 'OH', 'OO', 'AE', 'UH', 'SH'],
    romConfig: {
      requiredZip: '.vsm files (TI Speak & Spell speech ROM)',
      bankCount: 2,
      romType: 'tms5220',
    },
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMETMS5220,
    parameters: [
      { key: 'sing_mode', label: 'Sing Mode', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'syllable_mode', label: 'One Syllable a Note', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'use_rom_words', label: 'Use ROM Words', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      // Default ON: with it off, the voice knobs and Voice Presets are inaudible
      // on ROM words and imported recordings, which reads as "presets do nothing".
      // Turn it off for byte-exact authentic playback.
      { key: 'rom_knobs', label: 'ROM Knobs', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'speechText', label: 'Speech Text', group: 'Speech', type: 'text', default: 0, defaultText: 'HELLO WORLD', placeholder: 'Type text and press Speak' },
      { key: 'vowelSequence', label: 'Vowel Editor', group: 'Speech', type: 'vowelEditor', default: 0 },
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      // Speaker and enclosure colouring, not chip behaviour. The TMS output has almost
      // no energy below 300 Hz — that is inherent to 8 kHz LPC, and the real ROM words
      // measure the same. The body people remember from the toy comes from a small
      // driver in a resonant plastic case. 0 = raw chip. Implemented by PARAM_CABINET
      // in mame-wasm/tms5220/TMS5220Synth.cpp.
      { key: 'cabinet', label: 'Cabinet', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'chirp_type', label: 'Chirp Type', group: 'Excitation', type: 'select', min: 0, max: 1, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Speak & Spell' }, { value: 1, label: 'TMS5220' },
      ]},
      { key: 'k1_index', label: 'K1 Index', group: 'Formants', type: 'knob', min: 0, max: 31, step: 1, default: 15, formatValue: 'int' },
      { key: 'k2_index', label: 'K2 Index', group: 'Formants', type: 'knob', min: 0, max: 31, step: 1, default: 15, formatValue: 'int' },
      { key: 'k3_index', label: 'K3 Index', group: 'Formants', type: 'knob', min: 0, max: 31, step: 1, default: 15, formatValue: 'int' },
      { key: 'energy_index', label: 'Energy', group: 'Excitation', type: 'knob', min: 0, max: 15, step: 1, default: 10, formatValue: 'int' },
      { key: 'pitch_index', label: 'Pitch', group: 'Excitation', type: 'knob', min: 0, max: 63, step: 1, default: 32, formatValue: 'int' },
      { key: 'noise_mode', label: 'Noise Mode', group: 'Excitation', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'brightness', label: 'Brightness', group: 'Formants', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMES14001A - SSi TSI S14001A Speech IC (Berzerk)
  // =========================================================================
  MAMES14001A: {
    synthType: 'MAMES14001A',
    name: 'Berzerk S14001A',
    subtitle: 'SSi TSI S14001A — Berzerk (1980)',
    color: '#ef4444',
    presetCount: 8,
    presetNames: ['AH', 'EE', 'IH', 'OH', 'OO', 'NN', 'ZZ', 'HH'],
    romConfig: {
      requiredZip: '.bin (S14001A speech ROM, e.g. Berzerk)',
      bankCount: 1,
      romType: 's14001a',
    },
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMES14001A,
    parameters: [
      { key: 'sing_mode', label: 'Sing Mode', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'syllable_mode', label: 'One Syllable a Note', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'speechText', label: 'Speech Text', group: 'Speech', type: 'text', default: 0, defaultText: 'INTRUDER ALERT', placeholder: 'Type text and press Speak' },
      { key: 'vowelSequence', label: 'Vowel Editor', group: 'Speech', type: 'vowelEditor', default: 0 },
      { key: 'romSpeech', label: 'ROM Speech', group: 'ROM Speech', type: 'select', min: 0, max: 34, default: 0, formatValue: 'int', options: [
        // Phrases first (values 0-5)
        { value: 0, label: '▸ INTRUDER ALERT' },
        { value: 1, label: '▸ THE HUMANOID MUST NOT ESCAPE' },
        { value: 2, label: '▸ CHICKEN FIGHT LIKE A ROBOT' },
        { value: 3, label: '▸ COINS DETECTED IN POCKET' },
        { value: 4, label: '▸ GET THE HUMANOID' },
        { value: 5, label: '▸ KILL THE INTRUDER' },
        // Individual words (values 6+, word index = value - 6)
        { value: 6, label: 'HELP' }, { value: 7, label: 'KILL' }, { value: 8, label: 'ATTACK' },
        { value: 9, label: 'CHARGE' }, { value: 10, label: 'GOT' }, { value: 11, label: 'SHOOT' },
        { value: 12, label: 'GET' }, { value: 13, label: 'IS' }, { value: 14, label: 'ALERT' },
        { value: 15, label: 'DETECTED' }, { value: 16, label: 'THE' }, { value: 17, label: 'IN' },
        { value: 18, label: 'IT' }, { value: 19, label: 'THERE' }, { value: 20, label: 'WHERE' },
        { value: 21, label: 'HUMANOID' }, { value: 22, label: 'COINS' }, { value: 23, label: 'POCKET' },
        { value: 24, label: 'INTRUDER' }, { value: 25, label: 'NO' }, { value: 26, label: 'ESCAPE' },
        { value: 27, label: 'DESTROY' }, { value: 28, label: 'MUST' }, { value: 29, label: 'NOT' },
        { value: 30, label: 'CHICKEN' }, { value: 31, label: 'FIGHT' }, { value: 32, label: 'LIKE' },
        { value: 33, label: 'A' }, { value: 34, label: 'ROBOT' },
      ]},
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'preset', label: 'Vowel', group: 'Formants', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'AH' }, { value: 1, label: 'EE' }, { value: 2, label: 'IH' },
        { value: 3, label: 'OH' }, { value: 4, label: 'OO' }, { value: 5, label: 'NN' },
        { value: 6, label: 'ZZ' }, { value: 7, label: 'HH' },
      ]},
      { key: 'voiced', label: 'Voiced', group: 'Excitation', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'brightness', label: 'Brightness', group: 'Tone', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'delta_depth', label: 'Delta Depth', group: 'Tone', type: 'knob', min: 0, max: 1, step: 0.01, default: 1.0, formatValue: 'percent' },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.3, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMEVLM5030 - Sanyo VLM5030 LPC Speech (Konami)
  // =========================================================================
  MAMEVLM5030: {
    synthType: 'MAMEVLM5030',
    name: 'Track & Field VLM5030',
    subtitle: 'Sanyo VLM5030 — Track & Field (1983)',
    color: '#3b82f6',
    presetCount: 8,
    presetNames: ['AH', 'EE', 'IH', 'OH', 'OO', 'NN', 'SS', 'HH'],
    romConfig: {
      requiredZip: '.bin (VLM5030 speech ROM, e.g. Track & Field)',
      bankCount: 1,
      romType: 'vlm5030',
    },
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEVLM5030,
    parameters: [
      { key: 'sing_mode', label: 'Sing Mode', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'syllable_mode', label: 'One Syllable a Note', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'speechText', label: 'Speech Text', group: 'Speech', type: 'text', default: 0, defaultText: 'READY SET GO', placeholder: 'Type text and press Speak' },
      { key: 'vowelSequence', label: 'Vowel Editor', group: 'Speech', type: 'vowelEditor', default: 0 },
      { key: 'romSpeech', label: 'ROM Speech', group: 'ROM Speech', type: 'select', min: 0, max: 62, default: 0, formatValue: 'int', options: [
        { value: 0, label: '(Text-to-Speech)' },
        ...Array.from({length: 62}, (_, i) => ({ value: i + 1, label: `Word ${i}` })),
      ]},
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'vowel', label: 'Vowel', group: 'Formants', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'AH' }, { value: 1, label: 'EE' }, { value: 2, label: 'IH' },
        { value: 3, label: 'OH' }, { value: 4, label: 'OO' }, { value: 5, label: 'NN' },
        { value: 6, label: 'SS' }, { value: 7, label: 'HH' },
      ]},
      { key: 'voiced', label: 'Voiced', group: 'Excitation', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'brightness', label: 'Brightness', group: 'Formants', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'formant_shift', label: 'Formant Shift', group: 'Formants', type: 'knob', min: -1, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.3, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMEHC55516 - Harris HC55516 CVSD Speech (Williams/Bally)
  // =========================================================================
  MAMEHC55516: {
    synthType: 'MAMEHC55516',
    name: 'Sinistar HC55516',
    subtitle: 'Harris HC55516 CVSD — Sinistar (1982)',
    color: '#a855f7',
    presetCount: 8,
    presetNames: ['AH', 'EE', 'IH', 'OH', 'OO', 'NN', 'ZZ', 'HH'],
    romConfig: {
      requiredZip: '.bin (HC55516 CVSD bitstream data, e.g. Sinistar)',
      bankCount: 1,
      romType: 'hc55516',
    },
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEHC55516,
    parameters: [
      { key: 'sing_mode', label: 'Sing Mode', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'syllable_mode', label: 'One Syllable a Note', group: 'Speech', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'speechText', label: 'Speech Text', group: 'Speech', type: 'text', default: 0, defaultText: 'I HUNGER', placeholder: 'Type text and press Speak' },
      { key: 'vowelSequence', label: 'Vowel Editor', group: 'Speech', type: 'vowelEditor', default: 0 },
      { key: 'romSpeech', label: 'ROM Speech', group: 'ROM Speech', type: 'select', min: 0, max: 15, default: 0, formatValue: 'int', options: [
        // Phrases first (values 0-6)
        { value: 0, label: '▸ I AM SINISTAR' },
        { value: 1, label: '▸ BEWARE I LIVE' },
        { value: 2, label: '▸ I HUNGER' },
        { value: 3, label: '▸ BEWARE COWARD' },
        { value: 4, label: '▸ RUN COWARD' },
        { value: 5, label: '▸ RUN RUN RUN' },
        { value: 6, label: '▸ I HUNGER COWARD' },
        // Individual words (values 7+, word index = value - 7)
        { value: 7, label: 'ROAR' }, { value: 8, label: 'I' }, { value: 9, label: 'AM' },
        { value: 10, label: 'SINISTAR' }, { value: 11, label: 'COWARD' }, { value: 12, label: 'RUN' },
        { value: 13, label: 'LIVE' }, { value: 14, label: 'HUNGER' }, { value: 15, label: 'BEWARE' },
      ]},
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'preset', label: 'Vowel', group: 'Formants', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'AH' }, { value: 1, label: 'EE' }, { value: 2, label: 'IH' },
        { value: 3, label: 'OH' }, { value: 4, label: 'OO' }, { value: 5, label: 'NN' },
        { value: 6, label: 'ZZ' }, { value: 7, label: 'HH' },
      ]},
      { key: 'voiced', label: 'Voiced', group: 'Excitation', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'brightness', label: 'Brightness', group: 'Tone', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'grittiness', label: 'Grittiness', group: 'Tone', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.7, formatValue: 'percent' },
      { key: 'stereo_width', label: 'Stereo Width', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.3, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMEYMF271 - Yamaha OPX 4-Op FM+PCM
  // =========================================================================
  MAMEYMF271: {
    synthType: 'MAMEYMF271',
    name: 'YMF271 OPX',
    subtitle: 'Yamaha OPX 4-Operator FM+PCM Synthesizer',
    color: '#2563eb',
    presetCount: 8,
    presetNames: ['E.Piano', 'Brass', 'Strings', 'Bass', 'Organ', 'Lead', 'Pad', 'Bell'],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEYMF271,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'algorithm', label: 'Algorithm', group: 'FM', type: 'knob', min: 0, max: 15, step: 1, default: 0, formatValue: 'int' },
      { key: 'feedback', label: 'Feedback', group: 'FM', type: 'knob', min: 0, max: 7, step: 1, default: 0, formatValue: 'int' },
      { key: 'waveform', label: 'Waveform', group: 'FM', type: 'knob', min: 0, max: 6, step: 1, default: 0, formatValue: 'int' },
      { key: 'tl', label: 'Total Level', group: 'Operator', type: 'knob', min: 0, max: 127, step: 1, default: 8, formatValue: 'int' },
      { key: 'ar', label: 'Attack Rate', group: 'Envelope', type: 'knob', min: 0, max: 31, step: 1, default: 31, formatValue: 'int' },
      { key: 'd1r', label: 'Decay 1 Rate', group: 'Envelope', type: 'knob', min: 0, max: 31, step: 1, default: 0, formatValue: 'int' },
      { key: 'd2r', label: 'Decay 2 Rate', group: 'Envelope', type: 'knob', min: 0, max: 31, step: 1, default: 0, formatValue: 'int' },
      { key: 'rr', label: 'Release Rate', group: 'Envelope', type: 'knob', min: 0, max: 15, step: 1, default: 7, formatValue: 'int' },
      { key: 'd1l', label: 'Decay 1 Level', group: 'Envelope', type: 'knob', min: 0, max: 15, step: 1, default: 0, formatValue: 'int' },
      { key: 'multiple', label: 'Multiple', group: 'FM', type: 'knob', min: 0, max: 15, step: 1, default: 1, formatValue: 'int' },
      { key: 'detune', label: 'Detune', group: 'FM', type: 'knob', min: 0, max: 7, step: 1, default: 0, formatValue: 'int' },
      { key: 'lfo_freq', label: 'LFO Freq', group: 'LFO', type: 'knob', min: 0, max: 255, step: 1, default: 0, formatValue: 'int' },
      { key: 'lfo_wave', label: 'LFO Wave', group: 'LFO', type: 'knob', min: 0, max: 3, step: 1, default: 0, formatValue: 'int' },
      { key: 'pms', label: 'Pitch Mod Sens', group: 'LFO', type: 'knob', min: 0, max: 7, step: 1, default: 0, formatValue: 'int' },
      { key: 'ams', label: 'Amp Mod Sens', group: 'LFO', type: 'knob', min: 0, max: 3, step: 1, default: 0, formatValue: 'int' },
    ],
  },

  // =========================================================================
  // MAMETR707 - Roland TR-707 Drum Machine
  // =========================================================================
  MAMETR707: {
    synthType: 'MAMETR707',
    name: 'TR-707',
    subtitle: 'Roland TR-707 Drum Machine (1984)',
    color: '#dc2626',
    presetCount: 0,
    romConfig: {
      requiredZip: 'tr707.zip (Roland TR-707 voice ROMs)',
      bankCount: 3,
      romType: 'tr707',
    },
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Master', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'bass', label: 'Bass', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'snare', label: 'Snare', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'low_tom', label: 'Low Tom', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'mid_tom', label: 'Mid Tom', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'hi_tom', label: 'Hi Tom', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'rimshot', label: 'Rimshot', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'handclap', label: 'Handclap', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'hihat', label: 'Hi-Hat', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'crash', label: 'Crash', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'ride', label: 'Ride', group: 'Levels', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'accent', label: 'Accent', group: 'Master', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'decay', label: 'Decay', group: 'Master', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'sound_bank', label: 'Sound Bank', group: 'Master', type: 'select', min: 0, max: 7, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'TR-707' }, { value: 1, label: 'Our TR-808' }, { value: 2, label: 'Our TR-909' }, { value: 3, label: 'TR-727' },
        { value: 4, label: 'TR-707 + 727' }, { value: 5, label: 'DMX' }, { value: 6, label: 'LinnDrum' }, { value: 7, label: 'LM-1' },
      ]},
    ],
  },

  // =========================================================================
  // MAMEVASynth - Virtual Analog Modeling
  // =========================================================================
  MAMEVASynth: {
    synthType: 'MAMEVASynth',
    name: 'VA Synth',
    subtitle: 'Virtual Analog Subtractive Synthesizer',
    color: '#7c3aed',
    presetCount: 8,
    presetNames: ['Bass', 'Lead', 'Pad', 'Brass', 'Strings', 'Pluck', 'Keys', 'FX'],
    presetParameters: CHIP_PROGRAM_PARAMETERS.MAMEVASynth,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'osc1_wave', label: 'Osc 1 Wave', group: 'Oscillator', type: 'select', min: 0, max: 4, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Saw' }, { value: 1, label: 'Square' },
        { value: 2, label: 'Triangle' }, { value: 3, label: 'Sine' }, { value: 4, label: 'Pulse' },
      ]},
      { key: 'osc2_wave', label: 'Osc 2 Wave', group: 'Oscillator', type: 'select', min: 0, max: 4, default: 0, formatValue: 'int', options: [
        { value: 0, label: 'Saw' }, { value: 1, label: 'Square' },
        { value: 2, label: 'Triangle' }, { value: 3, label: 'Sine' }, { value: 4, label: 'Pulse' },
      ]},
      { key: 'osc_mix', label: 'Osc Mix', group: 'Oscillator', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'osc2_detune', label: 'Osc 2 Detune', group: 'Oscillator', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'filter_cutoff', label: 'Filter Cutoff', group: 'Filter', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'filter_res', label: 'Filter Res', group: 'Filter', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'filter_env_depth', label: 'Filter Env', group: 'Filter', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // CEM3394 - Curtis Electromusic Analog Voice
  // =========================================================================
  CEM3394: {
    synthType: 'CEM3394',
    name: 'CEM3394',
    subtitle: 'Curtis Electromusic Analog Synth Voice (1984)',
    color: '#f43f5e',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'vco_frequency', label: 'VCO Freq', group: 'VCO', type: 'knob', min: 8, max: 12544, step: 0.1, default: 440, unit: 'Hz', formatValue: 'hz', logarithmic: true },
      { key: 'modulation', label: 'Modulation', group: 'VCO', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'wave_select', label: 'Waveform', group: 'VCO', type: 'select', min: 0, max: 7, step: 1, default: 2, formatValue: 'int', options: [{ value: 0, label: 'Silent' }, { value: 1, label: 'Triangle' }, { value: 2, label: 'Sawtooth' }, { value: 3, label: 'Triangle+Sawtooth' }, { value: 4, label: 'Pulse' }, { value: 5, label: 'Triangle+Pulse' }, { value: 6, label: 'Sawtooth+Pulse' }, { value: 7, label: 'All' }] },
      { key: 'pulse_width', label: 'Pulse Width', group: 'VCO', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'mixer_balance', label: 'Mixer Balance', group: 'Mixer', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'resonance', label: 'Resonance', group: 'Filter', type: 'knob', min: 0, max: 1, step: 0.01, default: 0, formatValue: 'percent' },
      { key: 'cutoff', label: 'Cutoff', group: 'Filter', type: 'knob', min: 20, max: 20000, step: 1, default: 2000, unit: 'Hz', formatValue: 'hz', logarithmic: true },
    ],
  },

  // =========================================================================
  // SCSP - Sega Saturn Sound Processor
  // =========================================================================
  SCSP: {
    synthType: 'SCSP',
    name: 'SCSP',
    subtitle: 'Sega Saturn YMF292-F Sound Processor',
    color: '#475569',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // MAMEAICA - Sega Dreamcast AICA (ARM7+64-voice PCM)
  // =========================================================================
  MAMEAICA: {
    synthType: 'MAMEAICA',
    name: 'AICA',
    subtitle: 'Sega Dreamcast AICA 64-Voice PCM/ADPCM',
    color: '#0ea5e9',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // PCM / ROM-based chips (minimal controls)
  // =========================================================================

  // MAMEICS2115 - ICS WaveFront
  MAMEICS2115: {
    synthType: 'MAMEICS2115',
    name: 'ICS2115',
    subtitle: 'ICS WaveFront 32-Voice Synthesizer',
    color: '#64748b',
    presetCount: 0,
    romConfig: {
      requiredZip: 'ics2115.zip (ICS WaveFront wavetable ROM)',
      bankCount: 1,
      romType: 'ics2115',
    },
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'active_osc', label: 'Active Voices', group: 'Oscillator', type: 'knob', min: 1, max: 32, step: 1, default: 8, formatValue: 'int' },
    ],
  },

  // MAMEK054539 - Konami K054539
  MAMEK054539: {
    synthType: 'MAMEK054539',
    name: 'K054539',
    subtitle: 'Konami K054539 PCM/ADPCM (8-Channel)',
    color: '#78716c',
    presetCount: 0,
    romConfig: {
      requiredZip: 'k054539.zip (Konami PCM sample ROM)',
      bankCount: 1,
      romType: 'k054539',
    },
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'reverb_enable', label: 'Reverb', group: 'Effects', type: 'toggle', min: 0, max: 1, default: 0 },
    ],
  },

  // MAMEC352 - Namco C352
  MAMEC352: {
    synthType: 'MAMEC352',
    name: 'C352',
    subtitle: 'Namco C352 32-Voice PCM',
    color: '#94a3b8',
    presetCount: 0,
    romConfig: {
      requiredZip: 'c352.zip (Namco C352 sample ROM)',
      bankCount: 1,
      romType: 'c352',
    },
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
    ],
  },

  // MAMERF5C400 - Ricoh RF5C400
  MAMERF5C400: {
    synthType: 'MAMERF5C400',
    name: 'RF5C400',
    subtitle: 'Ricoh RF5C400 32-Voice PCM',
    color: '#6b7280',
    presetCount: 0,
    romConfig: {
      requiredZip: 'rf5c400.zip (Ricoh RF5C400 sample ROM)',
      bankCount: 1,
      romType: 'rf5c400',
    },
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'clock', label: 'Clock Rate', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
    ],
  },

  // =========================================================================
  // CZ-101 - Casio Phase Distortion Synthesizer
  // =========================================================================
  CZ101: {
    synthType: 'CZ101',
    name: 'CZ-101',
    subtitle: 'Casio Phase Distortion Synthesizer (1984)',
    color: '#8b5cf6',
    presetCount: CZ101_PRESET_NAMES.length,
    presetNames: CZ101_PRESET_NAMES,
    presetParameters: cz101PresetParameters,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'waveform1', label: 'Waveform 1', group: 'Oscillator', type: 'select', min: 0, max: 7, step: 1, default: cz101PresetParameters(0).waveform1, formatValue: 'int', options: CZ_WAVEFORM_OPTIONS },
      { key: 'waveform2', label: 'Waveform 2', group: 'Oscillator', type: 'select', min: 0, max: 7, step: 1, default: cz101PresetParameters(0).waveform2, formatValue: 'int', options: CZ_WAVEFORM_OPTIONS },
      { key: 'window', label: 'Window', group: 'Oscillator', type: 'select', min: 0, max: 5, step: 1, default: cz101PresetParameters(0).window, formatValue: 'int', options: [{ value: 0, label: 'None' }, { value: 1, label: 'Saw' }, { value: 2, label: 'Triangle' }, { value: 3, label: 'Trapezoid' }, { value: 4, label: 'Pulse' }, { value: 5, label: 'Double Saw' }] },
      { key: 'dcw_depth', label: 'Waveform Depth', group: 'Waveform', type: 'knob', min: 0, max: 127, step: 1, default: CZ101_KNOB_NEUTRAL, formatValue: 'int' },
      { key: 'dca_rate', label: 'Amplitude Speed', group: 'Envelope', type: 'knob', min: 0, max: 127, step: 1, default: CZ101_KNOB_NEUTRAL, formatValue: 'int' },
      { key: 'dcw_rate', label: 'Waveform Speed', group: 'Envelope', type: 'knob', min: 0, max: 127, step: 1, default: CZ101_KNOB_NEUTRAL, formatValue: 'int' },
      { key: 'dco_rate', label: 'Pitch Drop Speed', group: 'Pitch Env', type: 'knob', min: 0, max: 127, step: 1, default: CZ101_KNOB_NEUTRAL, formatValue: 'int' },
      { key: 'dco_depth', label: 'Pitch Drop Depth', group: 'Pitch Env', type: 'knob', min: 0, max: 63, step: 1, default: 0, formatValue: 'int' },
      { key: 'ring_mod', label: 'Ring Modulation', group: 'Oscillator', type: 'toggle', min: 0, max: 1, default: 0 },
    ],
  },

  // =========================================================================
  // ROM-dependent synths (minimal controls + ROM upload)
  // MAMEVFX and MAMEDOC are NOT here - they route to MAMEControls with
  // voice matrices and register views.
  // =========================================================================

  MAMERSA: {
    synthType: 'MAMERSA',
    name: 'Roland SA Digital Piano',
    subtitle: 'MKS-20 and MK-80 pianos, structured adaptive synthesis',
    color: '#6b7280',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'preset', label: 'Preset', group: 'Voice', type: 'select', min: 0, max: 15, default: 0, options: [
        { value: 0, label: 'MKS-20: Piano 1' }, { value: 1, label: 'MKS-20: Piano 2' }, { value: 2, label: 'MKS-20: Piano 3' }, { value: 3, label: 'MKS-20: Harpsichord' }, { value: 4, label: 'MKS-20: Clavi' }, { value: 5, label: 'MKS-20: Vibraphone' }, { value: 6, label: 'MKS-20: E-Piano 1' }, { value: 7, label: 'MKS-20: E-Piano 2' }, { value: 8, label: 'MK-80: Classic' }, { value: 9, label: 'MK-80: Special' }, { value: 10, label: 'MK-80: Blend' }, { value: 11, label: 'MK-80: Contemporary' }, { value: 12, label: 'MK-80: A. Piano 1' }, { value: 13, label: 'MK-80: A. Piano 2' }, { value: 14, label: 'MK-80: Clavi' }, { value: 15, label: 'MK-80: Vibraphone' }
      ] },
      // The effects of librdpiano (juce-wasm/rdpiano/RdPianoSynth.cpp setParameter); defaults = DEFAULT_RDPIANO
      { key: 'chorusEnabled', label: 'Chorus', group: 'Chorus', type: 'toggle', min: 0, max: 1, default: 1 },
      { key: 'chorusRate', label: 'Chorus Rate', group: 'Chorus', type: 'knob', min: 0, max: 14, step: 1, default: 5, formatValue: 'int' },
      { key: 'chorusDepth', label: 'Chorus Depth', group: 'Chorus', type: 'knob', min: 0, max: 14, step: 1, default: 14, formatValue: 'int' },
      { key: 'tremoloEnabled', label: 'Tremolo', group: 'Tremolo', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'tremoloRate', label: 'Tremolo Rate', group: 'Tremolo', type: 'knob', min: 0, max: 14, step: 1, default: 6, formatValue: 'int' },
      { key: 'tremoloDepth', label: 'Tremolo Depth', group: 'Tremolo', type: 'knob', min: 0, max: 14, step: 1, default: 6, formatValue: 'int' },
      { key: 'efxEnabled', label: 'Phaser', group: 'Phaser', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'phaserRate', label: 'Phaser Rate', group: 'Phaser', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.4, formatValue: 'percent' },
      { key: 'phaserDepth', label: 'Phaser Depth', group: 'Phaser', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
    ],
    romConfig: {
      requiredZip: 'A .zip with the Roland MKS-20 and MK-80 files RD200_B.bin, mks20_15179736.BIN to mks20_15179741.BIN, mks20_15179757.BIN, and for the MK-80 sounds MK80_IC5.bin, MK80_IC6.bin, MK80_IC7.bin, MK80_IC18.bin',
      bankCount: 1,
      romType: 'rsa',
    },
  },

  MAMESWP30: {
    synthType: 'MAMESWP30',
    name: 'Yamaha MU-2000',
    subtitle: 'SWP30 Wavetable (requires ROM)',
    color: '#6b7280',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
    ],
    romConfig: {
      requiredZip: 'mu100.zip (Yamaha MU-100/MU-2000 wave ROM)',
      bankCount: 1,
      romType: 'swp30',
    },
  },

  // =========================================================================
  // MAMECMI - Fairlight CMI IIx (1982)
  // =========================================================================
  MAMECMI: {
    synthType: 'MAMECMI',
    name: 'Fairlight CMI IIx',
    subtitle: '8-Voice 8-bit PCM Sampler (1982)',
    color: '#22c55e',
    presetCount: 0,
    parameters: [
      // ── Output ──
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 255, step: 1, default: 200, formatValue: 'int' },

      // ── Filter (SSM2045 cascaded lowpass) ──
      { key: 'filter_cutoff', label: 'Cutoff', group: 'Filter', type: 'knob', min: 0, max: 255, step: 1, default: 200, formatValue: 'int' },
      { key: 'filter_track', label: 'Key Track', group: 'Filter', type: 'knob', min: 0, max: 255, step: 1, default: 128, formatValue: 'int' },

      // ── Envelope ──
      { key: 'attack_time', label: 'Attack', group: 'Envelope', type: 'knob', min: 0, max: 255, step: 1, default: 10, formatValue: 'int' },
      { key: 'release_time', label: 'Release', group: 'Envelope', type: 'knob', min: 0, max: 255, step: 1, default: 80, formatValue: 'int' },
      { key: 'envelope_rate', label: 'Env Rate', group: 'Envelope', type: 'knob', min: 0, max: 255, step: 1, default: 200, formatValue: 'int' },

      { key: 'env_mode', label: 'Env Mode', group: 'Envelope', type: 'select', min: 0, max: 2, step: 1, default: 0, formatValue: 'int', options: [{ value: 0, label: 'Gate' }, { value: 1, label: 'Trigger' }, { value: 2, label: 'Loop' }] },

      // ── Voice ──
      // 0-7 built-in waves, 8 the wave RAM as loaded, 9-71 waves that fill the whole wave RAM (cmiComputedWaves.ts)
      { key: 'wave_select', label: 'Wave', group: 'Voice', type: 'knob', min: 0, max: 71, step: 1, default: 8, formatValue: 'int' },
    ],
  },

  // =========================================================================
  // MAMEFZPCM - Casio FZ-1 (1987)
  // =========================================================================
  MAMEFZPCM: {
    synthType: 'MAMEFZPCM',
    name: 'Casio FZ PCM',
    subtitle: '8-Voice 16-bit PCM Sampler (1987)',
    color: '#06b6d4',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 255, step: 1, default: 200, formatValue: 'int' },
      // Made in wasm/chip-players/mame-wasm/fz/FZSynth.cpp harmonic(). Default 0: a song saved without the key keeps its sound.
      { key: 'wave', label: 'Wave', group: 'Voice', type: 'select', min: 0, max: 11, default: 0, options: [{ value: 0, label: 'Loaded Sample' }, { value: 1, label: 'Sine' }, { value: 2, label: 'Triangle' }, { value: 3, label: 'Sawtooth' }, { value: 4, label: 'Square' }, { value: 5, label: 'Pulse' }, { value: 6, label: 'Double Sine' }, { value: 7, label: 'Saw Pulse' }, { value: 8, label: 'Random' }, { value: 9, label: 'Organ' }, { value: 10, label: 'Soft Clip' }, { value: 11, label: 'Rich' }] },
      { key: 'attack', label: 'Attack', group: 'Envelope', type: 'knob', min: 0.0001, max: 0.1, step: 0.001, default: 0.01, formatValue: 'seconds' },
      { key: 'release', label: 'Release', group: 'Envelope', type: 'knob', min: 0.0001, max: 0.05, step: 0.001, default: 0.002, formatValue: 'seconds' },
      { key: 'loop_mode', label: 'Loop', group: 'Playback', type: 'select', min: 0, max: 2, step: 1, default: 1, formatValue: 'int', options: [{ value: 0, label: 'Off' }, { value: 1, label: 'Forward' }, { value: 2, label: 'Reverse' }] },
    ],
  },

  // =========================================================================
  // MAMEPS1SPU - PlayStation 1 CXD2922BQ SPU (1994)
  // =========================================================================
  MAMEPS1SPU: {
    synthType: 'MAMEPS1SPU',
    name: 'PlayStation SPU',
    subtitle: '24-Voice ADPCM Sampler (1994)',
    color: '#3b82f6',
    presetCount: 0,
    parameters: [
      // The SPU registers a game writes (wasm/chip-players/mame-wasm/ps1spu/PS1SPUSynth.cpp setParameter).
      // Inventory: thoughts/shared/research/ps1spu-parameter-audit-2026-12-25.md
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'volumeLeft', label: 'Volume Left', group: 'Output', type: 'knob', min: -100, max: 100, step: 1, bipolar: true, default: 50, formatValue: 'int' },
      { key: 'volumeRight', label: 'Volume Right', group: 'Output', type: 'knob', min: -100, max: 100, step: 1, bipolar: true, default: 50, formatValue: 'int' },
      { key: 'wave', label: 'Wave', group: 'Voice', type: 'select', min: 0, max: 7, default: 2, options: [{ value: 0, label: 'Sine' }, { value: 1, label: 'Triangle' }, { value: 2, label: 'Sawtooth' }, { value: 3, label: 'Square' }, { value: 4, label: 'Pulse' }, { value: 5, label: 'Organ' }, { value: 6, label: 'Vowel' }, { value: 7, label: 'Ensemble' }] },
      { key: 'transpose', label: 'Transpose', group: 'Voice', type: 'knob', min: -24, max: 24, step: 1, bipolar: true, default: 0, formatValue: 'int' },
      { key: 'fineTune', label: 'Fine Tune', group: 'Voice', type: 'knob', min: -100, max: 100, step: 1, bipolar: true, default: 0, formatValue: 'int' },
      { key: 'attackMode', label: 'Attack Mode', group: 'Envelope', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Linear' }, { value: 1, label: 'Exponential' }] },
      { key: 'attackRate', label: 'Attack Rate', group: 'Envelope', type: 'knob', min: 0, max: 107, step: 1, default: 20, formatValue: 'int' },
      { key: 'decayRate', label: 'Decay Rate', group: 'Envelope', type: 'knob', min: 0, max: 15, step: 1, default: 10, formatValue: 'int' },
      { key: 'sustainLevel', label: 'Sustain Level', group: 'Envelope', type: 'knob', min: 0, max: 15, step: 1, default: 12, formatValue: 'int' },
      { key: 'sustainMode', label: 'Sustain Mode', group: 'Envelope', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Linear' }, { value: 1, label: 'Exponential' }] },
      { key: 'sustainDirection', label: 'Sustain Direction', group: 'Envelope', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Rising' }, { value: 1, label: 'Falling' }] },
      { key: 'sustainRate', label: 'Sustain Rate', group: 'Envelope', type: 'knob', min: 0, max: 127, step: 1, default: 127, formatValue: 'int' },
      { key: 'releaseMode', label: 'Release Mode', group: 'Envelope', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Linear' }, { value: 1, label: 'Exponential' }] },
      { key: 'releaseRate', label: 'Release Rate', group: 'Envelope', type: 'knob', min: 0, max: 26, step: 1, default: 14, formatValue: 'int' },
      { key: 'noise', label: 'Noise', group: 'Noise', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'noiseClock', label: 'Noise Clock', group: 'Noise', type: 'knob', min: 0, max: 63, step: 1, default: 48, formatValue: 'int' },
      { key: 'pitchModulation', label: 'Pitch Modulation', group: 'Pitch Modulation', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'modulatorWave', label: 'Modulator Wave', group: 'Pitch Modulation', type: 'select', min: 0, max: 7, default: 0, options: [{ value: 0, label: 'Sine' }, { value: 1, label: 'Triangle' }, { value: 2, label: 'Sawtooth' }, { value: 3, label: 'Square' }, { value: 4, label: 'Pulse' }, { value: 5, label: 'Organ' }, { value: 6, label: 'Vowel' }, { value: 7, label: 'Ensemble' }] },
      { key: 'modulatorPitch', label: 'Modulator Pitch', group: 'Pitch Modulation', type: 'knob', min: -24, max: 36, step: 1, bipolar: true, default: 12, formatValue: 'int' },
      { key: 'modulatorLevel', label: 'Modulator Level', group: 'Pitch Modulation', type: 'knob', min: 0, max: 15, step: 1, default: 8, formatValue: 'int' },
      { key: 'reverb', label: 'Reverb', group: 'Reverb', type: 'toggle', min: 0, max: 1, default: 0 },
      { key: 'reverbType', label: 'Reverb Type', group: 'Reverb', type: 'select', min: 0, max: 6, default: 4, options: [{ value: 0, label: 'Room' }, { value: 1, label: 'Studio Small' }, { value: 2, label: 'Studio Medium' }, { value: 3, label: 'Studio Large' }, { value: 4, label: 'Hall' }, { value: 5, label: 'Space Echo' }, { value: 6, label: 'Half Echo' }] },
      { key: 'reverbLeft', label: 'Reverb Left', group: 'Reverb', type: 'knob', min: -100, max: 100, step: 1, bipolar: true, default: 50, formatValue: 'int' },
      { key: 'reverbRight', label: 'Reverb Right', group: 'Reverb', type: 'knob', min: -100, max: 100, step: 1, bipolar: true, default: 50, formatValue: 'int' },
    ],
  },

  // =========================================================================
  // MAMEMultiPCM - Yamaha YMW258-F GEW8 (Sega Model 1/2)
  // =========================================================================
  MAMEMultiPCM: {
    synthType: 'MAMEMultiPCM',
    name: 'Yamaha MultiPCM',
    subtitle: 'YMW258-F GEW8 — 28-Slot ROM Sampler (requires ROM)',
    color: '#eab308',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'voice', label: 'Slot', group: 'Playback', type: 'knob', min: 0, max: 27, step: 1, default: 0, formatValue: 'int' },
    ],
    romConfig: {
      requiredZip: 'multipcm.zip (Sega Model 1/2 YMW258-F GEW8 wave ROM)',
      bankCount: 1,
      romType: 'multipcm',
    },
  },

  // =========================================================================
  // MAMEZSG2 - ZOOM ZSG-2 (48-channel ADPCM ROM sampler)
  // =========================================================================
  MAMEZSG2: {
    synthType: 'MAMEZSG2',
    name: 'ZOOM ZSG-2',
    subtitle: '48-Channel ADPCM ROM Sampler (requires ROM)',
    color: '#22c55e',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 255, step: 1, default: 200, formatValue: 'int' },
      { key: 'attack', label: 'Attack', group: 'Envelope', type: 'knob', min: 0.0002, max: 2, step: 0.0001, default: 0.0021, unit: 's', formatValue: 'seconds', logarithmic: true },
      { key: 'release', label: 'Release', group: 'Envelope', type: 'knob', min: 0.0004, max: 2, step: 0.0001, default: 0.0053, unit: 's', formatValue: 'seconds', logarithmic: true },
    ],
    romConfig: {
      requiredZip: 'zsg2.zip (ZOOM ZSG-2 wave ROM)',
      bankCount: 1,
      romType: 'zsg2',
    },
  },

  // =========================================================================
  // MAMEKS0164 - Samsung KS0164 (32-voice wavetable GM synth)
  // =========================================================================
  MAMEKS0164: {
    synthType: 'MAMEKS0164',
    name: 'Samsung KS0164',
    subtitle: '32-Voice Wavetable GM Synth (requires ROM)',
    color: '#6366f1',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'attack', label: 'Attack', group: 'Envelope', type: 'knob', min: 0, max: 0.1, step: 0.001, default: 0, formatValue: 'seconds' },
      { key: 'release', label: 'Release', group: 'Envelope', type: 'knob', min: 0.0004, max: 2, step: 0.0001, default: 0.0104, unit: 's', formatValue: 'seconds', logarithmic: true },
    ],
    romConfig: {
      requiredZip: 'ks0164.zip (Samsung KS0164 wave ROM)',
      bankCount: 1,
      romType: 'ks0164',
    },
  },

  // =========================================================================
  // MAMESWP00 - Yamaha SWP00 AWM2 (MU50 XG module)
  // =========================================================================
  MAMESWP00: {
    synthType: 'MAMESWP00',
    name: 'Yamaha SWP00',
    subtitle: 'AWM2 64-Voice ROMpler/DSP — MU50 (requires ROM)',
    color: '#a855f7',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 255, step: 1, default: 200, formatValue: 'int' },
      { key: 'filter_cutoff', label: 'Cutoff', group: 'Filter', type: 'knob', min: 0, max: 1, step: 0.01, default: 1.0, formatValue: 'percent' },
      { key: 'attack', label: 'Attack', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.5, formatValue: 'percent' },
      { key: 'release', label: 'Release', group: 'Envelope', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.3, formatValue: 'percent' },
    ],
    romConfig: {
      requiredZip: 'mu50.zip (Yamaha MU50 / SWP00 wave ROM)',
      bankCount: 1,
      romType: 'swp00',
    },
  },

  // =========================================================================
  // MAMESWP20 - Yamaha SWP20 AWM2 (MU50/MU80 XG module)
  // =========================================================================
  MAMESWP20: {
    synthType: 'MAMESWP20',
    name: 'Yamaha SWP20',
    subtitle: 'AWM2 32-Voice ROMpler — MU80 (requires ROM)',
    color: '#8b5cf6',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'voice', label: 'Voice', group: 'Playback', type: 'knob', min: 0, max: 31, step: 1, default: 0, formatValue: 'int' },
    ],
    romConfig: {
      requiredZip: 'mu80.zip (Yamaha MU80 / SWP20 wave ROM)',
      bankCount: 1,
      romType: 'swp20',
    },
  },

  // =========================================================================
  // MAMERolandGP - Roland TC6116 "GP" PCM (JV-80 / JV-880). Rows in the parameter order of RolandGPSynth.cpp.
  // The sample region at the start is a loop measured in wave ROM B at 0xF94E0: 4 periods in 217 samples.
  // =========================================================================
  MAMERolandGP: {
    synthType: 'MAMERolandGP',
    name: 'Roland GP TC6116',
    subtitle: 'JV-880 PCM, 28 Voices (requires ROM)',
    color: '#ef4444',
    presetCount: 0,
    parameters: [
      { key: 'volume', label: 'Volume', group: 'Output', type: 'knob', min: 0, max: 1, step: 0.01, default: 0.8, formatValue: 'percent' },
      { key: 'bank', label: 'Wave Bank', group: 'Sample', type: 'select', min: 0, max: 3, default: 2, options: [{ value: 0, label: 'A Low' }, { value: 1, label: 'A High' }, { value: 2, label: 'B Low' }, { value: 3, label: 'B High' }] },
      { key: 'startCoarse', label: 'Start Coarse', group: 'Sample', type: 'knob', min: 0, max: 255, step: 1, default: 249, formatValue: 'int' },
      { key: 'startFine', label: 'Start Fine', group: 'Sample', type: 'knob', min: 0, max: 4095, step: 1, default: 1248, formatValue: 'int' },
      { key: 'loopCoarse', label: 'Loop Coarse', group: 'Sample', type: 'knob', min: 0, max: 255, step: 1, default: 251, formatValue: 'int' },
      { key: 'loopFine', label: 'Loop Fine', group: 'Sample', type: 'knob', min: 0, max: 4095, step: 1, default: 2296, formatValue: 'int' },
      { key: 'endCoarse', label: 'End Coarse', group: 'Sample', type: 'knob', min: 0, max: 255, step: 1, default: 251, formatValue: 'int' },
      { key: 'endFine', label: 'End Fine', group: 'Sample', type: 'knob', min: 0, max: 4095, step: 1, default: 2512, formatValue: 'int' },
      { key: 'loopMode', label: 'Loop Mode', group: 'Sample', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Forward' }, { value: 1, label: 'Ping-Pong' }] },
      { key: 'reverse', label: 'Direction', group: 'Sample', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Forwards' }, { value: 1, label: 'Reverse' }] },
      { key: 'rootKey', label: 'Root Key', group: 'Pitch', type: 'knob', min: 0, max: 127, step: 1, default: 74, formatValue: 'int' },
      { key: 'transpose', label: 'Transpose', group: 'Pitch', type: 'knob', min: -24, max: 24, step: 1, default: 0, formatValue: 'int', bipolar: true },
      { key: 'fineTune', label: 'Fine Tune', group: 'Pitch', type: 'knob', min: -100, max: 100, step: 1, default: -7, formatValue: 'int', bipolar: true },
      { key: 'attackSpeed', label: 'Attack Speed', group: 'Envelope', type: 'knob', min: 1, max: 175, step: 1, default: 160, formatValue: 'int' },
      { key: 'attackCurve', label: 'Attack Curve', group: 'Envelope', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Linear' }, { value: 1, label: 'Curved' }] },
      { key: 'decaySpeed', label: 'Decay Speed', group: 'Envelope', type: 'knob', min: 1, max: 175, step: 1, default: 32, formatValue: 'int' },
      { key: 'decayCurve', label: 'Decay Curve', group: 'Envelope', type: 'select', min: 0, max: 1, default: 1, options: [{ value: 0, label: 'Linear' }, { value: 1, label: 'Curved' }] },
      { key: 'sustainLevel', label: 'Sustain Level', group: 'Envelope', type: 'knob', min: 0, max: 255, step: 1, default: 255, formatValue: 'int' },
      { key: 'releaseSpeed', label: 'Release Speed', group: 'Envelope', type: 'knob', min: 1, max: 175, step: 1, default: 48, formatValue: 'int' },
      { key: 'releaseCurve', label: 'Release Curve', group: 'Envelope', type: 'select', min: 0, max: 1, default: 1, options: [{ value: 0, label: 'Linear' }, { value: 1, label: 'Curved' }] },
      { key: 'level2', label: 'Second Level', group: 'Envelope', type: 'knob', min: 0, max: 255, step: 1, default: 255, formatValue: 'int' },
      { key: 'level2Speed', label: 'Second Level Speed', group: 'Envelope', type: 'knob', min: 1, max: 175, step: 1, default: 175, formatValue: 'int' },
      { key: 'level2Curve', label: 'Second Level Curve', group: 'Envelope', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Linear' }, { value: 1, label: 'Curved' }] },
      { key: 'filterMode', label: 'Filter Mode', group: 'Filter', type: 'select', min: 0, max: 1, default: 0, options: [{ value: 0, label: 'Low Pass' }, { value: 1, label: 'High Pass' }] },
      { key: 'cutoffStart', label: 'Cutoff Start', group: 'Filter', type: 'knob', min: 0, max: 255, step: 1, default: 255, formatValue: 'int' },
      { key: 'cutoff', label: 'Cutoff', group: 'Filter', type: 'knob', min: 0, max: 255, step: 1, default: 255, formatValue: 'int' },
      { key: 'cutoffSpeed', label: 'Cutoff Speed', group: 'Filter', type: 'knob', min: 1, max: 175, step: 1, default: 64, formatValue: 'int' },
      { key: 'cutoffCurve', label: 'Cutoff Curve', group: 'Filter', type: 'select', min: 0, max: 1, default: 1, options: [{ value: 0, label: 'Linear' }, { value: 1, label: 'Curved' }] },
      { key: 'resonance', label: 'Resonance', group: 'Filter', type: 'knob', min: 0, max: 124, step: 1, default: 64, formatValue: 'int' },
      { key: 'volumeLeft', label: 'Volume Left', group: 'Output', type: 'knob', min: -127, max: 127, step: 1, default: 64, formatValue: 'int', bipolar: true },
      { key: 'volumeRight', label: 'Volume Right', group: 'Output', type: 'knob', min: -127, max: 127, step: 1, default: 64, formatValue: 'int', bipolar: true },
      { key: 'reverbSend', label: 'Reverb Send', group: 'Reverb', type: 'knob', min: 0, max: 127, step: 1, default: 24, formatValue: 'int' },
      { key: 'chorusSend', label: 'Chorus Send', group: 'Chorus', type: 'knob', min: 0, max: 127, step: 1, default: 0, formatValue: 'int' },
      { key: 'reverbLevel', label: 'Reverb Level', group: 'Reverb', type: 'knob', min: 0, max: 127, step: 1, default: 48, formatValue: 'int' },
      { key: 'reverbDecay', label: 'Reverb Decay', group: 'Reverb', type: 'knob', min: 0, max: 120, step: 1, default: 96, formatValue: 'int' },
      { key: 'reverbSize', label: 'Reverb Size', group: 'Reverb', type: 'knob', min: 20, max: 100, step: 1, default: 100, formatValue: 'int' },
      { key: 'reverbDamping', label: 'Reverb Damping', group: 'Reverb', type: 'knob', min: 0, max: 60, step: 1, default: 20, formatValue: 'int' },
      { key: 'reverbInputDamping', label: 'Reverb Input Damping', group: 'Reverb', type: 'knob', min: 0, max: 60, step: 1, default: 10, formatValue: 'int' },
      { key: 'chorusLevel', label: 'Chorus Level', group: 'Chorus', type: 'knob', min: 0, max: 127, step: 1, default: 64, formatValue: 'int' },
      { key: 'chorusRate', label: 'Chorus Rate', group: 'Chorus', type: 'knob', min: 0.05, max: 8, step: 0.05, default: 0.6, formatValue: 'hz' },
      { key: 'chorusDepth', label: 'Chorus Depth', group: 'Chorus', type: 'knob', min: 1, max: 400, step: 1, default: 120, formatValue: 'int' },
      { key: 'chorusDelay', label: 'Chorus Delay', group: 'Chorus', type: 'knob', min: 32, max: 1200, step: 1, default: 320, formatValue: 'int' },
      { key: 'chorusFeedback', label: 'Chorus Feedback', group: 'Chorus', type: 'knob', min: 0, max: 28, step: 1, default: 0, formatValue: 'int' },
      { key: 'chorusInputDamping', label: 'Chorus Input Damping', group: 'Chorus', type: 'knob', min: 0, max: 60, step: 1, default: 0, formatValue: 'int' },
      { key: 'effectLink', label: 'Effect Link', group: 'Chorus', type: 'knob', min: -64, max: 64, step: 1, default: 0, formatValue: 'int', bipolar: true },
    ],
    romConfig: {
      requiredZip: 'rolandgp.zip (Roland JV-80 / JV-880 wave ROMs)',
      bankCount: 1,
      romType: 'rolandgp',
    },
  },
};

// ---------------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------------

/**
 * Check if a SynthType string corresponds to a MAME chip synth
 * (or other chip synth like CEM3394, SCSP) with parameter metadata.
 */
export function isMAMEChipType(synthType: string): boolean {
  return synthType in CHIP_SYNTH_DEFS;
}

/**
 * Get the full chip synth definition for a given SynthType.
 * Returns undefined if the type is not a known chip synth.
 */
export function getChipSynthDef(synthType: string): ChipSynthDef | undefined {
  return CHIP_SYNTH_DEFS[synthType];
}

/**
 * Complete numeric parameter set for a chip: every parameter the chip DECLARES,
 * at its declared default, overridden by whatever the instrument has stored.
 *
 * Why this exists: applying only the stored keys left every unstored parameter
 * at the C++ constructor's value while the UI displayed the declared default —
 * a chip half-configured by nobody. A fresh instrument therefore played with
 * settings no control reflected until the user picked a preset (which writes a
 * full set and made it "fix itself"). The declared default is the UI's truth,
 * so it must also be the chip's starting state.
 *
 * Text-ish parameters (speech text, vowel grid) are excluded: they are not
 * numeric chip registers and travel through setTextParam.
 */
export function resolveChipParameters(
  synthType: string,
  stored: Record<string, unknown> | undefined,
): Record<string, number> {
  const def = CHIP_SYNTH_DEFS[synthType];
  const resolved: Record<string, number> = {};
  if (!def) return resolved;

  for (const param of def.parameters) {
    if (param.type === 'text' || param.type === 'vowelEditor') continue;
    if (typeof param.default === 'number') resolved[param.key] = param.default;
  }
  for (const [key, value] of Object.entries(stored ?? {})) {
    if (typeof value === 'number' && key !== '_program') resolved[key] = value;
  }
  return resolved;
}
