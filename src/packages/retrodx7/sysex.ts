/**
 * sysex.ts - reads DX7 voices from a SysEx file (.syx): a bank of 32 voices (F0 43 0n 09 20 00, 4096 bytes, checksum, F7; or
 * the 4096 bytes alone) or one voice (F0 43 0n 00 01 1B, 155 bytes, checksum, F7).
 * Reference: retrodx7-wasm/upstream/dx7Lib/clean/Patch.cpp (unpack, makeSingleSysex) and Core.cpp (runSysex).
 */
import { getVCEDPatchName, parseDX7Cartridge } from '@engine/dx7/dx7sysex';
import { voiceNameOf, voiceToParams } from './machine';

export interface Dx7Voice {
  name: string;
  /** One value per row of PARAMS; `null` where a row is no part of a voice */
  params: (number | null)[];
  /** The ten letters of the name */
  state: number[];
}

const SINGLE = 6 + 155 + 2;
const voice = (vced: Uint8Array, fallback: string): Dx7Voice => ({ name: getVCEDPatchName(vced) || fallback, params: voiceToParams(vced), state: voiceNameOf(vced) });

export function readDx7Sysex(data: Uint8Array): Dx7Voice[] {
  if (data.length === SINGLE && data[0] === 0xf0 && data[1] === 0x43 && data[3] === 0 && data[4] === 1 && data[5] === 0x1b) {
    return [voice(data.subarray(6, 161), 'Voice 1')];
  }
  if (data.length < 4096) return [];
  return parseDX7Cartridge(data).map((p, i) => voice(p.data, `Voice ${i + 1}`));
}
