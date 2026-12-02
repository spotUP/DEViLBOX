/**
 * FCParser.ts — Future Composer 1.3 / 1.4 format parser with macro simulation
 *
 * Future Composer is a 4-channel Amiga tracker using wavetable/macro-based synthesis.
 * Two variants:
 *   FC 1.3: magic "FC13" (or "SMOD") — 47 preset wavetables
 *   FC 1.4: magic "FC14" — adds 80 custom wavetable slots
 *
 * This parser simulates the FC macro engine tick-by-tick at import time, capturing
 * volume envelopes, waveform switches, vibrato, and pitch bends into standard
 * TrackerSong patterns that the TrackerReplayer plays back natively.
 *
 * Reference: FlodJS FCPlayer by Christian Corti (Neoart)
 * Reference: furnace-master/src/engine/fileOps/fc.cpp
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, InstrumentConfig } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import type { FCConfig, UADEChipRamInfo } from '@/types/instrument';
import { createSamplerInstrument } from './AmigaUtils';
import { createFCEncoder } from '@/engine/uade/encoders/FCEncoder';

// ── Utility functions ─────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return (buf[off] << 8) | buf[off + 1];
}

function u32BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

function s8(v: number): number {
  return v < 128 ? v : v - 256;
}

/**
 * Convert an FC period table index to an XM note number.
 *
 * Mirrors FlodJS FCPlayer.process exactly:
 *   periodIdx = (frqTranspose_unsigned + fcNote + seqTranspose) & 0x7F
 *   xmNote    = periodIdx + 1 (FC index 0=sub-bass, index 12=856=C-1=XM13, index 24=428=C-2=XM25)
 *
 * Derivation (createSamplerInstrument uses baseNote:'C3'=XM37, sampleRate=8287 Hz):
 *   - FC period index 12 → period 856 → Amiga C-1 = XM note 13 → formula: 12+1=13 ✓
 *   - FC period index 36 → period 214 → Amiga C-3 = XM note 37 → formula: 36+1=37 ✓
 *   - Playback rate check: 8287 * 2^((13-37)/12) = 8287/16 ≈ 2072 Hz = 3546895/(856*2) ✓
 *
 * frqTranspose MUST be the raw unsigned byte value (0-255) from the freq macro,
 * NOT sign-extended. In FlodJS all bytes are read unsigned, so the & 0x7F wrap
 * handles the full range including "negative" offsets stored as 0x80-0xFF.
 */
/**
 * Convert FC period table index to XM note number via actual Amiga period lookup.
 * The FC period table is non-linear (indices 48-59 are padding, 60+ wrap),
 * so we look up the actual period and convert to semitones.
 */
function fcPeriodIdxToXM(periodIdx: number): number {
  const idx = periodIdx & 0x7F;
  const period = idx < FC_PERIODS.length ? FC_PERIODS[idx] : 113;
  // Convert Amiga period → XM note: note = 12 * log2(3424/period) + 1
  // FC index 0 (period 1712) → C-1 (note 13), index 12 (856) → C-2 (note 25),
  // index 24 (428) → C-3 (note 37), index 36 (214) → C-4 (note 49)
  const p = Math.max(113, Math.min(3424, period));
  const note = Math.round(12 * Math.log2(3424 / p)) + 1;
  return Math.max(1, Math.min(96, note));
}

// ── FC Period Table (from FlodJS FCPlayer) ────────────────────────────────
// Index 0-47: octaves 0-3, then padding to 59, then octaves -1 to 3 again

export const FC_PERIODS = [
  1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016,  960,  906,
   856,  808,  762,  720,  678,  640,  604,  570,  538,  508,  480,  453,
   428,  404,  381,  360,  339,  320,  302,  285,  269,  254,  240,  226,
   214,  202,  190,  180,  170,  160,  151,  143,  135,  127,  120,  113,
   113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,
  3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920, 1812,
  1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016,  960,  906,
   856,  808,  762,  720,  678,  640,  604,  570,  538,  508,  480,  453,
   428,  404,  381,  360,  339,  320,  302,  285,  269,  254,  240,  226,
   214,  202,  190,  180,  170,  160,  151,  143,  135,  127,  120,  113,
   113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,
];

// ── FC13 Built-in Waveform Data (from FlodJS FCPlayer.WAVES) ─────────────
// Flat array: first 47 values = waveform lengths in words (×2 for bytes),
// remaining 1344 values = concatenated 8-bit signed PCM data for all 47 waves.
// These map to sample indices 10-56 in the FC player.

const FC13_WAVES = [
  // Lengths (47 values): waves 0-31 = 16 words each, 32-39 = 8 words each, then misc
  16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16,
  16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16,
   8,  8,  8,  8,  8,  8,  8,  8, 16,  8, 16, 16,  8,  8, 24,
  // Wave 0: XOR triangle variant (32 bytes)
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
   63,  55,  47,  39,  31,  23,  15,   7,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 1
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64,  55,  47,  39,  31,  23,  15,   7,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 2
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72,  47,  39,  31,  23,  15,   7,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 3
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80,  39,  31,  23,  15,   7,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 4
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88,  31,  23,  15,   7,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 5
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,  23,  15,   7,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 6
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,  15,   7,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 7
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,   7,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 8
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,-120,  -1,   7,  15,  23,  31,  39,  47,  55,
  // Wave 9
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,-120,-128,   7,  15,  23,  31,  39,  47,  55,
  // Wave 10
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,-120,-128,-120,  15,  23,  31,  39,  47,  55,
  // Wave 11
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,-120,-128,-120,-112,  23,  31,  39,  47,  55,
  // Wave 12
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,-120,-128,-120,-112,-104,  31,  39,  47,  55,
  // Wave 13
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,-120,-128,-120,-112,-104, -96,  39,  47,  55,
  // Wave 14
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,-120,-128,-120,-112,-104, -96, -88,  47,  55,
  // Wave 15
  -64, -64, -48, -40, -32, -24, -16,  -8,   0,  -8, -16, -24, -32, -40, -48, -56,
  -64, -72, -80, -88, -96,-104,-112,-120,-128,-120,-112,-104, -96, -88, -80,  55,
  // Waves 16-31: pulse waves (32 bytes each, varying duty cycle)
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
   127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127,-127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127,-127,-127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127,-127,-127,-127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127,-127,-127,-127,-127, 127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127, 127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127, 127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127, 127, 127, 127, 127, 127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,
  -127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127,-127, 127, 127, 127, 127,
  -128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,
  -128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128, 127, 127, 127,
  -128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,
  -128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128, 127, 127,
  -128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,
  -128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128,-128, 127,
  // Waves 32-39: tiny pulse waves (16 bytes each)
  -128,-128,-128,-128,-128,-128,-128,-128, 127, 127, 127, 127, 127, 127, 127, 127,
  -128,-128,-128,-128,-128,-128,-128, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -128,-128,-128,-128,-128,-128, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -128,-128,-128,-128,-128, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -128,-128,-128,-128, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -128,-128,-128, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -128,-128, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  -128, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127,
  // Wave 40: sawtooth (32 bytes)
  -128,-128,-112,-104, -96, -88, -80, -72, -64, -56, -48, -40, -32, -24, -16,  -8,
     0,   8,  16,  24,  32,  40,  48,  56,  64,  72,  80,  88,  96, 104, 112, 127,
  // Wave 41: tiny sawtooth (16 bytes)
  -128, -96, -80, -64, -48, -32, -16,   0,  16,  32,  48,  64,  80,  96, 112, 127,
  // Wave 42: custom waveform 1 (32 bytes)
   69,  69, 121, 125, 122, 119, 112, 102,  97,  88,  83,  77,  44,  32,  24,  18,
    4, -37, -45, -51, -58, -68, -75, -82, -88, -93, -99,-103,-109,-114,-117,-118,
  // Wave 43: custom waveform 2 (32 bytes)
   69,  69, 121, 125, 122, 119, 112, 102,  91,  75,  67,  55,  44,  32,  24,  18,
    4,  -8, -24, -37, -49, -58, -66, -80, -88, -92, -98,-102,-107,-108,-115,-125,
  // Wave 44: tiny triangle (16 bytes)
    0,   0,  64,  96, 127,  96,  64,  32,   0, -32, -64, -96,-128, -96, -64, -32,
  // Wave 45: tiny triangle variant (16 bytes)
    0,   0,  64,  96, 127,  96,  64,  32,   0, -32, -64, -96,-128, -96, -64, -32,
  // Wave 46: sawtooth + tiny saw combined (48 bytes)
  -128,-128,-112,-104, -96, -88, -80, -72, -64, -56, -48, -40, -32, -24, -16,  -8,
     0,   8,  16,  24,  32,  40,  48,  56,  64,  72,  80,  88,  96, 104, 112, 127,
  -128, -96, -80, -64, -48, -32, -16,   0,  16,  32,  48,  64,  80,  96, 112, 127,
];


