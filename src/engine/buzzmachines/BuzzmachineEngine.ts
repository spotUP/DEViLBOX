/**
 * BuzzmachineEngine - Singleton manager for buzzmachine WASM modules
 *
 * Handles loading WASM buzzmachines (Arguru Distortion, Elak SVF, etc.)
 * and routing audio through AudioWorklet.
 *
 * Similar architecture to FurnaceChipEngine.ts
 */

import { addWorkletModule } from '@engine/audio/loadOnce';
import { getNativeContext } from '@utils/audio-context';

export const BuzzmachineType = {
  // Distortion/Saturation
  ARGURU_DISTORTION: 'ArguruDistortion',
  ELAK_DIST2: 'ElakDist2',
  JESKOLA_DISTORTION: 'JeskolaDistortion',
  GEONIK_OVERDRIVE: 'GeonikOverdrive',
  GRAUE_SOFTSAT: 'GraueSoftSat',
  WHITENOISE_STEREODIST: 'WhiteNoiseStereoDist',

  // Filters
  ELAK_SVF: 'ElakSVF',
  CYANPHASE_NOTCH: 'CyanPhaseNotch',
  Q_ZFILTER: 'QZfilter',
  FSM_PHILTA: 'FSMPhilta',

  // Delay/Reverb
  JESKOLA_DELAY: 'JeskolaDelay',
  JESKOLA_CROSSDELAY: 'JeskolaCrossDelay',
  JESKOLA_FREEVERB: 'JeskolaFreeverb',
  FSM_PANZERDELAY: 'FSMPanzerDelay',

  // Chorus/Modulation
  FSM_CHORUS: 'FSMChorus',
  FSM_CHORUS2: 'FSMChorus2',
  WHITENOISE_WHITECHORUS: 'WhiteNoiseWhiteChorus',
  BIGYO_FREQUENCYSHIFTER: 'BigyoFrequencyShifter',

  // Dynamics
  GEONIK_COMPRESSOR: 'GeonikCompressor',
  LD_SLIMIT: 'LdSLimit',
  OOMEK_EXCITER: 'OomekExciter',
  OOMEK_MASTERIZER: 'OomekMasterizer',
  DEDACODE_STEREOGAIN: 'DedaCodeStereoGain',

  // Generators
  FSM_KICK: 'FSMKick',
  FSM_KICKXP: 'FSMKickXP',
  JESKOLA_TRILOK: 'JeskolaTrilok',
  JESKOLA_NOISE: 'JeskolaNoise',
  OOMEK_AGGRESSOR: 'OomekAggressor',
  OOMEK_AGGRESSOR_DF: 'OomekAggressorDF', // Devil Fish enhanced 303
  MADBRAIN_4FM2F: 'MadBrain4FM2F',
  MADBRAIN_DYNAMITE6: 'MadBrainDynamite6',
  MAKK_M3: 'MakkM3',
  MAKK_M4: 'MakkM4',
  CYANPHASE_DTMF: 'CyanPhaseDTMF',
  ELENZIL_FREQUENCYBOMB: 'ElenzilFrequencyBomb',
} as const;

export type BuzzmachineType = typeof BuzzmachineType[keyof typeof BuzzmachineType];

export interface BuzzmachineParameter {
  /** Position in the machine's own CMachineParameter table (globals first, then track); the worklet passes it on as is. */
  index: number;
  name: string;
  description: string;
  minValue: number;
  maxValue: number;
  defaultValue: number;
  type: 'byte' | 'word'; // pt_byte or pt_word
  byteOffset: number; // Byte offset in the packed C struct (NOT paramIndex * 2)
  isTrack?: boolean; // true if this param lives in track vals, not global vals
}

export interface BuzzmachineInfo {
  name: string;
  shortName: string;
  author: string;
  type: 'effect' | 'generator' | 'master';
  parameters: BuzzmachineParameter[];
}

