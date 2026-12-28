/**
 * FurnaceDispatchEngine - Singleton managing Furnace chip dispatch WASM instances
 *
 * Loads the FurnaceDispatch WASM module via AudioWorklet and manages:
 * - Chip instance lifecycle (create/destroy)
 * - DivCommand forwarding
 * - Oscilloscope data reception for visualization
 */

import { addWorkletModule } from '@engine/audio/loadOnce';
import { getNativeContext, getDevilboxAudioContext } from '@utils/audio-context';
import { FurnaceEffectRouter } from './FurnaceEffectRouter';
import { collectIns2Uploads } from './ins2Uploads';
import type { PlaybackCoordinator } from '@engine/PlaybackCoordinator';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { IsolationCapableEngine, SlotInstruments } from '@engine/tone/ChannelRoutedEffects';
// The 'furnace' isolation resolver is hardcoded in ChannelRoutedEffects; a static import of it from here put the app
// graph into the DJ render worker bundle.
import { getInstrumentStoreRefOrNull, rebuildDubConnections, scheduleWasmEffectRebuild } from '@stores/storeAccess';
import {
  createWASMAssetsCache,
  type WASMAssetsCache,
} from '@engine/wasm/WASMSingletonBase';

export { FurnaceDispatchPlatform } from './platforms';
import { batchesToRegisterWrites, type DispatchRegBatch, type DispatchSampleRom, type FurnaceMemCompo } from '@lib/export/dispatchRegCapture';
import type { RegisterWrite } from '@lib/export/VGMExporter';
import { STAND_INS } from './synthPlatforms';
import { chipKeysFor, chipKeyPlatform } from './chipKey';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { ChannelMeterFeed } from '@engine/tone/channelMeterFeed';
import { endWorklet } from '@engine/audio/endWorklet';

/** Channel meters for sequencer playback (note starts + held-note volume from the worklet). */
const meterFeed = new ChannelMeterFeed();

/** Sample depth formats (matching Furnace DivSampleDepth enum) */
export const SampleDepth = {
  // 1-bit formats
  DEPTH_1BIT: 0,           // 1-bit raw (8 samples per byte)
  DEPTH_1BIT_DPCM: 1,      // NES DPCM (1-bit delta)

  // 4-bit ADPCM formats
  DEPTH_YMZ_ADPCM: 3,      // YMZ280B ADPCM
  DEPTH_QSOUND_ADPCM: 4,   // QSound ADPCM
  DEPTH_ADPCM_A: 5,        // YM2610 ADPCM-A
  DEPTH_ADPCM_B: 6,        // YM2610 ADPCM-B
  DEPTH_ADPCM_K: 7,        // K053260/K007232 ADPCM
  DEPTH_VOX: 10,           // Dialogic ADPCM (VOX)
  DEPTH_C219: 12,          // Namco C219
  DEPTH_IMA_ADPCM: 13,     // IMA ADPCM
  DEPTH_4BIT: 15,          // Generic 4-bit

  // 8-bit formats
  DEPTH_8BIT: 8,           // Signed 8-bit PCM
  DEPTH_MULAW: 11,         // µ-law encoded

  // 9-byte/16-sample formats
  DEPTH_BRR: 9,            // SNES BRR (9 bytes per 16 samples)

  // 12/16-bit formats
  DEPTH_12BIT: 14,         // 12-bit (stored as 16-bit)
  DEPTH_16BIT: 16,         // Signed 16-bit PCM (default)
} as const;

export type SampleDepth = typeof SampleDepth[keyof typeof SampleDepth];

/** Sample loop modes (matching Furnace DivSampleLoopMode) */
export const SampleLoopMode = {
  FORWARD: 0,
  BACKWARD: 1,
  PINGPONG: 2,
} as const;

export type SampleLoopMode = typeof SampleLoopMode[keyof typeof SampleLoopMode];

/**
 * Dispatch note of a MIDI note. Engine 258 shifts dispatch notes by 60 (calcBaseFreq uses note-60):
 * dispatch 60 = C-0 = MIDI 12, so dispatch = MIDI + 48.
 */
export function dispatchNoteOfMidi(midi: number): number {
  return midi + 48;
}

/** DivDispatchCmds subset (matching Furnace dispatch.h) */
export const DivCmd = {
  // Core commands
  NOTE_ON: 0,
  NOTE_OFF: 1,
  NOTE_OFF_ENV: 2,
  ENV_RELEASE: 3,
  INSTRUMENT: 4,
  VOLUME: 5,
  GET_VOLUME: 6,
  GET_VOLMAX: 7,
  NOTE_PORTA: 8,
  PITCH: 9,
  PANNING: 10,
  LEGATO: 11,
  PRE_PORTA: 12,
  PRE_NOTE: 13,

  // Hint commands (for ROM export - do not implement)
  HINT_VIBRATO: 14,
  HINT_VIBRATO_RANGE: 15,
  HINT_VIBRATO_SHAPE: 16,
  HINT_PITCH: 17,
  HINT_ARPEGGIO: 18,
  HINT_VOLUME: 19,
  HINT_VOL_SLIDE: 20,
  HINT_PORTA: 21,
  HINT_LEGATO: 22,
  HINT_VOL_SLIDE_TARGET: 23,
  HINT_TREMOLO: 24,
  HINT_PANBRELLO: 25,
  HINT_PAN_SLIDE: 26,
  HINT_PANNING: 27,

  // Sample commands
  SAMPLE_MODE: 28,
  SAMPLE_FREQ: 29,
  SAMPLE_BANK: 30,
  SAMPLE_POS: 31,
  SAMPLE_DIR: 32,

  // FM commands
  FM_HARD_RESET: 33,
  FM_LFO: 34,
  FM_LFO_WAVE: 35,
  FM_TL: 36,
  FM_AM: 37,
  FM_AR: 38,
  FM_DR: 39,
  FM_SL: 40,
  FM_D2R: 41,
  FM_RR: 42,
  FM_DT: 43,
  FM_DT2: 44,
  FM_RS: 45,
  FM_KSR: 46,
  FM_VIB: 47,
  FM_SUS: 48,
  FM_WS: 49,
  FM_SSG: 50,
  FM_REV: 51,
  FM_EG_SHIFT: 52,
  FM_FB: 53,
  FM_MULT: 54,
  FM_FINE: 55,
  FM_FIXFREQ: 56,
  FM_EXTCH: 57,
  FM_AM_DEPTH: 58,
  FM_PM_DEPTH: 59,
  FM_LFO2: 60,
  FM_LFO2_WAVE: 61,

  // Standard noise
  STD_NOISE_FREQ: 62,
  STD_NOISE_MODE: 63,

  // Wavetable
  WAVE: 64,

  // Game Boy sweep
  GB_SWEEP_TIME: 65,
  GB_SWEEP_DIR: 66,

  // PC Engine LFO
  PCE_LFO_MODE: 67,
  PCE_LFO_SPEED: 68,

  // NES
  NES_SWEEP: 69,
  NES_DMC: 70,

  // C64 SID
  C64_CUTOFF: 71,
  C64_RESONANCE: 72,
  C64_FILTER_MODE: 73,
  C64_RESET_TIME: 74,
  C64_RESET_MASK: 75,
  C64_FILTER_RESET: 76,
  C64_DUTY_RESET: 77,
  C64_EXTENDED: 78,
  C64_FINE_DUTY: 79,
  C64_FINE_CUTOFF: 80,

  // AY-3-8910
  AY_ENVELOPE_SET: 81,
  AY_ENVELOPE_LOW: 82,
  AY_ENVELOPE_HIGH: 83,
  AY_ENVELOPE_SLIDE: 84,
  AY_NOISE_MASK_AND: 85,
  AY_NOISE_MASK_OR: 86,
  AY_AUTO_ENVELOPE: 87,
  AY_IO_WRITE: 88,
  AY_AUTO_PWM: 89,

  // FDS
  FDS_MOD_DEPTH: 90,
  FDS_MOD_HIGH: 91,
  FDS_MOD_LOW: 92,
  FDS_MOD_POS: 93,
  FDS_MOD_WAVE: 94,

  // SAA1099
  SAA_ENVELOPE: 95,

  // Amiga
  AMIGA_FILTER: 96,
  AMIGA_AM: 97,
  AMIGA_PM: 98,

  // Atari Lynx
  LYNX_LFSR_LOAD: 99,

  // QSound
  QSOUND_ECHO_FEEDBACK: 100,
  QSOUND_ECHO_DELAY: 101,
  QSOUND_ECHO_LEVEL: 102,
  QSOUND_SURROUND: 103,

  // X1-010
  X1_010_ENVELOPE_SHAPE: 104,
  X1_010_ENVELOPE_ENABLE: 105,
  X1_010_ENVELOPE_MODE: 106,
  X1_010_ENVELOPE_PERIOD: 107,
  X1_010_ENVELOPE_SLIDE: 108,
  X1_010_AUTO_ENVELOPE: 109,
  X1_010_SAMPLE_BANK_SLOT: 110,

  // WonderSwan
  WS_SWEEP_TIME: 111,
  WS_SWEEP_AMOUNT: 112,

  // Namco N163
  N163_WAVE_POSITION: 113,
  N163_WAVE_LENGTH: 114,
  N163_WAVE_UNUSED1: 115,
  N163_WAVE_UNUSED2: 116,
  N163_WAVE_LOADPOS: 117,
  N163_WAVE_LOADLEN: 118,
  N163_WAVE_UNUSED3: 119,
  N163_CHANNEL_LIMIT: 120,
  N163_GLOBAL_WAVE_LOAD: 121,
  N163_GLOBAL_WAVE_LOADPOS: 122,
  N163_UNUSED4: 123,
  N163_UNUSED5: 124,

  // Sound Unit
  SU_SWEEP_PERIOD_LOW: 125,
  SU_SWEEP_PERIOD_HIGH: 126,
  SU_SWEEP_BOUND: 127,
  SU_SWEEP_ENABLE: 128,
  SU_SYNC_PERIOD_LOW: 129,
  SU_SYNC_PERIOD_HIGH: 130,

  // ADPCM-A
  ADPCMA_GLOBAL_VOLUME: 131,

  // SNES
  SNES_ECHO: 132,
  SNES_PITCH_MOD: 133,
  SNES_INVERT: 134,
  SNES_GAIN_MODE: 135,
  SNES_GAIN: 136,
  SNES_ECHO_ENABLE: 137,
  SNES_ECHO_DELAY: 138,
  SNES_ECHO_VOL_LEFT: 139,
  SNES_ECHO_VOL_RIGHT: 140,
  SNES_ECHO_FEEDBACK: 141,
  SNES_ECHO_FIR: 142,

  // NES extra
  NES_ENV_MODE: 143,
  NES_LENGTH: 144,
  NES_COUNT_MODE: 145,

  // Macro control
  MACRO_OFF: 146,
  MACRO_ON: 147,

  // Surround
  SURROUND_PANNING: 148,

  // FM extra
  FM_AM2_DEPTH: 149,
  FM_PM2_DEPTH: 150,

  // ES5506
  ES5506_FILTER_MODE: 151,
  ES5506_FILTER_K1: 152,
  ES5506_FILTER_K2: 153,
  ES5506_FILTER_K1_SLIDE: 154,
  ES5506_FILTER_K2_SLIDE: 155,
  ES5506_ENVELOPE_COUNT: 156,
  ES5506_ENVELOPE_LVRAMP: 157,
  ES5506_ENVELOPE_RVRAMP: 158,
  ES5506_ENVELOPE_K1RAMP: 159,
  ES5506_ENVELOPE_K2RAMP: 160,
  ES5506_PAUSE: 161,

  // Hint extra
  HINT_ARP_TIME: 162,

  // SNES global
  SNES_GLOBAL_VOL_LEFT: 163,
  SNES_GLOBAL_VOL_RIGHT: 164,

  // NES linear
  NES_LINEAR_LENGTH: 165,

  // External
  EXTERNAL: 166,

  // C64 extra
  C64_AD: 167,
  C64_SR: 168,

  // ESFM
  ESFM_OP_PANNING: 169,
  ESFM_OUTLVL: 170,
  ESFM_MODIN: 171,
  ESFM_ENV_DELAY: 172,

  // Macro restart
  MACRO_RESTART: 173,

  // PowerNoise
  POWERNOISE_COUNTER_LOAD: 174,
  POWERNOISE_IO_WRITE: 175,

  // DAVE
  DAVE_HIGH_PASS: 176,
  DAVE_RING_MOD: 177,
  DAVE_SWAP_COUNTERS: 178,
  DAVE_LOW_PASS: 179,
  DAVE_CLOCK_DIV: 180,

  // MinMod
  MINMOD_ECHO: 181,

  // Bifurcator
  BIFURCATOR_STATE_LOAD: 182,
  BIFURCATOR_PARAMETER: 183,

  // FDS auto
  FDS_MOD_AUTO: 184,

  // FM op mask
  FM_OPMASK: 185,

  // MultiPCM
  MULTIPCM_MIX_FM: 186,
  MULTIPCM_MIX_PCM: 187,
  MULTIPCM_LFO: 188,
  MULTIPCM_VIB: 189,
  MULTIPCM_AM: 190,
  MULTIPCM_AR: 191,
  MULTIPCM_D1R: 192,
  MULTIPCM_DL: 193,
  MULTIPCM_D2R: 194,
  MULTIPCM_RC: 195,
  MULTIPCM_RR: 196,
  MULTIPCM_DAMP: 197,
  MULTIPCM_PSEUDO_REVERB: 198,
  MULTIPCM_LFO_RESET: 199,
  MULTIPCM_LEVEL_DIRECT: 200,

  // SID3
  SID3_SPECIAL_WAVE: 201,
  SID3_RING_MOD_SRC: 202,
  SID3_HARD_SYNC_SRC: 203,
  SID3_PHASE_MOD_SRC: 204,
  SID3_WAVE_MIX: 205,
  SID3_LFSR_FEEDBACK_BITS: 206,
  SID3_1_BIT_NOISE: 207,
  SID3_FILTER_DISTORTION: 208,
  SID3_FILTER_OUTPUT_VOLUME: 209,
  SID3_CHANNEL_INVERSION: 210,
  SID3_FILTER_CONNECTION: 211,
  SID3_FILTER_MATRIX: 212,
  SID3_FILTER_ENABLE: 213,

  // C64 slide
  C64_PW_SLIDE: 214,
  C64_CUTOFF_SLIDE: 215,

  // SID3 phase/envelope
  SID3_PHASE_RESET: 216,
  SID3_NOISE_PHASE_RESET: 217,
  SID3_ENVELOPE_RESET: 218,

  // SID3 scaling
  SID3_CUTOFF_SCALING: 219,
  SID3_RESONANCE_SCALING: 220,

  // WonderSwan global
  WS_GLOBAL_SPEAKER_VOLUME: 221,

  // FM algorithm/modulation
  FM_ALG: 222,
  FM_FMS: 223,
  FM_AMS: 224,
  FM_FMS2: 225,
  FM_AMS2: 226,

  // Max command value
  MAX: 227,
} as const;

