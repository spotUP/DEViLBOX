/**
 * chipRamEncoders.ts — Binary encoders for writing instrument parameters
 * back into UADE chip RAM.
 *
 * These functions produce the native binary format that UADE's replayer expects
 * so that knob changes in the UI take effect during live playback.
 */

import type { FCConfig, SoundMonConfig, UADEChipRamInfo } from '@/types/instrument';

// ── FC Vol-Envelope Opcode Encoder ─────────────────────────────────────────────
//
// FC vol macro layout (64 bytes):
//   [0]      volSpeed (ticks per step for direct values)
//   [1]      freqMacroIdx
//   [2]      vibSpeed
//   [3]      vibDepth
//   [4]      vibDelay
//   [5..63]  vol envelope opcodes (59 bytes max)
//
// Opcodes:
//   0x00-0xDF  Direct volume (set volume = byte value, max 64)
//   0xE0 +off  Loop to absolute offset (off & 0x3F)
//   0xE1       End (hold current volume forever)
//   0xE8 +cnt  Sustain (pause for cnt ticks)
//   0xEA +spd +dur  Volume slide (speed is signed int8, applied every other tick)

/**
 * Encode FCConfig ADSR parameters into FC vol-envelope opcodes.
 * Returns a Uint8Array of up to 59 bytes for positions [5..63] of the vol macro.
 *
 * Envelope shape:
 *   Attack:  0 → atkVolume  over atkLength ticks
 *   Decay:   atkVolume → decVolume  over decLength ticks
 *   Sustain: hold at sustVolume (with transition from decVolume if different)
 *   Release: sustVolume → 0  over relLength ticks
 *   End:     vol=0, 0xE1
 */
export function encodeFCVolEnvelope(cfg: FCConfig): Uint8Array {
  const buf = new Uint8Array(59);
  let pos = 0;

  const volSpeed = Math.max(1, cfg.synthSpeed ?? 1);
  const atkVol   = Math.min(64, Math.max(0, cfg.atkVolume ?? 0));
  const decVol   = Math.min(64, Math.max(0, cfg.decVolume ?? 0));
  const susVol   = Math.min(64, Math.max(0, cfg.sustVolume ?? 0));
  const atkLen   = Math.max(0, cfg.atkLength ?? 0);
  const decLen   = Math.max(0, cfg.decLength ?? 0);
  const relLen   = Math.max(0, cfg.relLength ?? 0);

  // Attack: 0 → atkVol
  pos = encodeRamp(buf, pos, 0, atkVol, atkLen, volSpeed);

  // Ensure we hit exact attack volume
  if (pos < 57 && atkVol > 0) {
    buf[pos++] = atkVol;
  }

  // Decay: atkVol → decVol
  if (decLen > 0 && atkVol !== decVol) {
    pos = encodeRamp(buf, pos, atkVol, decVol, decLen, volSpeed);
  }

  // Transition to sustain volume if different from decay target
  if (pos < 57 && decVol !== susVol) {
    buf[pos++] = susVol;
  }

  // Sustain: hold at sustVolume
  if (pos < 56) {
    buf[pos++] = susVol;
    buf[pos++] = 0xE8; // sustain opcode
    buf[pos++] = 0xFF; // hold for 255 ticks (max)
  }

  // Release: sustVol → 0
  if (relLen > 0 && susVol > 0) {
    pos = encodeRamp(buf, pos, susVol, 0, relLen, volSpeed);
  }

  // End
  if (pos < 58) buf[pos++] = 0;    // vol=0
  if (pos < 59) buf[pos++] = 0xE1; // end marker

  return buf.subarray(0, pos);
}

/**
 * Encode a volume ramp (ascending or descending) into the opcode buffer.
 * Uses direct volume values for short ramps (≤20 steps), volume slide for long.
 */
