/**
 * ZynAddSubFXSynth.ts - ZynAddSubFX WASM engine for DEViLBOX
 *
 * Features:
 * - ADDsynth: 4 voices with waveform, volume, detune
 * - SUBsynth: subtractive synthesis with harmonics
 * - PADsynth: pad synthesis with bandwidth control
 * - Global filter with ADSR envelope
 * - Amp envelope (ADSR)
 * - Effects: reverb, chorus, distortion, EQ
 * - ~70 parameters
 */

import { controlNumber } from '@/utils/controlNumber';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { WasmVoiceHub, registerVoiceHub } from '@/engine/voiceStatus/wasmVoiceStatus';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';

export const ZynAddSubFXParam = {
  // ADDsynth (0-19)
  ADD_ENABLE: 0, ADD_VOLUME: 1, ADD_PANNING: 2, ADD_DETUNE: 3, ADD_OCTAVE: 4,
  ADD_V1_WAVE: 5, ADD_V1_VOLUME: 6, ADD_V1_DETUNE: 7,
  ADD_V2_WAVE: 8, ADD_V2_VOLUME: 9, ADD_V2_DETUNE: 10, ADD_V2_OCTAVE: 11,
  ADD_V3_WAVE: 12, ADD_V3_VOLUME: 13, ADD_V3_DETUNE: 14, ADD_V3_OCTAVE: 15,
  ADD_V4_WAVE: 16, ADD_V4_VOLUME: 17, ADD_V4_DETUNE: 18, ADD_V4_OCTAVE: 19,
  // SUBsynth (20-34)
  SUB_ENABLE: 20, SUB_VOLUME: 21, SUB_PANNING: 22, SUB_OCTAVE: 23, SUB_DETUNE: 24,
  SUB_BANDWIDTH: 25, SUB_BANDWIDTH_SCALE: 26,
  SUB_NUM_HARMONICS: 27, SUB_MAG_TYPE: 28,
  SUB_HARM_1: 29, SUB_HARM_2: 30, SUB_HARM_3: 31, SUB_HARM_4: 32, SUB_HARM_5: 33, SUB_HARM_6: 34,
  // PADsynth (35-44)
  PAD_ENABLE: 35, PAD_VOLUME: 36, PAD_PANNING: 37,
  PAD_BANDWIDTH: 38, PAD_BANDWIDTH_SCALE: 39,
  PAD_PROFILE_WIDTH: 40, PAD_PROFILE_STRETCH: 41,
  PAD_OCTAVE: 42, PAD_DETUNE: 43, PAD_QUALITY: 44,
  // Global filter (45-54)
  FILTER_TYPE: 45, FILTER_CUTOFF: 46, FILTER_RESONANCE: 47,
  FILTER_ENV_AMOUNT: 48, FILTER_VELOCITY: 49,
  FILTER_ATTACK: 50, FILTER_DECAY: 51, FILTER_SUSTAIN: 52, FILTER_RELEASE: 53,
  FILTER_KEY_TRACK: 54,
  // Amp envelope (55-58)
  AMP_ATTACK: 55, AMP_DECAY: 56, AMP_SUSTAIN: 57, AMP_RELEASE: 58,
  // Effects (59-69)
  REVERB_WET: 59, REVERB_SIZE: 60, REVERB_DAMP: 61,
  CHORUS_WET: 62, CHORUS_RATE: 63, CHORUS_DEPTH: 64,
  DISTORTION_WET: 65, DISTORTION_DRIVE: 66, DISTORTION_TYPE: 67,
  EQ_LOW: 68, EQ_HIGH: 69,
} as const;

export const ZYNADDSUBFX_PARAM_NAMES: Record<number, string> = {
  0: 'ADD Enable', 1: 'ADD Volume', 2: 'ADD Pan', 3: 'ADD Detune', 4: 'ADD Octave',
  5: 'V1 Wave', 6: 'V1 Volume', 7: 'V1 Detune',
  8: 'V2 Wave', 9: 'V2 Volume', 10: 'V2 Detune', 11: 'V2 Octave',
  12: 'V3 Wave', 13: 'V3 Volume', 14: 'V3 Detune', 15: 'V3 Octave',
  16: 'V4 Wave', 17: 'V4 Volume', 18: 'V4 Detune', 19: 'V4 Octave',
  20: 'SUB Enable', 21: 'SUB Volume', 22: 'SUB Pan', 23: 'SUB Octave', 24: 'SUB Detune',
  25: 'SUB Bandwidth', 26: 'SUB BW Scale',
  27: 'SUB Filter Stages', 28: 'SUB Mag Type',
  29: 'Harm 1', 30: 'Harm 2', 31: 'Harm 3', 32: 'Harm 4', 33: 'Harm 5', 34: 'Harm 6',
  35: 'PAD Enable', 36: 'PAD Volume', 37: 'PAD Pan',
  38: 'PAD Bandwidth', 39: 'PAD BW Scale',
  40: 'PAD Profile W', 41: 'PAD Stretch',
  42: 'PAD Octave', 43: 'PAD Detune', 44: 'PAD Quality',
  45: 'Filter Type', 46: 'Cutoff', 47: 'Resonance',
  48: 'Filt Env', 49: 'Filt Vel',
  50: 'Filt Atk', 51: 'Filt Dec', 52: 'Filt Sus', 53: 'Filt Rel',
  54: 'Key Track',
  55: 'Amp Atk', 56: 'Amp Dec', 57: 'Amp Sus', 58: 'Amp Rel',
  59: 'Reverb', 60: 'Reverb Preset', 61: 'Rev Damp',
  62: 'Chorus Type', 63: 'Chorus Preset', 64: 'Chr Depth',
  65: 'Distortion Type', 66: 'Distortion Preset', 67: 'Dist Type',
  68: 'EQ Low', 69: 'EQ High',
};

