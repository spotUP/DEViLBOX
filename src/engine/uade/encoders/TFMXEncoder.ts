/**
 * TFMXEncoder — Encodes TrackerCell back to TFMX pattern command longword (4 bytes).
 *
 * TFMX pattern commands are 4-byte big-endian longwords:
 *   byte[0]: note/command type
 *     < 0x80: note with immediate fetch (byte[3] = detune)
 *     0x80-0xBF: note with wait (byte[3] = wait jiffies)
 *     0xC0-0xEF: portamento
 *     0xF0-0xFF: pattern command (end, loop, wait, stop, key-up, etc.)
 *   byte[1]: macro (instrument) number
 *   byte[2]: (relVolume << 4) | lower nibble
 *   byte[3]: wait/detune/param
 *
 * Note mapping (reverse of parser):
 *   tfmxNote = (xmNote - 13) & 0x3F   (TFMXParser: xmNote = tfmxNote + 13)
 *   macro = instrument - 1 (0-based)
 *   relVol = Math.round(volume / 4)  (0-15)
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { TFMX_NOP_EFFTYP, TFMX_STOP_EFFTYP, TFMX_FADE_EFFTYP, TFMX_FLAG_EFFTYP } from '@/types/tfmxNative';

function encodeTFMXCell(cell: TrackerCell): Uint8Array {
  const out = new Uint8Array(4);
  const note = cell.note ?? 0;
  const instr = cell.instrument ?? 0;
  const vol = cell.volume ?? 0;
  const effTyp = cell.effTyp ?? 0;
  const eff = cell.eff ?? 0;

  // Byte-exact carrier restore. TFMXParser.decodeCell stashes all 4 source bytes in the
  // invisible period/pan/cutoff carriers (the note is a clamped lookup, the volume nibble is
  // scaled, and pattern/wait/detune bytes collapse into the narrow XM view). Reproduce all 4
  // verbatim for an unedited cell; edited grid cells lack the carriers and fall through to
  // the derivation below.
  if (cell.period !== undefined && cell.pan !== undefined && cell.cutoff !== undefined) {
    out[0] = (cell.period >> 8) & 0xFF;
    out[1] = cell.period & 0xFF;
    out[2] = cell.pan & 0xFF;
    out[3] = cell.cutoff & 0xFF;
    return out;
  }

  // Pattern commands: encode special effect types back to TFMX commands
  if (note === 0 && instr === 0) {
    if (effTyp === 0x0D) {
      // Pattern break → F0 (End pattern)
      out[0] = 0xF0;
      return out;
    }
    if (effTyp === TFMX_NOP_EFFTYP) {
      out[0] = 0xFF; // NOP
      out[1] = eff & 0xFF;
      return out;
    }
    if (effTyp === 0x0F && eff > 0) {
      // Speed effect with no note → F3 (Wait command)
      out[0] = 0xF3;
      out[1] = Math.max(0, eff - 1) & 0xFF; // F3 waits b1+1 jiffies
      return out;
    }
    if (effTyp === TFMX_STOP_EFFTYP) { out[0] = 0xF4; return out; }
    if (effTyp === TFMX_FADE_EFFTYP) { out[0] = 0xFA; out[1] = eff & 0xFF; return out; }
    if (effTyp === TFMX_FLAG_EFFTYP) { out[0] = 0xFD; out[1] = eff & 0xFF; return out; }
    if (effTyp === 0x04) {
      // Grid vibrato (parser F6: rate nibble << 4 | depth nibble) → F6 rate, depth
      out[0] = 0xF6; out[1] = eff >> 4; out[3] = eff & 0x0F;
      return out;
    }
    if (effTyp === 0x0A) {
      // Grid envelope (parser F7: target volume b3) → F7
      out[0] = 0xF7; out[3] = eff & 0xFF;
      return out;
    }
    if (effTyp >= 0x01 && effTyp <= 0x0E && effTyp !== 0x03 && effTyp !== 0x05) {
      // Raw command nibble (F1 LOOP, F2 CONT, F6/F7 from decodeCell, F8, F9, FB, FC, FE) → F<n> with its parameter
      out[0] = 0xF0 | effTyp; out[1] = eff & 0xFF;
      return out;
    }
  }

  // Key-off → F5 (Key-up)
  if (note === 97) {
    out[0] = 0xF5;
    return out;
  }

  // Portamento (effTyp 0x03)
  if (effTyp === 0x03 && note > 0 && note < 97) {
    const tfmxNote = Math.max(0, Math.min(0x3F, note - 13));
    out[0] = tfmxNote | 0xC0;
    out[1] = Math.max(0, instr - 1) & 0x7F;
    out[2] = (Math.min(15, Math.round(vol / 4)) << 4) & 0xF0;
    out[3] = eff & 0xFF;
    return out;
  }

  // Note event
  if (note > 0 && note < 97) {
    const tfmxNote = Math.max(0, Math.min(0x3F, note - 13));
    const macro = Math.max(0, instr - 1) & 0x7F;
    const relVol = Math.min(15, Math.round(vol / 4));
    const hasWait = effTyp === 0x0F;

    // Bit 7: note with wait, a wait of 0 included (F00 in the grid); otherwise immediate fetch
    out[0] = hasWait ? (tfmxNote | 0x80) : tfmxNote;
    out[1] = macro;
    out[2] = (relVol << 4) & 0xF0;
    out[3] = hasWait ? (eff & 0xFF) : 0;
    return out;
  }

  // Empty cell: the pattern command that waits one jiffy (F3 00), the length of every row. The parser reads F3 00 back as the
  // empty cell. A zero word would be a note (macro 0, note 0) and an FF word is no command the player defines.
  out[0] = 0xF3;
  return out;
}

registerPatternEncoder('tfmx', () => encodeTFMXCell);

export { encodeTFMXCell };