/**
 * The frequency macros and wave slots a volume macro's voice can reach: the
 * macro it names, every macro an 0xE7 jump leads to, and every wave an
 * 0xE2/0xE4 command selects (slots 0-9 samples, 10-89 wave tables). Opcode
 * lengths are the replayer's (futurecomposer.c fc_effect).
 */
export function fcMacroReach(entry: number, macroAt: (index: number) => Uint8Array | null): { macros: Map<number, Uint8Array>; waves: Set<number> } {
  const macros = new Map<number, Uint8Array>();
  const waves = new Set<number>();
  const todo = [entry];
  while (todo.length) {
    const idx = todo.pop()!;
    if (macros.has(idx)) continue;
    const m = macroAt(idx);
    if (!m) continue;
    macros.set(idx, m);
    for (let i = 0; i < 64;) {
      const b = m[i];
      if (b === 0xe1) break;
      if (b === 0xe0) break;
      if (b === 0xe2 || b === 0xe4) { waves.add(m[i + 1]); i += 2; continue; }
      if (b === 0xe7) { todo.push(m[i + 1]); i += 2; continue; }
      if (b === 0xe9) { i += 3; continue; }
      if (b === 0xe3 || b === 0xea) { i += 3; continue; }
      if (b === 0xe8) { i += 2; continue; }
      i++;
    }
  }
  return { macros, waves };
}

/**
 * Extract a single FC13 built-in waveform as an unsigned Uint8Array.
 * @param waveIndex 0-46 — index into FC13_WAVES length table
 */
export function extractFC13Wave(waveIndex: number): Uint8Array {
  if (waveIndex < 0 || waveIndex >= 47) return new Uint8Array(0);
  let dataOffset = 47; // PCM data starts after 47 length values
  for (let i = 0; i < waveIndex; i++) {
    dataOffset += FC13_WAVES[i] * 2; // length in words → bytes
  }
  const byteLen = FC13_WAVES[waveIndex] * 2;
  const result = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    result[i] = FC13_WAVES[dataOffset + i] & 0xFF;
  }
  return result;
}

// ── FC Voice State for Macro Simulation ───────────────────────────────────

interface FCVoiceState {
  // Pattern state
  note: number;          // Current note (1-72)
  transpose: number;     // Channel transpose from sequence
  pitch: number;         // Accumulated pitch offset (period delta)

  // Freq macro state
  frqMacroIdx: number;   // Current freq macro index
  frqStep: number;       // Position within freq macro (0-63)
  frqSustain: number;    // Sustain counter
  frqTranspose: number;  // Pitch transpose from freq macro

  // Vol macro state
  volMacroIdx: number;   // Current vol macro index
  volStep: number;       // Position within vol data (relative to byte 5)
  volCtr: number;        // Tick counter for vol speed
  volSpeed: number;      // Ticks per vol step
  volSustain: number;    // Sustain counter

  // Volume bend (from vol macro 0xEA opcode)
  volBendFlag: number;   // Alternates each tick
  volBendSpeed: number;  // Volume change per active tick
  volBendTime: number;   // Remaining bend ticks

  // Output
  volume: number;        // Current volume (0-64)
  enabled: number;       // Voice enabled flag

  // Vibrato (from vol macro header / freq macro 0xE3)
  vibratoFlag: number;   // Direction: 0=decreasing, 1=increasing
  vibratoSpeed: number;  // Speed of oscillation
  vibratoDepth: number;  // Amplitude
  vibratoDelay: number;  // Ticks before vibrato starts
  vibrato: number;       // Current vibrato position

  // Pitch bend (from freq macro 0xEA)
  pitchBendFlag: number; // Alternates each tick
  pitchBendSpeed: number;
  pitchBendTime: number;

  // Portamento (from pattern data)
  portamentoFlag: number; // Alternates each tick
  portamento: number;     // Portamento value

  // Waveform tracking
  currentWaveform: number; // Current waveform/sample index (-1 = none)

  // Instrument tracking
  instrIdx: number;         // Current vol macro index (= instrument in FC)
}

function createVoice(): FCVoiceState {
  return {
    note: 0, transpose: 0, pitch: 0,
    frqMacroIdx: 0, frqStep: 0, frqSustain: 0, frqTranspose: 0,
    volMacroIdx: 0, volStep: 0, volCtr: 1, volSpeed: 1, volSustain: 0,
    volBendFlag: 0, volBendSpeed: 0, volBendTime: 0,
    volume: 0, enabled: 0,
    vibratoFlag: 0, vibratoSpeed: 0, vibratoDepth: 0, vibratoDelay: 0, vibrato: 0,
    pitchBendFlag: 0, pitchBendSpeed: 0, pitchBendTime: 0,
    portamentoFlag: 0, portamento: 0,
    currentWaveform: -1,
    instrIdx: 0,
  };
}