export interface ZynAddSubFXConfig {
  // ADDsynth
  addEnable?: number;       // 0/1
  addVolume?: number;       // 0-1
  addPanning?: number;      // -1 to 1
  addDetune?: number;       // -1 to 1
  addOctave?: number;       // -4 to 4
  addVoice1Wave?: number;   // OscilGen base function index 0-15: sine, triangle, pulse, saw, power, gauss, diode, ... (ZYN_BASE_FUNCTIONS)
  addVoice1Volume?: number; // 0-1
  addVoice1Detune?: number; // -1 to 1
  addVoice2Wave?: number;
  addVoice2Volume?: number;
  addVoice2Detune?: number;
  addVoice2Octave?: number; // -4 to 4
  addVoice3Wave?: number;
  addVoice3Volume?: number;
  addVoice3Detune?: number;
  addVoice3Octave?: number;
  addVoice4Wave?: number;
  addVoice4Volume?: number;
  addVoice4Detune?: number;
  addVoice4Octave?: number;
  // SUBsynth
  subEnable?: number;           // 0/1
  subVolume?: number;           // 0-1
  subPanning?: number;          // -1 to 1
  subOctave?: number;           // -4 to 4
  subDetune?: number;           // -1 to 1
  subBandwidth?: number;        // 0-1
  subBandwidthScale?: number;   // 0-1
  subNumHarmonics?: number;     // number of filter stages, 1-5 (songs from before schema 38 hold up to 127)
  subMagType?: number;          // 0-3: linear/dB/-40dB/-60dB
  subHarmonic1?: number;        // 0-1
  subHarmonic2?: number;
  subHarmonic3?: number;
  subHarmonic4?: number;
  subHarmonic5?: number;
  subHarmonic6?: number;
  // PADsynth
  padEnable?: number;           // 0/1
  padVolume?: number;           // 0-1
  padPanning?: number;          // -1 to 1
  padBandwidth?: number;        // 0-1
  padBandwidthScale?: number;   // 0-1
  padProfileWidth?: number;     // 0-1
  padProfileStretch?: number;   // 0-1
  padOctave?: number;           // -4 to 4
  padDetune?: number;           // -1 to 1
  padQuality?: number;          // 0-3
  // Global filter
  filterType?: number;          // AnalogFilter type index: 0 LPF1, 1 HPF1, 2 LPF2, 3 HPF2, 4 BPF2, 5 NOTCH (6-8 peak and shelves need the gain, not exposed)
  filterCutoff?: number;        // 0-1
  filterResonance?: number;     // 0-1
  filterEnvAmount?: number;     // 0-1
  filterVelocity?: number;      // 0-1
  filterAttack?: number;        // 0-1
  filterDecay?: number;         // 0-1
  filterSustain?: number;       // 0-1
  filterRelease?: number;       // 0-1
  filterKeyTrack?: number;      // 0-1
  // Amp envelope
  ampAttack?: number;           // 0-1
  ampDecay?: number;            // 0-1
  ampSustain?: number;          // 0-1
  ampRelease?: number;          // 0-1
  // Effects
  reverbWet?: number;           // 0-1
  reverbSize?: number;          // 0-1
  reverbDamp?: number;          // 0-1
  chorusWet?: number;           // effect type of slot 1, times 7
  chorusRate?: number;          // effect preset of slot 1, times 7
  chorusDepth?: number;         // 0-1
  distortionWet?: number;       // 0-1
  distortionDrive?: number;     // 0-1
  distortionType?: number;      // 0-4
  eqLow?: number;               // 0-1
  eqHigh?: number;              // 0-1
}