export type DivCmdType = typeof DivCmd[keyof typeof DivCmd];

/**
 * Compatibility flag indices (matching DivCompatFlags struct order)
 * These control exact playback behavior to match Furnace
 */
export const CompatFlag = {
  LIMIT_SLIDES: 0,
  LINEAR_PITCH: 1,           // 0=old non-linear, 1=linear, 2=full linear
  PITCH_SLIDE_SPEED: 2,      // 0-3 pitch slide speed modes
  LOOP_MODALITY: 3,          // 0-3 loop behavior modes
  DELAY_BEHAVIOR: 4,         // Effect delay behavior
  JUMP_TREATMENT: 5,         // Pattern jump handling
  PROPER_NOISE_LAYOUT: 6,    // AY proper noise freq layout
  WAVE_DUTY_IS_VOL: 7,       // PCE wave duty as volume
  RESET_MACRO_ON_PORTA: 8,   // Reset macro on portamento
  LEGACY_VOLUME_SLIDES: 9,   // Old volume slide behavior
  COMPATIBLE_ARPEGGIO: 10,   // Old vs new arpeggio engine
  NOTE_OFF_RESETS_SLIDES: 11,// Cancel slides on note off
  TARGET_RESETS_SLIDES: 12,  // Cancel on new target
  ARP_NON_PORTA: 13,         // Arp without portamento
  ALG_MACRO_BEHAVIOR: 14,    // Algorithm macro behavior
  BROKEN_SHORTCUT_SLIDES: 15,// GB/NES shortcut slide quirk
  IGNORE_DUPLICATE_SLIDES: 16,
  STOP_PORTA_ON_NOTE_OFF: 17,
  CONTINUOUS_VIBRATO: 18,
  BROKEN_DAC_MODE: 19,
  ONE_TICK_CUT: 20,
  NEW_INS_TRIGGERS_IN_PORTA: 21,
  ARP0_RESET: 22,
  BROKEN_SPEED_SEL: 23,      // OPNA speed quirk
  NO_SLIDES_ON_FIRST_TICK: 24,
  ROW_RESETS_ARP_POS: 25,
  IGNORE_JUMP_AT_END: 26,
  BUGGY_PORTA_AFTER_SLIDE: 27,
  GB_INS_AFFECTS_ENVELOPE: 28,
  SHARED_EXT_STAT: 29,
  IGNORE_DAC_MODE_OUTSIDE_CHANNEL: 30,
  E1E2_ALSO_TAKE_PRIORITY: 31,
  NEW_SEGA_PCM: 32,
  FB_PORTA_PAUSE: 33,
  SN_DUTY_RESET: 34,
  PITCH_MACRO_IS_LINEAR: 35,
  OLD_OCTAVE_BOUNDARY: 36,
  NO_OPN2_VOL: 37,
  NEW_VOLUME_SCALING: 38,
  VOL_MACRO_LINGER: 39,
  BROKEN_OUT_VOL: 40,
  BROKEN_OUT_VOL2: 41,
  E1E2_STOP_ON_SAME_NOTE: 42,
  BROKEN_PORTA_ARP: 43,
  SN_NO_LOW_PERIODS: 44,
  DISABLE_SAMPLE_MACRO: 45,
  OLD_ARP_STRATEGY: 46,
  BROKEN_PORTA_LEGATO: 47,
  BROKEN_FM_OFF: 48,
  PRE_NOTE_NO_EFFECT: 49,
  OLD_DPCM: 50,
  RESET_ARP_PHASE_ON_NEW_NOTE: 51,
  CEIL_VOLUME_SCALING: 52,
  OLD_ALWAYS_SET_VOLUME: 53,
  OLD_SAMPLE_OFFSET: 54,
  OLD_CENTER_RATE: 55,
  NO_VOL_SLIDE_RESET: 56,
} as const;

export type CompatFlagType = typeof CompatFlag[keyof typeof CompatFlag];

/**
 * Compatibility flags interface for batch setting
 */
export interface CompatFlags {
  limitSlides?: boolean;
  linearPitch?: number;      // 0=old, 1=linear, 2=full linear
  pitchSlideSpeed?: number;  // 0-3
  loopModality?: number;     // 0-3
  delayBehavior?: number;
  jumpTreatment?: number;
  properNoiseLayout?: boolean;
  waveDutyIsVol?: boolean;
  resetMacroOnPorta?: boolean;
  legacyVolumeSlides?: boolean;
  compatibleArpeggio?: boolean;
  noteOffResetsSlides?: boolean;
  targetResetsSlides?: boolean;
  arpNonPorta?: boolean;
  algMacroBehavior?: boolean;
  brokenShortcutSlides?: boolean;
  ignoreDuplicateSlides?: boolean;
  stopPortaOnNoteOff?: boolean;
  continuousVibrato?: boolean;
  brokenDACMode?: boolean;
  oneTickCut?: boolean;
  newInsTriggersInPorta?: boolean;
  arp0Reset?: boolean;
  brokenSpeedSel?: boolean;
  noSlidesOnFirstTick?: boolean;
  rowResetsArpPos?: boolean;
  ignoreJumpAtEnd?: boolean;
  buggyPortaAfterSlide?: boolean;
  gbInsAffectsEnvelope?: boolean;
  sharedExtStat?: boolean;
  ignoreDACModeOutsideIntendedChannel?: boolean;
  e1e2AlsoTakePriority?: boolean;
  newSegaPCM?: boolean;
  fbPortaPause?: boolean;
  snDutyReset?: boolean;
  pitchMacroIsLinear?: boolean;
  oldOctaveBoundary?: boolean;
  noOPN2Vol?: boolean;
  newVolumeScaling?: boolean;
  volMacroLinger?: boolean;
  brokenOutVol?: boolean;
  brokenOutVol2?: boolean;
  e1e2StopOnSameNote?: boolean;
  brokenPortaArp?: boolean;
  snNoLowPeriods?: boolean;
  disableSampleMacro?: boolean;
  oldArpStrategy?: boolean;
  brokenPortaLegato?: boolean;
  brokenFMOff?: boolean;
  preNoteNoEffect?: boolean;
  oldDPCM?: boolean;
  resetArpPhaseOnNewNote?: boolean;
  ceilVolumeScaling?: boolean;
  oldAlwaysSetVolume?: boolean;
  oldSampleOffset?: boolean;
  oldCenterRate?: boolean;
  noVolSlideReset?: boolean;
  arpSpeedGlobal?: boolean;
}

/**
 * Helper functions for building dispatch commands
 * These provide type-safe wrappers for platform-specific operations
 */

// FM Operator indices
export const FMOp = {
  OP1: 0,
  OP2: 1,
  OP3: 2,
  OP4: 3,
} as const;

// FM command helpers for OPN2, OPM, OPL, etc.
export const FMCommands = {
  /** Set operator Total Level (volume) - (op: 0-3, value: 0-127) */
  setTL: (op: number, value: number) => ({ cmd: DivCmd.FM_TL, val1: op, val2: value }),
  /** Set operator Attack Rate - (op: 0-3, value: 0-31) */
  setAR: (op: number, value: number) => ({ cmd: DivCmd.FM_AR, val1: op, val2: value }),
  /** Set operator Decay Rate - (op: 0-3, value: 0-31) */
  setDR: (op: number, value: number) => ({ cmd: DivCmd.FM_DR, val1: op, val2: value }),
  /** Set operator Sustain Level - (op: 0-3, value: 0-15) */
  setSL: (op: number, value: number) => ({ cmd: DivCmd.FM_SL, val1: op, val2: value }),
  /** Set operator Decay 2 Rate (Sustain Rate) - (op: 0-3, value: 0-31) */
  setD2R: (op: number, value: number) => ({ cmd: DivCmd.FM_D2R, val1: op, val2: value }),
  /** Set operator Release Rate - (op: 0-3, value: 0-15) */
  setRR: (op: number, value: number) => ({ cmd: DivCmd.FM_RR, val1: op, val2: value }),
  /** Set operator Detune - (op: 0-3, value: 0-7) */
  setDT: (op: number, value: number) => ({ cmd: DivCmd.FM_DT, val1: op, val2: value }),
  /** Set operator Multiplier - (op: 0-3, value: 0-15) */
  setMULT: (op: number, value: number) => ({ cmd: DivCmd.FM_MULT, val1: op, val2: value }),
  /** Set operator Rate Scale - (op: 0-3, value: 0-3) */
  setRS: (op: number, value: number) => ({ cmd: DivCmd.FM_RS, val1: op, val2: value }),
  /** Set operator AM enable - (op: 0-3, value: 0-1) */
  setAM: (op: number, value: number) => ({ cmd: DivCmd.FM_AM, val1: op, val2: value }),
  /** Set operator SSG-EG mode - (op: 0-3, value: 0-15) */
  setSSG: (op: number, value: number) => ({ cmd: DivCmd.FM_SSG, val1: op, val2: value }),
  /** Set feedback level - (value: 0-7) */
  setFB: (value: number) => ({ cmd: DivCmd.FM_FB, val1: value, val2: 0 }),
  /** Set algorithm - (value: 0-7) */
  setALG: (value: number) => ({ cmd: DivCmd.FM_ALG, val1: value, val2: 0 }),
  /** Set LFO speed - (value: 0-7) */
  setLFO: (value: number) => ({ cmd: DivCmd.FM_LFO, val1: value, val2: 0 }),
  /** Set AM depth - (value: 0-127) */
  setAMDepth: (value: number) => ({ cmd: DivCmd.FM_AM_DEPTH, val1: value, val2: 0 }),
  /** Set PM depth - (value: 0-127) */
  setPMDepth: (value: number) => ({ cmd: DivCmd.FM_PM_DEPTH, val1: value, val2: 0 }),
  /** Set FMS (frequency modulation sensitivity) - (value: 0-7) */
  setFMS: (value: number) => ({ cmd: DivCmd.FM_FMS, val1: value, val2: 0 }),
  /** Set AMS (amplitude modulation sensitivity) - (value: 0-3) */
  setAMS: (value: number) => ({ cmd: DivCmd.FM_AMS, val1: value, val2: 0 }),
  /** Enable/disable extended channel mode - (value: 0-1) */
  setExtCh: (value: boolean) => ({ cmd: DivCmd.FM_EXTCH, val1: value ? 1 : 0, val2: 0 }),
  /** Hard reset on note - (value: 0-1) */
  setHardReset: (value: boolean) => ({ cmd: DivCmd.FM_HARD_RESET, val1: value ? 1 : 0, val2: 0 }),
  /** Set operator mask - (mask: bitmask 0-15) */
  setOpMask: (mask: number) => ({ cmd: DivCmd.FM_OPMASK, val1: mask, val2: 0 }),
} as const;

// C64 SID command helpers
export const C64Commands = {
  /** Set filter cutoff - (value: 0-2047) */
  setCutoff: (value: number) => ({ cmd: DivCmd.C64_CUTOFF, val1: value, val2: 0 }),
  /** Set filter resonance - (value: 0-15) */
  setResonance: (value: number) => ({ cmd: DivCmd.C64_RESONANCE, val1: value, val2: 0 }),
  /** Set filter mode - (value: 0=off, 1=LP, 2=BP, 4=HP, combinations allowed) */
  setFilterMode: (value: number) => ({ cmd: DivCmd.C64_FILTER_MODE, val1: value, val2: 0 }),
  /** Set fine cutoff - (value: 0-255) */
  setFineCutoff: (value: number) => ({ cmd: DivCmd.C64_FINE_CUTOFF, val1: value, val2: 0 }),
  /** Set fine duty - (value: 0-255) */
  setFineDuty: (value: number) => ({ cmd: DivCmd.C64_FINE_DUTY, val1: value, val2: 0 }),
  /** Set ADSR attack/decay - (value: 0-255, high nibble=A, low=D) */
  setAD: (value: number) => ({ cmd: DivCmd.C64_AD, val1: value, val2: 0 }),
  /** Set ADSR sustain/release - (value: 0-255, high nibble=S, low=R) */
  setSR: (value: number) => ({ cmd: DivCmd.C64_SR, val1: value, val2: 0 }),
  /** Set pulse width slide - (value: slide amount) */
  setPWSlide: (value: number) => ({ cmd: DivCmd.C64_PW_SLIDE, val1: value, val2: 0 }),
  /** Set cutoff slide - (value: slide amount) */
  setCutoffSlide: (value: number) => ({ cmd: DivCmd.C64_CUTOFF_SLIDE, val1: value, val2: 0 }),
} as const;