// ── Freq Macro Processing (ported from FlodJS FCPlayer.process) ───────────

function processFreqMacro(voice: FCVoiceState, freqMacros: Uint8Array[]): void {
  let loopSustain: boolean;
  do {
    loopSustain = false;

    if (voice.frqSustain > 0) {
      voice.frqSustain--;
      break;
    }

    let fm = freqMacros[voice.frqMacroIdx];
    if (!fm) break;

    let loopEffect: boolean;
    do {
      loopEffect = false;
      if (voice.frqStep >= 64) break;

      let info = fm[voice.frqStep];
      if (info === 0xE1) break; // end

      // 0xE0: loop — jump to target position within this macro
      if (info === 0xE0) {
        voice.frqStep = (voice.frqStep + 1 < 64 ? fm[voice.frqStep + 1] : 0) & 0x3F;
        if (voice.frqStep >= 64) break;
        info = fm[voice.frqStep];
        if (info === 0xE1) break;
      }

      switch (info) {
        case 0xE2: // set wave + reset volume position
          voice.enabled = 1;
          voice.volCtr = 1;
          voice.volStep = 0;
          if (voice.frqStep + 1 < 64) {
            voice.currentWaveform = fm[voice.frqStep + 1];
          }
          voice.frqStep += 2;
          break;
        case 0xE4: // change wave (no vol reset)
          if (voice.frqStep + 1 < 64) {
            voice.currentWaveform = fm[voice.frqStep + 1];
          }
          voice.frqStep += 2;
          break;

        case 0xE9: { // SSMP pack sample
          if (voice.frqStep + 2 < 64) {
            voice.currentWaveform = 100 + fm[voice.frqStep + 1] * 10 + fm[voice.frqStep + 2];
          }
          voice.enabled = 1;
          voice.volCtr = 1;
          voice.volStep = 0;
          voice.frqStep += 3;
          break;
        }

        case 0xE7: { // jump to different freq macro
          loopEffect = true;
          if (voice.frqStep + 1 < 64) {
            const newIdx = fm[voice.frqStep + 1];
            if (newIdx < freqMacros.length) {
              voice.frqMacroIdx = newIdx;
              fm = freqMacros[newIdx];
            }
          }
          voice.frqStep = 0;
          break;
        }

        case 0xEA: // pitch bend
          if (voice.frqStep + 2 < 64) {
            voice.pitchBendSpeed = s8(fm[voice.frqStep + 1]);
            voice.pitchBendTime = fm[voice.frqStep + 2];
          }
          voice.frqStep += 3;
          break;

        case 0xE8: // sustain
          loopSustain = true;
          if (voice.frqStep + 1 < 64) {
            voice.frqSustain = fm[voice.frqStep + 1];
          }
          voice.frqStep += 2;
          break;

        case 0xE3: // new vibrato parameters
          if (voice.frqStep + 2 < 64) {
            voice.vibratoSpeed = fm[voice.frqStep + 1];
            voice.vibratoDepth = fm[voice.frqStep + 2];
          }
          voice.frqStep += 3;
          break;

        default:
          // Not an opcode — handled as transpose below
          break;
      }

      // Read freq transpose value (unless sustain or loop effect interrupted).
      // Store as SIGNED byte (-128..127), matching FlodJS readByte().
      // When frqTranspose < 0, it's an ABSOLUTE period index (note/transpose
      // are NOT added). When >= 0, it's added to note + transpose.
      if (!loopSustain && !loopEffect) {
        if (voice.frqStep < 64) {
          voice.frqTranspose = s8(fm[voice.frqStep]); // signed, range -128..127
          voice.frqStep++;
        }
      }
    } while (loopEffect);
  } while (loopSustain);
}

// ── Vol Macro Processing ──────────────────────────────────────────────────

function processVolMacro(voice: FCVoiceState, volMacros: Uint8Array[]): void {
  if (voice.volSustain > 0) {
    voice.volSustain--;
    return;
  }

  if (voice.volBendTime > 0) {
    // Volume bend: alternates each tick
    voice.volBendFlag ^= 1;
    if (voice.volBendFlag) {
      voice.volBendTime--;
      voice.volume += voice.volBendSpeed;
      if (voice.volume < 0 || voice.volume > 64) voice.volBendTime = 0;
    }
    return;
  }

  // Decrement vol counter; only advance when it reaches 0
  voice.volCtr--;
  if (voice.volCtr > 0) return;
  voice.volCtr = voice.volSpeed;

  const vm = volMacros[voice.volMacroIdx];
  if (!vm) return;

  let loopEffect: boolean;
  do {
    loopEffect = false;
    const pos = 5 + voice.volStep; // data starts at byte 5 (after header)
    if (pos >= 64) break;

    const info = vm[pos];
    if (info === 0xE1) break; // end — hold current volume

    switch (info) {
      case 0xEA: // volume slide
        if (pos + 2 < 64) {
          voice.volBendSpeed = s8(vm[pos + 1]);
          voice.volBendTime = vm[pos + 2];
        }
        voice.volStep += 3;
        // Apply first tick of bend immediately
        voice.volBendFlag ^= 1;
        if (voice.volBendFlag) {
          voice.volBendTime--;
          voice.volume += voice.volBendSpeed;
          if (voice.volume < 0 || voice.volume > 64) voice.volBendTime = 0;
        }
        break;

      case 0xE8: // volume sustain
        if (pos + 1 < 64) {
          voice.volSustain = vm[pos + 1];
        }
        voice.volStep += 2;
        break;

      case 0xE0: { // volume loop
        loopEffect = true;
        const target = pos + 1 < 64 ? vm[pos + 1] & 0x3F : 5;
        voice.volStep = Math.max(0, target - 5); // convert absolute offset to relative-to-data-start; clamp to data region
        break;
      }

      default:
        // Direct volume value (0-64)
        voice.volume = info;
        voice.volStep++;
        break;
    }
  } while (loopEffect);
}

// ── Vibrato + Portamento + Pitch Bend Processing ──────────────────────────

function processVoicePitch(voice: FCVoiceState): void {
  // Vibrato
  if (voice.vibratoDelay > 0) {
    voice.vibratoDelay--;
  } else if (voice.vibratoSpeed > 0 && voice.vibratoDepth > 0) {
    let temp = voice.vibrato;
    if (voice.vibratoFlag) {
      const delta = voice.vibratoDepth << 1;
      temp += voice.vibratoSpeed;
      if (temp > delta) {
        temp = delta;
        voice.vibratoFlag = 0;
      }
    } else {
      temp -= voice.vibratoSpeed;
      if (temp < 0) {
        temp = 0;
        voice.vibratoFlag = 1;
      }
    }
    voice.vibrato = temp;
  }

  // Portamento (alternates each tick)
  voice.portamentoFlag ^= 1;
  if (voice.portamentoFlag && voice.portamento > 0) {
    if (voice.portamento > 0x1F) {
      voice.pitch += voice.portamento & 0x1F;
    } else {
      voice.pitch -= voice.portamento;
    }
  }

  // Pitch bend (alternates each tick)
  voice.pitchBendFlag ^= 1;
  if (voice.pitchBendFlag && voice.pitchBendTime > 0) {
    voice.pitchBendTime--;
    voice.pitch -= voice.pitchBendSpeed;
  }
}