export const DEFAULT_ZYNADDSUBFX: ZynAddSubFXConfig = {
  // ADDsynth: on, single sine voice
  addEnable: 1, addVolume: 0.8, addPanning: 0, addDetune: 0, addOctave: 0,
  addVoice1Wave: 0, addVoice1Volume: 1.0, addVoice1Detune: 0,
  addVoice2Wave: 0, addVoice2Volume: 0, addVoice2Detune: 0, addVoice2Octave: 0,
  addVoice3Wave: 0, addVoice3Volume: 0, addVoice3Detune: 0, addVoice3Octave: 0,
  addVoice4Wave: 0, addVoice4Volume: 0, addVoice4Detune: 0, addVoice4Octave: 0,
  // SUBsynth: off
  subEnable: 0, subVolume: 0.8, subPanning: 0, subOctave: 0, subDetune: 0,
  subBandwidth: 0.5, subBandwidthScale: 0.5,
  subNumHarmonics: 5, subMagType: 0,
  subHarmonic1: 1.0, subHarmonic2: 0.5, subHarmonic3: 0.3, subHarmonic4: 0.2, subHarmonic5: 0.1, subHarmonic6: 0.05,
  // PADsynth: off
  padEnable: 0, padVolume: 0.8, padPanning: 0,
  padBandwidth: 0.5, padBandwidthScale: 0.5,
  padProfileWidth: 0.5, padProfileStretch: 0.5,
  padOctave: 0, padDetune: 0, padQuality: 1,
  // Global filter: LP, open
  filterType: 0, filterCutoff: 0.8, filterResonance: 0.2,
  filterEnvAmount: 0, filterVelocity: 0.5,
  filterAttack: 0.01, filterDecay: 0.3, filterSustain: 0.7, filterRelease: 0.3,
  filterKeyTrack: 0.5,
  // Amp envelope
  ampAttack: 0.01, ampDecay: 0.1, ampSustain: 1.0, ampRelease: 0.5,
  // Effects: all dry
  reverbWet: 0, reverbSize: 0.5, reverbDamp: 0.5,
  chorusWet: 0, chorusRate: 0, chorusDepth: 0.3,
  distortionWet: 0, distortionDrive: 0.3, distortionType: 0,
  eqLow: 0.5, eqHigh: 0.5,
};

/**
 * XML preset files extracted from ZynAddSubFX instrument banks.
 * These are loaded natively by ZynAddSubFX's own XML parser — no parameter mapping needed.
 * Maps display name → filename in public/zynaddsubfx/presets/
 */
export const ZYNADDSUBFX_XML_PRESETS: Record<string, string> = {
  // ADDsynth
  'Saw Lead': 'saw-lead.xml',
  'Bass 1': 'bass-1.xml',
  'Analog Bass': 'bass-analog.xml',
  'Organ': 'organ-1.xml',
  'FM Trumpet': 'brass-fm.xml',
  'Plucked': 'plucked-1.xml',
  'Strings': 'strings-saw.xml',
  'Flute': 'flute.xml',
  'Choir': 'choir.xml',
  'Arpeggio': 'arpeggio.xml',
  'Space Synth': 'space-synth.xml',
  'Analog Pad': 'analog-pad.xml',
  // SUBsynth
  'Sine Pad': 'sine-pad.xml',
  'Wind': 'wind.xml',
  'Sub Noise': 'sub-noise.xml',
  // ADD+SUB combos
  'Voiced Saw': 'voiced-saw.xml',
  'Extreme': 'extreme.xml',
  // PADsynth
  'PAD Ronzio': 'pad-ronzio.xml',
  'PAD Asteroide': 'pad-asteroide.xml',
  'PAD Beep': 'pad-beep.xml',
};

/**
 * PAD volume a new instrument starts with: 7 dB (11 Zyn volume steps of 0.625 dB) under DEFAULT_ZYNADDSUBFX.
 * The default stays 0.8 because that is what a saved song without a stored PAD volume sounds like.
 */
export const ZYN_START_PAD_VOLUME = 91 / 127;

/**
 * One of DEViLBOX's own sounds: the start values, the changes, and a level trim in dB that moves the three engine
 * volumes together (a Zyn volume step is 0.625 dB), so the balance between ADD, SUB and PAD stays as written.
 * The trims come from src/engine/__tests__/zynPresetLevels.test.ts, which holds every sound within 3 dB at C-4.
 */