// Machine metadata: each machine's own CMachineParameter table. Values that a key press writes (note, trigger,
// velocity, slide, accent) are left out, but keep their index. __tests__/buzzParameterTables.test.ts compares it with the wasm.
export const BUZZMACHINE_INFO: Record<BuzzmachineType, BuzzmachineInfo> = {
  [BuzzmachineType.ARGURU_DISTORTION]: {
    name: 'Arguru Distortion',
    shortName: 'Distortion',
    author: 'Arguru',
    type: 'effect',
    parameters: [
      {
        index: 0,
        name: 'Input Gain',
        description: 'Input Gain',
        minValue: 0x0001,
        maxValue: 0x0800,
        defaultValue: 0x0100,
        type: 'word',
        byteOffset: 0,
      },
      {
        index: 1,
        name: 'Threshold (-)',
        description: 'Threshold level (negative)',
        minValue: 0x0001,
        maxValue: 0x8000,
        defaultValue: 0x200,
        type: 'word',
        byteOffset: 2,
      },
      {
        index: 2,
        name: 'Threshold (+)',
        description: 'Threshold level (positive)',
        minValue: 0x0001,
        maxValue: 0x8000,
        defaultValue: 0x200,
        type: 'word',
        byteOffset: 4,
      },
      {
        index: 3,
        name: 'Output Gain',
        description: 'Output Gain',
        minValue: 0x0001,
        maxValue: 0x0800,
        defaultValue: 0x0400,
        type: 'word',
        byteOffset: 6,
      },
      {
        index: 4,
        name: 'Phase Inversor',
        description: 'Stereo phase inversor',
        minValue: 0x00,
        maxValue: 0x01,
        defaultValue: 0x00,
        type: 'byte',
        byteOffset: 8,
      },
      {
        index: 5,
        name: 'Mode',
        description: 'Operational mode (0=Clip, 1=Saturate)',
        minValue: 0x00,
        maxValue: 0x01,
        defaultValue: 0x00,
        type: 'byte',
        byteOffset: 9,
      },
    ],
  },
  [BuzzmachineType.ELAK_SVF]: {
    name: 'Elak SVF Filter',
    shortName: 'SVF',
    author: 'Elak',
    type: 'effect',
    parameters: [
      {
        index: 0,
        name: 'Cutoff',
        description: 'Cut-off frequency',
        minValue: 0,
        maxValue: 1000,
        defaultValue: 0x200,
        type: 'word',
        byteOffset: 0,
      },
      {
        index: 1,
        name: 'Resonance',
        description: 'Resonance',
        minValue: 0,
        maxValue: 0xFFFE,
        defaultValue: 0x200,
        type: 'word',
        byteOffset: 2,
      },
    ],
  },
  [BuzzmachineType.FSM_KICK]: {
    name: 'FSM Kick',
    shortName: 'Kick',
    author: 'FSM',
    type: 'generator',
    parameters: [
      { index: 1, name: 'Start Frequency', description: 'Start frequency', minValue: 1, maxValue: 240, defaultValue: 198, type: 'byte', byteOffset: 1, isTrack: true },
      { index: 2, name: 'End Frequency', description: 'End frequency', minValue: 1, maxValue: 240, defaultValue: 64, type: 'byte', byteOffset: 2, isTrack: true },
      { index: 3, name: 'Tone Decay Time', description: 'Tone decay time', minValue: 1, maxValue: 240, defaultValue: 46, type: 'byte', byteOffset: 3, isTrack: true },
      { index: 4, name: 'Tone Decay Shape', description: 'Tone decay shape', minValue: 1, maxValue: 240, defaultValue: 27, type: 'byte', byteOffset: 4, isTrack: true },
      { index: 5, name: 'Amplitude Decay Time', description: 'Amplitude decay time', minValue: 1, maxValue: 240, defaultValue: 55, type: 'byte', byteOffset: 5, isTrack: true },
    ],
  },
  [BuzzmachineType.FSM_KICKXP]: {
    name: 'FSM KickXP',
    shortName: 'KickXP',
    author: 'FSM',
    type: 'generator',
    parameters: [
      { index: 2, name: 'Start Frequency', description: 'Start frequency', minValue: 1, maxValue: 240, defaultValue: 145, type: 'byte', byteOffset: 2, isTrack: true },
      { index: 3, name: 'End Frequency', description: 'End frequency', minValue: 1, maxValue: 240, defaultValue: 50, type: 'byte', byteOffset: 3, isTrack: true },
      { index: 4, name: 'Buzz', description: 'Amount of Buzz', minValue: 0, maxValue: 100, defaultValue: 55, type: 'byte', byteOffset: 4, isTrack: true },
      { index: 5, name: 'Click', description: 'Amount of Click', minValue: 0, maxValue: 100, defaultValue: 28, type: 'byte', byteOffset: 5, isTrack: true },
      { index: 6, name: 'Punch', description: 'Amount of Punch', minValue: 0, maxValue: 100, defaultValue: 47, type: 'byte', byteOffset: 6, isTrack: true },
      { index: 7, name: 'Tone Decay Rate', description: 'Tone decay rate', minValue: 1, maxValue: 240, defaultValue: 30, type: 'byte', byteOffset: 7, isTrack: true },
      { index: 8, name: 'Tone Decay Shape', description: 'Tone decay shape', minValue: 1, maxValue: 240, defaultValue: 27, type: 'byte', byteOffset: 8, isTrack: true },
      { index: 9, name: 'Buzz Decay Rate', description: 'Buzz decay rate', minValue: 1, maxValue: 240, defaultValue: 55, type: 'byte', byteOffset: 9, isTrack: true },
      { index: 10, name: 'Click and Punch Decay Rate', description: 'Click+Punch decay rate', minValue: 1, maxValue: 240, defaultValue: 55, type: 'byte', byteOffset: 10, isTrack: true },
      { index: 11, name: 'Amplitude Decay Slope', description: 'Amplitude decay slope', minValue: 1, maxValue: 240, defaultValue: 1, type: 'byte', byteOffset: 11, isTrack: true },
      { index: 12, name: 'Amplitude Decay Time', description: 'Amplitude decay time', minValue: 1, maxValue: 240, defaultValue: 32, type: 'byte', byteOffset: 12, isTrack: true },
      { index: 13, name: 'Amplitude Release Slope', description: 'Amplitude release slope', minValue: 1, maxValue: 240, defaultValue: 105, type: 'byte', byteOffset: 13, isTrack: true },
    ],
  },
  [BuzzmachineType.JESKOLA_TRILOK]: {
    name: 'Jeskola Trilok',
    shortName: 'Trilok',
    author: 'Jeskola',
    type: 'generator',
    parameters: [
      { index: 1, name: 'Bass Drum Tone', description: 'Bassdrum tone (0-7F)', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Bass Drum Decay', description: 'Bassdrum decay (0-7F)', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 2 },
    ],
  },
  [BuzzmachineType.JESKOLA_NOISE]: {
    name: 'Jeskola Noise',
    shortName: 'Noise',
    author: 'Jeskola',
    type: 'generator',
    parameters: [
      { index: 0, name: 'Attack', description: 'Attack time in ms', minValue: 1, maxValue: 65535, defaultValue: 16, type: 'word', byteOffset: 0, isTrack: true },
      { index: 1, name: 'Sustain', description: 'Sustain time in ms', minValue: 1, maxValue: 65535, defaultValue: 16, type: 'word', byteOffset: 2, isTrack: true },
      { index: 2, name: 'Release', description: 'Release time in ms', minValue: 1, maxValue: 65535, defaultValue: 512, type: 'word', byteOffset: 4, isTrack: true },
      { index: 3, name: 'Color', description: 'Noise color (0=black, 1000=white)', minValue: 0, maxValue: 4096, defaultValue: 4096, type: 'word', byteOffset: 6, isTrack: true },
      { index: 4, name: 'Volume', description: 'Volume [sustain level] (0=0%, 80=100%, FE=~200%)', minValue: 0, maxValue: 254, defaultValue: 128, type: 'byte', byteOffset: 8, isTrack: true },
    ],
  },
  [BuzzmachineType.OOMEK_AGGRESSOR]: {
    name: 'Oomek Aggressor',
    shortName: 'Aggressor',
    author: 'Oomek',
    type: 'generator',
    parameters: [
      // Global parameters (TB-303 style controls)
      {
        index: 0,
        name: 'Osc Type',
        description: 'Oscillator type (0 = Saw, 1 = Square)',
        minValue: 0,
        maxValue: 1,
        defaultValue: 0,
        type: 'byte',
        byteOffset: 0,
      },
      {
        index: 1,
        name: 'Cutoff',
        description: 'Filter cutoff frequency',
        minValue: 0x00,
        maxValue: 0xF0,
        defaultValue: 0x78,
        type: 'byte',
        byteOffset: 1,
      },
      {
        index: 2,
        name: 'Resonance',
        description: 'Filter resonance',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 2,
      },
      {
        index: 3,
        name: 'Env Mod',
        description: 'Envelope modulation depth',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 3,
      },
      {
        index: 4,
        name: 'Decay',
        description: 'Envelope decay time',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 4,
      },
      {
        index: 5,
        name: 'Accent Level',
        description: 'Accent level boost',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 5,
      },
      {
        index: 6,
        name: 'Finetune',
        description: 'Fine tuning in cents (-100 to +100)',
        minValue: 0x00,
        maxValue: 0xC8,
        defaultValue: 0x64, // 100 = center (0 cents)
        type: 'byte',
        byteOffset: 6,
      },
      {
        index: 7,
        name: 'Volume',
        description: 'Output volume',
        minValue: 0x00,
        maxValue: 0xC8,
        defaultValue: 0x64, // 100%
        type: 'byte',
        byteOffset: 7,
      },
    ],
  },
  [BuzzmachineType.OOMEK_AGGRESSOR_DF]: {
    name: 'Oomek Aggressor Devil Fish',
    shortName: 'AggressorDF',
    author: 'Oomek + Devil Fish Mods',
    type: 'generator',
    parameters: [
      // Original global parameters (0-7)
      {
        index: 0,
        name: 'Osc Type',
        description: 'Oscillator type (0 = Saw, 1 = Square)',
        minValue: 0,
        maxValue: 1,
        defaultValue: 0,
        type: 'byte',
        byteOffset: 0,
      },
      {
        index: 1,
        name: 'Cutoff',
        description: 'Filter cutoff frequency',
        minValue: 0x00,
        maxValue: 0xF0,
        defaultValue: 0x78,
        type: 'byte',
        byteOffset: 1,
      },
      {
        index: 2,
        name: 'Resonance',
        description: 'Filter resonance',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 2,
      },
      {
        index: 3,
        name: 'Env Mod',
        description: 'Envelope modulation depth',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 3,
      },
      {
        index: 4,
        name: 'Decay',
        description: 'Normal envelope decay time',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 4,
      },
      {
        index: 5,
        name: 'Accent Level',
        description: 'Accent level boost',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 5,
      },
      {
        index: 6,
        name: 'Finetune',
        description: 'Fine tuning in cents (-100 to +100)',
        minValue: 0x00,
        maxValue: 0xC8,
        defaultValue: 0x64, // 100 = center (0 cents)
        type: 'byte',
        byteOffset: 6,
      },
      {
        index: 7,
        name: 'Volume',
        description: 'Output volume',
        minValue: 0x00,
        maxValue: 0xC8,
        defaultValue: 0x64, // 100%
        type: 'byte',
        byteOffset: 7,
      },
      // Devil Fish parameters (8-16)
      {
        index: 8,
        name: 'Accent Decay',
        description: 'Accent envelope decay time (Devil Fish)',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x40,
        type: 'byte',
        byteOffset: 8,
      },
      {
        index: 9,
        name: 'VEG Decay',
        description: 'Volume envelope decay (Devil Fish)',
        minValue: 0x00,
        maxValue: 0x80,
        defaultValue: 0x60,
        type: 'byte',
        byteOffset: 9,
      },
      {
        index: 10,
        name: 'VEG Sustain',
        description: 'Volume envelope sustain 0-100% (Devil Fish)',
        minValue: 0x00,
        maxValue: 0x64,
        defaultValue: 0x00,
        type: 'byte',
        byteOffset: 10,
      },
      {
        index: 11,
        name: 'Soft Attack',
        description: 'Soft attack time 0.3-30ms (Devil Fish)',
        minValue: 0x00,
        maxValue: 0x64,
        defaultValue: 0x00,
        type: 'byte',
        byteOffset: 11,
      },
      {
        index: 12,
        name: 'Filter Tracking',
        description: 'Filter tracking 0-200% (Devil Fish)',
        minValue: 0x00,
        maxValue: 0xC8,
        defaultValue: 0x00,
        type: 'byte',
        byteOffset: 12,
      },
      {
        index: 13,
        name: 'High Resonance',
        description: 'High resonance mode - self oscillation (Devil Fish)',
        minValue: 0,
        maxValue: 1,
        defaultValue: 0,
        type: 'byte',
        byteOffset: 13,
      },
      {
        index: 14,
        name: 'Slide Time',
        description: 'Slide/glide time 10-500ms (Devil Fish)',
        minValue: 0x00,
        maxValue: 0x64,
        defaultValue: 0x1E, // ~60ms (original 303)
        type: 'byte',
        byteOffset: 14,
      },
      {
        index: 15,
        name: 'Muffler',
        description: 'Output soft clipping 0=off, 1=soft, 2=hard (Devil Fish)',
        minValue: 0x00,
        maxValue: 0x02,
        defaultValue: 0x00,
        type: 'byte',
        byteOffset: 15,
      },
      {
        index: 16,
        name: 'Sweep Speed',
        description: 'Accent sweep speed 0=fast, 1=normal, 2=slow (Devil Fish)',
        minValue: 0x00,
        maxValue: 0x02,
        defaultValue: 0x01,
        type: 'byte',
        byteOffset: 16,
      },
    ],
  },
  [BuzzmachineType.MADBRAIN_4FM2F]: {
    name: 'MadBrain 4FM2F',
    shortName: '4FM2F',
    author: 'MadBrain',
    type: 'generator',
    parameters: [
      { index: 0, name: 'Routing', description: 'FM algorithm (1-15)', minValue: 1, maxValue: 15, defaultValue: 1, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Osc4 Wave', description: 'Oscillator 4 waveform', minValue: 1, maxValue: 16, defaultValue: 1, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Osc4 Freq', description: 'Oscillator 4 frequency ratio', minValue: 0, maxValue: 32, defaultValue: 1, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Osc4 Fine', description: 'Oscillator 4 fine tune', minValue: 0, maxValue: 0xFE, defaultValue: 0, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'Osc4 Vol', description: 'Oscillator 4 volume', minValue: 0, maxValue: 64, defaultValue: 32, type: 'byte', byteOffset: 4 },
      { index: 5, name: 'Osc4 A', description: 'Oscillator 4 attack', minValue: 0, maxValue: 32, defaultValue: 32, type: 'byte', byteOffset: 5 },
      { index: 6, name: 'Osc4 D', description: 'Oscillator 4 decay', minValue: 0, maxValue: 32, defaultValue: 8, type: 'byte', byteOffset: 6 },
      { index: 7, name: 'Osc4 S', description: 'Oscillator 4 sustain', minValue: 0, maxValue: 63, defaultValue: 31, type: 'byte', byteOffset: 7 },
      { index: 8, name: 'Osc4 R', description: 'Oscillator 4 release', minValue: 0, maxValue: 32, defaultValue: 16, type: 'byte', byteOffset: 8 },
      { index: 9, name: 'Osc3 Wave', description: 'Oscillator 3 waveform', minValue: 1, maxValue: 16, defaultValue: 1, type: 'byte', byteOffset: 9 },
      { index: 10, name: 'Osc3 Freq', description: 'Oscillator 3 frequency ratio', minValue: 0, maxValue: 32, defaultValue: 1, type: 'byte', byteOffset: 10 },
      { index: 11, name: 'Osc3 Fine', description: 'Oscillator 3 fine tune', minValue: 0, maxValue: 0xFE, defaultValue: 0, type: 'byte', byteOffset: 11 },
      { index: 12, name: 'Osc3 Vol', description: 'Oscillator 3 volume', minValue: 0, maxValue: 64, defaultValue: 32, type: 'byte', byteOffset: 12 },
      { index: 13, name: 'Osc3 A', description: 'Oscillator 3 attack', minValue: 0, maxValue: 32, defaultValue: 32, type: 'byte', byteOffset: 13 },
      { index: 14, name: 'Osc3 D', description: 'Oscillator 3 decay', minValue: 0, maxValue: 32, defaultValue: 8, type: 'byte', byteOffset: 14 },
      { index: 15, name: 'Osc3 S', description: 'Oscillator 3 sustain', minValue: 0, maxValue: 63, defaultValue: 31, type: 'byte', byteOffset: 15 },
      { index: 16, name: 'Osc3 R', description: 'Oscillator 3 release', minValue: 0, maxValue: 32, defaultValue: 16, type: 'byte', byteOffset: 16 },
      { index: 17, name: 'Osc2 Wave', description: 'Oscillator 2 waveform', minValue: 1, maxValue: 16, defaultValue: 1, type: 'byte', byteOffset: 17 },
      { index: 18, name: 'Osc2 Freq', description: 'Oscillator 2 frequency ratio', minValue: 0, maxValue: 32, defaultValue: 1, type: 'byte', byteOffset: 18 },
      { index: 19, name: 'Osc2 Fine', description: 'Oscillator 2 fine tune', minValue: 0, maxValue: 0xFE, defaultValue: 0, type: 'byte', byteOffset: 19 },
      { index: 20, name: 'Osc2 Vol', description: 'Oscillator 2 volume', minValue: 0, maxValue: 64, defaultValue: 32, type: 'byte', byteOffset: 20 },
      { index: 21, name: 'Osc2 A', description: 'Oscillator 2 attack', minValue: 0, maxValue: 32, defaultValue: 32, type: 'byte', byteOffset: 21 },
      { index: 22, name: 'Osc2 D', description: 'Oscillator 2 decay', minValue: 0, maxValue: 32, defaultValue: 8, type: 'byte', byteOffset: 22 },
      { index: 23, name: 'Osc2 S', description: 'Oscillator 2 sustain', minValue: 0, maxValue: 63, defaultValue: 31, type: 'byte', byteOffset: 23 },
      { index: 24, name: 'Osc2 R', description: 'Oscillator 2 release', minValue: 0, maxValue: 32, defaultValue: 16, type: 'byte', byteOffset: 24 },
      { index: 25, name: 'Osc1 Wave', description: 'Oscillator 1 waveform', minValue: 1, maxValue: 16, defaultValue: 1, type: 'byte', byteOffset: 25 },
      { index: 26, name: 'Osc1 Freq', description: 'Oscillator 1 frequency ratio', minValue: 0, maxValue: 32, defaultValue: 1, type: 'byte', byteOffset: 26 },
      { index: 27, name: 'Osc1 Fine', description: 'Oscillator 1 fine tune', minValue: 0, maxValue: 0xFE, defaultValue: 0, type: 'byte', byteOffset: 27 },
      { index: 28, name: 'Osc1 Vol', description: 'Oscillator 1 volume', minValue: 0, maxValue: 64, defaultValue: 56, type: 'byte', byteOffset: 28 },
      { index: 29, name: 'Osc1 A', description: 'Oscillator 1 attack', minValue: 0, maxValue: 32, defaultValue: 32, type: 'byte', byteOffset: 29 },
      { index: 30, name: 'Osc1 D', description: 'Oscillator 1 decay', minValue: 0, maxValue: 32, defaultValue: 8, type: 'byte', byteOffset: 30 },
      { index: 31, name: 'Osc1 S', description: 'Oscillator 1 sustain', minValue: 0, maxValue: 63, defaultValue: 31, type: 'byte', byteOffset: 31 },
      { index: 32, name: 'Osc1 R', description: 'Oscillator 1 release', minValue: 0, maxValue: 32, defaultValue: 16, type: 'byte', byteOffset: 32 },
      { index: 33, name: 'LPF Cutoff', description: 'Lowpass filter cutoff', minValue: 0, maxValue: 0x80, defaultValue: 0x6C, type: 'byte', byteOffset: 33 },
      { index: 34, name: 'LPF Reso', description: 'Lowpass filter resonance', minValue: 0, maxValue: 0x80, defaultValue: 0, type: 'byte', byteOffset: 34 },
      { index: 35, name: 'LPF KF', description: 'Lowpass key follow', minValue: 0, maxValue: 0x80, defaultValue: 0, type: 'byte', byteOffset: 35 },
      { index: 36, name: 'LPF Env', description: 'Lowpass envelope depth', minValue: 0, maxValue: 0x80, defaultValue: 0, type: 'byte', byteOffset: 36 },
      { index: 37, name: 'LPF A', description: 'Lowpass filter attack', minValue: 0, maxValue: 32, defaultValue: 32, type: 'byte', byteOffset: 37 },
      { index: 38, name: 'LPF D', description: 'Lowpass filter decay', minValue: 0, maxValue: 32, defaultValue: 8, type: 'byte', byteOffset: 38 },
      { index: 39, name: 'LPF S', description: 'Lowpass filter sustain', minValue: 0, maxValue: 63, defaultValue: 31, type: 'byte', byteOffset: 39 },
      { index: 40, name: 'LPF R', description: 'Lowpass filter release', minValue: 0, maxValue: 32, defaultValue: 16, type: 'byte', byteOffset: 40 },
    ],
  },
  [BuzzmachineType.MADBRAIN_DYNAMITE6]: {
    name: 'MadBrain Dynamite6',
    shortName: 'Dynamite6',
    author: 'MadBrain',
    type: 'generator',
    parameters: [
      { index: 0, name: 'Coarse Tune', description: 'Coarse tuning', minValue: 1, maxValue: 0xFF, defaultValue: 0x80, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Fine Tune', description: 'Fine tuning', minValue: 1, maxValue: 0xFF, defaultValue: 0x80, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Amplification', description: 'Output amplification', minValue: 1, maxValue: 0xFF, defaultValue: 0x20, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Env Attack', description: 'Envelope attack', minValue: 0, maxValue: 0xFE, defaultValue: 4, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'Env Decay', description: 'Envelope decay', minValue: 1, maxValue: 0xFF, defaultValue: 0xFF, type: 'byte', byteOffset: 4 },
      { index: 5, name: 'Routing', description: 'Pipe routing (0-10)', minValue: 0, maxValue: 10, defaultValue: 0, type: 'byte', byteOffset: 5 },
      { index: 6, name: 'Release', description: 'Release time', minValue: 1, maxValue: 0xFFFF, defaultValue: 0xF000, type: 'word', byteOffset: 6 },
      { index: 7, name: 'Pipe1 Len', description: 'Pipe 1 length', minValue: 1, maxValue: 0x3FF, defaultValue: 0xFE, type: 'word', byteOffset: 8 },
      { index: 8, name: 'Pipe1 FBack', description: 'Pipe 1 feedback', minValue: 1, maxValue: 0xFFFF, defaultValue: 0xF000, type: 'word', byteOffset: 10 },
      { index: 9, name: 'Pipe1 Filter', description: 'Pipe 1 filter', minValue: 1, maxValue: 0xFFFF, defaultValue: 0x4000, type: 'word', byteOffset: 12 },
      { index: 10, name: 'Pipe2 Len', description: 'Pipe 2 length', minValue: 1, maxValue: 0x3FF, defaultValue: 0xFF, type: 'word', byteOffset: 14 },
      { index: 11, name: 'Pipe2 FBack', description: 'Pipe 2 feedback', minValue: 1, maxValue: 0xFFFF, defaultValue: 0xF000, type: 'word', byteOffset: 16 },
      { index: 12, name: 'Pipe2 Filter', description: 'Pipe 2 filter', minValue: 1, maxValue: 0xFFFF, defaultValue: 0x4000, type: 'word', byteOffset: 18 },
      { index: 13, name: 'Pipe3 Len', description: 'Pipe 3 length', minValue: 1, maxValue: 0x3FF, defaultValue: 0x100, type: 'word', byteOffset: 20 },
      { index: 14, name: 'Pipe3 FBack', description: 'Pipe 3 feedback', minValue: 1, maxValue: 0xFFFF, defaultValue: 0xF000, type: 'word', byteOffset: 22 },
      { index: 15, name: 'Pipe3 Filter', description: 'Pipe 3 filter', minValue: 1, maxValue: 0xFFFF, defaultValue: 0x4000, type: 'word', byteOffset: 24 },
      { index: 16, name: 'Pipe4 Len', description: 'Pipe 4 length', minValue: 1, maxValue: 0x3FF, defaultValue: 0x101, type: 'word', byteOffset: 26 },
      { index: 17, name: 'Pipe4 FBack', description: 'Pipe 4 feedback', minValue: 1, maxValue: 0xFFFF, defaultValue: 0xF000, type: 'word', byteOffset: 28 },
      { index: 18, name: 'Pipe4 Filter', description: 'Pipe 4 filter', minValue: 1, maxValue: 0xFFFF, defaultValue: 0x4000, type: 'word', byteOffset: 30 },
      { index: 19, name: 'Pipe5 Len', description: 'Pipe 5 length', minValue: 1, maxValue: 0x3FF, defaultValue: 0x102, type: 'word', byteOffset: 32 },
      { index: 20, name: 'Pipe5 FBack', description: 'Pipe 5 feedback', minValue: 1, maxValue: 0xFFFF, defaultValue: 0xF000, type: 'word', byteOffset: 34 },
      { index: 21, name: 'Pipe5 Filter', description: 'Pipe 5 filter', minValue: 1, maxValue: 0xFFFF, defaultValue: 0x4000, type: 'word', byteOffset: 36 },
      { index: 22, name: 'Pipe6 Len', description: 'Pipe 6 length', minValue: 1, maxValue: 0x3FF, defaultValue: 0x100, type: 'word', byteOffset: 38 },
      { index: 23, name: 'Pipe6 FBack', description: 'Pipe 6 feedback', minValue: 1, maxValue: 0xFFFF, defaultValue: 0xF000, type: 'word', byteOffset: 40 },
      { index: 24, name: 'Pipe6 Filter', description: 'Pipe 6 filter', minValue: 1, maxValue: 0xFFFF, defaultValue: 0x4000, type: 'word', byteOffset: 42 },
    ],
  },
  [BuzzmachineType.MAKK_M3]: {
    name: 'Makk M3',
    shortName: 'M3',
    author: 'Makk',
    type: 'generator',
    parameters: [
      { index: 1, name: 'Oscillator 1 Wave', description: 'Oscillator 1 Waveform', minValue: 0, maxValue: 5, defaultValue: 0, type: 'byte', byteOffset: 1, isTrack: true },
      { index: 2, name: 'Oscillator 1 Pulse Width', description: 'Oscillator 1 Pulse Width', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 2, isTrack: true },
      { index: 3, name: 'Oscillator 2 Wave', description: 'Oscillator 2 Waveform', minValue: 0, maxValue: 5, defaultValue: 0, type: 'byte', byteOffset: 3, isTrack: true },
      { index: 4, name: 'Oscillator 2 Pulse Width', description: 'Oscillator 2 Pulse Width', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 4, isTrack: true },
      { index: 5, name: 'Semitone Detune', description: 'Semi Detune in Halfnotes', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 5, isTrack: true },
      { index: 6, name: 'Fine Detune', description: 'Fine Detune', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 6, isTrack: true },
      { index: 7, name: 'Oscillator Sync', description: 'Sync: Osc2 synced by Osc1', minValue: 0, maxValue: 1, defaultValue: 0, type: 'byte', byteOffset: 7, isTrack: true },
      { index: 8, name: 'Mix Type', description: 'MixType', minValue: 0, maxValue: 8, defaultValue: 0, type: 'byte', byteOffset: 8, isTrack: true },
      { index: 9, name: 'Mix', description: 'Mix Osc1 <-> Osc2', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 9, isTrack: true },
      { index: 10, name: 'Sub Oscillator Wave', description: 'Sub Oscillator Waveform', minValue: 0, maxValue: 4, defaultValue: 0, type: 'byte', byteOffset: 10, isTrack: true },
      { index: 11, name: 'Sub Oscillator Volume', description: 'Sub Oscillator Volume', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 11, isTrack: true },
      { index: 12, name: 'Pitch Attack', description: 'PEG Attack Time', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 12, isTrack: true },
      { index: 13, name: 'Pitch Decay', description: 'PEG Release Time', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 13, isTrack: true },
      { index: 14, name: 'Pitch Envelope Depth', description: 'Pitch Envelope Modulation', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 14, isTrack: true },
      { index: 15, name: 'Glide', description: 'Glide', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 15, isTrack: true },
      { index: 16, name: 'Volume', description: 'Volume (Sustain-Level)', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 16, isTrack: true },
      { index: 17, name: 'Amplifier Attack', description: 'AEG Attack Time in ms', minValue: 0, maxValue: 127, defaultValue: 10, type: 'byte', byteOffset: 17, isTrack: true },
      { index: 18, name: 'Amplifier Sustain', description: 'AEG Sustain Time in ms', minValue: 0, maxValue: 127, defaultValue: 50, type: 'byte', byteOffset: 18, isTrack: true },
      { index: 19, name: 'Amplifier Release', description: 'AEG Release Time in ms', minValue: 0, maxValue: 127, defaultValue: 30, type: 'byte', byteOffset: 19, isTrack: true },
      { index: 20, name: 'Filter Type', description: 'Filter Type ... 0=LP 1=HP 2=BP 3=BR', minValue: 0, maxValue: 3, defaultValue: 0, type: 'byte', byteOffset: 20, isTrack: true },
      { index: 21, name: 'Cutoff', description: 'Filter Cutoff Frequency', minValue: 0, maxValue: 127, defaultValue: 127, type: 'byte', byteOffset: 21, isTrack: true },
      { index: 22, name: 'Resonance', description: 'Filter Resonance/Bandwidth', minValue: 0, maxValue: 127, defaultValue: 32, type: 'byte', byteOffset: 22, isTrack: true },
      { index: 23, name: 'Filter Attack', description: 'FEG Attack Time', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 23, isTrack: true },
      { index: 24, name: 'Filter Sustain', description: 'FEG Sustain Time', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 24, isTrack: true },
      { index: 25, name: 'Filter Release', description: 'FEG Release Time', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 25, isTrack: true },
      { index: 26, name: 'Filter Envelope Depth', description: 'Filter Envelope Modulation', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 26, isTrack: true },
      { index: 27, name: 'LFO 1 Destination', description: 'LFO1 Destination', minValue: 0, maxValue: 15, defaultValue: 0, type: 'byte', byteOffset: 27, isTrack: true },
      { index: 28, name: 'LFO 1 Wave', description: 'LFO1 Waveform', minValue: 0, maxValue: 4, defaultValue: 0, type: 'byte', byteOffset: 28, isTrack: true },
      { index: 29, name: 'LFO 1 Frequency', description: 'LFO1 Frequency', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 29, isTrack: true },
      { index: 30, name: 'LFO 1 Amount', description: 'LFO1 Amount', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 30, isTrack: true },
      { index: 31, name: 'LFO 2 Destination', description: 'LFO2 Destination', minValue: 0, maxValue: 15, defaultValue: 0, type: 'byte', byteOffset: 31, isTrack: true },
      { index: 32, name: 'LFO 2 Wave', description: 'LFO2 Waveform', minValue: 0, maxValue: 4, defaultValue: 0, type: 'byte', byteOffset: 32, isTrack: true },
      { index: 33, name: 'LFO 2 Frequency', description: 'LFO2 Frequency', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 33, isTrack: true },
      { index: 34, name: 'LFO 2 Amount', description: 'LFO2 Amount', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 34, isTrack: true },
    ],
  },
  [BuzzmachineType.MAKK_M4]: {
    name: 'Makk M4',
    shortName: 'M4',
    author: 'Makk',
    type: 'generator',
    parameters: [
      { index: 0, name: 'Oscillator 1 Wave', description: 'Oscillator 1 Waveform', minValue: 0, maxValue: 126, defaultValue: 0, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Oscillator 1 Pulse Width', description: 'Oscillator 1 Pulse Width', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Oscillator 2 Wave', description: 'Oscillator 2 Waveform', minValue: 0, maxValue: 126, defaultValue: 0, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Oscillator 2 Pulse Width', description: 'Oscillator 2 Pulse Width', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'Semitone Detune', description: 'Oscillator 2 Semi Detune in Halfnotes ... 40h=no detune', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 4 },
      { index: 5, name: 'Fine Detune', description: 'Oscillator 2 Fine Detune ... 40h=no detune', minValue: 0, maxValue: 127, defaultValue: 80, type: 'byte', byteOffset: 5 },
      { index: 6, name: 'Oscillator Sync', description: 'Oscillator 2 Sync: Oscillator 2 synced by Oscillator 1 ... 0=off 1=on', minValue: 0, maxValue: 1, defaultValue: 0, type: 'byte', byteOffset: 6 },
      { index: 7, name: 'Mix Type', description: 'Oscillator Mix Type', minValue: 0, maxValue: 7, defaultValue: 0, type: 'byte', byteOffset: 7 },
      { index: 8, name: 'Mix', description: 'Oscillator Mix (Osc1 <-> Osc2) ... 00h=Osc1 7Fh=Osc2', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 8 },
      { index: 9, name: 'Sub Oscillator Wave', description: 'Sub Oscillator Waveform', minValue: 0, maxValue: 125, defaultValue: 0, type: 'byte', byteOffset: 9 },
      { index: 10, name: 'Sub Oscillator Volume', description: 'Sub Oscillator Volume', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 10 },
      { index: 11, name: 'Pitch Attack', description: 'Pitch Envelope Attack Time', minValue: 0, maxValue: 127, defaultValue: 7, type: 'byte', byteOffset: 11 },
      { index: 12, name: 'Pitch Decay', description: 'Pitch Envelope Decay Time', minValue: 0, maxValue: 127, defaultValue: 11, type: 'byte', byteOffset: 12 },
      { index: 13, name: 'Pitch Envelope Depth', description: 'Pitch Envelope Modulation', minValue: 0, maxValue: 127, defaultValue: 96, type: 'byte', byteOffset: 13 },
      { index: 14, name: 'Glide', description: 'Pitch Glide ... 00h=no Glide 7Fh=maximum Glide', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 14 },
      { index: 15, name: 'Amplifier Attack', description: 'Amplitude Envelope Attack Time', minValue: 0, maxValue: 127, defaultValue: 5, type: 'byte', byteOffset: 15 },
      { index: 16, name: 'Amplifier Sustain', description: 'Amplitude Envelope Sustain Time', minValue: 0, maxValue: 127, defaultValue: 16, type: 'byte', byteOffset: 16 },
      { index: 17, name: 'Amplifier Release', description: 'Amplitude Envelope Release Time', minValue: 0, maxValue: 127, defaultValue: 32, type: 'byte', byteOffset: 17 },
      { index: 18, name: 'Filter Type', description: 'Filter Type ... 0=LowPass24 1=LowPass18 2=LowPass12 3=HighPass 4=BandPass 5=BandReject', minValue: 0, maxValue: 5, defaultValue: 2, type: 'byte', byteOffset: 18 },
      { index: 19, name: 'Cutoff', description: 'Filter Cutoff Frequency', minValue: 0, maxValue: 127, defaultValue: 32, type: 'byte', byteOffset: 19 },
      { index: 20, name: 'Resonance', description: 'Filter Resonance/Bandwidth', minValue: 0, maxValue: 127, defaultValue: 32, type: 'byte', byteOffset: 20 },
      { index: 21, name: 'Filter Attack', description: 'Filter Envelope Attack Time', minValue: 0, maxValue: 127, defaultValue: 7, type: 'byte', byteOffset: 21 },
      { index: 22, name: 'Filter Sustain', description: 'Filter Envelope Sustain Time', minValue: 0, maxValue: 127, defaultValue: 14, type: 'byte', byteOffset: 22 },
      { index: 23, name: 'Filter Release', description: 'Filter Envelope Release Time', minValue: 0, maxValue: 127, defaultValue: 15, type: 'byte', byteOffset: 23 },
      { index: 24, name: 'Filter Envelope Depth', description: 'Filter Envelope Modulation ... <40h neg. EnvMod 40h=no EnvMod >40h pos. EnvMod', minValue: 0, maxValue: 127, defaultValue: 96, type: 'byte', byteOffset: 24 },
      { index: 25, name: 'LFO 1 Destination', description: 'Low Frequency Oscillator 1 Destination', minValue: 0, maxValue: 15, defaultValue: 0, type: 'byte', byteOffset: 25 },
      { index: 26, name: 'LFO 1 Wave', description: 'Low Frequency Oscillator 1 Waveform', minValue: 0, maxValue: 4, defaultValue: 0, type: 'byte', byteOffset: 26 },
      { index: 27, name: 'LFO 1 Frequency', description: 'Low Frequency Oscillator 1 Frequency', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 27 },
      { index: 28, name: 'LFO 1 Amount', description: 'Low Frequency Oscillator 1 Amount', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 28 },
      { index: 29, name: 'LFO 1 Phase Difference', description: 'Low Frequency Oscillator 1 Phase Difference: 00h=0 degrees 40h=180 degrees 7Fh=357 degrees', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 29 },
      { index: 30, name: 'LFO 2 Destination', description: 'Low Frequency Oscillator 2 Destination', minValue: 0, maxValue: 15, defaultValue: 0, type: 'byte', byteOffset: 30 },
      { index: 31, name: 'LFO 2 Wave', description: 'Low Frequency Oscillator 2 Waveform', minValue: 0, maxValue: 4, defaultValue: 0, type: 'byte', byteOffset: 31 },
      { index: 32, name: 'LFO 2 Frequency', description: 'Low Frequency Oscillator 2 Frequency', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 32 },
      { index: 33, name: 'LFO 2 Amount', description: 'Low Frequency Oscillator 2 Amount', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 33 },
      { index: 34, name: 'LFO 2 Phase Difference', description: 'Low Frequency Oscillator 2 Phase Difference: 00h=0 degrees 40h=180 degrees 7Fh=357 degrees', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 34 },
    ],
  },
  // New distortion/saturation effects
  [BuzzmachineType.ELAK_DIST2]: {
    name: 'Elak Dist2',
    shortName: 'Dist2',
    author: 'Elak',
    type: 'effect',
    parameters: [
      { index: 0, name: 'ScatterInt', description: 'Scatter interval', minValue: 0, maxValue: 254, defaultValue: 1, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'ScatterAmount', description: 'Scatter amount', minValue: 1, maxValue: 65534, defaultValue: 512, type: 'word', byteOffset: 1 },
      { index: 2, name: 'KindOf', description: 'Distortion type (1-3)', minValue: 1, maxValue: 3, defaultValue: 1, type: 'byte', byteOffset: 3 },
    ],
  },
  [BuzzmachineType.JESKOLA_DISTORTION]: {
    name: 'Jeskola Distortion',
    shortName: 'JDist',
    author: 'Jeskola',
    type: 'effect',
    parameters: [
      { index: 0, name: '+Threshold', description: 'Positive threshold', minValue: 0, maxValue: 65534, defaultValue: 512, type: 'word', byteOffset: 0 },
      { index: 1, name: '+Clamp', description: 'Positive clamp', minValue: 0, maxValue: 65534, defaultValue: 4096, type: 'word', byteOffset: 2 },
      { index: 2, name: '-Threshold', description: 'Negative threshold', minValue: 0, maxValue: 65534, defaultValue: 512, type: 'word', byteOffset: 4 },
      { index: 3, name: '-Clamp', description: 'Negative clamp', minValue: 0, maxValue: 65534, defaultValue: 4096, type: 'word', byteOffset: 6 },
      { index: 4, name: 'Amount', description: 'Distortion amount', minValue: 0, maxValue: 127, defaultValue: 127, type: 'byte', byteOffset: 8 },
    ],
  },
  [BuzzmachineType.GEONIK_OVERDRIVE]: {
    name: 'Geonik Overdrive',
    shortName: 'Overdrive',
    author: 'Geonik',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Drive', description: 'Drive amount', minValue: 48, maxValue: 96, defaultValue: 81, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Asymmetry', description: 'Asymmetry', minValue: 0, maxValue: 128, defaultValue: 44, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'CutOff', description: 'Filter cutoff', minValue: 0, maxValue: 128, defaultValue: 108, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Emphasis', description: 'Filter emphasis', minValue: 0, maxValue: 128, defaultValue: 95, type: 'byte', byteOffset: 3 },
    ],
  },
  [BuzzmachineType.GRAUE_SOFTSAT]: {
    name: 'Graue SoftSat',
    shortName: 'SoftSat',
    author: 'Graue',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Threshold', description: 'Saturation threshold', minValue: 16, maxValue: 32768, defaultValue: 32768, type: 'word', byteOffset: 0 },
      { index: 1, name: 'Hardness', description: 'Saturation hardness', minValue: 1, maxValue: 2048, defaultValue: 1024, type: 'word', byteOffset: 2 },
    ],
  },
  [BuzzmachineType.WHITENOISE_STEREODIST]: {
    name: 'WhiteNoise StereoDist',
    shortName: 'StereoDist',
    author: 'WhiteNoise',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Drive', description: 'Drive amount', minValue: 0, maxValue: 96, defaultValue: 32, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Top', description: 'Top clip level', minValue: 0, maxValue: 248, defaultValue: 254, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Bottom', description: 'Bottom clip level', minValue: 0, maxValue: 248, defaultValue: 254, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Top Mode', description: 'Top clipping mode (0-5)', minValue: 0, maxValue: 5, defaultValue: 0, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'Bottom Mode', description: 'Bottom clipping mode (0-5)', minValue: 0, maxValue: 5, defaultValue: 0, type: 'byte', byteOffset: 4 },
      { index: 5, name: 'Lowpass', description: 'Lowpass filter', minValue: 0, maxValue: 1000, defaultValue: 1000, type: 'word', byteOffset: 5 },
      { index: 6, name: 'Hipass', description: 'Highpass filter', minValue: 0, maxValue: 1000, defaultValue: 0, type: 'word', byteOffset: 7 },
      { index: 7, name: 'Dry', description: 'Dry output level', minValue: 0, maxValue: 96, defaultValue: 48, type: 'byte', byteOffset: 9 },
      { index: 8, name: 'Wet', description: 'Wet output level', minValue: 0, maxValue: 96, defaultValue: 48, type: 'byte', byteOffset: 10 },
    ],
  },
  // Filters
  [BuzzmachineType.CYANPHASE_NOTCH]: {
    name: 'CyanPhase Notch',
    shortName: 'Notch',
    author: 'CyanPhase',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Fixed 1 Filter', description: 'Fixed 1', minValue: 0, maxValue: 1, defaultValue: 1, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Fixed 1 Frequency', description: 'Fixed Filter 1 Frequency (in Hz)', minValue: 5, maxValue: 21500, defaultValue: 2000, type: 'word', byteOffset: 1 },
      { index: 3, name: 'Fixed 1 Bandwidth', description: 'Fixed Filter 1 Bandwidth', minValue: 2, maxValue: 2500, defaultValue: 100, type: 'word', byteOffset: 4 },
      { index: 4, name: 'Fixed 1 Inertia', description: 'Fixed Filter 1 Inertia (in units per sec)', minValue: 1, maxValue: 65534, defaultValue: 2000, type: 'word', byteOffset: 6 },
      { index: 5, name: 'Fixed 2 Filter', description: 'Fixed 2', minValue: 0, maxValue: 1, defaultValue: 0, type: 'byte', byteOffset: 8 },
      { index: 6, name: 'Fixed 2 Frequency', description: 'Fixed Filter 2 Frequency (in Hz)', minValue: 5, maxValue: 21500, defaultValue: 2000, type: 'word', byteOffset: 9 },
      { index: 8, name: 'Fixed 2 Bandwidth', description: 'Fixed Filter 2 Bandwidth', minValue: 2, maxValue: 2500, defaultValue: 100, type: 'word', byteOffset: 12 },
      { index: 9, name: 'Fixed 2 Inertia', description: 'Fixed Filter 2 Inertia (in units per sec)', minValue: 1, maxValue: 65534, defaultValue: 2000, type: 'word', byteOffset: 14 },
      { index: 10, name: 'LFO Filter', description: 'LFO', minValue: 0, maxValue: 1, defaultValue: 0, type: 'byte', byteOffset: 16 },
      { index: 11, name: 'LFO Frequency 1', description: 'LFO Frequency 1 (in Hz)', minValue: 5, maxValue: 21500, defaultValue: 2000, type: 'word', byteOffset: 17 },
      { index: 12, name: 'LFO Frequency 2', description: 'LFO Frequency 2 (in Hz)', minValue: 5, maxValue: 21500, defaultValue: 2000, type: 'word', byteOffset: 19 },
      { index: 13, name: 'LFO Frequency Speed', description: 'LFO Frequency Speed (in secs)', minValue: 1, maxValue: 65534, defaultValue: 2000, type: 'word', byteOffset: 21 },
      { index: 16, name: 'LFO Bandwidth 1', description: 'LFO Bandwidth 1', minValue: 2, maxValue: 2500, defaultValue: 100, type: 'word', byteOffset: 25 },
      { index: 17, name: 'LFO Bandwidth 2', description: 'LFO Bandwidth 2', minValue: 2, maxValue: 2500, defaultValue: 100, type: 'word', byteOffset: 27 },
      { index: 18, name: 'LFO Bandwidth Speed', description: 'LFO Bandwidth Speed (in secs)', minValue: 1, maxValue: 65534, defaultValue: 2000, type: 'word', byteOffset: 29 },
    ],
  },
  [BuzzmachineType.Q_ZFILTER]: {
    name: 'Q Zfilter',
    shortName: 'Zfilter',
    author: 'Q',
    type: 'effect',
    parameters: [
      { index: 0, name: 'b0', description: 'Filter coefficient b0', minValue: 0, maxValue: 65534, defaultValue: 49152, type: 'word', byteOffset: 0 },
      { index: 1, name: 'a1', description: 'Filter coefficient a1', minValue: 0, maxValue: 65534, defaultValue: 65534, type: 'word', byteOffset: 2 },
      { index: 2, name: 'b1', description: 'Filter coefficient b1', minValue: 0, maxValue: 65534, defaultValue: 32767, type: 'word', byteOffset: 4 },
      { index: 3, name: 'a2', description: 'Filter coefficient a2', minValue: 0, maxValue: 65534, defaultValue: 32767, type: 'word', byteOffset: 6 },
      { index: 4, name: 'b2', description: 'Filter coefficient b2', minValue: 0, maxValue: 65534, defaultValue: 16384, type: 'word', byteOffset: 8 },
    ],
  },
  [BuzzmachineType.FSM_PHILTA]: {
    name: 'FSM Philta',
    shortName: 'Philta',
    author: 'FSM',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Cutoff', description: 'Cutoff frequency', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 0, isTrack: true },
      { index: 1, name: 'Resonance', description: 'Resonance', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 1, isTrack: true },
      { index: 2, name: 'Filter', description: 'Filter type', minValue: 0, maxValue: 7, defaultValue: 6, type: 'byte', byteOffset: 2, isTrack: true },
      { index: 3, name: 'LFO Rate', description: 'LFO rate [Hz]', minValue: 0, maxValue: 254, defaultValue: 30, type: 'byte', byteOffset: 3, isTrack: true },
      { index: 4, name: 'LFO Mod', description: 'LFO Modulation depth', minValue: 0, maxValue: 240, defaultValue: 60, type: 'byte', byteOffset: 4, isTrack: true },
      { index: 5, name: 'LFO Shape', description: 'LFO Shape', minValue: 0, maxValue: 16, defaultValue: 0, type: 'byte', byteOffset: 5, isTrack: true },
      { index: 6, name: 'Inertia', description: 'Cutoff frequency inertia', minValue: 0, maxValue: 60, defaultValue: 10, type: 'byte', byteOffset: 6, isTrack: true },
      { index: 7, name: 'LFO Phase', description: 'Set LFO phase', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 7, isTrack: true },
    ],
  },
  // Delay/Reverb
  [BuzzmachineType.JESKOLA_DELAY]: {
    name: 'Jeskola Delay',
    shortName: 'JDelay',
    author: 'Jeskola',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Dry Through', description: 'Dry thru (1 = yes, 0 = no)', minValue: 0, maxValue: 1, defaultValue: 1, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Length', description: 'Length in length units', minValue: 1, maxValue: 32768, defaultValue: 3, type: 'word', byteOffset: 0, isTrack: true },
      { index: 2, name: 'Length Unit', description: 'Length unit (0 = tick (default), 1 = ms, 2 = sample, 3 = 256th of tick)', minValue: 0, maxValue: 3, defaultValue: 0, type: 'byte', byteOffset: 2, isTrack: true },
      { index: 3, name: 'Feedback', description: 'Feedback (00 = -100%, 40=0%, 80 = 100%)', minValue: 0, maxValue: 128, defaultValue: 96, type: 'byte', byteOffset: 3, isTrack: true },
      { index: 4, name: 'Wet Out', description: 'Wet out (00 = 0%, 80 = 100%)', minValue: 0, maxValue: 128, defaultValue: 48, type: 'byte', byteOffset: 4, isTrack: true },
    ],
  },
  [BuzzmachineType.JESKOLA_CROSSDELAY]: {
    name: 'Jeskola CrossDelay',
    shortName: 'CrossDelay',
    author: 'Jeskola',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Dry Through', description: 'Dry thru (1 = yes, 0 = no)', minValue: 0, maxValue: 1, defaultValue: 1, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Left Length', description: 'Left length in length units', minValue: 1, maxValue: 32768, defaultValue: 3, type: 'word', byteOffset: 0, isTrack: true },
      { index: 2, name: 'Right Length', description: 'Right length in length units', minValue: 1, maxValue: 32768, defaultValue: 3, type: 'word', byteOffset: 2, isTrack: true },
      { index: 3, name: 'Length Unit', description: 'Length unit (0 = tick (default), 1 = ms, 2 = sample, 3 = 256th of tick)', minValue: 0, maxValue: 3, defaultValue: 0, type: 'byte', byteOffset: 4, isTrack: true },
      { index: 4, name: 'Feedback', description: 'Feedback (00 = -100%, 40=0%, 80 = 100%)', minValue: 0, maxValue: 128, defaultValue: 96, type: 'byte', byteOffset: 5, isTrack: true },
      { index: 5, name: 'Wet Out', description: 'Wet out (00 = 0%, 80 = 100%)', minValue: 0, maxValue: 128, defaultValue: 48, type: 'byte', byteOffset: 6, isTrack: true },
    ],
  },
  [BuzzmachineType.JESKOLA_FREEVERB]: {
    name: 'Jeskola Freeverb',
    shortName: 'Freeverb',
    author: 'Jeskola',
    type: 'effect',
    parameters: [
      { index: 0, name: 'RevTime', description: 'Reverb time', minValue: 0, maxValue: 127, defaultValue: 40, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'HiDamp', description: 'High frequency damping', minValue: 0, maxValue: 127, defaultValue: 50, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'PreDelay', description: 'Pre-delay', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'LowCut', description: 'Low cut frequency', minValue: 0, maxValue: 127, defaultValue: 0, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'HiCut', description: 'High cut frequency', minValue: 0, maxValue: 127, defaultValue: 127, type: 'byte', byteOffset: 4 },
      { index: 5, name: 'RevOut', description: 'Reverb output level', minValue: 0, maxValue: 127, defaultValue: 80, type: 'byte', byteOffset: 5 },
      { index: 6, name: 'DryOut', description: 'Dry output level', minValue: 0, maxValue: 127, defaultValue: 127, type: 'byte', byteOffset: 6 },
    ],
  },
  [BuzzmachineType.FSM_PANZERDELAY]: {
    name: 'FSM PanzerDelay',
    shortName: 'PanzerDelay',
    author: 'FSM',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Dry Level', description: 'Dry amp [dB]', minValue: 0, maxValue: 240, defaultValue: 240, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Dry Left Pan', description: 'Dry left channel pan', minValue: 0, maxValue: 240, defaultValue: 0, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Dry Right Pan', description: 'Dry right channel pan', minValue: 0, maxValue: 240, defaultValue: 240, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Delay Unit', description: 'Delay unit', minValue: 0, maxValue: 3, defaultValue: 0, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'Filter Type', description: 'Filter type', minValue: 0, maxValue: 3, defaultValue: 0, type: 'byte', byteOffset: 4 },
      { index: 5, name: 'Cutoff', description: 'Cutoff frequency', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 5 },
      { index: 6, name: 'Resonance', description: 'Resonance', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 6 },
      { index: 7, name: 'Left Delay Length', description: 'Length of the left delay line', minValue: 1, maxValue: 20000, defaultValue: 3, type: 'word', byteOffset: 0, isTrack: true },
      { index: 8, name: 'Right Delay Length', description: 'Length of the right delay line', minValue: 1, maxValue: 20000, defaultValue: 3, type: 'word', byteOffset: 2, isTrack: true },
      { index: 9, name: 'Tap Level', description: 'Tap Amp Position', minValue: 0, maxValue: 240, defaultValue: 240, type: 'byte', byteOffset: 4, isTrack: true },
      { index: 10, name: 'Wet Left Pan', description: 'Tap left channel pan position', minValue: 0, maxValue: 240, defaultValue: 240, type: 'byte', byteOffset: 5, isTrack: true },
      { index: 11, name: 'Wet Right Pan', description: 'Tap right channel pan position', minValue: 0, maxValue: 240, defaultValue: 0, type: 'byte', byteOffset: 6, isTrack: true },
      { index: 12, name: 'Feedback Level', description: 'FB Amplitude', minValue: 0, maxValue: 239, defaultValue: 150, type: 'byte', byteOffset: 7, isTrack: true },
      { index: 13, name: 'Feedback Ping Pong', description: 'Reverse channels in feedback', minValue: 0, maxValue: 1, defaultValue: 0, type: 'byte', byteOffset: 8, isTrack: true },
      { index: 14, name: 'Feedback Spread', description: 'Stereo spread in feedback', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 9, isTrack: true },
    ],
  },
  // Chorus/Modulation
  [BuzzmachineType.FSM_CHORUS]: {
    name: 'FSM Chorus',
    shortName: 'Chorus',
    author: 'FSM',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Dry Out', description: 'Dry output level', minValue: 0, maxValue: 240, defaultValue: 240, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Min Delay', description: 'Minimum delay', minValue: 1, maxValue: 100, defaultValue: 20, type: 'byte', byteOffset: 0, isTrack: true },
      { index: 2, name: 'Modulation', description: 'Modulation depth', minValue: 1, maxValue: 100, defaultValue: 30, type: 'byte', byteOffset: 1, isTrack: true },
      { index: 3, name: 'LFO Rate', description: 'LFO rate', minValue: 0, maxValue: 240, defaultValue: 150, type: 'byte', byteOffset: 2, isTrack: true },
      { index: 4, name: 'Wet Out', description: 'Wet output level', minValue: 0, maxValue: 240, defaultValue: 240, type: 'byte', byteOffset: 3, isTrack: true },
      { index: 5, name: 'Feedback', description: 'Feedback amount', minValue: 0, maxValue: 128, defaultValue: 64, type: 'byte', byteOffset: 4, isTrack: true },
    ],
  },
  [BuzzmachineType.FSM_CHORUS2]: {
    name: 'FSM Chorus2',
    shortName: 'Chorus2',
    author: 'FSM',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Min Delay', description: 'Minimum delay', minValue: 0, maxValue: 240, defaultValue: 80, type: 'byte', byteOffset: 0, isTrack: true },
      { index: 1, name: 'Mod Depth', description: 'Modulation depth', minValue: 0, maxValue: 240, defaultValue: 90, type: 'byte', byteOffset: 1, isTrack: true },
      { index: 2, name: 'Mod Rate', description: 'Modulation rate', minValue: 0, maxValue: 240, defaultValue: 60, type: 'byte', byteOffset: 2, isTrack: true },
      { index: 3, name: 'Fatness', description: 'Fatness (1-6)', minValue: 1, maxValue: 6, defaultValue: 3, type: 'byte', byteOffset: 3, isTrack: true },
      { index: 4, name: 'Stereo', description: 'Stereo width', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 4, isTrack: true },
    ],
  },
  [BuzzmachineType.WHITENOISE_WHITECHORUS]: {
    name: 'WhiteNoise WhiteChorus',
    shortName: 'WhiteChorus',
    author: 'WhiteNoise',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Voices', description: 'Number of voices (1-3)', minValue: 1, maxValue: 3, defaultValue: 1, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'LFO Shape', description: 'LFO waveform shape (0-1)', minValue: 0, maxValue: 1, defaultValue: 0, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Min Delay', description: 'Minimum delay', minValue: 0, maxValue: 200, defaultValue: 1, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Delay Mod', description: 'Delay modulation', minValue: 0, maxValue: 200, defaultValue: 5, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'Rate', description: 'LFO rate', minValue: 0, maxValue: 127, defaultValue: 10, type: 'byte', byteOffset: 4 },
      { index: 5, name: 'Phase Diff', description: 'Phase difference', minValue: 1, maxValue: 23, defaultValue: 3, type: 'byte', byteOffset: 5 },
      { index: 6, name: 'Stereo Phase', description: 'Stereo phase offset', minValue: 0, maxValue: 23, defaultValue: 6, type: 'byte', byteOffset: 6 },
      { index: 7, name: 'Delay Spread', description: 'Delay spread', minValue: 0, maxValue: 10, defaultValue: 0, type: 'byte', byteOffset: 7 },
      { index: 8, name: 'Feedback', description: 'Feedback amount', minValue: 1, maxValue: 199, defaultValue: 150, type: 'byte', byteOffset: 8 },
      { index: 9, name: 'Mix', description: 'Dry/wet mix', minValue: 0, maxValue: 127, defaultValue: 64, type: 'byte', byteOffset: 9 },
    ],
  },
  [BuzzmachineType.BIGYO_FREQUENCYSHIFTER]: {
    name: 'Bigyo FrequencyShifter',
    shortName: 'FreqShift',
    author: 'Bigyo',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Frequency', description: 'Shift frequency', minValue: 0, maxValue: 65534, defaultValue: 0, type: 'word', byteOffset: 0 },
      { index: 1, name: 'Left Direction', description: 'Left channel direction (0-2)', minValue: 0, maxValue: 2, defaultValue: 0, type: 'byte', byteOffset: 2 },
      { index: 2, name: 'Right Direction', description: 'Right channel direction (0-2)', minValue: 0, maxValue: 2, defaultValue: 0, type: 'byte', byteOffset: 3 },
    ],
  },
  // Dynamics
  [BuzzmachineType.GEONIK_COMPRESSOR]: {
    name: 'Geonik Compressor',
    shortName: 'Compressor',
    author: 'Geonik',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Threshold', description: 'Compressor threshold', minValue: 0, maxValue: 128, defaultValue: 92, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Ratio', description: 'Compression ratio', minValue: 0, maxValue: 240, defaultValue: 20, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Attack', description: 'Attack time', minValue: 5, maxValue: 8000, defaultValue: 10, type: 'word', byteOffset: 2 },
      { index: 3, name: 'Release', description: 'Release time', minValue: 30, maxValue: 8000, defaultValue: 2000, type: 'word', byteOffset: 4 },
      { index: 4, name: 'Gain', description: 'Makeup gain', minValue: 0, maxValue: 128, defaultValue: 6, type: 'byte', byteOffset: 6 },
    ],
  },
  [BuzzmachineType.LD_SLIMIT]: {
    name: 'Ld SLimit',
    shortName: 'SLimit',
    author: 'Ld',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Bypass', description: 'Bypass', minValue: 0, maxValue: 1, defaultValue: 0, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Input Gain', description: 'Input Gain', minValue: 0, maxValue: 128, defaultValue: 128, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Threshold', description: 'Threshold', minValue: 0, maxValue: 128, defaultValue: 128, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Output', description: 'Output', minValue: 0, maxValue: 128, defaultValue: 128, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'Release', description: 'Release', minValue: 0, maxValue: 128, defaultValue: 32, type: 'byte', byteOffset: 4 },
    ],
  },
  [BuzzmachineType.OOMEK_EXCITER]: {
    name: 'Oomek Exciter',
    shortName: 'Exciter',
    author: 'Oomek',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Drive', description: 'Exciter drive', minValue: 1, maxValue: 240, defaultValue: 60, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Pre Cut', description: 'Pre-filter cutoff', minValue: 1, maxValue: 239, defaultValue: 128, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Post Cut', description: 'Post-filter cutoff', minValue: 1, maxValue: 239, defaultValue: 60, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Amount', description: 'Exciter amount', minValue: 0, maxValue: 240, defaultValue: 60, type: 'byte', byteOffset: 3 },
    ],
  },
  [BuzzmachineType.OOMEK_MASTERIZER]: {
    name: 'Oomek Masterizer',
    shortName: 'Masterizer',
    author: 'Oomek',
    type: 'master',
    parameters: [
      { index: 0, name: 'Input Gain', description: 'Input gain', minValue: 0, maxValue: 240, defaultValue: 60, type: 'byte', byteOffset: 0 },
      { index: 1, name: 'Threshold Lo', description: 'Low band threshold', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Threshold Mid', description: 'Mid band threshold', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Threshold Hi', description: 'High band threshold', minValue: 0, maxValue: 240, defaultValue: 120, type: 'byte', byteOffset: 3 },
      { index: 4, name: 'Decay Lo', description: 'Low band decay', minValue: 10, maxValue: 240, defaultValue: 50, type: 'byte', byteOffset: 4 },
      { index: 5, name: 'Decay Mid', description: 'Mid band decay', minValue: 10, maxValue: 240, defaultValue: 50, type: 'byte', byteOffset: 5 },
      { index: 6, name: 'Decay Hi', description: 'High band decay', minValue: 10, maxValue: 240, defaultValue: 50, type: 'byte', byteOffset: 6 },
      { index: 7, name: 'Lo|Mid Split', description: 'Low/mid crossover', minValue: 2, maxValue: 112, defaultValue: 17, type: 'byte', byteOffset: 7 },
      { index: 8, name: 'Mid|Hi Split', description: 'Mid/high crossover', minValue: 0, maxValue: 240, defaultValue: 18, type: 'byte', byteOffset: 8 },
      { index: 9, name: 'Knee', description: 'Compressor knee', minValue: 0, maxValue: 32, defaultValue: 16, type: 'byte', byteOffset: 9 },
    ],
  },
  [BuzzmachineType.DEDACODE_STEREOGAIN]: {
    name: 'DedaCode StereoGain',
    shortName: 'StereoGain',
    author: 'DedaCode',
    type: 'effect',
    parameters: [
      { index: 0, name: 'Volume', description: 'Volume', minValue: 0, maxValue: 600, defaultValue: 100, type: 'word', byteOffset: 0 },
      { index: 1, name: 'Right', description: 'Right', minValue: 0, maxValue: 100, defaultValue: 100, type: 'byte', byteOffset: 2 },
      { index: 2, name: 'Left', description: 'Left', minValue: 0, maxValue: 100, defaultValue: 100, type: 'byte', byteOffset: 3 },
      { index: 3, name: 'Bypass', description: 'ByPass', minValue: 0, maxValue: 1, defaultValue: 0, type: 'byte', byteOffset: 4 },
    ],
  },
  // Additional generators
  [BuzzmachineType.CYANPHASE_DTMF]: {
    name: 'CyanPhase DTMF',
    shortName: 'DTMF',
    author: 'CyanPhase',
    type: 'generator',
    parameters: [
      { index: 1, name: 'Sustain', description: 'Sustain', minValue: 0, maxValue: 254, defaultValue: 40, type: 'byte', byteOffset: 1 },
      { index: 2, name: 'Twist', description: 'Twist in dB', minValue: 0, maxValue: 40, defaultValue: 0, type: 'byte', byteOffset: 2 },
      { index: 3, name: 'Volume', description: 'Volume', minValue: 0, maxValue: 254, defaultValue: 192, type: 'byte', byteOffset: 3 },
    ],
  },
  [BuzzmachineType.ELENZIL_FREQUENCYBOMB]: {
    name: 'Elenzil FrequencyBomb',
    shortName: 'FreqBomb',
    author: 'Elenzil',
    type: 'generator',
    parameters: [
      { index: 1, name: 'LFO Period', description: 'LFO Period (Seconds / 100)', minValue: 1, maxValue: 65534, defaultValue: 1000, type: 'word', byteOffset: 2, isTrack: true },
      { index: 2, name: 'LFO Amount', description: 'LFO Amount (Hz x 1000)', minValue: 1, maxValue: 65534, defaultValue: 1, type: 'word', byteOffset: 4, isTrack: true },
      { index: 3, name: 'Wave', description: 'Wave (0 = sine, 1 = saw, 2 = square 3 = triangle, 4 = noise)', minValue: 0, maxValue: 4, defaultValue: 0, type: 'byte', byteOffset: 6, isTrack: true },
    ],
  },
};