function encodeRamp(
  buf: Uint8Array,
  pos: number,
  fromVol: number,
  toVol: number,
  durationTicks: number,
  volSpeed: number,
): number {
  if (durationTicks <= 0 || fromVol === toVol) return pos;

  const steps = Math.max(1, Math.round(durationTicks / volSpeed));

  if (steps <= 20 && pos + steps < 56) {
    // Direct volume values — one per step
    for (let i = 1; i <= steps && pos < 56; i++) {
      const v = Math.round(fromVol + ((toVol - fromVol) * i) / steps);
      buf[pos++] = Math.max(0, Math.min(64, v));
    }
  } else if (pos + 4 < 56) {
    // Volume slide: [0xEA, speed(signed), duration]
    // Slide applies every other tick, so effective change = speed * ceil(duration/2)
    // We want: speed * ceil(duration/2) = (toVol - fromVol)
    const delta = toVol - fromVol;
    const halfDur = Math.max(1, Math.ceil(durationTicks / 2));
    let speed = Math.round(delta / halfDur);
    // Ensure minimum speed of ±1 for non-zero deltas
    if (speed === 0) speed = delta > 0 ? 1 : -1;
    // Clamp to signed byte range
    speed = Math.max(-128, Math.min(127, speed));

    buf[pos++] = 0xEA;
    buf[pos++] = speed < 0 ? (speed + 256) & 0xFF : speed & 0xFF;
    buf[pos++] = Math.min(255, durationTicks) & 0xFF;
  }

  return pos;
}


// ── SoundMon ADSR Volume Sequence Encoder ──────────────────────────────────────
//
// SoundMon stores ADSR as a sequence of unsigned volume bytes in the synth table
// data region. The instrument header points to this data:
//   +5: adsrTable index (raw byte << 6 = offset into synth table data)
//   +6-7: adsrLen (uint16 BE) = max sequence length
//   +8: adsrSpeed = playback rate
//
// The UADE replayer steps through these bytes at adsrSpeed rate.
// Each byte is a target volume value (0-64).

/**
 * Encode SoundMonConfig ADSR parameters into a flat volume sequence.
 * Returns a Uint8Array of volume values (0-64) of length maxLen.
 *
 * Envelope shape:
 *   Attack:  0 → attackVolume  over attackSpeed steps
 *   Decay:   attackVolume → decayVolume  over decaySpeed steps
 *   Sustain: hold decayVolume/sustainVolume  for sustainLength steps
 *   Release: sustainVolume → releaseVolume  over releaseSpeed steps
 *   Tail:    fill with releaseVolume to end of sequence
 */
export function encodeSoundMonADSR(cfg: SoundMonConfig, maxLen: number): Uint8Array {
  const len = Math.max(1, Math.min(256, maxLen));
  const buf = new Uint8Array(len);

  const atkVol  = Math.min(64, Math.max(0, cfg.attackVolume ?? 64));
  const decVol  = Math.min(64, Math.max(0, cfg.decayVolume ?? 32));
  const susVol  = Math.min(64, Math.max(0, cfg.sustainVolume ?? 32));
  const relVol  = Math.min(64, Math.max(0, cfg.releaseVolume ?? 0));
  const atkSpd  = Math.max(1, cfg.attackSpeed ?? 4);
  const decSpd  = Math.max(1, cfg.decaySpeed ?? 4);
  const susLen  = Math.max(0, cfg.sustainLength ?? 0);
  const relSpd  = Math.max(1, cfg.releaseSpeed ?? 4);

  let pos = 0;

  // Attack: ramp from 0 to atkVol
  for (let i = 0; i < atkSpd && pos < len; i++) {
    buf[pos++] = Math.round((atkVol * (i + 1)) / atkSpd);
  }

  // Decay: ramp from atkVol to decVol
  if (atkVol !== decVol) {
    for (let i = 0; i < decSpd && pos < len; i++) {
      buf[pos++] = Math.round(atkVol + ((decVol - atkVol) * (i + 1)) / decSpd);
    }
  }

  // Sustain: hold at susVol (transition from decVol if different)
  const holdVol = susVol;
  const holdLen = susLen > 0 ? susLen : Math.max(1, len - pos - relSpd - 1);
  for (let i = 0; i < holdLen && pos < len; i++) {
    buf[pos++] = holdVol;
  }

  // Release: ramp from susVol to relVol
  if (susVol !== relVol) {
    for (let i = 0; i < relSpd && pos < len; i++) {
      buf[pos++] = Math.round(susVol + ((relVol - susVol) * (i + 1)) / relSpd);
    }
  }

  // Fill remaining with release volume
  while (pos < len) {
    buf[pos++] = relVol;
  }

  return buf;
}


