/**
 * stamNtBlock.ts - the one writer of a StarTrekker AM instrument block in a .nt companion file,
 * and the one-instrument module + .nt a keyboard voice plays when no song supplies them.
 *
 * .nt layout: 24-byte header ("ST1.2 ModuleINFO" + 8 zero bytes), then 120-byte blocks; MOD
 * instrument n (1-31) is the block at 24 + n*120 (startrekker_am.c nt_instr / sam_set_nt_param).
 */
import type { StartrekkerAMConfig } from '@/types/instrument/exotic';

export const NT_MAGIC = 'ST1.2 ModuleINFO';
export const NT_HEADER_SIZE = 24;
export const NT_INSTR_SIZE = 120;
export const AM_MAGIC = 0x414D; // "AM"
/** Room for instrument blocks 0..31, so instrument 31 fits. */
export const NT_FULL_SIZE = NT_HEADER_SIZE + 32 * NT_INSTR_SIZE;

/** Byte offset of each parameter in an instrument block, as mt_amhandler / mt_playvoice read it. */
/** The numeric parameter words of a block (every config key but the variant flag). */
export type StamNumericKey = Exclude<keyof StartrekkerAMConfig, 'variant' | 'macroText'>;

export const STAM_NT_OFFSETS: Record<StamNumericKey, number> = {
  basePeriod: 6,
  attackTarget: 8, attackRate: 10,
  attack2Target: 12, attack2Rate: 14,
  decayTarget: 16, decayRate: 18,
  sustainCount: 20, releaseRate: 24,
  waveform: 26, vibFreqStep: 28, vibAmplitude: 30, vibSpeed: 32,
  periodShift: 34,
};

export function ntBlockOffset(instr: number): number {
  return NT_HEADER_SIZE + instr * NT_INSTR_SIZE;
}

/** Writes the AM magic and every parameter word of `config` into the block of MOD instrument `instr`. */
export function writeAMBlock(nt: Uint8Array, instr: number, config: StartrekkerAMConfig): void {
  const view = new DataView(nt.buffer, nt.byteOffset, nt.byteLength);
  const base = ntBlockOffset(instr);
  view.setUint16(base, AM_MAGIC);
  for (const key of Object.keys(STAM_NT_OFFSETS) as StamNumericKey[]) {
    let v = config[key] ?? 0;
    if (key === 'waveform') v &= 0x03;
    view.setUint16(base + STAM_NT_OFFSETS[key], v & 0xFFFF);
  }
}

export function writeNTHeader(nt: Uint8Array): void {
  for (let i = 0; i < 16; i++) nt[i] = NT_MAGIC.charCodeAt(i);
}

/**
 * A module with one empty pattern (order 0, "M.K.") and a .nt holding `config` as instrument 1:
 * what the keyboard voice plays for an AM instrument, inside a song or on its own.
 */
export function buildAMPreviewModule(config: StartrekkerAMConfig): { mod: Uint8Array; nt: Uint8Array } {
  const mod = new Uint8Array(0x43C + 1024);
  mod[0x3B6] = 1;            // song length
  mod[0x3B7] = 0x7F;         // restart byte, as ProTracker writes it
  mod.set([0x4D, 0x2E, 0x4B, 0x2E], 0x438); // "M.K."
  const nt = new Uint8Array(NT_FULL_SIZE);
  writeNTHeader(nt);
  writeAMBlock(nt, 1, config);
  return { mod, nt };
}

/** Macro area of an Audio Sculpture / StarTrekker 1.3 bank: 16 slots of 272 bytes from 4000 (ASREPLAY mt_startmacro). */
export const AS_MACRO_OFFSET = 4000;
export const AS_MACRO_SIZE = 272;
export const AS_MACRO_COUNT = 16;
/** Size of a full bank as Audio Sculpture and StarTrekker 1.3 save it (slot 15 runs past the end). */
export const AS_BANK_SIZE = 8336;
const AS_MACRO_EMPTY = 0xABCD;

/**
 * The bank as ASREPLAY (UADE's player for every AM .mod) must see it. A StarTrekker 1.2 .nt is 4104 bytes with no macro
 * area: its bytes from 4000 are leftover editor memory, so effect E (filter in StarTrekker, start-macro in ASREPLAY) ran a
 * garbage macro and the song went silent and ended (Forni/m.mod at 2.4 s). A shorter bank keeps its 31 instrument blocks
 * and gets an empty macro area, so E is a no-op; a full bank (Audio Sculpture, ST1.3) comes back untouched.
 */
export function bankForAsReplay(bank: ArrayBuffer): ArrayBuffer {
  if (bank.byteLength >= AS_BANK_SIZE) return bank;
  const out = new Uint8Array(AS_BANK_SIZE);
  out.set(new Uint8Array(bank, 0, Math.min(bank.byteLength, AS_MACRO_OFFSET)));
  const view = new DataView(out.buffer);
  for (let k = 0; k < AS_MACRO_COUNT; k++) view.setUint16(AS_MACRO_OFFSET + k * AS_MACRO_SIZE, AS_MACRO_EMPTY);
  return out.buffer;
}