const zynSound = (trimDb: number, changes: ZynAddSubFXConfig): ZynAddSubFXConfig => {
  const sound = { ...DEFAULT_ZYNADDSUBFX, padVolume: ZYN_START_PAD_VOLUME, ...changes };
  const trim = (volume = 0.8): number => Math.min(1, Math.max(0, volume + trimDb / (0.625 * 127)));
  return { ...sound, addVolume: trim(sound.addVolume), subVolume: trim(sound.subVolume), padVolume: trim(sound.padVolume) };
};
// Base functions by index (OscilGen): 0 sine, 1 triangle, 2 pulse, 3 saw, 7 absolute sine, 10 chirp, 12 Chebyshev, 13 square, 14 spike.
// Effect slot type = n / 7: 1 reverb, 2 echo, 3 chorus, 4 phaser, 5 alienwah, 6 distortion. Reverb preset = n / 7 (3 = Hall 1).
const PAD_ONLY: ZynAddSubFXConfig = { addEnable: 0, padEnable: 1 };
const SUB_ONLY: ZynAddSubFXConfig = { addEnable: 0, subEnable: 1 };
const HALL: ZynAddSubFXConfig = { reverbWet: 0.3, reverbSize: 3 / 7 };
const PLUCKED: ZynAddSubFXConfig = { ampAttack: 0, ampSustain: 0 };