/**
 * Singleton engine for managing buzzmachine WASM modules
 */
export class BuzzmachineEngine {
  private static instance: BuzzmachineEngine | null = null;

  /**
   * The worklet module is registered PER AudioContext: a node can only be
   * built on a context whose AudioWorkletGlobalScope loaded it. One global
   * "loaded" flag let a node be created on another context and fail with
   * "buzzmachine-processor is not defined in AudioWorkletGlobalScope"
   * (2026-09-29).
   */
  private loadedContexts = new WeakMap<BaseAudioContext, Promise<void>>();
  public workletNode: AudioWorkletNode | null = null;
  /** The context the most recent node was built on. */
  public nativeContext: AudioContext | null = null;

  private constructor() {}

  public static getInstance(): BuzzmachineEngine {
    if (!BuzzmachineEngine.instance) {
      BuzzmachineEngine.instance = new BuzzmachineEngine();
    }
    return BuzzmachineEngine.instance;
  }

  /** The native AudioContext behind a Tone.js wrapper or a native context. */
  private static nativeOf(context: AudioContext): AudioContext {
    const ctx = context as unknown as Record<string, unknown>;
    return (ctx.rawContext || ctx._context || getNativeContext(context)) as AudioContext;
  }

  /**
   * Register the Buzzmachine worklet on this context (once per context).
   */
  public async init(context: AudioContext): Promise<void> {
    const nativeCtx = BuzzmachineEngine.nativeOf(context);
    if (!nativeCtx || !nativeCtx.audioWorklet) {
      throw new Error('AudioWorklet not available on this context');
    }
    let loading = this.loadedContexts.get(nativeCtx);
    if (!loading) {
      loading = this.doInit(nativeCtx);
      this.loadedContexts.set(nativeCtx, loading);
      // A failed load (context not running yet) may be retried later.
      loading.catch(() => this.loadedContexts.delete(nativeCtx));
    }
    return loading;
  }