// ── FC Freq-Macro Encoder ──────────────────────────────────────────────────────
//
// FC freq macros are 64-byte opcode streams that control waveform selection,
// transposition, pitch bends, and looping. Each vol macro (instrument) references
// a freq macro by index (byte[1] of the vol macro).
//
// Key opcodes:
//   0xE0 +off    Loop to offset within this macro
//   0xE1         End
//   0xE2 +wave   Set waveform + reset volume position (wave = index + 10)
//   0xE3 +spd +dep Set vibrato
//   (any other byte) Transpose for this tick
//   0xE4 +wave   Set waveform (no vol reset) (wave = index + 10)
//   0xE7 +idx    Jump to different freq macro
//   0xE8 +cnt    Sustain (hold for cnt ticks)
//   0xEA +spd +dur  Pitch bend

/**
 * Encode FCConfig synthTable + arpTable into a 64-byte FC freq macro.
 * Used only for instruments with no imported macro bytes (FCConfig.freqMacros).
 *
 * The replayer reads, every tick, any opcodes then ONE plain byte = the tick's
 * transpose (0xE3 is vibrato, not transpose). So each synth step is
 * E2/E4 waveRef + its transposition byte, then the arpeggio bytes loop.
 */
export function encodeFCFreqMacro(
  synthTable: FCConfig['synthTable'],
  arpTable: number[],
): Uint8Array {
  const buf = new Uint8Array(64).fill(0xE1);
  let pos = 0;
  for (const step of synthTable) {
    if (pos + 3 > 60) break;
    buf[pos++] = step.effect === 1 ? 0xE2 : 0xE4;
    buf[pos++] = Math.min(79, Math.max(0, step.waveNum)) + 10; // waveRef = index + 10
    buf[pos++] = step.transposition & 0xFF;
  }
  if (arpTable.some((v) => v !== 0)) {
    const loopStart = pos;
    for (const v of arpTable) {
      if (pos >= 61) break;
      buf[pos++] = v & 0xFF;
    }
    buf[pos++] = 0xE0;
    buf[pos++] = loopStart & 0x3F;
  }
  return buf;
}

/** Byte length of each freq-macro opcode the replayer knows (futurecomposer.c). Any other byte is a transpose. */
const FC_FREQ_OP_LEN: Record<number, number> = { 0xE2: 2, 0xE3: 3, 0xE4: 2, 0xE8: 2, 0xE9: 3, 0xEA: 3 };

/**
 * Positions of the wave steps (E2/E4 opcodes) and transpose bytes in a freq macro, in play order up to the
 * first E0/E1/E7; `end` = that terminator's position (64 when the macro runs off its end).
 */
export function fcFreqMacroLayout(bytes: ArrayLike<number>): { waves: number[]; transposes: number[]; end: number } {
  const waves: number[] = [];
  const transposes: number[] = [];
  let i = 0;
  while (i < bytes.length && i < 64) {
    const b = bytes[i];
    if (b === 0xE0 || b === 0xE1 || b === 0xE7) break;
    const len = FC_FREQ_OP_LEN[b];
    if (len === undefined) { transposes.push(i); i++; continue; }
    if ((b === 0xE2 || b === 0xE4) && i + 1 < 64) waves.push(i);
    i += len;
  }
  return { waves, transposes, end: Math.min(i, 64) };
}

const s8 = (v: number): number => (v << 24) >> 24;