// SNES command helpers
export const SNESCommands = {
  /** Enable/disable echo for channel - (value: 0-1) */
  setEcho: (value: boolean) => ({ cmd: DivCmd.SNES_ECHO, val1: value ? 1 : 0, val2: 0 }),
  /** Enable/disable pitch modulation - (value: 0-1) */
  setPitchMod: (value: boolean) => ({ cmd: DivCmd.SNES_PITCH_MOD, val1: value ? 1 : 0, val2: 0 }),
  /** Set phase inversion - (value: 0-3, bit0=L, bit1=R) */
  setInvert: (value: number) => ({ cmd: DivCmd.SNES_INVERT, val1: value, val2: 0 }),
  /** Set gain mode - (value: 0=direct, 1-4=ADSR modes) */
  setGainMode: (value: number) => ({ cmd: DivCmd.SNES_GAIN_MODE, val1: value, val2: 0 }),
  /** Set gain value - (value: 0-127) */
  setGain: (value: number) => ({ cmd: DivCmd.SNES_GAIN, val1: value, val2: 0 }),
  /** Global echo enable - (value: 0-1) */
  setEchoEnable: (value: boolean) => ({ cmd: DivCmd.SNES_ECHO_ENABLE, val1: value ? 1 : 0, val2: 0 }),
  /** Set echo delay - (value: 0-15) */
  setEchoDelay: (value: number) => ({ cmd: DivCmd.SNES_ECHO_DELAY, val1: value, val2: 0 }),
  /** Set echo volume left - (value: -128 to 127) */
  setEchoVolLeft: (value: number) => ({ cmd: DivCmd.SNES_ECHO_VOL_LEFT, val1: value, val2: 0 }),
  /** Set echo volume right - (value: -128 to 127) */
  setEchoVolRight: (value: number) => ({ cmd: DivCmd.SNES_ECHO_VOL_RIGHT, val1: value, val2: 0 }),
  /** Set echo feedback - (value: -128 to 127) */
  setEchoFeedback: (value: number) => ({ cmd: DivCmd.SNES_ECHO_FEEDBACK, val1: value, val2: 0 }),
  /** Set FIR filter coefficient - (index: 0-7, value: -128 to 127) */
  setEchoFIR: (index: number, value: number) => ({ cmd: DivCmd.SNES_ECHO_FIR, val1: index, val2: value }),
  /** Set global volume left - (value: -128 to 127) */
  setGlobalVolLeft: (value: number) => ({ cmd: DivCmd.SNES_GLOBAL_VOL_LEFT, val1: value, val2: 0 }),
  /** Set global volume right - (value: -128 to 127) */
  setGlobalVolRight: (value: number) => ({ cmd: DivCmd.SNES_GLOBAL_VOL_RIGHT, val1: value, val2: 0 }),
} as const;

// Game Boy command helpers
export const GBCommands = {
  /** Set sweep time - (value: 0-7) */
  setSweepTime: (value: number) => ({ cmd: DivCmd.GB_SWEEP_TIME, val1: value, val2: 0 }),
  /** Set sweep direction - (value: 0=up, 1=down) */
  setSweepDir: (value: number) => ({ cmd: DivCmd.GB_SWEEP_DIR, val1: value, val2: 0 }),
} as const;

// NES command helpers
export const NESCommands = {
  /** Set sweep - (direction: 0=down/1=up, value: sweep params) */
  setSweep: (direction: number, value: number) => ({ cmd: DivCmd.NES_SWEEP, val1: direction, val2: value }),
  /** Set DMC value - (value: DMC params) */
  setDMC: (value: number) => ({ cmd: DivCmd.NES_DMC, val1: value, val2: 0 }),
  /** Set envelope mode - (value: 0-3) */
  setEnvMode: (value: number) => ({ cmd: DivCmd.NES_ENV_MODE, val1: value, val2: 0 }),
  /** Set length counter - (value: 0-255) */
  setLength: (value: number) => ({ cmd: DivCmd.NES_LENGTH, val1: value, val2: 0 }),
  /** Set count mode - (value: 0-1) */
  setCountMode: (value: number) => ({ cmd: DivCmd.NES_COUNT_MODE, val1: value, val2: 0 }),
  /** Set linear counter length - (value: 0-127) */
  setLinearLength: (value: number) => ({ cmd: DivCmd.NES_LINEAR_LENGTH, val1: value, val2: 0 }),
} as const;

// AY-3-8910 command helpers
export const AYCommands = {
  /** Set envelope shape - (value: 0-15) */
  setEnvelopeSet: (value: number) => ({ cmd: DivCmd.AY_ENVELOPE_SET, val1: value, val2: 0 }),
  /** Set envelope period low byte - (value: 0-255) */
  setEnvelopeLow: (value: number) => ({ cmd: DivCmd.AY_ENVELOPE_LOW, val1: value, val2: 0 }),
  /** Set envelope period high byte - (value: 0-255) */
  setEnvelopeHigh: (value: number) => ({ cmd: DivCmd.AY_ENVELOPE_HIGH, val1: value, val2: 0 }),
  /** Set envelope slide - (value: slide amount) */
  setEnvelopeSlide: (value: number) => ({ cmd: DivCmd.AY_ENVELOPE_SLIDE, val1: value, val2: 0 }),
  /** AND noise mask - (value: mask) */
  setNoiseMaskAnd: (value: number) => ({ cmd: DivCmd.AY_NOISE_MASK_AND, val1: value, val2: 0 }),
  /** OR noise mask - (value: mask) */
  setNoiseMaskOr: (value: number) => ({ cmd: DivCmd.AY_NOISE_MASK_OR, val1: value, val2: 0 }),
  /** Set auto envelope - (value: params) */
  setAutoEnvelope: (value: number) => ({ cmd: DivCmd.AY_AUTO_ENVELOPE, val1: value, val2: 0 }),
  /** Write to I/O port - (port: 0-1, value: 0-255) */
  writeIO: (port: number, value: number) => ({ cmd: DivCmd.AY_IO_WRITE, val1: port, val2: value }),
} as const;

// ES5506 command helpers
export const ES5506Commands = {
  /** Set filter mode - (value: 0-3) */
  setFilterMode: (value: number) => ({ cmd: DivCmd.ES5506_FILTER_MODE, val1: value, val2: 0 }),
  /** Set filter K1 - (value: 0-65535, mask: bits to update) */
  setFilterK1: (value: number, mask: number) => ({ cmd: DivCmd.ES5506_FILTER_K1, val1: value, val2: mask }),
  /** Set filter K2 - (value: 0-65535, mask: bits to update) */
  setFilterK2: (value: number, mask: number) => ({ cmd: DivCmd.ES5506_FILTER_K2, val1: value, val2: mask }),
  /** Slide filter K1 - (value: slide amount, negative: 0-1) */
  slideK1: (value: number, negative: boolean) => ({ cmd: DivCmd.ES5506_FILTER_K1_SLIDE, val1: value, val2: negative ? 1 : 0 }),
  /** Slide filter K2 - (value: slide amount, negative: 0-1) */
  slideK2: (value: number, negative: boolean) => ({ cmd: DivCmd.ES5506_FILTER_K2_SLIDE, val1: value, val2: negative ? 1 : 0 }),
  /** Set envelope count - (value: 0-511) */
  setEnvelopeCount: (value: number) => ({ cmd: DivCmd.ES5506_ENVELOPE_COUNT, val1: value, val2: 0 }),
  /** Set left volume ramp - (value: ramp) */
  setLVRamp: (value: number) => ({ cmd: DivCmd.ES5506_ENVELOPE_LVRAMP, val1: value, val2: 0 }),
  /** Set right volume ramp - (value: ramp) */
  setRVRamp: (value: number) => ({ cmd: DivCmd.ES5506_ENVELOPE_RVRAMP, val1: value, val2: 0 }),
  /** Set K1 ramp - (ramp: amount, slowdown: 0-1) */
  setK1Ramp: (ramp: number, slowdown: boolean) => ({ cmd: DivCmd.ES5506_ENVELOPE_K1RAMP, val1: ramp, val2: slowdown ? 1 : 0 }),
  /** Set K2 ramp - (ramp: amount, slowdown: 0-1) */
  setK2Ramp: (ramp: number, slowdown: boolean) => ({ cmd: DivCmd.ES5506_ENVELOPE_K2RAMP, val1: ramp, val2: slowdown ? 1 : 0 }),
  /** Pause/unpause - (value: 0-1) */
  setPause: (value: boolean) => ({ cmd: DivCmd.ES5506_PAUSE, val1: value ? 1 : 0, val2: 0 }),
} as const;

// N163 (Namco 163) command helpers
export const N163Commands = {
  /** Set wave position - (value: 0-255) */
  setWavePos: (value: number) => ({ cmd: DivCmd.N163_WAVE_POSITION, val1: value, val2: 0 }),
  /** Set wave length - (value: 0-255) */
  setWaveLen: (value: number) => ({ cmd: DivCmd.N163_WAVE_LENGTH, val1: value, val2: 0 }),
  /** Set wave load position - (value: 0-255) */
  setWaveLoadPos: (value: number) => ({ cmd: DivCmd.N163_WAVE_LOADPOS, val1: value, val2: 0 }),
  /** Set wave load length - (value: 0-255) */
  setWaveLoadLen: (value: number) => ({ cmd: DivCmd.N163_WAVE_LOADLEN, val1: value, val2: 0 }),
  /** Set channel limit - (value: 1-8) */
  setChannelLimit: (value: number) => ({ cmd: DivCmd.N163_CHANNEL_LIMIT, val1: value, val2: 0 }),
  /** Load global wave - (value: wave index) */
  loadGlobalWave: (value: number) => ({ cmd: DivCmd.N163_GLOBAL_WAVE_LOAD, val1: value, val2: 0 }),
  /** Set global wave load position - (value: 0-255) */
  setGlobalWaveLoadPos: (value: number) => ({ cmd: DivCmd.N163_GLOBAL_WAVE_LOADPOS, val1: value, val2: 0 }),
} as const;

// Sample playback command helpers
export const SampleCommands = {
  /** Enable/disable sample mode - (value: 0-1) */
  setMode: (value: boolean) => ({ cmd: DivCmd.SAMPLE_MODE, val1: value ? 1 : 0, val2: 0 }),
  /** Set sample frequency - (value: Hz) */
  setFreq: (value: number) => ({ cmd: DivCmd.SAMPLE_FREQ, val1: value, val2: 0 }),
  /** Set sample bank - (value: bank number) */
  setBank: (value: number) => ({ cmd: DivCmd.SAMPLE_BANK, val1: value, val2: 0 }),
  /** Set sample position - (value: position) */
  setPos: (value: number) => ({ cmd: DivCmd.SAMPLE_POS, val1: value, val2: 0 }),
  /** Set sample direction - (value: 0=forward, 1=reverse) */
  setDir: (value: number) => ({ cmd: DivCmd.SAMPLE_DIR, val1: value, val2: 0 }),
} as const;

// Macro control command helpers
export const MacroCommands = {
  /** Turn off specific macro - (which: macro type) */
  off: (which: number) => ({ cmd: DivCmd.MACRO_OFF, val1: which, val2: 0 }),
  /** Turn on specific macro - (which: macro type) */
  on: (which: number) => ({ cmd: DivCmd.MACRO_ON, val1: which, val2: 0 }),
  /** Restart specific macro - (which: macro type) */
  restart: (which: number) => ({ cmd: DivCmd.MACRO_RESTART, val1: which, val2: 0 }),
} as const;

/**
 * Oscilloscope samples of every chip channel. With `frame` (the running index
 * of the first sample) the chunk is every sample since the previous one, at
 * `sampleRate` (the chip scope rings' 65536 Hz).
 */
export type OscDataCallback = (channels: (Int16Array | null)[], frame?: number, sampleRate?: number) => void;

export class FurnaceDispatchEngine implements IsolationCapableEngine {
  private static instance: FurnaceDispatchEngine | null = null;
  private static readonly MAX_ISOLATION_SLOTS = 4;
  /** Per-channel dub-send outputs. Furnace songs can exceed 32 global
   * channels with multi-chip, but capping at 32 keeps the worklet sane.
   * chip-offset translation handled worklet-side when the message arrives. */
  private static readonly MAX_DUB_CHANNELS = 32;
  private _isolationSlotMasks: (number | null)[] = new Array(4).fill(null);

  private workletNode: AudioWorkletNode | null = null;
  private _nativeCtx: AudioContext | null = null;
  private initialized = false;
  private initializing = false;
  private _initPromise: Promise<void> | null = null; // Shared promise for concurrent init() callers
  // Multi-chip tracking — Map<platformType, chipInfo>
  // Mirrors Furnace's disCont[] array
  private chips: Map<number, { handle: number; numChannels: number }> = new Map();
  private _audioRouted = false;
  private _sharedGain: GainNode | null = null;

  // Promise for worklet WASM ready
  private _wasmReadyResolve: (() => void) | null = null;
  private _wasmReadyReject: ((err: Error) => void) | null = null;
  private _wasmReadyPromise: Promise<void> | null = null;

  // Per-platform promises for chip creation (fixes race when multiple synths share one platform)
  private _chipCreatedPromises: Map<number, { promise: Promise<void>; resolve: () => void }> = new Map();

  // Oscilloscope data
  private oscCallbacks: Set<OscDataCallback> = new Set();
  private latestOscData: (Int16Array | null)[] = [];

  // Command log callbacks for automation capture
  private _regCaptureBatches: DispatchRegBatch[] = [];
  private _sampleMemWaiters = new Map<number, (roms: DispatchSampleRom[]) => void>();
  private _regPoolWaiters = new Map<number, (bytes: Uint8Array) => void>();
  private _memCompoWaiters = new Map<number, (c: FurnaceMemCompo | null) => void>();
  private _cmdLogCallbacks: Set<(entries: Array<{ tick: number; cmd: number; channel: number; value1: number; value2: number }>) => void> = new Set();

  // Shared WASM asset cache (binary + JS glue + per-context registration state).
  //
  // FurnaceDispatch cannot use the full `loadWASMAssets()` helper because it has
  // engine-specific addModule behaviour (context-resume recovery, explicit
  // InvalidStateError retry, URL polyfill prepended to the glue, no-store
  // cache on fetches). It *does* share the same cache shape, so the fields
  // below reuse `WASMAssetsCache` to keep the storage consistent.
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  // Effect router for translating tracker effects to dispatch commands
  private effectRouter = new FurnaceEffectRouter();