  private async doInit(nativeCtx: AudioContext): Promise<void> {
    // Ensure context is running - try to resume, then wait up to 2s
    if (nativeCtx.state !== 'running') {
      try { await nativeCtx.resume(); } catch { /* ignore */ }
      if ((nativeCtx.state as string) !== 'running') {
        const started = await Promise.race([
          new Promise<boolean>((resolve) => {
            const check = () => {
              if (nativeCtx.state === 'running') resolve(true);
              else setTimeout(check, 100);
            };
            setTimeout(check, 100);
          }),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000))
        ]);
        if (!started) {
          throw new Error(`AudioContext not running (state: ${nativeCtx.state}) — user gesture required`);
        }
      }
    }

    // Register AudioWorklet module (use BASE_URL for GitHub Pages compatibility)
    const baseUrl = import.meta.env.BASE_URL || '/';
    await addWorkletModule(nativeCtx, `${baseUrl}Buzzmachine.worklet.js?v=${Date.now()}`);
    console.log('[BuzzmachineEngine] AudioWorklet registered');
  }

  /**
   * Whether the worklet is registered on this context.
   */
  public isInitialized(context?: AudioContext): boolean {
    return !!context && this.loadedContexts.has(BuzzmachineEngine.nativeOf(context));
  }

  /**
   * Create an AudioWorkletNode for a specific buzzmachine type
   */
  public async createMachineNode(
    context: AudioContext,
    machineType: BuzzmachineType
  ): Promise<AudioWorkletNode> {
    // The node is built on the context the worklet was registered on.
    await this.init(context);
    const nativeCtx = BuzzmachineEngine.nativeOf(context);
    this.nativeContext = nativeCtx;
    const workletNode = new AudioWorkletNode(nativeCtx, 'buzzmachine-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });

    // Load WASM module into worklet
    await this.loadMachineWasm(workletNode, machineType);

    return workletNode;
  }

  /**
   * Load WASM module for a specific machine type
   */
  private async loadMachineWasm(
    workletNode: AudioWorkletNode,
    machineType: BuzzmachineType
  ): Promise<void> {
    const machineFile = this.getMachineFilename(machineType);

    // Fetch JS and WASM files (use BASE_URL for GitHub Pages compatibility)
    const baseUrl = import.meta.env.BASE_URL || '/';
    const [jsResponse, wasmResponse] = await Promise.all([
      fetch(`${baseUrl}buzzmachines/${machineFile}.js`),
      fetch(`${baseUrl}buzzmachines/${machineFile}.wasm`),
    ]);

    if (!jsResponse.ok || !wasmResponse.ok) {
      throw new Error(`Failed to load buzzmachine: ${machineType}`);
    }

    const jsCode = await jsResponse.text();
    const wasmBinary = await wasmResponse.arrayBuffer();

    // Send to worklet
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Buzzmachine init timeout'));
      }, 15000);

      workletNode.port.onmessage = (event) => {
        if (event.data.type === 'initialized') {
          clearTimeout(timeout);
          console.log(`[BuzzmachineEngine] ${machineType} initialized`);
          resolve();
        } else if (event.data.type === 'error') {
          clearTimeout(timeout);
          reject(new Error(event.data.error));
        }
      };

      // Build param layout from BUZZMACHINE_INFO so the worklet uses correct byte offsets
      const info = BUZZMACHINE_INFO[machineType as BuzzmachineType];
      const paramLayout = info?.parameters?.map(p => ({
        index: p.index,
        defaultValue: p.defaultValue,
        byteOffset: p.byteOffset,
        size: p.type === 'word' ? 2 : 1,
        isTrack: p.isTrack ?? false,
      })) ?? [];

      workletNode.port.postMessage({
        type: 'init',
        wasmBinary,
        jsCode,
        machineType,
        paramLayout,
      });
    });
  }

  /**
   * Get filename for a machine type
   */
  private getMachineFilename(machineType: BuzzmachineType): string {
    const filenameMap: Record<BuzzmachineType, string> = {
      // Distortion/Saturation
      [BuzzmachineType.ARGURU_DISTORTION]: 'Arguru_Distortion',
      [BuzzmachineType.ELAK_DIST2]: 'Elak_Dist2',
      [BuzzmachineType.JESKOLA_DISTORTION]: 'Jeskola_Distortion',
      [BuzzmachineType.GEONIK_OVERDRIVE]: 'Geonik_Overdrive',
      [BuzzmachineType.GRAUE_SOFTSAT]: 'Graue_SoftSat',
      [BuzzmachineType.WHITENOISE_STEREODIST]: 'WhiteNoise_StereoDist',
      // Filters
      [BuzzmachineType.ELAK_SVF]: 'Elak_SVF',
      [BuzzmachineType.CYANPHASE_NOTCH]: 'CyanPhase_Notch',
      [BuzzmachineType.Q_ZFILTER]: 'Q_Zfilter',
      [BuzzmachineType.FSM_PHILTA]: 'FSM_Philta',
      // Delay/Reverb
      [BuzzmachineType.JESKOLA_DELAY]: 'Jeskola_Delay',
      [BuzzmachineType.JESKOLA_CROSSDELAY]: 'Jeskola_CrossDelay',
      [BuzzmachineType.JESKOLA_FREEVERB]: 'Jeskola_Freeverb',
      [BuzzmachineType.FSM_PANZERDELAY]: 'FSM_PanzerDelay',
      // Chorus/Modulation
      [BuzzmachineType.FSM_CHORUS]: 'FSM_Chorus',
      [BuzzmachineType.FSM_CHORUS2]: 'FSM_Chorus2',
      [BuzzmachineType.WHITENOISE_WHITECHORUS]: 'WhiteNoise_WhiteChorus',
      [BuzzmachineType.BIGYO_FREQUENCYSHIFTER]: 'Bigyo_FrequencyShifter',
      // Dynamics
      [BuzzmachineType.GEONIK_COMPRESSOR]: 'Geonik_Compressor',
      [BuzzmachineType.LD_SLIMIT]: 'Ld_SLimit',
      [BuzzmachineType.OOMEK_EXCITER]: 'Oomek_Exciter',
      [BuzzmachineType.OOMEK_MASTERIZER]: 'Oomek_Masterizer',
      [BuzzmachineType.DEDACODE_STEREOGAIN]: 'DedaCode_StereoGain',
      // Generators
      [BuzzmachineType.FSM_KICK]: 'FSM_Kick',
      [BuzzmachineType.FSM_KICKXP]: 'FSM_KickXP',
      [BuzzmachineType.JESKOLA_TRILOK]: 'Jeskola_Trilok',
      [BuzzmachineType.JESKOLA_NOISE]: 'Jeskola_Noise',
      [BuzzmachineType.OOMEK_AGGRESSOR]: 'Oomek_Aggressor',
      [BuzzmachineType.OOMEK_AGGRESSOR_DF]: 'Oomek_Aggressor_DF',
      [BuzzmachineType.MADBRAIN_4FM2F]: 'MadBrain_4FM2F',
      [BuzzmachineType.MADBRAIN_DYNAMITE6]: 'MadBrain_Dynamite6',
      [BuzzmachineType.MAKK_M3]: 'Makk_M3',
      [BuzzmachineType.MAKK_M4]: 'Makk_M4',
      [BuzzmachineType.CYANPHASE_DTMF]: 'CyanPhase_DTMF',
      [BuzzmachineType.ELENZIL_FREQUENCYBOMB]: 'Elenzil_FrequencyBomb',
    };

    const filename = filenameMap[machineType];
    if (!filename) {
      throw new Error(`Unknown machine type: ${machineType}`);
    }
    return filename;
  }

  /**
   * Set a parameter value on a machine
   */
  public setParameter(
    workletNode: AudioWorkletNode,
    paramIndex: number,
    value: number
  ): void {
    workletNode.port.postMessage({
      type: 'setParameter',
      paramIndex,
      paramValue: value,
    });
  }

  /**
   * Stop a machine (release all notes)
   */
  public stop(workletNode: AudioWorkletNode): void {
    workletNode.port.postMessage({
      type: 'stop',
    });
  }

  /**
   * Get machine info
   */
  public getMachineInfo(machineType: BuzzmachineType): BuzzmachineInfo {
    return BUZZMACHINE_INFO[machineType];
  }
}
