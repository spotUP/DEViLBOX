/**
 * rolBank.ts - the instrument bank Visual Composer songs (.rol) play with: the standard.bnk built into the AdPlug player, read
 * from the source file the player is compiled from. The app hands the player no other .bnk, so this is the bank that sounds.
 * Record layout: AdPlug 2.4 composer.cpp (load_bnk_info, read_bnk_instrument, read_fm_operator).
 */
import header from '../../../../wasm/chip-players/adplug-wasm/src/standard_bnk.h?raw';
import { rolGrid, rolReadOnlyReason } from './rolGrid';

const RECORD_BYTES = 30;

/** Registers by lower-case name: 20 20 40 40 60 60 80 80 E0 E0 (modulator, carrier) and C0. */
export function readBank(b: Uint8Array): Map<string, number[]> {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const total = view.getUint16(10, true), names = view.getUint32(12, true), records = view.getUint32(16, true);
  const bank = new Map<string, number[]>();
  for (let i = 0; i < total; i++) {
    const entry = names + i * 12;
    if (entry + 12 > b.length) break;
    if (!b[entry + 2]) continue;
    let name = '';
    for (let c = entry + 3; c < entry + 11 && b[c]; c++) name += String.fromCharCode(b[c]);
    const at = records + view.getUint16(entry, true) * RECORD_BYTES;
    if (at + RECORD_BYTES > b.length || bank.has(name.toLowerCase())) continue;
    const operator = (o: number): number[] => {
      const [ksl, multiple, , attack, sustain, hold, decay, release, level, tremolo, vibrato, scale] = b.subarray(o, o + 13);
      return [tremolo << 7 | vibrato << 6 | hold << 5 | scale << 4 | multiple, ksl << 6 | level, attack << 4 | decay, sustain << 4 | release].map((v) => v & 0xff);
    };
    const m = operator(at + 2), c = operator(at + 15);
    bank.set(name.toLowerCase(), [m[0], c[0], m[1], c[1], m[2], c[2], m[3], c[3], b[at + 28], b[at + 29], (b[at + 4] << 1 | (b[at + 14] ^ 1)) & 0xff]);
  }
  return bank;
}

let shared: Map<string, number[]> | undefined;
export const rolBank = (): Map<string, number[]> =>
  shared ??= readBank(Uint8Array.from(header.match(/\b0x[0-9a-f]{2}\b/gi) ?? [], Number));

/** What to tell the user when a Visual Composer song opens read-only, or null. */
export function rolNotice(data: Uint8Array, filename: string): string | null {
  const grid = rolGrid(data, filename, new Set(rolBank().keys()));
  return grid && rolReadOnlyReason(true, grid.missing);
}