// ── Fast Metadata Extraction (no simulation) ──────────────────────────────

export interface FCMetadata {
  channels: number;
  patterns: number;
  orders: number;
  instruments: number;
  samples: number;
}

/**
 * Extract module counts from an FC header without running the macro simulation.
 * Returns null if the buffer doesn't start with a recognised FC magic.
 */
/**
 * Return true if the buffer starts with the Tim Follin binary signature.
 * All known Follin Player II (.tf) files begin with 0x601A (BRA.S +26),
 * which is a 68k short branch instruction used as a relocated-executable header.
 * The byte at offset 2 may be 0x00 or 0x01 depending on the sub-variant.
 */
function isFollinFormat(buf: Uint8Array): boolean {
  if (buf.length < 32) return false;
  // High byte 0x60 = BRA opcode; low byte 0x1A = displacement +26
  return buf[0] === 0x60 && buf[1] === 0x1A;
}

/**
 * Return true if the buffer starts with the Future Composer BSI magic "FUCO".
 * FC BSI is an extended variant of FC 1.3 used by some Amiga productions.
 */
function isFUCOFormat(buf: Uint8Array): boolean {
  if (buf.length < 16) return false;
  return buf[0] === 0x46 && buf[1] === 0x55 && buf[2] === 0x43 && buf[3] === 0x4F; // 'FUCO'
}

export function parseFCMetadata(buffer: ArrayBuffer): FCMetadata | null {
  const buf = new Uint8Array(buffer);
  if (buf.length < 32) return null;

  // Tim Follin / Follin Player II (.tf): compiled 68k binary, BRA header
  if (isFollinFormat(buf)) {
    return { channels: 4, patterns: 0, orders: 0, instruments: 0, samples: 0 };
  }

  // FC BSI variant ("FUCO" magic): treat as FC13/SMOD for metadata purposes
  if (isFUCOFormat(buf)) {
    return { channels: 4, patterns: 0, orders: 0, instruments: 0, samples: 0 };
  }

  if (buf.length < 100) return null;

  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  if (magic !== 'FC13' && magic !== 'FC14' && magic !== 'SMOD') return null;

  const seqLen      = u32BE(buf, 4);
  const patLen      = u32BE(buf, 12);
  const volMacroLen = u32BE(buf, 28);

  const numSeqs       = Math.floor(seqLen / 13);
  const numPatterns   = Math.floor(patLen / 64);
  const numVolMacros  = Math.floor(volMacroLen / 64);

  // 10 sample definitions start at offset 40 (4 magic + 9×4-byte pointers)
  let numSamples = 0;
  for (let i = 0; i < 10; i++) {
    const len = u16BE(buf, 40 + i * 6);
    if (len > 0) numSamples++;
  }

  return {
    channels:    4,
    patterns:    numPatterns,
    orders:      numSeqs,
    instruments: numVolMacros,
    samples:     numSamples,
  };
}

// ── Main Parser ───────────────────────────────────────────────────────────

/**
 * Build a minimal stub TrackerSong for formats that cannot be fully parsed
 * natively (FC BSI / FUCO, Follin Player II / TF).  Returns a 4-channel
 * empty pattern so the TrackerReplayer can accept the song without crashing.
 */
function stubTrackerSong(filename: string, formatLabel: string): TrackerSong {
  const moduleName = filename.replace(/\.[^/.]+$/, '');
  const emptyRows = Array.from({ length: 32 }, () => ({
    note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
  }));
  const pattern = {
    id: 'pattern-0',
    name: 'Pattern 0',
    length: 32,
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: (ch === 0 || ch === 3) ? -50 : 50,
      instrumentId: null,
      color: null,
      rows: emptyRows,
    })),
    importMetadata: {
      sourceFormat: 'FC' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: 4,
      originalPatternCount: 0,
      originalInstrumentCount: 0,
    },
  };
  return {
    name: `${moduleName} [${formatLabel}]`,
    format: 'FC' as TrackerFormat,
    patterns: [pattern],
    instruments: [],
    songPositions: [0],
    songLength: 1,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
  };
}

