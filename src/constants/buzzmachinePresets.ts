/**
 * Buzzmachine Presets
 *
 * Factory presets for Buzz machine effects and generators.
 * Presets are organized by machine type and provide useful starting points.
 */

import type { BuzzmachineConfig } from '../types/instrument';
import { BuzzmachineType } from '../engine/buzzmachines/BuzzmachineEngine';

/**
 * Arguru Distortion Presets
 */
const ARGURU_DISTORTION_PRESETS: Record<string, BuzzmachineConfig> = {
  'Soft Clip': {
    machineType: BuzzmachineType.ARGURU_DISTORTION,
    parameters: {
      0: 0x0100, // Input Gain: 1.0x
      1: 0x400,  // Threshold (-): High
      2: 0x400,  // Threshold (+): High
      3: 0x0400, // Output Gain: 1.0x
      4: 0x00,   // Phase Inversor: Off
      5: 0x00,   // Mode: Clip
    },
  },
  'Hard Clip': {
    machineType: BuzzmachineType.ARGURU_DISTORTION,
    parameters: {
      0: 0x0200, // Input Gain: 2.0x
      1: 0x100,  // Threshold (-): Low
      2: 0x100,  // Threshold (+): Low
      3: 0x0300, // Output Gain: 0.75x
      4: 0x00,   // Phase Inversor: Off
      5: 0x00,   // Mode: Clip
    },
  },
  'Heavy Saturate': {
    machineType: BuzzmachineType.ARGURU_DISTORTION,
    parameters: {
      0: 0x0300, // Input Gain: 3.0x
      1: 0x200,  // Threshold (-): Low
      2: 0x200,  // Threshold (+): Low
      3: 0x0500, // Output Gain: 1.25x
      4: 0x00,   // Phase Inversor: Off
      5: 0x01,   // Mode: Saturate
    },
  },
};

/**
 * Elak SVF (State Variable Filter) Presets
 */
const ELAK_SVF_PRESETS: Record<string, BuzzmachineConfig> = {
  'Low Pass': {
    machineType: BuzzmachineType.ELAK_SVF,
    parameters: {
      0: 500,    // Cutoff: 500/1000 (mid-range)
      1: 0x200,  // Resonance: Low
    },
  },
  'Low Pass Resonant': {
    machineType: BuzzmachineType.ELAK_SVF,
    parameters: {
      0: 300,    // Cutoff: 300/1000 (darker)
      1: 0xA000, // Resonance: High
    },
  },
  'High Pass': {
    machineType: BuzzmachineType.ELAK_SVF,
    parameters: {
      0: 700,    // Cutoff: 700/1000 (higher)
      1: 0x400,  // Resonance: Medium-Low
    },
  },
};

/** Values for consecutive parameters, starting at index `first`. */
const from = (first: number, values: number[]): Record<number, number> =>
  Object.fromEntries(values.map((value, i) => [first + i, value]));

/**
 * All buzzmachine presets indexed by BuzzmachineType
 * Machines without defined parameters have empty preset objects
 */
