/**
 * sysex.ts - reads patches of a Matrix-6, 6R or 1000 from a SysEx file (.syx): one patch, or a bank dump with one message a patch.
 * F0 10 06 (01 number | 0D 00) <134 bytes as two nibbles each, low nibble first> checksum F7; the checksum is the sum of
 * the 134 bytes. Reference: matrix1000-wasm/upstream/matrixLib/clean/patch.cpp (packNibbles, Patch::name).
 */
import { PARAMS } from './machine';

const PATCH_BYTES = 134;
const NAME_BYTES = 8;
const MESSAGE = 5 + 2 * PATCH_BYTES + 2;

export interface MatrixPatch {
  name: string;
  /** One value per row of PARAMS; `null` where a row is no part of a patch */
  params: (number | null)[];
}

const nameOf = (data: Uint8Array): string =>
  String.fromCharCode(...Array.from(data.subarray(0, NAME_BYTES), (b) => { const c = b & 0x3f; return c < 0x20 ? c + 0x40 : c; })).trimEnd();

/** Every patch in the file, in its order. A message with a wrong checksum is left out. */
export function readMatrixSysex(file: Uint8Array): MatrixPatch[] {
  const patches: MatrixPatch[] = [];
  for (let i = 0; i + MESSAGE <= file.length; i++) {
    if (file[i] !== 0xf0 || file[i + 1] !== 0x10 || file[i + 2] !== 0x06 || (file[i + 3] !== 0x01 && file[i + 3] !== 0x0d) || file[i + MESSAGE - 1] !== 0xf7) continue;
    const data = Uint8Array.from({ length: PATCH_BYTES }, (_, b) => (file[i + 5 + 2 * b] & 15) | ((file[i + 6 + 2 * b] & 15) << 4));
    if ((data.reduce((sum, b) => sum + b, 0) & 0x7f) !== file[i + MESSAGE - 2]) continue;
    patches.push({
      name: nameOf(data) || `Patch ${file[i + 4]}`,
      params: PARAMS.map((p) => {
        if (p.at === undefined) return null;
        const raw = p.min < 0 ? (data[p.at] << 24) >> 24 : data[p.at];
        return Math.min(p.max, Math.max(p.min, raw));
      }),
    });
    i += MESSAGE - 1;
  }
  return patches;
}