export function parseFCFile(buffer: ArrayBuffer, filename: string, moduleBase = 0): TrackerSong {
  const buf = new Uint8Array(buffer);

  // Tim Follin / Follin Player II (.tf) — compiled 68k binary, BRA header.
  // These cannot be parsed natively; return a stub so the call doesn't throw.
  if (isFollinFormat(buf)) {
    return stubTrackerSong(filename, 'Follin Player II');
  }

  // FC BSI ("FUCO" magic) — return stub; full parsing not yet implemented.
  if (isFUCOFormat(buf)) {
    return stubTrackerSong(filename, 'FC BSI');
  }

  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  if (magic !== 'FC13' && magic !== 'FC14' && magic !== 'SMOD') {
    throw new Error(`Not a Future Composer file: magic="${magic}"`);
  }
  const isFC14 = magic === 'FC14';

  // ── Header fields ─────────────────────────────────────────────────────────
  let off = 4;
  const seqLen       = u32BE(buf, off);  off += 4;
  const patPtr       = u32BE(buf, off);  off += 4;
  const patLen       = u32BE(buf, off);  off += 4;
  const freqMacroPtr = u32BE(buf, off);  off += 4;
  const freqMacroLen = u32BE(buf, off);  off += 4;
  const volMacroPtr  = u32BE(buf, off);  off += 4;
  const volMacroLen  = u32BE(buf, off);  off += 4;
  const samplePtr    = u32BE(buf, off);  off += 4;
  const wavePtr      = u32BE(buf, off);  off += 4;

  // ── 10 sample definitions (6 bytes each: len, loopStart, loopLen — u16 BE) ──
  const sampleDefsFileOffset = off; // = 0x28 for FC13/SMOD, same for FC14 before wavetable lengths
  const sampleDefs: Array<{ len: number; loopStart: number; loopLen: number }> = [];
  for (let i = 0; i < 10; i++) {
    sampleDefs.push({
      len:       u16BE(buf, off),
      loopStart: u16BE(buf, off + 2),
      loopLen:   u16BE(buf, off + 4),
    });
    off += 6;
  }

  // ── FC14: 80 wavetable lengths (one byte each) ────────────────────────────
  const waveLengths: number[] = [];
  if (isFC14) {
    for (let i = 0; i < 80; i++) waveLengths.push(buf[off++]);
  }

  // ── Sequences (13 bytes each, seqLen/13 entries) ──────────────────────────
  const numSeqs = Math.floor(seqLen / 13);
  const sequences: Array<{
    pat:       [number, number, number, number];
    transpose: [number, number, number, number];
    offsetIns: [number, number, number, number];
    speed:     number;
  }> = [];

  for (let i = 0; i < numSeqs; i++) {
    sequences.push({
      pat:       [buf[off],      buf[off + 3],  buf[off + 6],  buf[off + 9]] as [number, number, number, number],
      transpose: [s8(buf[off + 1]), s8(buf[off + 4]), s8(buf[off + 7]), s8(buf[off + 10])] as [number, number, number, number],
      offsetIns: [s8(buf[off + 2]), s8(buf[off + 5]), s8(buf[off + 8]), s8(buf[off + 11])] as [number, number, number, number],
      speed:     buf[off + 12],
    });
    off += 13;
  }

  // ── Patterns (64 bytes each = 32 rows × 2 bytes: note + val) ─────────────
  const numFCPatterns = Math.floor(patLen / 64);
  const fcPatterns: Array<{ note: Uint8Array; val: Uint8Array }> = [];
  for (let i = 0; i < numFCPatterns; i++) {
    const base = patPtr + i * 64;
    const note = new Uint8Array(32);
    const val  = new Uint8Array(32);
    for (let row = 0; row < 32; row++) {
      note[row] = buf[base + row * 2];
      val[row]  = buf[base + row * 2 + 1];
    }
    fcPatterns.push({ note, val });
  }

  // ── Freq macros (64 bytes each) ───────────────────────────────────────────
  const numFreqMacros = Math.floor(freqMacroLen / 64);
  const freqMacros: Uint8Array[] = [];
  for (let i = 0; i < numFreqMacros; i++) {
    freqMacros.push(buf.slice(freqMacroPtr + i * 64, freqMacroPtr + i * 64 + 64));
  }

  // ── Vol macros (64 bytes each) ────────────────────────────────────────────
  const numVolMacros = Math.floor(volMacroLen / 64);
  const volMacros: Uint8Array[] = [];
  for (let i = 0; i < numVolMacros; i++) {
    volMacros.push(buf.slice(volMacroPtr + i * 64, volMacroPtr + i * 64 + 64));
  }

  // ── Sample PCM data (8-bit signed, len*2 bytes per sample) ───────────────
  // FC14 format note (from libtfmxaudiodecoder reference):
  //   Each non-empty sample is followed by a 2-byte silent padding word.
  //   Skipping it is required; without it every subsequent sample reads from
  //   the wrong offset (shifted by 2 bytes per preceding non-empty sample).
  const samplePCMs: Uint8Array[] = [];
  let sampleReadOff = samplePtr;
  for (let i = 0; i < 10; i++) {
    const byteLen = sampleDefs[i].len * 2;
    if (byteLen > 0 && sampleReadOff + byteLen <= buf.length) {
      samplePCMs.push(buf.slice(sampleReadOff, sampleReadOff + byteLen));
    } else {
      samplePCMs.push(new Uint8Array(0));
    }
    sampleReadOff += byteLen;
    // FC14: skip the 2-byte silent word appended after each non-empty sample
    if (isFC14 && byteLen > 0) sampleReadOff += 2;
  }

  // ── FC14 wavetable PCM data ───────────────────────────────────────────────
  const waveTablePCMs: Uint8Array[] = [];
  if (isFC14) {
    let waveReadOff = wavePtr;
    for (let i = 0; i < 80; i++) {
      const byteLen = waveLengths[i] * 2;
      if (byteLen > 0 && waveReadOff + byteLen <= buf.length) {
        waveTablePCMs.push(buf.slice(waveReadOff, waveReadOff + byteLen));
      } else {
        waveTablePCMs.push(new Uint8Array(0));
      }
      waveReadOff += byteLen;
    }
  }

  // ── On-demand instrument creation ─────────────────────────────────────────
  const instruments: InstrumentConfig[] = [];
  const waveToInstrument = new Map<number, number>();    // PCM samples (waveIdx 0-9)
  const macroToInstrument = new Map<number, number>();   // FC synth instruments (by instrIdx)
  let nextInstrumentId = 1;

  /** Build an FCConfig from a vol macro + its referenced freq macro. */
  function buildFCConfig(instrIdx: number): FCConfig {
    const vm = instrIdx < volMacros.length ? volMacros[instrIdx] : null;
    if (!vm) {
      return {
        waveNumber: 0, synthTable: [], synthSpeed: 1,
        atkLength: 4, atkVolume: 64, decLength: 8, decVolume: 32,
        sustVolume: 32, relLength: 8, vibDelay: 0, vibSpeed: 0, vibDepth: 0,
        arpTable: new Array(16).fill(0),
      };
    }

    const volSpeed     = vm[0] > 0 ? vm[0] : 1;
    const freqMacroIdx = vm[1] || 0;
    const vibSpeed     = vm[2] || 0;
    const vibDepth     = vm[3] || 0;
    const vibDelay     = vm[4] || 0;

    // Extract waveform sequence from freq macro
    const synthTable: FCConfig['synthTable'] = [];
    let initialWaveNum = 0;

    const fm = freqMacroIdx < freqMacros.length ? freqMacros[freqMacroIdx] : null;
    if (fm) {
      let i = 0;
      while (i < 64 && synthTable.length < 16) {
        const b = fm[i];
        if (b === 0xE1) break;
        if (b === 0xE0) { i += 2; continue; }  // loop — skip
        if (b === 0xE2 || b === 0xE4) {
          if (i + 1 < 64) {
            const waveRef = fm[i + 1];
            // FC13: waveRef 10-56 → FC wave index 0-46
            // FC14: waveRef 10-89 → custom wavetable index 0-79 (capped at 46 for now)
            const maxRef = isFC14 ? 90 : 57;
            if (waveRef >= 10 && waveRef < maxRef) {
              const fcWaveIdx = waveRef - 10;
              if (synthTable.length === 0) initialWaveNum = fcWaveIdx;
              synthTable.push({ waveNum: fcWaveIdx, transposition: 0, effect: b === 0xE2 ? 1 : 0 });
            }
            i += 2;
            continue;
          }
        }
        if (b === 0xE3 || b === 0xEA || b === 0xE8) { i += 3; continue; }
        if (b === 0xE9) { i += 4; continue; }
        if (b === 0xE7) { i += 2; continue; }
        i++;
      }
    }

    // Approximate ADSR from vol macro data (bytes 5+)
    let atkVolume = 32, atkLength = 4;
    let decVolume = 16, decLength = 8;
    let sustVolume = 16, relLength = 8;

    let maxVol = 0, maxVolPos = 0;
    for (let i = 5; i < 64; i++) {
      const v = vm[i];
      if (v === 0xE1) break;
      if (v < 0xE0 && v > maxVol) { maxVol = v; maxVolPos = i - 5; }
    }
    if (maxVol > 0) {
      atkVolume  = Math.min(64, maxVol);
      atkLength  = Math.min(255, Math.max(1, maxVolPos) * volSpeed);
      decVolume  = Math.min(64, Math.round(atkVolume * 0.5));
      decLength  = Math.min(255, 8 * volSpeed);
      sustVolume = Math.min(64, Math.max(8, Math.round(atkVolume * 0.4)));
      relLength  = Math.min(255, 8 * volSpeed);
    }

    // Extract waveform PCM: use FC14 custom wavetable if available, else FC13 built-in
    let rawWave: Uint8Array;
    if (isFC14 && initialWaveNum < waveTablePCMs.length && waveTablePCMs[initialWaveNum].length > 0) {
      rawWave = waveTablePCMs[initialWaveNum];
    } else {
      rawWave = extractFC13Wave(Math.min(46, initialWaveNum));
    }
    const wavePCM: number[] = [];
    for (let i = 0; i < rawWave.length; i++) {
      wavePCM.push(rawWave[i] < 128 ? rawWave[i] : rawWave[i] - 256);
    }

    // Extract raw vol macro byte sequence (bytes 5..63) for accurate simulation
    const volMacroData: number[] = [];
    for (let i = 5; i < 64; i++) {
      volMacroData.push(vm[i]);
    }

    // The macros and waves the replayer's voice reads, so the keyboard preview runs the same bytes.
    const reach = fcMacroReach(freqMacroIdx, (i) => (i < freqMacros.length ? freqMacros[i] : null));
    const freqMacroBank: Record<number, number[]> = {};
    reach.macros.forEach((m, i) => { freqMacroBank[i] = Array.from(m); });
    const waveBank: NonNullable<FCConfig['waveBank']> = {};
    reach.waves.forEach((w) => {
      if (w < 10) {
        const def = sampleDefs[w];
        const pcm = samplePCMs[w];
        if (!pcm || pcm.length === 0) return;
        let loopStart = def.loopStart, loopLength = def.loopLen * 2;
        if (loopStart >= pcm.length) { loopStart = 0; loopLength = 2; }
        waveBank[w] = { data: Array.from(pcm, (v) => (v < 128 ? v : v - 256)), loopStart, loopLength };
      } else if (w < 90) {
        let raw: Uint8Array | undefined = isFC14 ? waveTablePCMs[w - 10] : undefined;
        if (!raw || raw.length === 0) raw = extractFC13Wave(w - 10);
        if (raw.length === 0) return;
        waveBank[w] = { data: Array.from(raw, (v) => (v < 128 ? v : v - 256)), loopStart: 0, loopLength: raw.length };
      }
    });

    return {
      waveNumber: initialWaveNum,
      freqMacroIndex: freqMacroIdx,
      freqMacros: freqMacroBank,
      waveBank,
      wavePCM: wavePCM.length > 0 ? wavePCM : undefined,
      volMacroData,
      volMacroSpeed: volSpeed,
      synthTable,
      synthSpeed: Math.max(1, Math.min(15, volSpeed)),
      atkLength, atkVolume, decLength, decVolume, sustVolume, relLength,
      vibDelay, vibSpeed, vibDepth,
      arpTable: new Array(16).fill(0),
    };
  }

  /** Create (or retrieve) an FCSynth instrument keyed by vol macro index. */
  function getOrCreateFCInstrument(instrIdx: number): number {
    if (macroToInstrument.has(instrIdx)) return macroToInstrument.get(instrIdx)!;

    const id = nextInstrumentId++;
    macroToInstrument.set(instrIdx, id);
    const config = buildFCConfig(instrIdx);

    const chipRam: UADEChipRamInfo = {
      moduleBase,
      moduleSize: buffer.byteLength,
      instrBase: moduleBase + volMacroPtr + instrIdx * 64,
      instrSize: 64,
      sections: {
        freqMacros: moduleBase + freqMacroPtr,
        volMacros:  moduleBase + volMacroPtr,
        waveData:   moduleBase + wavePtr,
        sampleData: moduleBase + samplePtr,
        sampleDefs: moduleBase + sampleDefsFileOffset,
      },
    };

    instruments.push({
      id,
      name: '',
      type: 'synth' as const,
      synthType: 'FCSynth' as const,
      fc: config,
      effects: [],
      // 0 dB: fc_synth.c already renders at the replayer's per-voice level.
      volume: 0,
      pan: 0,
      uadeChipRam: chipRam,
    } as unknown as InstrumentConfig);

    return id;
  }

  /** Create (or retrieve) a PCM sampler instrument keyed by waveform index (0-9). */
  function getOrCreateInstrument(waveIdx: number): number {
    if (waveToInstrument.has(waveIdx)) return waveToInstrument.get(waveIdx)!;

    const id = nextInstrumentId++;
    waveToInstrument.set(waveIdx, id);

    const chipRam: UADEChipRamInfo = {
      moduleBase,
      moduleSize: buffer.byteLength,
      instrBase: moduleBase + sampleDefsFileOffset + waveIdx * 6,
      instrSize: 6,
      sections: {
        freqMacros: moduleBase + freqMacroPtr,
        volMacros:  moduleBase + volMacroPtr,
        waveData:   moduleBase + wavePtr,
        sampleData: moduleBase + samplePtr,
        sampleDefs: moduleBase + sampleDefsFileOffset,
      },
    };

    if (waveIdx < 10) {
      // PCM sample (indices 0-9)
      if (sampleDefs[waveIdx].len > 0) {
        const def = sampleDefs[waveIdx];
        // FC format (from libtfmxaudiodecoder reference):
        //   repOffs (loopStart) is stored in BYTES — do NOT multiply by 2.
        //   repLen  (loopLen)   is stored in WORDS — multiply by 2 for bytes.
        const loopStart = def.loopLen > 1 ? def.loopStart : 0;
        const loopEnd   = def.loopLen > 1 ? def.loopStart + def.loopLen * 2 : 0;
        const instr = createSamplerInstrument(
          id, '', samplePCMs[waveIdx], 64, 8287, loopStart, loopEnd
        );
        instr.uadeChipRam = chipRam;
        instruments.push(instr);
      } else {
        const instr = makePlaceholder(id, '');
        instr.uadeChipRam = chipRam;
        instruments.push(instr);
      }
    } else if (waveIdx >= 100) {
      // SSMP pack sample — placeholder
      instruments.push(makePlaceholder(id, `Pack ${Math.floor((waveIdx - 100) / 10)}:${(waveIdx - 100) % 10}`));
    } else {
      instruments.push(makePlaceholder(id, `Unknown ${waveIdx}`));
    }

    return id;
  }

  function makePlaceholder(id: number, name: string): InstrumentConfig {
    return {
      id,
      name,
      type: 'synth' as const,
      synthType: 'Synth' as const,
      effects: [],
      volume: -6,
      pan: 0,
    } as InstrumentConfig;
  }

  // ── Macro simulation → TrackerSong patterns ─────────────────────────────
  const voices: FCVoiceState[] = [createVoice(), createVoice(), createVoice(), createVoice()];
  let currentSpeed = 3;
  const trackerPatterns: Pattern[] = [];

  const untypedCells = new Set<string>(); // cells whose grid note is a sounded pitch with no typed byte
  for (let seqIdx = 0; seqIdx < sequences.length; seqIdx++) {
    const seq = sequences[seqIdx];
    const channelRows: TrackerCell[][] = [[], [], [], []];

    // Speed from sequence
    if (seq.speed > 0) currentSpeed = seq.speed;

    for (let row = 0; row < 32; row++) {
      // ── Pattern tick: read note/val data for each channel ──
      const triggered: boolean[] = [false, false, false, false];
      const waveformBefore: number[] = voices.map(v => v.currentWaveform);

      for (let ch = 0; ch < 4; ch++) {
        const voice = voices[ch];
        const patIdx = seq.pat[ch];
        const fcPat = patIdx < fcPatterns.length ? fcPatterns[patIdx] : null;
        const fcNote = fcPat ? fcPat.note[row] : 0;
        const fcVal  = fcPat ? fcPat.val[row]  : 0;

        if (fcNote !== 0 && fcNote < 0x49) {
          // Note trigger
          voice.note = fcNote & 0x7F;
          voice.pitch = 0;
          voice.portamento = 0;
          voice.enabled = 0;
          triggered[ch] = true;

          // Initialize vol/freq macros from instrument
          const instrIdx = Math.max(0, (fcVal & 0x3F) + seq.offsetIns[ch]);
          voice.instrIdx = instrIdx;  // Track for FCSynth instrument creation
          if (instrIdx < volMacros.length) {
            const vm = volMacros[instrIdx];
            voice.volMacroIdx = instrIdx;
            voice.volStep = 0;
            voice.volSpeed = vm[0] || 1;
            voice.volCtr = voice.volSpeed;
            voice.volSustain = 0;

            const freqIdx = vm[1];
            if (freqIdx < freqMacros.length) {
              voice.frqMacroIdx = freqIdx;
            }
            voice.frqStep = 0;
            voice.frqSustain = 0;

            voice.vibratoFlag = 0;
            voice.vibratoSpeed = vm[2];
            voice.vibratoDepth = vm[3];
            voice.vibrato = 0;  // start at 0, not depth
            voice.vibratoDelay = vm[4];
            voice.frqTranspose = 0; // reset on new note — macro will set it on first tick

            voice.volBendFlag = 0;
            voice.volBendSpeed = 0;
            voice.volBendTime = 0;
            voice.pitchBendFlag = 0;
            voice.pitchBendSpeed = 0;
            voice.pitchBendTime = 0;
          }
        }

        // Handle portamento from pattern
        if (fcVal & 0x40) {
          voice.portamento = 0;
        } else if (fcVal & 0x80) {
          if (row < 31 && fcPat) {
            voice.portamento = fcPat.val[row + 1];
            if (!isFC14) voice.portamento <<= 1; // FC13 doubles portamento
          }
        }
      }

      // ── Scan freq macro for stable transpose value ──
      // The freq macro may have several zero-transpose bytes before reaching
      // the actual pitch offset. We scan ahead to find it for correct note mapping.
      const stableTranspose: number[] = [0, 0, 0, 0];
      for (let ch = 0; ch < 4; ch++) {
        if (triggered[ch]) {
          const v = voices[ch];
          const fm = v.frqMacroIdx < freqMacros.length ? freqMacros[v.frqMacroIdx] : null;
          if (fm) {
            let step = 0;
            for (let iter = 0; iter < 64 && step < 64; iter++) {
              const b = fm[step];
              if (b === 0xE1) break;
              if (b === 0xE0) { step = (step + 1 < 64 ? fm[step + 1] : 0) & 0x3F; continue; }
              if (b === 0xE2 || b === 0xE4) { step += 2; continue; }
              if (b === 0xE3 || b === 0xEA) { step += 3; continue; }
              if (b === 0xE7) { step += 2; continue; }
              if (b === 0xE8) { step += 2; continue; }
              if (b === 0xE9) { step += 3; continue; }
              // Signed byte: values >= 128 are negative (absolute period index)
              const sb = b < 128 ? b : b - 256;
              if (sb !== 0) { stableTranspose[ch] = sb; break; }
              step++;
            }
          }
        }
      }

      // ── Run speed ticks of macro simulation ──
      for (let tick = 0; tick < currentSpeed; tick++) {
        for (let ch = 0; ch < 4; ch++) {
          processFreqMacro(voices[ch], freqMacros);
          processVolMacro(voices[ch], volMacros);
          processVoicePitch(voices[ch]);
        }
      }

      // ── Capture output state → TrackerCells ──
      for (let ch = 0; ch < 4; ch++) {
        const voice = voices[ch];
        const fcPat = seq.pat[ch] < fcPatterns.length ? fcPatterns[seq.pat[ch]] : null;
        const fcNote = fcPat ? fcPat.note[row] : 0;

        // Determine if this instrument is an FC synth (waveform >= 10)
        const isFCSynth = voice.currentWaveform >= 10;

        let xmNote = 0;
        if (triggered[ch]) {
          // Match FlodJS: if frqTranspose >= 0, add note + transpose.
          // If < 0, use frqTranspose alone as absolute period index.
          // Use stableTranspose when simulated frqTranspose is still 0.
          const transpose = voice.frqTranspose !== 0 ? voice.frqTranspose : stableTranspose[ch];
          let periodIdx: number;
          if (transpose >= 0) {
            periodIdx = (transpose + voice.note + seq.transpose[ch]) & 0x7F;
          } else {
            periodIdx = transpose & 0x7F; // absolute index, no note/transpose added
          }
          // Grid note = the TYPED pattern note, as FC's pattern editor shows it (byte N = period index N untransposed,
          // fcPeriodIdxToXM(N) = N + 13). The sequence transpose and the freq-macro transpose stay in their own data and
          // are applied at play time (FutureComposer WASM). A byte outside 1-72 has no typed note: keep the sounded pitch.
          const storedNote = fcNote & 0x7F;
          if (storedNote >= 1 && storedNote <= 72) {
            xmNote = storedNote + 13;
          } else {
            xmNote = fcPeriodIdxToXM(periodIdx);
            untypedCells.add(`${seqIdx}:${row}:${ch}`);
          }
        } else if (fcNote === 0x49 || (fcPat && fcPat.val[row] === 0xF0)) {
          xmNote = 97; // note off
        }

        // Instrument: emit on note trigger or waveform change
        let instrument = 0;
        if (voice.currentWaveform >= 0) {
          if (triggered[ch] || voice.currentWaveform !== waveformBefore[ch]) {
            if (voice.currentWaveform < 10) {
              // PCM sample slot (0-9): use waveform-based sampler
              instrument = getOrCreateInstrument(voice.currentWaveform);
            } else {
              // FC built-in or custom wavetable: use vol-macro-based FCSynth
              instrument = getOrCreateFCInstrument(voice.instrIdx);
            }
          }
        }

        // Volume: FC synth instruments use XM envelope, so skip volume column.
        // PCM instruments keep simulated volume.
        let xmVolume = 0;
        if (!isFCSynth) {
          const vol = Math.max(0, Math.min(64, voice.volume));
          xmVolume = (triggered[ch] || voice.enabled) ? (0x10 + vol) : 0;
        }

        // Effects: approximate vibrato and portamento as XM effects
        let effTyp = 0, eff = 0;
        let effTyp2 = 0, eff2 = 0;

        // Vibrato → 4xy (x=speed 0-F, y=depth 0-F)
        if (voice.vibratoSpeed > 0 && voice.vibratoDepth > 0 && voice.vibratoDelay === 0) {
          effTyp = 0x04;
          const vSpeed = Math.min(voice.vibratoSpeed, 15);
          const vDepth = Math.min(voice.vibratoDepth, 15);
          eff = (vSpeed << 4) | vDepth;
        }

        // Portamento → 1xx (up) / 2xx (down) — only if no vibrato effect
        if (effTyp === 0 && voice.portamento > 0) {
          if (voice.portamento > 0x1F) {
            effTyp = 0x02; // period increases → pitch down
            eff = Math.min(voice.portamento & 0x1F, 0xFF);
          } else {
            effTyp = 0x01; // period decreases → pitch up
            eff = Math.min(voice.portamento, 0xFF);
          }
        }

        // Pitch bend → 1xx/2xx (only if no other effect)
        if (effTyp === 0 && voice.pitchBendTime > 0 && voice.pitchBendSpeed !== 0) {
          if (voice.pitchBendSpeed > 0) {
            effTyp = 0x01; // pitch -= speed → period decreases → pitch up
            eff = Math.min(voice.pitchBendSpeed, 0xFF);
          } else {
            effTyp = 0x02;
            eff = Math.min(-voice.pitchBendSpeed, 0xFF);
          }
        }

        // Speed effect on channel 3, row 0
        if (ch === 3 && row === 0 && seq.speed > 0) {
          if (effTyp === 0) {
            effTyp = 0x0F;
            eff = seq.speed;
          } else {
            effTyp2 = 0x0F;
            eff2 = seq.speed;
          }
        }

        channelRows[ch].push({
          note: xmNote, instrument, volume: xmVolume,
          effTyp, eff, effTyp2, eff2,
        });
      }
    }

    // Build TrackerPattern from channelRows
    trackerPatterns.push({
      id: `pattern-${seqIdx}`,
      name: `Pattern ${seqIdx}`,
      length: 32,
      channels: channelRows.map((rows, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: (ch === 0 || ch === 3) ? -50 : 50, // Amiga LRRL hard stereo
        instrumentId: null,
        color: null,
        rows,
      })),
      importMetadata: {
        sourceFormat: 'FC',
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: numFCPatterns,
        originalInstrumentCount: numVolMacros || 10,
      },
    });
  }

  // Fallback: at least one empty pattern
  if (trackerPatterns.length === 0) {
    trackerPatterns.push({
      id: 'pattern-0',
      name: 'Pattern 0',
      length: 32,
      channels: Array.from({ length: 4 }, (_, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: (ch === 0 || ch === 3) ? -50 : 50, // Amiga LRRL hard stereo
        instrumentId: null,
        color: null,
        rows: Array.from({ length: 32 }, () => ({
          note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
        })),
      })),
      importMetadata: {
        sourceFormat: 'FC',
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: 0,
        originalInstrumentCount: 0,
      },
    });
  }

  const moduleName = filename.replace(/\.[^/.]+$/, '');

  // ── Build reverse instrument map for encoder ──────────────────────────────
  const instrReverseMap = new Map<number, number>();
  for (const [macroIdx, instrId] of macroToInstrument) instrReverseMap.set(instrId, macroIdx);
  for (const [waveIdx, instrId] of waveToInstrument) instrReverseMap.set(instrId, waveIdx);

  // ── Build uadePatternLayout for chip RAM editing ──────────────────────────
  const uadePatternLayout: UADEPatternLayout = {
    formatId: 'futureComposer',
    patternDataFileOffset: patPtr,
    bytesPerCell: 2,
    rowsPerPattern: 32,
    numChannels: 4,
    numPatterns: numFCPatterns,
    moduleSize: buffer.byteLength,
    encodeCell: createFCEncoder(instrReverseMap),
    encodeOverStored: true,
    // A grid pattern is a sequence position; its four channels play shared FC patterns (typed notes, transposed only at play time).
    propagateSharedCells: true,
    positionBoundFields: () => ['instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2'],
    // Grid note = typed byte + 13 = decode space (byte + 37) - 24; null where the grid holds a sounded pitch with no typed note.
    noteOffset: (pattern, row, channel) => {
      if (!sequences[pattern]) return null;
      const key = `${pattern}:${row}:${channel}`;
      return untypedCells.has(key) ? null : -24;
    },
    playTranspose: (pattern, _row, channel) => sequences[pattern]?.transpose[channel] ?? 0,
    decodeCell: (bytes: Uint8Array): TrackerCell => {
      // Inverse of FCEncoder's 2-byte cell: [note, val]
      const noteByte = bytes[0];
      const val      = bytes[1];

      // Note: 0=empty, 0x49=note-off (97), 1-72 → raw + 37
      let note = 0;
      if (noteByte === 0x49) {
        note = 97; // note off
      } else if (noteByte >= 1 && noteByte <= 72) {
        note = noteByte + 37;
      }

      // Instrument: val bits[0-5] = FC vol macro index → trackerInstrId
      const fcIdx = val & 0x3F;
      const instrument = macroToInstrument.get(fcIdx) ?? waveToInstrument.get(fcIdx) ?? fcIdx;

      return { note, instrument, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    },
    getCellFileOffset: (pattern, row, channel) => {
      // TrackerSong pattern = sequence index, channel maps to FC pattern via seq.pat[ch]
      const seq = sequences[pattern];
      if (!seq) return -1;
      const fcPatIdx = seq.pat[channel];
      return patPtr + fcPatIdx * 64 + row * 2;
    },
  };

  return {
    name: moduleName,
    format: 'FC' as TrackerFormat,
    patterns: trackerPatterns,
    instruments,
    songPositions: trackerPatterns.map((_, i) => i),
    songLength: trackerPatterns.length,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: sequences.length > 0 && sequences[0].speed > 0 ? sequences[0].speed : 3,
    // FC speed maps directly to MOD ticks-per-row; VBlank is always 50 Hz
    initialBPM: 125,
    linearPeriods: false,
    futureComposerFileData: buffer.slice(0),
    uadePatternLayout,
  };
}