  // Sequencer state
  private _seqLoadResolve: (() => void) | null = null;
  private _seqLoadReject: ((err: Error) => void) | null = null;
  private _seqPositionCallbacks: Set<(order: number, row: number, audioTime?: number) => void> = new Set();
  private _seqEndedCallbacks: Set<() => void> = new Set();

  // Module-level wavetable/sample data from .fur file import
  // Stored here so FurnaceDispatchSynth can upload to each platform during chip init
  private _moduleWavetables: Array<{ data: number[]; width: number; height: number }> | null = null;
  private _moduleSamples: Array<{ data: Int16Array | Int8Array | Uint8Array; rate: number; depth: number;
    samples?: number; loopStart: number; loopEnd: number; loopMode: number; name: string }> | null = null;

  // Track which platforms have already had samples/wavetables uploaded for the current song.
  // Prevents redundant re-uploads when multiple instruments share the same chip platform.
  private _samplesUploadedForPlatform: Set<number> = new Set();
  private _wavetablesUploadedForPlatform: Set<number> = new Set();
  /** Module samples / wavetables the WASM holds; its tables are shared by all chips and only grow. */
  private _samplesInWasm = 0;
  private _wavetablesInWasm = 0;

  private constructor() {}

  static getInstance(): FurnaceDispatchEngine {
    // Invalidate singleton when AudioContext changes (e.g. HMR / ToneEngine recreate)
    if (FurnaceDispatchEngine.instance && FurnaceDispatchEngine.instance._nativeCtx) {
      try {
        const currentCtx = getDevilboxAudioContext();
        const currentNative = getNativeContext(currentCtx);
        if (FurnaceDispatchEngine.instance._nativeCtx !== currentNative) {
          FurnaceDispatchEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!FurnaceDispatchEngine.instance) {
      FurnaceDispatchEngine.instance = new FurnaceDispatchEngine();
    }
    return FurnaceDispatchEngine.instance;
  }

  /**
   * An engine with its own worklet node and chips, next to the one that carries the song.
   * The caller owns it: routes its output and disposes it.
   */
  static createDetached(): FurnaceDispatchEngine {
    return new FurnaceDispatchEngine();
  }

  static hasInstance(): boolean {
    return FurnaceDispatchEngine.instance !== null;
  }

  get isInitialized(): boolean { return this.initialized; }
  /** Channel count for a specific platform (or first chip if unspecified) */
  getChannelCount(platformType?: number): number {
    if (platformType !== undefined) return this.chips.get(platformType)?.numChannels ?? 0;
    return this.chips.values().next().value?.numChannels ?? 0;
  }
  /** @deprecated Use getChannelCount(platformType) */
  get channelCount(): number { return this.getChannelCount(); }
  get platform(): number {
    return this.chips.keys().next().value ?? 0;
  }
  get handle(): number {
    return this.chips.values().next().value?.handle ?? 0;
  }
  /** Check if a chip for the given platform type exists */
  hasChip(platformType: number): boolean {
    return this.chips.has(platformType);
  }
  /** Whether a note for this platform reaches a chip: its own, or one standing in for it (the worklet's getChip). */
  playsPlatform(platformType: number): boolean {
    return this.chips.has(platformType) || (STAND_INS[platformType] ?? []).some((p) => this.chips.has(p));
  }
  /** Get the dispatch handle for a specific platform type */
  getChipHandle(platformType: number): number {
    return this.chips.get(platformType)?.handle ?? 0;
  }

  /**
   * The chips of one platform type with the song-wide channel each starts at
   * (chips in song order, as the sequencer and the worklet's offsets count).
   * With no chip of that type running, the chips of the first platform that
   * stands in for it (STAND_INS, as the worklet's getChip): a Genesis synth on
   * a song with two YM2612 gets both, each by its own chip key. The worklet's
   * stand-in lookup by platform reached only the first chip.
   */
  chipSpansOf(platformType: number): { key: number; offset: number; numChannels: number }[] {
    for (const p of [platformType, ...(STAND_INS[platformType] ?? [])]) {
      const spans: { key: number; offset: number; numChannels: number }[] = [];
      let offset = 0;
      for (const [key, chip] of this.chips) {
        if (chipKeyPlatform(key) === p) spans.push({ key, offset, numChannels: chip.numChannels });
        offset += chip.numChannels;
      }
      if (spans.length > 0) return spans;
    }
    return [];
  }

  /**
   * Put the chips in the song's system order, here and in the worklet. Chips
   * kept from the previous song stayed where they were created, so a song
   * whose systems came in another order had its channel offsets (isolation,
   * mutes, live-note routing) counted in the old order.
   */
  private orderChips(keys: readonly number[]): void {
    const ordered = new Map<number, { handle: number; numChannels: number }>();
    for (const k of keys) { const c = this.chips.get(k); if (c) ordered.set(k, c); }
    for (const [k, c] of this.chips) if (!ordered.has(k)) ordered.set(k, c);
    this.chips = ordered;
    this.workletNode?.port.postMessage({ type: 'orderChips', keys: [...keys] });
  }

  /** Whether audio is already routed from the worklet to destination */
  get audioRouted(): boolean { return this._audioRouted; }

  /** Get (or create) the shared gain node for worklet output */
  getOrCreateSharedGain(): GainNode | null {
    if (this._sharedGain) return this._sharedGain;
    const workletNode = this.getWorkletNode();
    const engineCtx = this.getNativeCtx();
    if (!workletNode || !engineCtx) return null;
    this._sharedGain = engineCtx.createGain();
    workletNode.connect(this._sharedGain);
    // NOTE: Output is NOT connected to destination here — ToneEngine.routeNativeEngineOutput()
    // connects it to synthBus so audio flows through the master effects chain.
    // A zero-gain keepalive ensures the worklet keeps processing.
    try {
      connectKeepalive(workletNode, engineCtx);
    } catch { /* keepalive failed */ }
    this._audioRouted = true;
    return this._sharedGain;
  }

  /**
   * Route the engine's audio output to a native AudioNode (e.g. synthBus).
   * Called by ToneEngine to ensure chip audio goes through the master effects chain.
   */
  routeOutputTo(target: AudioNode): void {
    const gain = this.getOrCreateSharedGain();
    if (gain) {
      try {
        gain.connect(target);
      } catch (e) {
        console.warn('[FurnaceDispatchEngine] routeOutputTo failed:', e);
      }
    }
  }

  /**
   * Initialize the engine with the given AudioContext.
   * Loads worklet module and WASM binary.
   */
  async init(context: Record<string, unknown>): Promise<void> {
    // If already initialized, nothing to do
    if (this.initialized) return;
    // If init is in progress, wait for the existing attempt to finish
    if (this.initializing && this._initPromise) {
      return this._initPromise;
    }
    this.initializing = true;

    this._initPromise = this._doInit(context);
    return this._initPromise;
  }

  private async _doInit(context: Record<string, unknown>): Promise<void> {

    try {
      const nativeCtx = getNativeContext(context);
      if (!nativeCtx) throw new Error('Could not get native AudioContext');
      this._nativeCtx = nativeCtx;

      console.log('[FurnaceDispatch] Init starting, context state:', nativeCtx.state);

      // Ensure context is running - audioWorklet operations throw InvalidStateError on suspended contexts
      if (nativeCtx.state !== 'running') {
        console.log('[FurnaceDispatch] Resuming context...');
        try {
          await nativeCtx.resume();
          console.log('[FurnaceDispatch] Context resumed, new state:', nativeCtx.state);
        } catch (e) {
          console.warn('[FurnaceDispatch] Failed to resume AudioContext:', e);
          throw new Error(`AudioContext not running (state: ${nativeCtx.state})`);
        }
      }

      // Double check context is running
      if (nativeCtx.state !== 'running') {
        throw new Error(`AudioContext still not running after resume (state: ${nativeCtx.state})`);
      }

      console.log('[FurnaceDispatch] Loading worklet module...');
      await FurnaceDispatchEngine.ensureModuleLoaded(nativeCtx);
      console.log('[FurnaceDispatch] Worklet module loaded, creating node...');

      // Create worklet node using native AudioWorkletNode
      // (toneCreateAudioWorkletNode was throwing InvalidStateError)
      try {
        const TOTAL_OUTPUTS = 1 + FurnaceDispatchEngine.MAX_ISOLATION_SLOTS + FurnaceDispatchEngine.MAX_DUB_CHANNELS;
        this.workletNode = new AudioWorkletNode(nativeCtx, 'furnace-dispatch-processor', {
          numberOfOutputs: TOTAL_OUTPUTS,
          outputChannelCount: new Array(TOTAL_OUTPUTS).fill(2),
          processorOptions: { sampleRate: nativeCtx.sampleRate }
        });
        console.log('[FurnaceDispatch] Worklet node created successfully');
      } catch (nodeErr) {
        console.error('[FurnaceDispatch] Failed to create worklet node:', nodeErr);
        console.error('[FurnaceDispatch] Context state at failure:', nativeCtx.state);
        throw nodeErr;
      }

      // Handle messages from worklet
      this.workletNode.port.onmessage = (event) => {
        this.handleWorkletMessage(event.data);
      };

      // Create WASM ready promise with timeout before sending init
      this._wasmReadyPromise = new Promise<void>((resolve, reject) => {
        this._wasmReadyResolve = resolve;
        this._wasmReadyReject = reject;
        setTimeout(() => reject(new Error('FurnaceDispatch WASM ready timeout after 10s')), 10000);
      });

      // Send init message with WASM binary and JS code
      this.workletNode.port.postMessage({
        type: 'init',
        sampleRate: nativeCtx.sampleRate,
        wasmBinary: FurnaceDispatchEngine.cache.wasmBinary,
        jsCode: FurnaceDispatchEngine.cache.jsCode,
        standIns: STAND_INS,
      });

      // Wait for worklet WASM compilation to complete
      await this._wasmReadyPromise;

      // CRITICAL: Connect worklet through a silent keepalive to destination.
      // Without a path to destination, the browser never calls process().
      try {
        connectKeepalive(this.workletNode!, nativeCtx);
      } catch (e) {
        console.warn('[FurnaceDispatch] Keepalive connection failed:', e);
      }

      this.initialized = true;
    } catch (err) {
      console.error('[FurnaceDispatch] Init failed:', err);
      // The next init() builds a new node
      endWorklet(this.workletNode);
      this.workletNode = null;
      throw err;
    } finally {
      this.initializing = false;
    }
  }

  private static async ensureModuleLoaded(context: AudioContext): Promise<void> {
    if (this.cache.loadedContexts.has(context)) return;

    const existingPromise = this.cache.initPromises.get(context);
    if (existingPromise) return existingPromise;

    const initPromise = (async () => {
      const baseUrl = import.meta.env.BASE_URL || '/';
      const cacheBuster = `?v=${Date.now()}`;

      // Ensure context is running before loading worklet module
      // audioWorklet.addModule() throws InvalidStateError on suspended contexts
      console.log('[FurnaceDispatch] ensureModuleLoaded: context state =', context.state);
      if (context.state !== 'running') {
        console.log('[FurnaceDispatch] ensureModuleLoaded: resuming context...');
        try {
          await context.resume();
          console.log('[FurnaceDispatch] ensureModuleLoaded: context resumed, state =', context.state);
        } catch (e) {
          console.warn('[FurnaceDispatch] ensureModuleLoaded: failed to resume:', e);
        }
      }

      // Load worklet module
      console.log('[FurnaceDispatch] ensureModuleLoaded: adding worklet module...');
      let workletModuleLoaded = false;
      try {
        // The shared per-voice audio stream the worklet streams its scopes through.
        await addWorkletModule(context, `${baseUrl}worklets/channel-stream.js`);
        await addWorkletModule(context, `${baseUrl}furnace-dispatch/FurnaceDispatch.worklet.js${cacheBuster}`);
        console.log('[FurnaceDispatch] ensureModuleLoaded: worklet module added');
        workletModuleLoaded = true;
      } catch (e: unknown) {
        // Swallow expected errors:
        // - "already registered" / "duplicate" - module already loaded (safe to continue)
        // - "InvalidStateError" - context suspended (NOT safe — need retry later)
        const msg = (e instanceof Error ? e.message : String(e));
        const name = (e instanceof Error ? e.name : '');
        if (msg.includes('already') || msg.includes('duplicate')) {
          console.log('[FurnaceDispatch] ensureModuleLoaded: worklet already loaded');
          workletModuleLoaded = true;
        } else if (name === 'InvalidStateError') {
          console.warn('[FurnaceDispatch] ensureModuleLoaded: context suspended, worklet not loaded (will retry)');
          // Don't mark as loaded — allow retry when context is running
        } else {
          throw new Error(`Failed to load FurnaceDispatch worklet: ${msg}`);
        }
      }

      // Fetch WASM and JS code (shared across contexts)
      if (!this.cache.wasmBinary || !this.cache.jsCode) {
        const [wasmResponse, jsResponse] = await Promise.all([
          fetch(`${baseUrl}furnace-dispatch/FurnaceDispatch.wasm${cacheBuster}`, { cache: 'no-store' }),
          fetch(`${baseUrl}furnace-dispatch/FurnaceDispatch.js${cacheBuster}`, { cache: 'no-store' })
        ]);

        if (wasmResponse.ok) {
          this.cache.wasmBinary = await wasmResponse.arrayBuffer();
        }
        if (jsResponse.ok) {
          let code = await jsResponse.text();
          // Transform Emscripten output for AudioWorklet scope
          // Polyfill URL (not available in AudioWorklet WorkletGlobalScope)
          const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
          code = urlPolyfill + code
            .replace(/import\.meta\.url/g, "'.'")
            .replace(/export\s+default\s+\w+;?/g, '')
            .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
            .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
            .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');
          code += '\nvar createFurnaceDispatch = createFurnaceDispatch || Module;';
          this.cache.jsCode = code;
        }
      }

      // Only mark context as loaded if the worklet module was actually loaded
      // Don't cache on suspended context — allow retry when context is running
      if (workletModuleLoaded) {
        this.cache.loadedContexts.add(context);
      } else {
        // Remove from initPromises so retry is possible
        this.cache.initPromises.delete(context);
      }
    })();

    this.cache.initPromises.set(context, initPromise);
    return initPromise;
  }

  private handleWorkletMessage(data: Record<string, unknown>): void {
    switch (data.type) {
      case 'ready':
        console.log('[FurnaceDispatch] Worklet ready');
        if (this._wasmReadyResolve) {
          this._wasmReadyResolve();
          this._wasmReadyResolve = null;
        }
        break;

      case 'chipCreated': {
        // Track chip in multi-chip map (Furnace disCont[] pattern)
        this.chips.set(data.platformType as number, {
          handle: data.handle as number,
          numChannels: data.numChannels as number
        });
        // Rebuild osc data array for total channels across all chips
        let totalOscChannels = 0;
        for (const chip of this.chips.values()) totalOscChannels += chip.numChannels;
        this.latestOscData = new Array(totalOscChannels).fill(null);
        console.log(`[FurnaceDispatch] Chip created: platform=${data.platformType}, channels=${data.numChannels}, total chips=${this.chips.size}`);
        // Resolve per-platform chip creation promise
        const chipPromise = this._chipCreatedPromises.get(data.platformType as number);
        if (chipPromise) {
          chipPromise.resolve();
          this._chipCreatedPromises.delete(data.platformType as number);
        }
        break;
      }

      case 'oscData':
        this.latestOscData = data.channels as (Int16Array | null)[];
        for (const cb of this.oscCallbacks) {
          cb(data.channels as (Int16Array | null)[], data.frame as number | undefined, data.sampleRate as number | undefined);
        }
        break;

      case 'oscilloscopeClear':
        // Worklet signals the sequencer stopped and the scope store should
        // be wiped. Forwards to subscribers so FurnaceDispatchSynth (and
        // any other listener) can clear the scope store.
        this.latestOscData = [];
        for (const cb of this.oscCallbacks) cb([]);
        break;

      case 'error':
        console.error('[FurnaceDispatch] Worklet error:', data.message, data.stack ?? '');
        if (this._wasmReadyReject) {
          this._wasmReadyReject(new Error(data.message as string));
          this._wasmReadyReject = null;
          this._wasmReadyResolve = null;
        }
        // A throw in the worklet's seqLoadSong handler never posts seqLoaded: fail the pending load.
        if (data.requestType === 'seqLoadSong') this._settleSeqLoad(new Error(data.message as string));
        break;

      case 'seqLoaded':
        console.log('[FurnaceDispatch] Sequencer song loaded, result:', data.result);
        this._settleSeqLoad(data.result === 0 ? null : new Error(`seqLoadSong failed: ${data.result}`));
        break;

      case 'seqPosition':
        this.onSongRow?.({ position: data.order as number, row: data.row as number });
        for (const cb of this._seqPositionCallbacks) {
          cb(data.order as number, data.row as number, data.audioTime as number | undefined);
        }
        break;

      case 'chLevels':
        meterFeed.reportFromWorklet(data as { levels: number[]; noteStarts: number[]; audioTime: number }, this._nativeCtx);
        break;

      case 'seqEnded':
        meterFeed.clearHeld();
        for (const cb of this._seqEndedCallbacks) cb();
        break;

      case 'sampleMem': {
        const wait = this._sampleMemWaiters.get(data.platformType as number);
        this._sampleMemWaiters.delete(data.platformType as number);
        wait?.(data.blocks as DispatchSampleRom[]);
        break;
      }

      case 'regPool': {
        const wait = this._regPoolWaiters.get(data.platformType as number);
        this._regPoolWaiters.delete(data.platformType as number);
        wait?.(data.bytes as Uint8Array);
        break;
      }

      case 'memCompo': {
        const wait = this._memCompoWaiters.get(data.platformType as number);
        this._memCompoWaiters.delete(data.platformType as number);
        wait?.(data.compo as FurnaceMemCompo | null);
        break;
      }

      case 'regCapture':
        this._regCaptureBatches.push(...(data.batches as DispatchRegBatch[]));
        break;

      case 'cmdLog': {
        // Automation capture: decode command log entries from worklet
        const entries = data.entries as Array<{ tick: number; cmd: number; channel: number; value1: number; value2: number }>;
        if (entries && entries.length > 0) {
          for (const cb of this._cmdLogCallbacks) {
            cb(entries);
          }
        }
        break;
      }

      case 'isolationReady':
        console.log(`[FurnaceDispatch] Isolation slot ${data.slotIndex} ready, mask=0x${(data.channelMask as number).toString(16)}`);
        break;

      case 'diagIsolation':
        console.log('[FurnaceDispatch] Isolation diagnostic:', data);
        break;

      case 'debug':
        if ((window as any).FURNACE_DEBUG) console.log(data.msg);
        break;
    }
  }

  /**
   * Destroy a chip dispatch instance. Used to clean up chips from previous songs.
   */
  destroyChip(platformType: number): void {
    if (!this.chips.has(platformType)) return;
    this.workletNode?.port.postMessage({ type: 'destroyChip', platformType });
    this.chips.delete(platformType);
    this._samplesUploadedForPlatform.delete(platformType);
    this._wavetablesUploadedForPlatform.delete(platformType);
  }

  /**
   * Create a chip dispatch instance for the given platform.
   * The worklet handles reuse if the same platform already exists.
   */
  async createChip(platformType: number, sampleRate?: number): Promise<void> {
    // If the chip already exists (created by another synth sharing the same platform), skip
    if (this.chips.has(platformType)) {
      return;
    }

    // If another synth is already creating this platform's chip, share its promise
    const existing = this._chipCreatedPromises.get(platformType);
    if (existing) {
      return; // waitForChipCreated will use the shared promise
    }

    // Set up per-platform chip created promise BEFORE any await — prevents race
    // where multiple synths pass the check above before the first sets the promise.
    let resolve!: () => void;
    const promise = new Promise<void>((r) => { resolve = r; });
    this._chipCreatedPromises.set(platformType, { promise, resolve });

    // Ensure the worklet module is loaded first
    if (this._nativeCtx) {
      await FurnaceDispatchEngine.ensureModuleLoaded(this._nativeCtx);
    }

    if (!this.workletNode) {
      console.error(`[FurnaceDispatch] createChip(${platformType}): workletNode is NULL!`);
      this._chipCreatedPromises.delete(platformType);
      return;
    }

    this.workletNode.port.postMessage({
      type: 'createChip',
      platformType,
      sampleRate
    });
  }

  /**
   * Wait for the chip to be created in the worklet.
   * Uses per-platform promises so multiple synths sharing one platform don't race.
   */
  async waitForChipCreated(platformType?: number): Promise<void> {
    // If platform specified, check if chip already exists
    if (platformType !== undefined && this.chips.has(platformType)) {
      return;
    }
    // Wait for the per-platform promise
    if (platformType !== undefined) {
      const entry = this._chipCreatedPromises.get(platformType);
      if (entry) {
        await entry.promise;
        return;
      }
    }
    // Fallback: wait for any pending chip creation (legacy callers)
    for (const entry of this._chipCreatedPromises.values()) {
      await entry.promise;
      return;
    }
  }

  /**
   * Send a raw dispatch command, routed to the correct chip by platformType.
   */
  dispatch(cmd: number, chan: number, val1: number = 0, val2: number = 0, platformType?: number, time?: number): void {
    if (!this.workletNode) return;
    // Log note/instrument commands for debugging (gated — fires per note)
    if ((window as any).FURNACE_DEBUG && (cmd === DivCmd.NOTE_ON || cmd === DivCmd.INSTRUMENT)) {
      const cmdName = cmd === DivCmd.NOTE_ON ? 'NOTE_ON' : 'INSTRUMENT';
      console.log(`[FurnaceDispatch] ${cmdName} ch=${chan} val1=${val1} val2=${val2} platform=${platformType} time=${time?.toFixed(4)}`);
    }
    this.workletNode.port.postMessage({
      type: 'dispatch',
      cmd, chan, val1, val2, platformType, time
    });
  }

  /** Drop the commands still queued for a chip, or for one of its channels. */
  cancelScheduled(platformType: number, chan?: number): void {
    this.workletNode?.port.postMessage({ type: 'cancelScheduled', platformType, chan });
  }

  /**
   * Send a note on command.
   */
  noteOn(chan: number, note: number, platformType?: number, time?: number): void {
    this.dispatch(DivCmd.NOTE_ON, chan, note, 0, platformType, time);
  }

  /**
   * Send a note off command.
   */
  noteOff(chan: number, platformType?: number, time?: number): void {
    this.dispatch(DivCmd.NOTE_OFF, chan, 0, 0, platformType, time);
  }

  /**
   * Set the instrument on a channel.
   * @param force - If true, forces insChanged even if index hasn't changed.
   *   Required after uploading new instrument data to the same slot.
   */
  setInstrument(chan: number, insIndex: number, platformType?: number, force: boolean = false, time?: number): void {
    this.dispatch(DivCmd.INSTRUMENT, chan, insIndex, force ? 1 : 0, platformType, time);
  }

  /**
   * Set channel volume.
   */
  setVolume(chan: number, volume: number, platformType?: number, time?: number): void {
    this.dispatch(DivCmd.VOLUME, chan, volume, 0, platformType, time);
  }

  /**
   * Set a Game Boy instrument via binary data.
   */
  setGBInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({
      type: 'setGBInstrument',
      insIndex, insData, platformType
    });
  }

  /**
   * Set a wavetable via binary data.
   */
  setWavetable(waveIndex: number, waveData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({
      type: 'setWavetable',
      waveIndex, waveData, platformType
    });
  }

  // ========== Full Instrument Setters ==========

  /**
   * Set an FM instrument (OPN2, OPM, OPL, OPLL, etc.)
   * @param insIndex - Instrument slot (0-255)
   * @param insData - Binary FM instrument data
   */
  setFMInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setFMInstrument', insIndex, insData, platformType });
  }