export const BUZZMACHINE_PRESETS: Partial<Record<BuzzmachineType, Record<string, BuzzmachineConfig>>> = {
  // Effects with parameters
  [BuzzmachineType.ARGURU_DISTORTION]: ARGURU_DISTORTION_PRESETS,
  [BuzzmachineType.ELAK_SVF]: ELAK_SVF_PRESETS,

  // Generators
  [BuzzmachineType.FSM_KICK]: {
    // The author's own bank, FSM_Kick.prs: hard kick, 808 Kick 2, 808 Kick 1 (with a longer
    // amplitude decay: a lower value is longer). Index 0 is the trigger, written by the key.
    'Hard Kick': { machineType: BuzzmachineType.FSM_KICK, parameters: from(1, [194,79,75,33,55]) },
    'Soft Kick': { machineType: BuzzmachineType.FSM_KICK, parameters: from(1, [79,25,10,12,41]) },
    'Long 808-ish': { machineType: BuzzmachineType.FSM_KICK, parameters: from(1, [134,35,19,22,20]) },
  },
  [BuzzmachineType.FSM_KICKXP]: {
    // Start, End, Buzz, Click, Punch, Tone Decay Rate and Shape, Buzz, Click and Punch Decay, Amplitude Slope, Time, Release.
    'Init KickXP': { machineType: BuzzmachineType.FSM_KICKXP, parameters: {} },
    'Extreme Kick': { machineType: BuzzmachineType.FSM_KICKXP, parameters: from(2, [200, 50, 90, 80, 90, 40, 27, 90, 70, 1, 60, 105]) },
  },
  [BuzzmachineType.JESKOLA_TRILOK]: {
    'Punchy BD': { machineType: BuzzmachineType.JESKOLA_TRILOK, parameters: { 1: 96, 2: 32 } },
    'Deep BD': { machineType: BuzzmachineType.JESKOLA_TRILOK, parameters: { 1: 24, 2: 100 } },
  },
  [BuzzmachineType.JESKOLA_NOISE]: {
    // Attack, Sustain and Release in ms, Color (4096 is white; lower is darker), Volume.
    'White Noise': { machineType: BuzzmachineType.JESKOLA_NOISE, parameters: from(0, [5, 500, 300, 4096, 128]) },
    'Pink Noise': { machineType: BuzzmachineType.JESKOLA_NOISE, parameters: from(0, [5, 500, 300, 2048, 128]) },
    'Noisy FX': { machineType: BuzzmachineType.JESKOLA_NOISE, parameters: from(0, [400, 50, 1500, 3200, 128]) },
  },
  [BuzzmachineType.OOMEK_AGGRESSOR]: {
    'Acid Bass': { machineType: BuzzmachineType.OOMEK_AGGRESSOR, parameters: { 1: 0x78, 2: 0x60, 3: 0x50, 4: 0x40 } },
    'Squelchy Lead': { machineType: BuzzmachineType.OOMEK_AGGRESSOR, parameters: { 1: 0xA0, 2: 0x7F, 3: 0x60, 4: 0x50 } },
    'Soft Sub': { machineType: BuzzmachineType.OOMEK_AGGRESSOR, parameters: { 1: 0x30, 2: 0x20, 3: 0x20, 4: 0x60 } }
  },
  [BuzzmachineType.OOMEK_AGGRESSOR_DF]: {
    'DF Screamer': { machineType: BuzzmachineType.OOMEK_AGGRESSOR_DF, parameters: { 1: 0xB0, 2: 0x7F, 13: 1, 15: 2 } },
    'DF Infinite': { machineType: BuzzmachineType.OOMEK_AGGRESSOR_DF, parameters: { 1: 0x60, 10: 100, 9: 127 } }
  },
  [BuzzmachineType.MADBRAIN_4FM2F]: {
    // The author's own bank, MadBrain_4fm2f.prs: Plastic bass, Sync demo, Washy.
    'FM Bass': { machineType: BuzzmachineType.MADBRAIN_4FM2F, parameters: { ...[1,12,1,0,44,29,13,31,16, 3,2,0,43,32,9,31,16, 5,1,0,32,29,9,31,16, 1,1,0,64,32,0,31,16, 105,0,0,0,31,17,34,16] } },
    'FM Lead': { machineType: BuzzmachineType.MADBRAIN_4FM2F, parameters: { ...[10,15,1,2,64,6,2,31,16, 12,0,248,56,32,0,31,16, 15,2,0,64,5,3,31,16, 12,2,1,64,32,0,31,16, 99,0,0,0,32,11,31,16] } },
    'FM Pad': { machineType: BuzzmachineType.MADBRAIN_4FM2F, parameters: { ...[10,6,1,3,42,15,7,31,16, 6,0,247,56,32,8,31,16, 6,0,249,42,15,7,31,16, 6,1,4,56,32,8,31,16, 52,18,0,47,15,9,31,16] } }
  },
  [BuzzmachineType.MADBRAIN_DYNAMITE6]: {
    // The author's own bank, MadBrain_Dynamite6.prs: Tube sound, Church Organ.
    'Additive Lead': { machineType: BuzzmachineType.MADBRAIN_DYNAMITE6, parameters: from(0, [128,128,81,16,255,0,62241,126,7575,23382,128,988,22394,129,8563,22065,128,13502,21735,130,32932,21735,42,15478,16416]) },
    'Organ-like': { machineType: BuzzmachineType.MADBRAIN_DYNAMITE6, parameters: from(0, [116,128,68,4,255,1,61583,256,64217,3623,191,52362,26675,128,64217,3952,64,64547,16384,32,64876,16384,42,64217,24041]) },
  },
  [BuzzmachineType.MAKK_M3]: {
    // 'M3 Lead' is lead01 of the author's own bank, Makk_M3.prs. 'M3 Bass' is that sound with a closed filter, a short filter
    // envelope and a full sub oscillator. Index 0 is the note.
    'M3 Lead': { machineType: BuzzmachineType.MAKK_M3, parameters: from(1, [1,64,1,63,59,64,0,0,64,0,64,0,0,64,0,64,10,50,30,0,127,32,0,0,0,64,0,0,0,0,0,0,0,0]) },
    'M3 Bass': { machineType: BuzzmachineType.MAKK_M3, parameters: { ...from(1, [1,64,1,63,59,64,0,0,64,0,64,0,0,64,0,64,10,50,30,0,127,32,0,0,0,64,0,0,0,0,0,0,0,0]), 11: 127, 17: 0, 21: 40, 22: 40, 24: 10, 25: 25, 26: 84 } },
  },
  [BuzzmachineType.MAKK_M4]: {
    // The author's own bank, Makk_M4.prs: VintageLead, ResoPad. Pitch Glide (14) is off, because the machine slides the first
    // note up from 0 Hz and it stays silent; less Sub Oscillator Volume (10) and Resonance (20), because they peaked at 4 and 13.
    'M4 Wavetable': { machineType: BuzzmachineType.MAKK_M4, parameters: from(0, [86,58,86,60,64,66,0,0,82,90,64,15,8,40,0,0,47,57,1,45,32,10,25,56,100,0,0,2,79,40,1,0,61,1,69]) },
    'M4 Sweep': { machineType: BuzzmachineType.MAKK_M4, parameters: from(0, [88,65,113,78,64,66,0,0,64,15,64,4,8,96,0,60,48,70,0,19,64,29,0,63,127,2,0,40,12,15,2,0,36,14,69]) },
  },
  [BuzzmachineType.CYANPHASE_DTMF]: {
    'Phone Tones': { machineType: BuzzmachineType.CYANPHASE_DTMF, parameters: {} }
  },
  [BuzzmachineType.ELENZIL_FREQUENCYBOMB]: {
    // The key sets the frequency; LFO Period in 1/100 s, LFO Amount in 1/1000 Hz, Wave 1 is a saw.
    'Freq Bomb': { machineType: BuzzmachineType.ELENZIL_FREQUENCYBOMB, parameters: { 1: 100, 2: 60000, 3: 1 } },
  },

  // Effects without exposed parameters
  [BuzzmachineType.ELAK_DIST2]: {},
  [BuzzmachineType.JESKOLA_DISTORTION]: {},
  [BuzzmachineType.GEONIK_OVERDRIVE]: {},
  [BuzzmachineType.GRAUE_SOFTSAT]: {},
  [BuzzmachineType.WHITENOISE_STEREODIST]: {},
  [BuzzmachineType.CYANPHASE_NOTCH]: {},
  [BuzzmachineType.Q_ZFILTER]: {},
  [BuzzmachineType.FSM_PHILTA]: {},
  [BuzzmachineType.JESKOLA_DELAY]: {},
  [BuzzmachineType.JESKOLA_CROSSDELAY]: {},
  [BuzzmachineType.JESKOLA_FREEVERB]: {},
  [BuzzmachineType.FSM_PANZERDELAY]: {},
  [BuzzmachineType.FSM_CHORUS]: {},
  [BuzzmachineType.FSM_CHORUS2]: {},
  [BuzzmachineType.WHITENOISE_WHITECHORUS]: {},
  [BuzzmachineType.BIGYO_FREQUENCYSHIFTER]: {},
  [BuzzmachineType.GEONIK_COMPRESSOR]: {},
  [BuzzmachineType.LD_SLIMIT]: {},
  [BuzzmachineType.OOMEK_EXCITER]: {},
  [BuzzmachineType.OOMEK_MASTERIZER]: {},
  [BuzzmachineType.DEDACODE_STEREOGAIN]: {},
};

/**
 * Get presets for a specific machine type
 */
export function getBuzzmachinePresets(
  machineType: BuzzmachineType
): Record<string, BuzzmachineConfig> {
  return BUZZMACHINE_PRESETS[machineType] || {};
}

/**
 * Get preset names for a machine type
 */
export function getBuzzmachinePresetNames(
  machineType: BuzzmachineType
): string[] {
  return Object.keys(getBuzzmachinePresets(machineType));
}

/**
 * Check if a machine type has presets
 */
export function hasBuzzmachinePresets(machineType: BuzzmachineType): boolean {
  const presets = BUZZMACHINE_PRESETS[machineType];
  return presets !== undefined && Object.keys(presets).length > 0;
}

/**
 * Get default config for a machine type
 */
export function getDefaultBuzzmachineConfig(machineType: BuzzmachineType): BuzzmachineConfig {
  return {
    machineType,
    parameters: {},
  };
}