/**
 * The editor's synth and arpeggio tables, read from the freq macro bytes:
 * synth row = a wave step (transposition = the transpose byte played with it),
 * arp row = each transpose byte in play order.
 */
export function decodeFCFreqMacro(bytes: ArrayLike<number>): Pick<FCConfig, 'synthTable' | 'arpTable'> {
  const { waves, transposes } = fcFreqMacroLayout(bytes);
  const synthTable = waves.map((w) => ({
    waveNum: bytes[w + 1] - 10,
    transposition: transposes.includes(w + 2) ? s8(bytes[w + 2]) : 0,
    effect: bytes[w] === 0xE2 ? 1 : 0,
  }));
  return { synthTable, arpTable: transposes.map((p) => s8(bytes[p])) };
}

/**
 * Write one editor cell into a copy of the freq macro bytes. Returns null when
 * the row has no byte in the macro (the edit has nowhere to go).
 */
export function patchFCFreqMacro(
  bytes: ArrayLike<number>,
  edit: { table: 'arp'; row: number; value: number } | { table: 'synth'; row: number; step: FCConfig['synthTable'][number] },
): number[] | null {
  const out = Array.from(bytes);
  const { waves, transposes } = fcFreqMacroLayout(out);
  if (edit.table === 'arp') {
    const p = transposes[edit.row];
    if (p === undefined) return null;
    out[p] = edit.value & 0xFF;
    return out;
  }
  const w = waves[edit.row];
  if (w === undefined) return null;
  out[w] = edit.step.effect === 1 ? 0xE2 : 0xE4;
  out[w + 1] = (edit.step.waveNum + 10) & 0xFF;
  if (transposes.includes(w + 2)) out[w + 2] = edit.step.transposition & 0xFF;
  return out;
}

/** The entry freq macro the instrument plays: the imported bytes, else encoded from its tables. */
export function fcEntryFreqMacro(cfg: FCConfig): number[] {
  const imported = cfg.freqMacros?.[cfg.freqMacroIndex ?? 0];
  return imported ? [...imported] : Array.from(encodeFCFreqMacro(cfg.synthTable ?? [], cfg.arpTable ?? []));
}

/** 0-based file index of the instrument's volume sequence, or -1 when unknown. */
export function fcVolSeqIndex(chipRam: UADEChipRamInfo | undefined): number {
  const volMacros = chipRam?.sections?.volMacros;
  if (chipRam === undefined || volMacros === undefined) return -1;
  const idx = (chipRam.instrBase - volMacros) / 64;
  return Number.isInteger(idx) && idx >= 0 ? idx : -1;
}

/** The instrument's 64-byte volume sequence: header (speed, freq macro, vibrato) then the imported vol bytes, else the encoded envelope. */
export function fcVolSequence(cfg: FCConfig): number[] {
  const body = cfg.volMacroData && cfg.volMacroData.length > 0 ? cfg.volMacroData : Array.from(encodeFCVolEnvelope(cfg));
  const out = new Array<number>(64).fill(0xE1);
  out[0] = cfg.synthSpeed ?? 0; out[1] = cfg.freqMacroIndex ?? 0;
  out[2] = cfg.vibSpeed ?? 0; out[3] = cfg.vibDepth ?? 0; out[4] = cfg.vibDelay ?? 0;
  for (let i = 0; i < Math.min(59, body.length); i++) out[5 + i] = body[i];
  return out.map((b) => b & 0xFF);
}


// ── SoundMon Waveform Generator ────────────────────────────────────────────────
//
// SoundMon wavetables are 64 unsigned bytes (0-255) stored in the synth table
// region. Values 0-127 = positive half, 128-255 = negative half (signed → unsigned).
// Center point = 128.

/**
 * Generate a 64-byte SoundMon waveform for a given wave type index.
 * Matches the WAVE_DEFS order in SoundMonControls.tsx.
 */