  setC64Instrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setC64Instrument', insIndex, insData, platformType });
  }

  setNESInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setNESInstrument', insIndex, insData, platformType });
  }

  setSNESInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setSNESInstrument', insIndex, insData, platformType });
  }

  setN163Instrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setN163Instrument', insIndex, insData, platformType });
  }

  setFDSInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setFDSInstrument', insIndex, insData, platformType });
  }

  /**
   * Upload a generic Furnace instrument (any chip type)
   */
  uploadFurnaceInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) {
      console.error(`[FurnaceDispatch] Cannot upload instrument ${insIndex}: workletNode is null!`);
      return;
    }
    console.log(`[FurnaceDispatch] Uploading instrument ${insIndex}, ${insData.length} bytes, platform=${platformType}`);
    this.workletNode.port.postMessage({ type: 'setInstrumentFull', insIndex, insData, platformType });
  }

  setAmigaInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setAmigaInstrument', insIndex, insData, platformType });
  }

  setMultiPCMInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setMultiPCMInstrument', insIndex, insData, platformType });
  }

  setES5506Instrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setES5506Instrument', insIndex, insData, platformType });
  }

  setESFMInstrument(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setESFMInstrument', insIndex, insData, platformType });
  }

  setWaveSynth(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setWaveSynth', insIndex, insData, platformType });
  }

  setMacro(insIndex: number, macroData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setMacro', insIndex, macroData, platformType });
  }

  setInstrumentFull(insIndex: number, insData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setInstrumentFull', insIndex, insData, platformType });
  }

  /**
   * Upload a Furnace instrument in native INS2 format.
   * This is the format used in .fur files — the WASM dispatch parses feature blocks directly.
   * Unlike setInstrumentFull (which uses our custom 0xF0B1 format), this uses furnace_dispatch_load_ins2
   * which stores instruments globally (not per-dispatch-handle).
   */
  loadIns2(insIndex: number, insData: Uint8Array): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'loadIns2', insIndex, insData });
  }

  setSample(sampleIndex: number, sampleData: Uint8Array, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setSample', sampleIndex, sampleData, platformType });
  }

  renderSamples(platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'renderSamples', platformType });
  }

  // ========== Module-level Wavetable/Sample Data ==========

  /**
   * Store module-level wavetable data from a .fur file.
   * Called during song load so FurnaceDispatchSynth can upload them per-platform.
   */
  setModuleWavetables(wavetables: Array<{ data: number[]; width: number; height: number }> | null, userPlacement = false): void {
    this._moduleWavetables = wavetables;
    this._wavetablesUploadedForPlatform.clear();
    // As for samples below: instruments that had joined their own waves to the old list place them again.
    if (!userPlacement) for (const placeAgain of [...this._userSampleOwners]) placeAgain();
  }

  /**
   * Store module-level sample data from a .fur file.
   */
  setModuleSamples(samples: Array<{ data: Int16Array | Int8Array | Uint8Array; rate: number; depth: number;
    samples?: number; loopStart: number; loopEnd: number; loopMode: number; name: string }> | null,
    userPlacement = false): void {
    this._moduleSamples = samples;
    this._samplesUploadedForPlatform.clear();
    // The song's list replaced the one user-sample instruments had joined: their samples are
    // gone from it and their uploaded sample indices name other samples. They place again.
    if (!userPlacement) for (const placeAgain of [...this._userSampleOwners]) placeAgain();
  }

  private _userSampleOwners = new Set<() => void>();

  /**
   * For an instrument that joined its own samples or waves to the module list (setModuleSamples or
   * setModuleWavetables with userPlacement): `placeAgain` runs each time the song's list replaces it. Returns the unsubscribe.
   */
  onModuleSamplesReplaced(placeAgain: () => void): () => void {
    this._userSampleOwners.add(placeAgain);
    return () => { this._userSampleOwners.delete(placeAgain); };
  }

  /** Replace the song's samples while it plays and write them to every chip that exists. */
  replaceModuleSamples(samples: Parameters<FurnaceDispatchEngine['setModuleSamples']>[0]): void {
    this.setModuleSamples(samples);
    for (const chipId of this.chips.keys()) this.uploadModuleSamplesToPlatform(chipId, true);
  }

  /** Replace the song's wavetables while it plays and write them to every chip that exists. */
  replaceModuleWavetables(wavetables: Array<{ data: number[]; width: number; height: number }>): void {
    this.setModuleWavetables(wavetables.length ? wavetables : null);
    for (const chipId of this.chips.keys()) this.uploadModuleWavetablesToPlatform(chipId, true);
  }

  /** Get stored module wavetables (used by FurnaceDispatchSynth during chip init). */
  getModuleWavetables(): Array<{ data: number[]; width: number; height: number }> | null {
    return this._moduleWavetables;
  }

  /** Get stored module samples (used by FurnaceDispatchSynth during chip init). */
  getModuleSamples(): Array<{ data: Int16Array | Int8Array | Uint8Array; rate: number; depth: number;
    loopStart: number; loopEnd: number; loopMode: number; name: string }> | null {
    return this._moduleSamples;
  }

  /**
   * Upload all stored module wavetables to a specific platform.
   * Called by FurnaceDispatchSynth after chip creation.
   */
  uploadModuleWavetablesToPlatform(platformType: number, force?: boolean): void {
    const wavetables = this._moduleWavetables ?? [];
    // No data ends the list there, on every chip: the previous song's wavetables above it go away.
    if (this._wavetablesInWasm > wavetables.length) this.setWavetable(wavetables.length, new Uint8Array(0), platformType);
    this._wavetablesInWasm = Math.min(this._wavetablesInWasm, wavetables.length);
    if (wavetables.length === 0) return;
    if (!force && this._wavetablesUploadedForPlatform.has(platformType)) return;
    console.log(`[FurnaceDispatch] Uploading ${wavetables.length} module wavetables to platform ${platformType}`);
    for (let i = 0; i < wavetables.length; i++) {
      const wt = wavetables[i];
      // Binary format: 4 bytes width (int32 LE) + 4 bytes height (int32 LE) + width * 4 bytes data (int32 LE each)
      const waveData = new Uint8Array(8 + wt.data.length * 4);
      const view = new DataView(waveData.buffer);
      view.setInt32(0, wt.width, true);
      // The second field is DivWavetable::max (furnace_dispatch_set_wavetable); `height` is that max.
      view.setInt32(4, wt.height, true);
      for (let j = 0; j < wt.data.length; j++) {
        view.setInt32(8 + j * 4, wt.data[j], true);
      }
      this.setWavetable(i, waveData, platformType);
    }
    this._wavetablesInWasm = wavetables.length;
    this._wavetablesUploadedForPlatform.add(platformType);
  }

  /**
   * Upload all stored module samples to a specific platform.
   * Called by FurnaceDispatchSynth after chip creation.
   */
  uploadModuleSamplesToPlatform(platformType: number, force?: boolean): void {
    const samples = this._moduleSamples ?? [];
    // No data ends the list there, on every chip: the previous song's samples above it go away.
    const stale = this._samplesInWasm > samples.length;
    if (stale) this.setSample(samples.length, new Uint8Array(0), platformType);
    this._samplesInWasm = Math.min(this._samplesInWasm, samples.length);
    if (samples.length === 0) {
      if (stale) for (const chipId of new Set([platformType, ...this.chips.keys()])) this.renderSamples(chipId);
      return;
    }
    // Skip if samples were already uploaded for this platform (e.g., by another instrument
    // sharing the same chip). The sequencer path in TrackerReplayer passes force=true to
    // ensure samples are re-uploaded when a new song starts playing.
    if (!force && this._samplesUploadedForPlatform.has(platformType)) return;
    console.log(`[FurnaceDispatch] Uploading ${samples.length} module samples to platform ${platformType}`);
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const headerSize = 32;
      // Determine sample count (frame count) and PCM byte size
      // For compressed formats (DPCM, ADPCM, BRR), data.length is BYTE count, not frame count
      let sampleCount: number;
      let pcmBytes: number;
      if (s.depth === 16) {
        // 16-bit: Int16Array has 1 element per sample, Uint8Array has 2 bytes per sample
        sampleCount = s.data instanceof Int16Array ? s.data.length : Math.floor(s.data.length / 2);
        pcmBytes = sampleCount * 2;
      } else if (s.depth === 8) {
        // 8-bit: 1 byte per sample
        sampleCount = s.data.length;
        pcmBytes = s.data.length;
      } else {
        // Compressed format: use explicit frame count if available, else data.length
        sampleCount = (s as any).samples || s.data.length;
        pcmBytes = s.data.length;
      }
      const data = new Uint8Array(headerSize + pcmBytes);
      const header = new DataView(data.buffer);
      header.setUint32(0, sampleCount, true);     // samples (frame count)
      header.setInt32(4, s.loopStart, true);       // loopStart
      header.setInt32(8, s.loopEnd, true);         // loopEnd
      header.setUint8(12, s.depth);                // depth (DIV_SAMPLE_DEPTH)
      header.setUint8(13, s.loopMode);             // loopMode (0=fwd, 1=back, 2=pingpong)
      header.setUint32(16, s.rate, true);          // centerRate (C-4 rate)
      header.setUint8(22, s.loopEnd > s.loopStart ? 1 : 0); // loop enabled flag
      // Copy PCM data
      if (s.data instanceof Int16Array) {
        // Int16Array → write as little-endian 16-bit samples
        const pcmView = new DataView(data.buffer, headerSize);
        for (let j = 0; j < s.data.length; j++) {
          pcmView.setInt16(j * 2, s.data[j], true);
        }
      } else {
        // Int8Array or Uint8Array → copy bytes directly
        data.set(new Uint8Array(s.data.buffer, s.data.byteOffset, s.data.byteLength), headerSize);
      }
      this.setSample(i, data, platformType);
    }
    this._samplesInWasm = samples.length;
    this.renderSamples(platformType);
    this._samplesUploadedForPlatform.add(platformType);
  }

  // ========== Macro Control ==========

  setMacrosEnabled(enabled: boolean, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setMacrosEnabled', enabled, platformType });
  }

  clearMacros(insIndex: number, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'clearMacros', insIndex, platformType });
  }

  releaseMacros(chan: number, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'releaseMacros', chan, platformType });
  }

  // ========== Compatibility Flags ==========

  /**
   * Set all compatibility flags at once
   * @param flags - Object with flag values
   */
  setCompatFlags(flags: CompatFlags, platformType?: number): void {
    if (!this.workletNode) return;

    // Convert flags object to byte array in struct order
    const flagArray = new Uint8Array(58);
    flagArray[0] = flags.limitSlides ? 1 : 0;
    flagArray[1] = flags.linearPitch ?? 2; // Default to full linear
    flagArray[2] = flags.pitchSlideSpeed ?? 0;
    flagArray[3] = flags.loopModality ?? 0;
    flagArray[4] = flags.delayBehavior ?? 0;
    flagArray[5] = flags.jumpTreatment ?? 0;
    flagArray[6] = flags.properNoiseLayout ? 1 : 0;
    flagArray[7] = flags.waveDutyIsVol ? 1 : 0;
    flagArray[8] = flags.resetMacroOnPorta ? 1 : 0;
    flagArray[9] = flags.legacyVolumeSlides ? 1 : 0;
    flagArray[10] = flags.compatibleArpeggio ? 1 : 0;
    flagArray[11] = flags.noteOffResetsSlides ? 1 : 0;
    flagArray[12] = flags.targetResetsSlides ? 1 : 0;
    flagArray[13] = flags.arpNonPorta ? 1 : 0;
    flagArray[14] = flags.algMacroBehavior ? 1 : 0;
    flagArray[15] = flags.brokenShortcutSlides ? 1 : 0;
    flagArray[16] = flags.ignoreDuplicateSlides ? 1 : 0;
    flagArray[17] = flags.stopPortaOnNoteOff ? 1 : 0;
    flagArray[18] = flags.continuousVibrato ? 1 : 0;
    flagArray[19] = flags.brokenDACMode ? 1 : 0;
    flagArray[20] = flags.oneTickCut ? 1 : 0;
    flagArray[21] = flags.newInsTriggersInPorta ? 1 : 0;
    flagArray[22] = flags.arp0Reset ? 1 : 0;
    flagArray[23] = flags.brokenSpeedSel ? 1 : 0;
    flagArray[24] = flags.noSlidesOnFirstTick ? 1 : 0;
    flagArray[25] = flags.rowResetsArpPos ? 1 : 0;
    flagArray[26] = flags.ignoreJumpAtEnd ? 1 : 0;
    flagArray[27] = flags.buggyPortaAfterSlide ? 1 : 0;
    flagArray[28] = flags.gbInsAffectsEnvelope ? 1 : 0;
    flagArray[29] = flags.sharedExtStat ? 1 : 0;
    flagArray[30] = flags.ignoreDACModeOutsideIntendedChannel ? 1 : 0;
    flagArray[31] = flags.e1e2AlsoTakePriority ? 1 : 0;
    flagArray[32] = flags.newSegaPCM ? 1 : 0;
    flagArray[33] = flags.fbPortaPause ? 1 : 0;
    flagArray[34] = flags.snDutyReset ? 1 : 0;
    flagArray[35] = flags.pitchMacroIsLinear ? 1 : 0;
    flagArray[36] = flags.oldOctaveBoundary ? 1 : 0;
    flagArray[37] = flags.noOPN2Vol ? 1 : 0;
    flagArray[38] = flags.newVolumeScaling ? 1 : 0;
    flagArray[39] = flags.volMacroLinger ? 1 : 0;
    flagArray[40] = flags.brokenOutVol ? 1 : 0;
    flagArray[41] = flags.brokenOutVol2 ? 1 : 0;
    flagArray[42] = flags.e1e2StopOnSameNote ? 1 : 0;
    flagArray[43] = flags.brokenPortaArp ? 1 : 0;
    flagArray[44] = flags.snNoLowPeriods ? 1 : 0;
    flagArray[45] = flags.disableSampleMacro ? 1 : 0;
    flagArray[46] = flags.oldArpStrategy ? 1 : 0;
    flagArray[47] = flags.brokenPortaLegato ? 1 : 0;
    flagArray[48] = flags.brokenFMOff ? 1 : 0;
    flagArray[49] = flags.preNoteNoEffect ? 1 : 0;
    flagArray[50] = flags.oldDPCM ? 1 : 0;
    flagArray[51] = flags.resetArpPhaseOnNewNote ? 1 : 0;
    flagArray[52] = flags.ceilVolumeScaling ? 1 : 0;
    flagArray[53] = flags.oldAlwaysSetVolume ? 1 : 0;
    flagArray[54] = flags.oldSampleOffset ? 1 : 0;
    flagArray[55] = flags.oldCenterRate ? 1 : 0;
    flagArray[56] = flags.noVolSlideReset ? 1 : 0;
    flagArray[57] = flags.arpSpeedGlobal ? 1 : 0;

    this.workletNode.port.postMessage({ type: 'setCompatFlags', flags: flagArray, platformType });
  }

  /**
   * Send raw DivCompatFlags struct bytes to ALL chip dispatch instances.
   * Used by the WASM parser path which extracts the struct directly from C++.
   */
  setCompatFlagsRaw(flagBytes: Uint8Array): void {
    if (!this.workletNode) return;
    // Send to all chips — no platformType means worklet will apply to all
    this.workletNode.port.postMessage({ type: 'setCompatFlags', flags: flagBytes });
  }

  setCompatFlag(flagIndex: number, value: number, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setCompatFlag', flagIndex, value, platformType });
  }

  resetCompatFlags(platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'resetCompatFlags', platformType });
  }

  setLinearPitch(mode: 0 | 1 | 2, platformType?: number): void {
    this.setCompatFlag(CompatFlag.LINEAR_PITCH, mode, platformType);
  }

  setTickRate(hz: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setTickRate', hz });
  }

  /**
   * Set chip-specific flags (clock selection, chip model, etc.)
   * @param flagsStr - key=value string (newline-separated)
   * @param platformType - which chip to set flags on
   */
  setChipFlags(flagsStr: string, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setChipFlags', flagsStr, platformType });
  }

  /**
   * Set A-4 tuning frequency for all chips.
   * @param tuning - tuning in Hz (default 440.0)
   */
  setTuning(tuning: number, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setTuning', tuning, platformType });
  }

  /**
   * Give every chip the song's own dispatch settings: the compat flags (pitch
   * model, slide behaviour), the per-chip flag strings (clock, model) and the
   * tuning. One place, called by startWithCoordinator once the chips exist.
   *
   * Applied from usePatternPlayback's `.then` alone, they raced the chip
   * creation: a chip created afterwards kept the defaults (linearPitch 0)
   * while the sequencer computed pitch in the song's units (linear), so a
   * DefleMask vibrato of +-47 became +-5 semitones: "off key and wobbly"
   * (7_grand_cop.dmf, 2026-10-06).
   */
  applySongDispatchSettings(
    data: { compatFlags?: object; chipFlags?: string[]; tuning?: number },
    chipIds: readonly number[] | undefined,
  ): void {
    const cf = data.compatFlags as Record<string, unknown> | undefined;
    if (cf && Object.keys(cf).length > 0) {
      if (cf._packed && cf._dispatchFlags) this.setCompatFlagsRaw(cf._dispatchFlags as Uint8Array);
      else this.setCompatFlags(cf as unknown as CompatFlags);
    } else {
      // A kept chip still has the previous song's flags; a song without any plays on the defaults, as on a new chip.
      chipKeysFor(chipIds ?? []).forEach((key) => this.resetCompatFlags(key));
    }
    // Always sent, defaults included: a chip kept from the previous song still has that
    // song's clock and tuning (an NTSC A-440 song after a PAL A-436 one played off key).
    chipKeysFor(chipIds ?? []).forEach((key, i) => this.setChipFlags(data.chipFlags?.[i] ?? '', key));
    this.setTuning(data.tuning ?? 440);
  }

  /** Create the chips (keys) that do not exist yet; false when isStillCurrent turned false on the way. */
  private async createSongChips(chipIds: readonly number[], isStillCurrent: () => boolean = () => true): Promise<boolean> {
    const _log = console.log.bind(console);
    for (const chipId of chipIds) {
      if (this.hasChip(chipId)) { _log(`[FurnaceDispatchEngine] reusing existing chip ${chipId}`); continue; }
      _log(`[FurnaceDispatchEngine] creating new chip ${chipId}`);
      await this.createChip(chipId);
      if (!isStillCurrent()) { _log('[FurnaceDispatchEngine] ABORTED: not current after createChip'); return false; }
      await this.waitForChipCreated(chipId);
      if (!isStillCurrent()) { _log('[FurnaceDispatchEngine] ABORTED: not current after waitForChipCreated'); return false; }
    }
    return true;
  }

  /**
   * Bring up an opened song's chips with its flags and mix, before the first Play: Furnace previews an
   * instrument on the song chip with the song's flags, so keyboard notes (setSongChannel) need that chip
   * from load on. Without it they fell back to stand-alone chips (a YM2610 song's SSG on an AY-3-8910
   * at the default post-amp, ~15 dB under the FM) until Play created it.
   * `reset` puts the chips in the state those flags start them in; it cuts sounding notes, so only a song
   * open asks for it.
   */
  async prepareSongChips(nativeData: import('@/types/tracker').FurnaceNativeData, reset = false): Promise<void> {
    if (!this.isInitialized) {
      const { getDevilboxAudioContext } = await import('@utils/audio-context');
      await this.init(getDevilboxAudioContext() as unknown as Record<string, unknown>);
    }
    const keys = chipKeysFor(nativeData.chipIds ?? []);
    await this.createSongChips(keys);
    this.orderChips(keys);
    this.applySongDispatchSettings(nativeData, nativeData.chipIds);
    // A chip reads some flags (the NES dpcmMode) only at reset, as Furnace's init does after setFlags.
    if (reset) for (const key of keys) this.reset(key);
    this.sendMixVolumes(nativeData);
  }

  /**
   * Send per-song mix volumes to the worklet (masterVol, systemVol, systemPan).
   * Matches upstream Furnace: vol = systemVol[chip] * postAmp * masterVol.
   */
  sendMixVolumes(nativeData: import('@/types/tracker').FurnaceNativeData): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({
      type: 'setMixVolumes',
      masterVol: nativeData.masterVol ?? 1.0,
      chipIds: chipKeysFor(nativeData.chipIds ?? []),
      systemVol: nativeData.systemVol ?? [],
      systemPan: nativeData.systemPan ?? [],
      systemPanFR: nativeData.systemPanFR ?? [],
    });
  }

  reset(platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'reset', platformType });
  }

  forceIns(platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'forceIns', platformType });
  }

  mute(chan: number, muted: boolean, platformType?: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'mute', chan, mute: muted, platformType });
  }

  /**
   * Subscribe to oscilloscope data updates (~30fps).
   */
  onOscData(callback: OscDataCallback): () => void {
    this.oscCallbacks.add(callback);
    return () => { this.oscCallbacks.delete(callback); };
  }

  /**
   * Start capturing chip register writes (drained once per chip tick in the
   * worklet). Clears any earlier capture. Call before playback starts.
   */
  startRegCapture(): void {
    this._regCaptureBatches = [];
    this.workletNode?.port.postMessage({ type: 'setRegCapture', enable: true });
  }

  /** Stop capturing; batches already posted stay collected. */
  stopRegCapture(): void {
    this.workletNode?.port.postMessage({ type: 'setRegCapture', enable: false });
  }

  /** The raw captured batches (NES native export: control events and every platform are kept). */
  getRegCaptureBatches(): readonly DispatchRegBatch[] {
    return this._regCaptureBatches;
  }

  /**
   * The captured writes as VGMExporter log entries (timestamp in samples at
   * the worklet sample rate; chips with no VGM mapping are left out).
   */
  getRegCaptureLog(): RegisterWrite[] {
    return batchesToRegisterWrites(this._regCaptureBatches);
  }

  /**
   * The chip's sample ROMs after renderSamples (YM2610: ADPCM-A and ADPCM-B),
   * for the VGM export's 0x67 data blocks. Resolves empty if the worklet does
   * not answer within a second.
   */
  getSampleRoms(platformType: number): Promise<DispatchSampleRom[]> {
    return new Promise(resolve => {
      const timer = setTimeout(() => { this._sampleMemWaiters.delete(platformType); resolve([]); }, 1000);
      this._sampleMemWaiters.set(platformType, roms => { clearTimeout(timer); resolve(roms); });
      this.workletNode?.port.postMessage({ type: 'getSampleMem', platformType });
    });
  }

  /** Platform ids of the running chips, in creation order. */
  getChipPlatforms(): number[] { return [...this.chips.keys()]; }

  /**
   * The chip's register pool (DivDispatch::getRegisterPool), a copy; empty when
   * the chip has none or the worklet does not answer within a second.
   */
  getRegisterPool(platformType: number): Promise<Uint8Array> {
    return new Promise(resolve => {
      const timer = setTimeout(() => { this._regPoolWaiters.delete(platformType); resolve(new Uint8Array(0)); }, 1000);
      this._regPoolWaiters.set(platformType, b => { clearTimeout(timer); resolve(b); });
      this.workletNode?.port.postMessage({ type: 'getRegPool', platformType });
    });
  }

  /**
   * Furnace's own memory composition of the chip (DivDispatch::getMemCompo):
   * regions, capacity and use. Valid after renderSamples. Null when the chip
   * reports none or the worklet does not answer within a second.
   */
  getMemCompo(platformType: number, index = 0): Promise<FurnaceMemCompo | null> {
    return new Promise(resolve => {
      const timer = setTimeout(() => { this._memCompoWaiters.delete(platformType); resolve(null); }, 1000);
      this._memCompoWaiters.set(platformType, c => { clearTimeout(timer); resolve(c); });
      // index: which of the chip's memories (YM2610: 0 ADPCM-A, 1 ADPCM-B).
      this.workletNode?.port.postMessage({ type: 'getMemCompo', platformType, index });
    });
  }

  /** Sample rate of the timestamps in getRegCaptureLog (the native context rate). */
  get regCaptureSampleRate(): number { return this._nativeCtx?.sampleRate ?? 44100; }

  /** Enable/disable command log capture for automation lanes */
  enableCmdLog(enable: boolean): void {
    this.workletNode?.port.postMessage({ type: 'enableCmdLog', enable });
  }

  /** Subscribe to command log entries (for automation capture) */
  onCmdLog(callback: (entries: Array<{ tick: number; cmd: number; channel: number; value1: number; value2: number }>) => void): () => void {
    this._cmdLogCallbacks.add(callback);
    return () => { this._cmdLogCallbacks.delete(callback); };
  }

  /**
   * Get the latest oscilloscope data for all channels.
   */
  getOscData(): (Int16Array | null)[] {
    return this.latestOscData;
  }

  /**
   * Get the worklet node for audio graph connection.
   */
  getWorkletNode(): AudioWorkletNode | null {
    return this.workletNode;
  }

  /**
   * Get the native AudioContext the engine was initialized with.
   * Needed for creating native GainNodes in the same context as the worklet.
   */
  getNativeCtx(): AudioContext | null {
    return this._nativeCtx;
  }

  // ========== IsolationCapableEngine interface ==========

  isAvailable(): boolean {
    return this.initialized && this.workletNode !== null;
  }

  getAudioContext(): AudioContext | null {
    return this._nativeCtx;
  }

  /** The sequencer plays the song's own instruments; a derived (composed) song numbers them its own way. */
  private _playsSongInstruments = false;

  /** The song row as it plays, null on stop: the isolation slots of instruments sleep between their notes (slotSleep.ts). */
  onSongRow: ((at: { position: number; row: number } | null) => void) | null = null;

  supportsInstrumentSlots(): boolean {
    return this._playsSongInstruments;
  }

  /** DEViLBOX instrument ids as the instrument column of the module numbers them (collectIns2Uploads fills those slots). */
  private _moduleInstruments(ids: readonly number[]): number[] {
    const instruments = getInstrumentStoreRefOrNull()?.getState().instruments ?? [];
    return instruments.flatMap((inst, i) => (ids.includes(inst.id) ? [inst.furnace?.furnaceIndex ?? i] : []));
  }

  addIsolation(slotIndex: number, channelMask: number, instruments?: SlotInstruments): void {
    if (!this.workletNode || slotIndex < 0 || slotIndex >= FurnaceDispatchEngine.MAX_ISOLATION_SLOTS) return;
    this._isolationSlotMasks[slotIndex] = channelMask;
    this.workletNode.port.postMessage({
      type: 'addIsolation', slotIndex, channelMask,
      ...(instruments?.only && { only: this._moduleInstruments(instruments.only) }),
      ...(instruments?.without && { without: this._moduleInstruments(instruments.without) }),
    });
    console.log(`[FurnaceDispatch] addIsolation: slot=${slotIndex}, mask=0x${channelMask.toString(16)}`);
  }

  /** Move a running slot to other channels; the instruments it is limited to stay. */
  updateIsolationMask(slotIndex: number, channelMask: number): void {
    if (!this.workletNode || slotIndex < 0 || slotIndex >= FurnaceDispatchEngine.MAX_ISOLATION_SLOTS) return;
    this._isolationSlotMasks[slotIndex] = channelMask;
    this.workletNode.port.postMessage({ type: 'updateIsolationMask', slotIndex, channelMask });
  }

  removeIsolation(slotIndex: number): void {
    if (!this.workletNode || slotIndex < 0 || slotIndex >= FurnaceDispatchEngine.MAX_ISOLATION_SLOTS) return;
    this._isolationSlotMasks[slotIndex] = null;
    this.workletNode.port.postMessage({ type: 'removeIsolation', slotIndex });
  }

  diagIsolation(): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'diagIsolation' });
  }

  removeAllIsolation(): void {
    for (let i = 0; i < FurnaceDispatchEngine.MAX_ISOLATION_SLOTS; i++) {
      if (this._isolationSlotMasks[i] !== null) {
        this.removeIsolation(i);
      }
    }
  }

  // ========== Platform-Specific Dispatch Helpers ==========

  /**
   * Send an FM command using the FMCommands helper
   * @param chan - Channel number
   * @param command - Command object from FMCommands
   */
  dispatchFM(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchC64(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchSNES(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchGB(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchNES(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchAY(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchES5506(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchN163(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchSample(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  dispatchMacro(chan: number, command: { cmd: number; val1: number; val2: number }, platformType?: number): void {
    this.dispatch(command.cmd, chan, command.val1, command.val2, platformType);
  }

  // ========== Effect Routing ==========

  /**
   * Apply a tracker effect command, translating it to the appropriate
   * dispatch commands for the current platform.
   * @param chan - Channel number
   * @param effect - Effect code (0x00-0xFF)
   * @param param - Effect parameter (0x00-0xFF)
   */
  applyEffect(chan: number, effect: number, param: number, platformType?: number): void {
    const pt = chipKeyPlatform(platformType ?? this.platform);   // a chip key routes; its platform maps the effect
    const commands = this.effectRouter.routeEffect(pt, chan, effect, param);
    for (const cmd of commands) {
      this.dispatch(cmd.cmd, cmd.chan, cmd.val1, cmd.val2, platformType);
    }
  }

  applyPlatformEffect(chan: number, effect: number, param: number, platformType?: number): void {
    const pt = chipKeyPlatform(platformType ?? this.platform);   // a chip key routes; its platform maps the effect
    const commands = this.effectRouter.routePlatformEffect(pt, chan, effect, param);
    for (const cmd of commands) {
      this.dispatch(cmd.cmd, cmd.chan, cmd.val1, cmd.val2, platformType);
    }
  }

  /**
   * Reset effect memory for all channels (call on song stop/restart).
   */
  resetEffectMemory(): void {
    this.effectRouter.resetMemory();
  }

  /**
   * Get the effect router instance for direct access if needed.
   */
  getEffectRouter(): FurnaceEffectRouter {
    return this.effectRouter;
  }

  // ─── Sequencer API ─────────────────────────────────

  /** Initialize the WASM sequencer with song dimensions */
  async seqLoadSong(numChannels: number, patLen: number, ordersLen: number): Promise<void> {
    if (!this.workletNode) throw new Error('Worklet not initialized');
    meterFeed.clearHeld();
    return new Promise((resolve, reject) => {
      this._seqLoadResolve = resolve;
      this._seqLoadReject = reject;
      this.workletNode!.port.postMessage({
        type: 'seqLoadSong',
        numChannels, patLen, ordersLen
      });
    });
  }

  private _settleSeqLoad(err: Error | null): void {
    const resolve = this._seqLoadResolve, reject = this._seqLoadReject;
    this._seqLoadResolve = null;
    this._seqLoadReject = null;
    if (err) reject?.(err); else resolve?.();
  }

  /** Send a raw message to the worklet */
  seqPostMessage(msg: Record<string, unknown>): void {
    this.workletNode?.port.postMessage(msg);
  }

  /** Set effect columns for a channel */
  seqSetEffectCols(ch: number, effectCols: number): void {
    this.workletNode?.port.postMessage({ type: 'seqSetEffectCols', ch, effectCols });
  }

  /** Start sequencer playback from given position */
  seqPlay(order = 0, row = 0): void {
    this.workletNode?.port.postMessage({ type: 'seqPlay', order, row });
    // Re-hydrate per-channel dub sends (idempotent when none active).
    rebuildDubConnections();
    // Whether instruments get slots depends on the song that now plays.
    scheduleWasmEffectRebuild();
  }

  /** Stop sequencer playback */
  seqStop(): void {
    this.workletNode?.port.postMessage({ type: 'seqStop' });
    meterFeed.clearHeld();
    this.onSongRow?.(null);
  }

  /** Seek to position without starting playback */
  seqSeek(order: number, row: number): void {
    this.workletNode?.port.postMessage({ type: 'seqSeek', order, row });
  }

  /** External clock on: the sequencer plays only the rows seqExtRow names (another player owns the song clock). */
  seqSetExtClock(on: boolean): void {
    this.workletNode?.port.postMessage({ type: 'seqSetExtClock', on });
  }

  /** External clock: play this row for `ticks` ticks at `tickRate` Hz, from audio time `at` (now when omitted). */
  seqExtRow(order: number, row: number, ticks: number, tickRate: number, at?: number): void {
    this.workletNode?.port.postMessage({ type: 'seqExtRow', order, row, ticks, tickRate, at });
  }

  /** Update a single pattern cell (incremental edit sync) */
  seqSetCell(ch: number, pat: number, row: number, col: number, val: number): void {
    this.workletNode?.port.postMessage({ type: 'seqSetCell', ch, pat, row, col, val });
  }

  /** Update an order table entry */
  seqSetOrder(ch: number, pos: number, patIdx: number): void {
    this.workletNode?.port.postMessage({ type: 'seqSetOrder', ch, pos, patIdx });
  }

  /** Register callback for sequencer position updates */
  onSeqPosition(callback: (order: number, row: number, audioTime?: number) => void): () => void {
    this._seqPositionCallbacks.add(callback);
    return () => { this._seqPositionCallbacks.delete(callback); };
  }

  /**
   * High-level "start playing this Furnace song under the given coordinator".
   *
   * Replaces ~150 lines of glue that previously lived inline in
   * TrackerReplayer.play(). Owns the entire WASM-sequencer boot sequence:
   *
   *   1. Worklet init (waits for any in-flight init promise)
   *   2. Chip lifecycle: stops the seq, destroys old chips not in the new
   *      song's chip set, creates the new song's chips that don't already
   *      exist (and waits for each to be ready).
   *   3. Re-uploads module samples (BRR / ADPCM / etc.) and resets every
   *      chip's DSP so it picks up the new sample memory.
   *   4. One-time audio routing of the dispatch engine's shared gain into
   *      the host's synth bus.
   *   5. Pre-uploads every INS2-format instrument so the sequencer can
   *      reference them by index.
   *   6. Serializes the Furnace pattern data into the WASM sequencer
   *      (uploadFurnaceToSequencer — this is the actual song data).
   *   7. Wires onSeqPosition into coordinator.dispatchEnginePosition
   *      (with audioTime so visuals stay latency-locked).
   *   8. Enables command logging and routes captured commands into the
   *      automation capture buffer.
   *   9. Calls seqPlay(initialSongPos, initialPattPos).
   *
   * Returns { started: true, cleanup } on success or { started: false } on
   * any failure (caller falls back to its TS scheduler). The cleanup
   * unwinds the position subscription and the command-log subscription;
   * call it from stop().
   *
   * Aborts cleanly if `isStillCurrent()` returns false at any await
   * boundary — this lets the host's play-generation guard cancel an
   * in-flight start when the user fires another play()/stop().
   */
  async startWithCoordinator(
    coordinator: PlaybackCoordinator,
    opts: {
      song: TrackerSong;
      /** Tone.js synth bus AudioNode for routing the dispatch engine's output. */
      synthBus: AudioNode | null;
      /** Returns false when a newer play() generation has invalidated this start. */
      isStillCurrent: () => boolean;
      initialSongPos: number;
      initialPattPos: number;
      /** The sequencer stopped by itself (FF stop song, or the last loop played). */
      onEnded?: () => void;
      /**
       * INS2 blobs by sequencer slot, for a song whose native data was derived at Play (a composed
       * song): its store instruments are not the module's, so the slots come from the derivation.
       */
      ins2Uploads?: ReadonlyArray<{ slot: number; data: Uint8Array }>;
      /**
       * Another player (libopenmpt) owns the song clock and the position display: the sequencer
       * plays the rows seqExtRow names and reports neither position nor song end.
       */
      externalClock?: boolean;
    },
  ): Promise<{ started: false } | { started: true; cleanup: () => void }> {
    if (!opts.song.furnaceNative) {
      return { started: false };
    }
    this._playsSongInstruments = !opts.ins2Uploads;
    // The samples and wavetables uploaded below are the SONG's. They used to be
    // whatever the last .fur parse had left on this singleton: a song restored
    // from a save (no parse) played its ES5506 instruments with no sample
    // memory, 450x quieter than a fresh load (FURNACE-RECOVERY-SILENT).
    this.setModuleSamples(opts.song.furnaceSamples?.length ? opts.song.furnaceSamples : null);
    this.setModuleWavetables(opts.song.furnaceWavetables?.length ? opts.song.furnaceWavetables : null);
    const _log = console.log.bind(console);
    _log(`[FurnaceDispatchEngine] startWithCoordinator called: initialized=${this.isInitialized} chips=${this.chips.size} audioRouted=${this._audioRouted}`);
    const cleanups: Array<() => void> = [];

    try {
      // ── 1. Worklet init ────────────────────────────────────────────────
      if (!this.isInitialized) {
        const { getDevilboxAudioContext } = await import('@utils/audio-context');
        const ctx = getDevilboxAudioContext();
        await this.init(ctx as unknown as Record<string, unknown>);
        if (!opts.isStillCurrent()) return { started: false };
      } else if (!this.getWorkletNode() && (this as any)._initPromise) {
        await (this as any)._initPromise;
        if (!opts.isStillCurrent()) return { started: false };
      }
      const workletNode = this.getWorkletNode();
      if (!workletNode) {
        throw new Error('FurnaceDispatchEngine worklet not initialized');
      }

      // ── 2. Chip lifecycle ──────────────────────────────────────────────
      // Stop the sequencer BEFORE destroying old chips — the process() loop
      // calls seqTick() which dispatches commands through dispatch handles.
      // If those handles are destroyed while the sequencer is still ticking,
      // we get WASM traps ("function signature mismatch", "memory access").
      this.seqStop();

      // Chip keys, not platform types: two systems of one type are two chips.
      const chipIds = chipKeysFor(opts.song.furnaceNative.chipIds ?? []);
      const newChipSet = new Set(chipIds);
      const oldChipIds = [...(this as any).chips.keys() as IterableIterator<number>];
      _log(`[FurnaceDispatchEngine] startWithCoordinator: chipIds=${JSON.stringify(chipIds)} oldChips=${JSON.stringify(oldChipIds)}`);
      for (const platformType of oldChipIds) {
        if (!newChipSet.has(platformType)) {
          _log(`[FurnaceDispatchEngine] destroying old chip ${platformType}`);
          this.destroyChip(platformType);
        }
      }
      if (!await this.createSongChips(chipIds, opts.isStillCurrent)) return { started: false };

      this.orderChips(chipIds);

      // The song's own pitch model / clock / tuning, before anything plays or resets.
      this.applySongDispatchSettings(opts.song.furnaceNative, chipIds);

      // ── 3. Module samples ─────────────────────────────────
      // Must happen every play — switching songs leaves stale samples in WASM.
      // An empty list too: it removes the previous song's samples.
      for (const chipId of chipIds) this.uploadModuleSamplesToPlatform(chipId, true);
      // The song's wavetables, the same way: a Game Boy / PCE / N163 wave channel played
      // the chip's default wave unless an instrument synth had happened to upload them
      // (No Geodudes on Mt Amber.dmf: wave RAM 0xff 0xfe 0xed... where Furnace writes the song's wave).
      for (const chipId of chipIds) this.uploadModuleWavetablesToPlatform(chipId, true);

      // ── 4. Audio routing (one-shot) ────────────────────────────────────
      // routeNativeEngineOutput() handles this when a FurnaceDispatchSynth
      // is created, but in the WASM sequencer path we may not have one.
      _log(`[FurnaceDispatchEngine] audio routing check: audioRouted=${this.audioRouted} hasSynthBus=${!!opts.synthBus} sharedGain=${!!this._sharedGain}`);
      if (!this.audioRouted && opts.synthBus) {
        const sharedGain = this.getOrCreateSharedGain();
        if (sharedGain) {
          sharedGain.connect(opts.synthBus);
          (this as any)._audioRouted = true;
          _log('[FurnaceDispatchEngine] routed dispatch audio → synthBus');
        }
      }

      // ── 5. Pre-upload INS2 instruments ─────────────────────────────────
      // The sequencer references instruments by index (0, 1, 2...) via
      // DIV_CMD_INSTRUMENT. Each instrument must be in the global table
      // or the dispatch returns silence.
      if (opts.ins2Uploads) {
        for (const { slot, data } of opts.ins2Uploads) this.loadIns2(slot, data);
        _log(`[FurnaceDispatchEngine] pre-uploaded ${opts.ins2Uploads.length} derived INS2 instruments`);
      } else if (opts.song.instruments.length > 0) {
        // `collectIns2Uploads` knows where the blob actually lives. This read
        // `inst.rawBinaryData`, which the converter never sets — it puts the
        // blob on the furnace CONFIG — so this loop reported
        // `pre-uploaded 0/43` for every song, nothing was in the table when
        // the first row played, and each instrument went up lazily on its own
        // first note. That upload clears the synth's ready flag, so the note
        // that triggered it was dropped: one lost note per instrument on the
        // ramp-in of every song (2026-09-24).
        const uploads = collectIns2Uploads(opts.song.instruments as never[]);
        for (const { slot, data } of uploads) this.loadIns2(slot, data);
        _log(`[FurnaceDispatchEngine] pre-uploaded ${uploads.length}/${opts.song.instruments.length} INS2 instruments`);
      }

      // ── 6. Upload song data to the WASM sequencer ──────────────────────
      // Send mix volumes to worklet BEFORE sequencer starts.
      // Matches upstream Furnace: vol = systemVol[chip] * postAmp * masterVol
      const nativeData = opts.song.furnaceNative;
      this.sendMixVolumes(nativeData);

      const { uploadFurnaceToSequencer } = await import('@/lib/export/FurnaceSequencerSerializer');
      if (!opts.isStillCurrent()) return { started: false };
      await uploadFurnaceToSequencer(opts.song.furnaceNative, opts.song.furnaceActiveSubsong ?? 0);
      if (!opts.isStillCurrent()) return { started: false };

      // ALWAYS reset chips between songs — without this, stale register state
      // from the previous song persists (wrong instruments, waveforms, envelopes).
      // Pure synthesis chips (SID, GB, AY, etc.) have no samples but still need
      // their registers cleared for the new song's instruments to take effect.
      // After the sequencer upload: seqLoadSong sends NOTE_OFF on every channel of the song before, and a reset ahead of
      // it left that note off pending, so every second play lost the notes of its first tick (smashtv, oby1_ingame).
      // forceIns only for a start away from the top, as Furnace's playSub does
      // (engine.cpp: `if (goal>0 || goalRow>0) dispatch->forceIns()`): from the top it
      // wrote every channel's instrument registers ahead of the song's first tick
      // (Game Boy NRx2 = 0x08 on all channels, register lock-step against Furnace's VGM).
      const seeking = opts.initialSongPos > 0 || opts.initialPattPos > 0;
      for (const chipId of chipIds) {
        this.reset(chipId);
        if (seeking) this.forceIns(chipId);
      }
      _log(`[FurnaceDispatchEngine] reset ${chipIds.length} chips for new song`);

      // ── 7. Position subscription ──────────────────────────────────────
      // Native worklet timestamps come through audioTime — the coordinator
      // adds output latency to keep visuals locked to audible playback.
      if (!opts.externalClock) {
        const seqPositionUnsub = this.onSeqPosition((order, row, audioTime) => {
          coordinator.dispatchEnginePosition(row, order, audioTime);
        });
        cleanups.push(seqPositionUnsub);
      }
      // FF (stop song) stops the WASM sequencer; the transport follows, as in Furnace.
      const onEnded = opts.onEnded;
      if (onEnded && !opts.externalClock) {
        this._seqEndedCallbacks.add(onEnded);
        cleanups.push(() => { this._seqEndedCallbacks.delete(onEnded); });
      }

      // ── 8. Command log → automation capture ───────────────────────────
      this.enableCmdLog(true);
      const { getAutomationCapture } = await import('@engine/automation/AutomationCapture');
      const { decodeFurnaceCommand } = await import('@engine/automation/decoders/FurnaceCommandDecoder');
      if (!opts.isStillCurrent()) return { started: false };
      const cmdLogUnsub = this.onCmdLog((entries) => {
        const capture = getAutomationCapture();
        for (const entry of entries) {
          const decoded = decodeFurnaceCommand(entry.cmd, entry.channel, entry.value1, entry.value2);
          for (const d of decoded) {
            capture.push(d.paramId, entry.tick, d.value);
          }
        }
      });
      cleanups.push(cmdLogUnsub);

      // ── 9. Start playback ─────────────────────────────────────────────
      // After the upload: loading a song puts the sequencer back on its own clock.
      this.seqSetExtClock(!!opts.externalClock);
      this.seqPlay(opts.initialSongPos, opts.initialPattPos);
      _log('[FurnaceDispatchEngine] WASM sequencer started');

      return {
        started: true,
        cleanup: () => {
          for (const fn of cleanups) {
            try { fn(); } catch { /* best-effort */ }
          }
        },
      };
    } catch (err) {
      console.error('[FurnaceDispatchEngine] startWithCoordinator FAILED:', err);
      console.error('[FurnaceDispatchEngine] Stack:', (err as Error)?.stack);
      // Roll back any subscriptions we'd already wired
      for (const fn of cleanups) {
        try { fn(); } catch { /* best-effort */ }
      }
      return { started: false };
    }
  }

  /**
   * Dispose the engine and clean up resources.
   */
  dispose(): void {
    this.removeAllIsolation();
    this._isolationSlotMasks.fill(null);
    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.initialized = false;
    this.chips.clear();
    this._audioRouted = false;
    if (this._sharedGain) {
      try { this._sharedGain.disconnect(); } catch { /* already disconnected */ }
      this._sharedGain = null;
    }
    this.oscCallbacks.clear();
    this.latestOscData = [];
    // A detached engine must not drop the song's instance.
    if (FurnaceDispatchEngine.instance === this) FurnaceDispatchEngine.instance = null;
  }
}