/** DEViLBOX's own sounds (the reference source holds no instrument files). Names say what they are. */
const ZYN_OWN_PRESETS: Record<string, ZynAddSubFXConfig> = {
  // pads
  'Warm Pad': zynSound(-2.5, { ...PAD_ONLY, ...HALL, padBandwidth: 0.45, filterCutoff: 0.6, ampAttack: 0.45, ampRelease: 0.6 }),
  'Glass Pad': zynSound(-1.7, { padEnable: 1, padBandwidth: 0.25, padOctave: 1, addVoice1Volume: 0.5, ampAttack: 0.35, ampRelease: 0.55, ...HALL }),
  // strings
  'Wide Strings': zynSound(-2.4, {
    addVoice1Wave: 3, addVoice2Wave: 3, addVoice2Volume: 0.8, addVoice2Detune: 0.15, addVoice3Wave: 3, addVoice3Volume: 0.8, addVoice3Detune: -0.15,
    filterCutoff: 0.7, ampAttack: 0.3, ampRelease: 0.4, chorusWet: 3 / 7,
  }),
  'Slow Strings': zynSound(-3.5, { padEnable: 1, padBandwidth: 0.6, padBandwidthScale: 6 / 7, addVoice1Wave: 3, addVoice1Volume: 0.4, filterCutoff: 0.65, ampAttack: 0.5, ampRelease: 0.5 }),
  // choirs
  'Vowel Choir': zynSound(-3.2, { ...PAD_ONLY, ...HALL, padBandwidth: 0.5, filterType: 4, filterCutoff: 0.55, filterResonance: 0.45, ampAttack: 0.4, ampRelease: 0.5 }),
  'Dark Choir': zynSound(-4.7, {
    ...SUB_ONLY, padEnable: 1, padBandwidth: 0.55, subBandwidth: 0.35, subHarmonic2: 0.3, subHarmonic3: 0.6, subHarmonic4: 0.2, subHarmonic5: 0.4,
    filterCutoff: 0.5, ampAttack: 0.35, ampRelease: 0.5,
  }),
  // bells
  'Glass Bell': zynSound(1.7, {
    ...PLUCKED, ...HALL, addVoice2Volume: 0.5, addVoice2Octave: 2, addVoice2Detune: 0.3, addVoice3Volume: 0.3, addVoice3Octave: 3, addVoice3Detune: -0.2,
    filterCutoff: 1, ampDecay: 0.55, ampRelease: 0.55,
  }),
  'Tubular Bell': zynSound(0.5, {
    ...PLUCKED, addVoice1Wave: 7, addVoice2Volume: 0.6, addVoice2Octave: 1, addVoice2Detune: 0.45, addVoice3Wave: 14, addVoice3Volume: 0.3, addVoice3Octave: 2,
    filterCutoff: 0.9, ampDecay: 0.65, ampRelease: 0.6, reverbWet: 0.2, reverbSize: 0,
  }),
  // basses
  'Sub Bass': zynSound(1.8, { addOctave: -1, addVoice2Wave: 1, addVoice2Volume: 0.4, filterCutoff: 0.5, ampDecay: 0.4, ampSustain: 0.8, ampRelease: 0.2 }),
  'Saw Bass': zynSound(1.9, {
    addOctave: -1, addVoice1Wave: 3, filterType: 2, filterCutoff: 0.35, filterResonance: 0.45, filterEnvAmount: 0.6, filterDecay: 0.35, filterSustain: 0.2,
    ampDecay: 0.4, ampSustain: 0.7, ampRelease: 0.15,
  }),
  'Hollow Bass': zynSound(7.7, { ...SUB_ONLY, subOctave: -1, subBandwidth: 0.3, subHarmonic2: 0, subHarmonic3: 0.6, subHarmonic4: 0, subHarmonic5: 0.4, subHarmonic6: 0, ampDecay: 0.45, ampSustain: 0.6, ampRelease: 0.2 }),
  // leads
  'Bright Saw Lead': zynSound(3.1, { addVoice1Wave: 3, addVoice2Wave: 3, addVoice2Volume: 0.8, addVoice2Detune: 0.08, filterCutoff: 0.75, filterResonance: 0.3, ampSustain: 0.9, ampRelease: 0.25, chorusWet: 2 / 7 }),
  'Square Lead': zynSound(4.4, { addVoice1Wave: 13, addVoice2Wave: 13, addVoice2Volume: 0.3, addVoice2Octave: 1, filterCutoff: 0.8, ampSustain: 0.9, ampRelease: 0.2 }),
  'Chirp Lead': zynSound(1.1, { addVoice1Wave: 10, addVoice2Wave: 3, addVoice2Volume: 0.5, addVoice2Detune: 0.1, filterResonance: 0.5, filterEnvAmount: 0.5, filterCutoff: 0.6, ampRelease: 0.25 }),
  // organs
  'Drawbar Organ': zynSound(0.1, {
    addVoice2Volume: 0.7, addVoice2Octave: 1, addVoice3Volume: 0.5, addVoice3Octave: 2, addVoice4Volume: 0.8, addVoice4Octave: -1,
    filterCutoff: 1, ampAttack: 0, ampSustain: 1, ampRelease: 0.1,
  }),
  'Reed Organ': zynSound(0, { addVoice1Wave: 2, addVoice2Wave: 7, addVoice2Volume: 0.5, addVoice2Octave: 1, filterCutoff: 0.65, ampAttack: 0.05, ampRelease: 0.15, chorusWet: 3 / 7 }),
  // plucks
  'Saw Pluck': zynSound(5.2, { ...PLUCKED, addVoice1Wave: 3, filterType: 2, filterCutoff: 0.3, filterEnvAmount: 0.8, filterAttack: 0, filterDecay: 0.3, filterSustain: 0, ampDecay: 0.4, ampRelease: 0.3 }),
  'Harp Pluck': zynSound(2.4, { ...PLUCKED, ...HALL, addVoice1Wave: 1, addVoice2Volume: 0.5, addVoice2Octave: 1, ampDecay: 0.5, ampRelease: 0.45 }),
  'Blown Pluck': zynSound(5.3, { ...SUB_ONLY, ...PLUCKED, subBandwidth: 0.6, subHarmonic2: 0.8, subHarmonic3: 0.6, subHarmonic4: 0.5, subHarmonic5: 0.4, subHarmonic6: 0.3, ampDecay: 0.35, ampRelease: 0.3 }),
  // drones
  'Deep Drone': zynSound(-2.6, { ...SUB_ONLY, padEnable: 1, padOctave: -1, padBandwidth: 0.7, subOctave: -1, subBandwidth: 0.2, filterCutoff: 0.45, ampAttack: 0.5, ampRelease: 0.7 }),
  'Shimmer Drone': zynSound(-3.5, { padEnable: 1, padOctave: 1, padBandwidth: 0.7, padBandwidthScale: 3 / 7, addVoice1Volume: 0.5, ampAttack: 0.5, ampRelease: 0.7, chorusWet: 4 / 7 }),
  // effects
  'Storm Wind': zynSound(12, {
    ...SUB_ONLY, subBandwidth: 0.9, subHarmonic2: 1, subHarmonic3: 1, subHarmonic4: 1, subHarmonic5: 1, subHarmonic6: 1,
    filterType: 4, filterCutoff: 0.6, filterResonance: 0.4, ampAttack: 0.4, ampRelease: 0.5,
  }),
  'Alien Sweep': zynSound(-5.6, { addVoice1Wave: 10, addVoice2Wave: 9, addVoice2Volume: 0.6, addVoice2Detune: -0.2, filterCutoff: 0.4, filterEnvAmount: 1, filterAttack: 0.5, filterResonance: 0.5, chorusWet: 5 / 7 }),
  'Metal Hit': zynSound(2.5, { ...PLUCKED, ampSustain: 0.3, addVoice1Wave: 12, addVoice2Wave: 14, addVoice2Volume: 0.7, addVoice2Octave: 1, addVoice2Detune: 0.35, filterCutoff: 0.9, ampDecay: 0.5, ampRelease: 0.3, distortionWet: 6 / 7 }),
};

/**
 * Legacy flat presets kept for backward compatibility and as the "Init" default.
 * New presets should use XML (ZYNADDSUBFX_XML_PRESETS).
 */
export const ZYNADDSUBFX_PRESETS: Record<string, ZynAddSubFXConfig> = {
  'Init': { ...DEFAULT_ZYNADDSUBFX, padVolume: ZYN_START_PAD_VOLUME },
  ...ZYN_OWN_PRESETS,
};