export function generateSoundMonWaveform(waveType: number): Uint8Array {
  const buf = new Uint8Array(64);

  switch (waveType) {
    case 0: // Square
      for (let i = 0; i < 64; i++) buf[i] = i < 32 ? 255 : 0;
      break;
    case 1: // Saw (descending)
      for (let i = 0; i < 64; i++) buf[i] = 255 - Math.round((i / 63) * 255);
      break;
    case 2: // Triangle
      for (let i = 0; i < 64; i++)
        buf[i] = i < 32 ? Math.round((i / 31) * 255) : Math.round(((63 - i) / 31) * 255);
      break;
    case 3: // Noise (pseudo-random)
      for (let i = 0; i < 64; i++) buf[i] = Math.round(Math.random() * 255);
      break;
    case 4: // Pulse 25%
      for (let i = 0; i < 64; i++) buf[i] = i < 16 ? 255 : 0;
      break;
    case 5: // Pulse 12.5%
      for (let i = 0; i < 64; i++) buf[i] = i < 8 ? 255 : 0;
      break;
    case 6: // Pulse 12.5% (variant — phase shifted)
      for (let i = 0; i < 64; i++) buf[i] = (i >= 16 && i < 24) ? 255 : 0;
      break;
    case 7: // Pulse 25% (variant — inverted)
      for (let i = 0; i < 64; i++) buf[i] = i >= 48 ? 255 : 0;
      break;
    case 8: // Blend 1 — sine
      for (let i = 0; i < 64; i++) buf[i] = Math.round(128 + 127 * Math.sin((i / 64) * Math.PI * 2));
      break;
    case 9: // Blend 2 — soft triangle (sine-shaped triangle)
      for (let i = 0; i < 64; i++) {
        const t = i < 32 ? i / 31 : (63 - i) / 31;
        buf[i] = Math.round(128 + 127 * (2 * t - 1));
      }
      break;
    case 10: // Blend 3 — saw + sine harmonic
      for (let i = 0; i < 64; i++) {
        const saw = 1 - (i / 63) * 2;
        const sin2 = Math.sin((i / 64) * Math.PI * 4) * 0.3;
        buf[i] = Math.round(128 + 127 * Math.max(-1, Math.min(1, saw + sin2)));
      }
      break;
    case 11: // Blend 4 — square + harmonics
      for (let i = 0; i < 64; i++) {
        const sq = i < 32 ? 1 : -1;
        const h3 = Math.sin((i / 64) * Math.PI * 6) * 0.2;
        buf[i] = Math.round(128 + 127 * Math.max(-1, Math.min(1, sq * 0.8 + h3)));
      }
      break;
    case 12: // Ring 1 — sine ring mod (sine × 2× sine)
      for (let i = 0; i < 64; i++) {
        const s1 = Math.sin((i / 64) * Math.PI * 2);
        const s2 = Math.sin((i / 64) * Math.PI * 4);
        buf[i] = Math.round(128 + 127 * s1 * s2);
      }
      break;
    case 13: // Ring 2 — triangle ring mod
      for (let i = 0; i < 64; i++) {
        const tri = i < 32 ? (i / 31) * 2 - 1 : ((63 - i) / 31) * 2 - 1;
        const s2 = Math.sin((i / 64) * Math.PI * 6);
        buf[i] = Math.round(128 + 127 * tri * s2);
      }
      break;
    case 14: // FM 1 — simple FM synthesis (carrier × modulator)
      for (let i = 0; i < 64; i++) {
        const mod = Math.sin((i / 64) * Math.PI * 4) * 2;
        buf[i] = Math.round(128 + 127 * Math.sin((i / 64) * Math.PI * 2 + mod));
      }
      break;
    case 15: // FM 2 — complex FM synthesis
      for (let i = 0; i < 64; i++) {
        const mod = Math.sin((i / 64) * Math.PI * 6) * 3;
        buf[i] = Math.round(128 + 127 * Math.sin((i / 64) * Math.PI * 2 + mod));
      }
      break;
    default: // Silence
      buf.fill(128);
  }

  return buf;
}