const CONFIG_KEYS: (keyof ZynAddSubFXConfig)[] = [
  // ADDsynth (0-19)
  'addEnable', 'addVolume', 'addPanning', 'addDetune', 'addOctave',
  'addVoice1Wave', 'addVoice1Volume', 'addVoice1Detune',
  'addVoice2Wave', 'addVoice2Volume', 'addVoice2Detune', 'addVoice2Octave',
  'addVoice3Wave', 'addVoice3Volume', 'addVoice3Detune', 'addVoice3Octave',
  'addVoice4Wave', 'addVoice4Volume', 'addVoice4Detune', 'addVoice4Octave',
  // SUBsynth (20-34)
  'subEnable', 'subVolume', 'subPanning', 'subOctave', 'subDetune',
  'subBandwidth', 'subBandwidthScale',
  'subNumHarmonics', 'subMagType',
  'subHarmonic1', 'subHarmonic2', 'subHarmonic3', 'subHarmonic4', 'subHarmonic5', 'subHarmonic6',
  // PADsynth (35-44)
  'padEnable', 'padVolume', 'padPanning',
  'padBandwidth', 'padBandwidthScale',
  'padProfileWidth', 'padProfileStretch',
  'padOctave', 'padDetune', 'padQuality',
  // Global filter (45-54)
  'filterType', 'filterCutoff', 'filterResonance',
  'filterEnvAmount', 'filterVelocity',
  'filterAttack', 'filterDecay', 'filterSustain', 'filterRelease',
  'filterKeyTrack',
  // Amp envelope (55-58)
  'ampAttack', 'ampDecay', 'ampSustain', 'ampRelease',
  // Effects (59-69)
  'reverbWet', 'reverbSize', 'reverbDamp',
  'chorusWet', 'chorusRate', 'chorusDepth',
  'distortionWet', 'distortionDrive', 'distortionType',
  'eqLow', 'eqHigh',
];
/** The config keys in the engine's parameter order (index = row of the worklet's PARAM_MAP). */
export const ZYN_CONFIG_KEYS: readonly (keyof ZynAddSubFXConfig)[] = CONFIG_KEYS;

/** The worklet's read-back (config index -> value, see readAllParams) as config keys: the knobs of a loaded instrument document. */
export function configFromParams(params: Record<number, number>): Partial<ZynAddSubFXConfig> {
  const out: Record<string, number> = {};
  for (const [index, value] of Object.entries(params)) {
    const key = CONFIG_KEYS[Number(index)];
    if (key && typeof value === 'number' && Number.isFinite(value)) out[key] = value;
  }
  return out as Partial<ZynAddSubFXConfig>;
}

/** A knob step is 1/127; a smaller difference is float noise from the read-back, and resending it could reshape the preset. */
const CONFIG_EPSILON = 1e-4;

export class ZynAddSubFXSynthEngine implements DevilboxSynth {
  readonly name = 'ZynAddSubFXSynthEngine';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  /** Live voice report for the editor curves' markers (wasmVoiceStatus.ts). */
  readonly voiceHub = new WasmVoiceHub((m) => this._worklet?.port.postMessage(m));
  private readonly unregisterVoiceHub: () => void;
  private config: ZynAddSubFXConfig;
  private isInitialized = false;
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number }> = [];

  private _initPromise: Promise<void>;

  constructor(config: Partial<ZynAddSubFXConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_ZYNADDSUBFX, ...config };
    this.unregisterVoiceHub = registerVoiceHub('ZynAddSubFX', this.voiceHub);
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      await addWorkletModuleOnce(rawContext, `${baseUrl}zynaddsubfx/ZynAddSubFX.worklet.js`);

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}zynaddsubfx/ZynAddSubFX.wasm`),
        fetch(`${baseUrl}zynaddsubfx/ZynAddSubFX.js`)
      ]);

      if (!wasmResponse.ok) throw new Error(`Failed to load ZynAddSubFX.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load ZynAddSubFX.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([
        wasmResponse.arrayBuffer(),
        jsResponse.text()
      ]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}zynaddsubfx/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)')
        // Stub filesystem syscalls to return errors instead of aborting (FILESYSTEM=0)
        .replace(/function ___syscall_openat\([^)]*\)\s*\{[\s\S]*?abort\([\s\S]*?\);\s*\}/,
          'function ___syscall_openat(dirfd, path, flags, varargs) { return -44; }')
        // Stub _fd_write (printf/fprintf): HEAPU8 is null in worklet context.
        // Must return non-zero (WASI errno) so musl's stdio gives up instead of looping.
        // Returning 8 = WASI_ERRNO_BADF makes writev return -1, breaking the loop.
        .replace(/_fd_write\s*=\s*\(fd,iov,iovcnt,pnum\)\s*=>\s*\{[\s\S]*?HEAPU32\[pnum>>\d+\]\s*=\s*num;return\s+0\s*\}/,
          '_fd_write=(fd,iov,iovcnt,pnum)=>{return 8}');

      this._worklet = new AudioWorkletNode(rawContext, 'zynaddsubfx-processor', {
        outputChannelCount: [2],
        numberOfOutputs: 1,
      });

      this._worklet.port.onmessage = (event) => {
        if (this.voiceHub.handleMessage(event.data)) return;
        if (event.data.type === 'ready') {
          this.isInitialized = true;
          this.voiceHub.resume();
          if (this.pendingXmlText) {
            const xml = this.pendingXmlText;
            this.pendingXmlText = null;
            const load = this.pendingXmlLoad;
            this.pendingXmlLoad = null;
            this.postXml(xml, '', load);
          } else if (this.pendingXmlPreset) {
            const presetName = this.pendingXmlPreset;
            this.pendingXmlPreset = null;
            this.loadPresetXML(presetName);
          } else {
            this.sendConfig(this.config);
          }
          for (const message of this.pendingNotes) {
            this._worklet!.port.postMessage(message);
          }
          this.pendingNotes = [];
        } else if (event.data.type === 'presetLoaded') {
          const load = this.xmlLoads.shift();
          const params = event.data.params as Record<number, number> | null | undefined;
          if (event.data.result !== 0 || !params) {
            console.error('[ZynAddSubFX] Preset load failed, code', event.data.result);
            load?.resolve(null);
            return;
          }
          // The engine now holds the document: the config mirrors it, then the caller's knob edits go on top.
          this.config = { ...this.config, ...configFromParams(params) };
          if (load?.overrides) this.applyConfig(load.overrides);
          load?.resolve({ ...this.config });
        } else if (event.data.type === 'presetError') {
          console.error('[ZynAddSubFX] Preset load error:', event.data.error);
          this.xmlLoads.shift()?.resolve(null);
        } else if (event.data.type === 'error') {
          console.error('[ZynAddSubFX] error:', event.data.error);
        }
      };

      this._worklet.port.postMessage({
        type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate,
      });

      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }

    } catch (error) {
      console.error('Failed to initialize ZynAddSubFX:', error);
      throw error;
    }
  }

  private sendConfig(config: ZynAddSubFXConfig): void {
    if (!this._worklet || !this.isInitialized) return;
    // Auto-enable voices 1-3 when their volume > 0
    // Voice 0 is always enabled by default in zasfx_create
    const voiceEnables = [
      { vol: config.addVoice2Volume, bridgeIdx: 130 }, // P_ADDV1_ENABLE
      { vol: config.addVoice3Volume, bridgeIdx: 140 }, // P_ADDV2_ENABLE
      { vol: config.addVoice4Volume, bridgeIdx: 150 }, // P_ADDV3_ENABLE
    ];
    for (const ve of voiceEnables) {
      this._worklet.port.postMessage({
        type: 'setParamRaw', index: ve.bridgeIdx, value: ((ve.vol ?? 0) > 0) ? 127 : 0
      });
    }
    // Ensure amp envelope forced release is enabled (without this, noteOff may be ignored)
    // P_AMPENV_FORCED_RELEASE = 86, value > 63 = enabled
    this._worklet.port.postMessage({ type: 'setParamRaw', index: 86, value: 127 });
    // Send all config params
    for (let i = 0; i < CONFIG_KEYS.length; i++) {
      const value = config[CONFIG_KEYS[i]];
      if (value !== undefined) {
        this._worklet.port.postMessage({ type: 'setParam', index: i, value });
      }
    }
    // Trigger applyparameters if PADsynth is enabled (rebuilds wavetables)
    if (config.padEnable) {
      this._worklet.port.postMessage({ type: 'setParamRaw', index: 200, value: 0 });
    }
  }

  triggerAttack(frequency: number | string, time?: number, velocity?: number): this {
    const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);
    const vel = Math.round((velocity ?? 0.8) * 127);
    if (!this.isInitialized || !this._worklet) {
      this.pendingNotes.push({ type: 'noteOn', note, velocity: vel });
      return this;
    }
    this._worklet.port.postMessage({ type: 'noteOn', note, velocity: vel, time });
    return this;
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (!this._worklet || !this.isInitialized) {
      // Clear pending notes that haven't played yet — avoids stuck notes
      // when noteOff arrives before WASM init completes
      if (frequency !== undefined) {
        const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);
        this.pendingNotes.push({ type: 'noteOff', note });
      } else {
        this.pendingNotes = [];
      }
      return this;
    }
    if (frequency !== undefined) {
      const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);
      this._worklet.port.postMessage({ type: 'noteOff', note, time });
    } else {
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
    return this;
  }

  set(param: string, value: number): void {
    const index = CONFIG_KEYS.indexOf(param as keyof ZynAddSubFXConfig);
    if (index >= 0) {
      (this.config as Record<string, number>)[param] = value;
      if (this._worklet && this.isInitialized) {
        this._worklet.port.postMessage({ type: 'setParam', index, value });
      }
    }
  }

  get(param: string): number | undefined {
    return (this.config as Record<string, number | undefined>)[param];
  }

  // Cache of fetched XML preset data
  private static xmlCache: Map<string, string> = new Map();
  private pendingXmlPreset: string | null = null;

  private async loadPresetXML(name: string): Promise<void> {
    const filename = ZYNADDSUBFX_XML_PRESETS[name];
    if (!filename) return;

    let xml = ZynAddSubFXSynthEngine.xmlCache.get(filename);
    if (!xml) {
      const baseUrl = import.meta.env.BASE_URL || '/';
      const resp = await fetch(`${baseUrl}zynaddsubfx/presets/${filename}`);
      if (!resp.ok) {
        console.error(`[ZynAddSubFX] Failed to fetch preset ${filename}: ${resp.status}`);
        return;
      }
      xml = await resp.text();
      ZynAddSubFXSynthEngine.xmlCache.set(filename, xml);
    }

    if (this._worklet && this.isInitialized) {
      this.postXml(xml, name);
      this.pendingXmlPreset = null;
    } else {
      // pendingXmlPreset already set in setPreset()
    }
  }

  private pendingXmlText: string | null = null;
  /** One entry per XML document posted to the worklet, in post order; the worklet answers each with presetLoaded or presetError. */
  private xmlLoads: Array<{ overrides: Partial<ZynAddSubFXConfig> | null; resolve: (config: ZynAddSubFXConfig | null) => void }> = [];

  /**
   * A whole Zyn instrument document (an imported .xiz, config.zynaddsubfxXml), parsed by Zyn's own XML loader in WASM.
   * Resolves with the config read back from the engine after the load (null on failure). `overrides` (the stored knob
   * values) are applied on top of the document, only where they differ from it, so knob edits made after an import survive
   * a reload.
   */
  loadXmlText(xml: string, overrides?: Partial<ZynAddSubFXConfig>): Promise<ZynAddSubFXConfig | null> {
    return new Promise((resolve) => {
      if (this._worklet && this.isInitialized) {
        this.postXml(xml, '', { overrides: overrides ?? null, resolve });
      } else {
        // A later document replaces an earlier pending one: answer the earlier caller now.
        this.pendingXmlLoad?.resolve(null);
        this.pendingXmlText = xml;
        this.pendingXmlLoad = { overrides: overrides ?? null, resolve };
      }
    });
  }
  private pendingXmlLoad: { overrides: Partial<ZynAddSubFXConfig> | null; resolve: (config: ZynAddSubFXConfig | null) => void } | null = null;

  /** Send only the values that differ from the engine's current config (no flood, no stale defaults over WASM state). */
  applyConfig(config: Partial<ZynAddSubFXConfig>): void {
    for (const [key, raw] of Object.entries(config as Record<string, unknown>)) {
      const value = controlNumber(raw);
      if (value === undefined) continue;
      const current = this.get(key);
      if (current === undefined || Math.abs(value - current) > CONFIG_EPSILON) this.set(key, value);
    }
  }

  private postXml(xml: string, name: string, load: { overrides: Partial<ZynAddSubFXConfig> | null; resolve: (config: ZynAddSubFXConfig | null) => void } | null = null): void {
    this.xmlLoads.push(load ?? { overrides: null, resolve: () => {} });
    // Encode XML to UTF-8 in main thread (TextEncoder not available in AudioWorklet)
    const xmlBytes = new TextEncoder().encode(xml);
    this._worklet!.port.postMessage({ type: 'loadPresetXML', xmlBytes, name }, [xmlBytes.buffer]);
  }

  setPreset(name: string): void {
    // Try XML preset first (native ZynAddSubFX format)
    if (ZYNADDSUBFX_XML_PRESETS[name]) {
      this.pendingXmlPreset = name;
      this.loadPresetXML(name);
      return;
    }
    // Fall back to flat config preset
    const preset = ZYNADDSUBFX_PRESETS[name];
    if (preset) {
      this.config = { ...preset };
      this.sendConfig(this.config);
    }
  }

  dispose(): void {
    this.unregisterVoiceHub();
    if (this._worklet) {
      endWorklet(this._worklet);
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}

export class ZynAddSubFXSynthImpl extends ZynAddSubFXSynthEngine {
  async init(): Promise<void> {
    return this.ensureInitialized();
  }
}
