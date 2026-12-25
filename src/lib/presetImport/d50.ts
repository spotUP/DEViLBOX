/**
 * Roland D-50 bulk dump (DT1 or DAT messages, model 0x14): the patch in the edit buffer and the 64 internal patches.
 * Addresses are three 7-bit bytes. The reverb data after the patches is not read: the engine has its own reverbs.
 */
import { D50_PATCH_BYTES, d50ByteKey } from '@/engine/d50/d50Patch';
import { D50_CHARACTERS, D50_NAMES, D50_PARAMS, D50_USED_BYTES, d50NameOf, d50Snap } from '@/engine/d50/d50Params';
import type { ParsedPreset, PresetFormat } from './index';

const ROLAND = 0x41;
const D50_MODEL = 0x14;
const DATA_SET = [0x12, 0x42];
const EDIT_BUFFER = 0;
const INTERNAL = 2 << 14;
const REVERB = (3 << 14) | (0x60 << 7);
const PATCHES = 64;
const PARAM_AT = new Map(D50_PARAMS.map((p) => [p.position!, p]));

export const d50PresetFormat: PresetFormat = {
  id: 'd50-sysex',
  label: 'Roland D-50 SysEx',
  synthType: 'D50',
  extensions: ['.syx'],
  sniff: (bytes) => bytes[0] === 0xf0 && bytes[1] === ROLAND && bytes[3] === D50_MODEL,
  parse: (bytes, fileName) => {
    const errors: string[] = [];
    const memory = new Int16Array(REVERB).fill(-1);
    let reverbs = false;
    for (let start = bytes.indexOf(0xf0); start >= 0; start = bytes.indexOf(0xf0, start + 1)) {
      const end = bytes.indexOf(0xf7, start);
      if (end < 0) { errors.push(`${fileName}: the last message is cut off`); break; }
      const m = bytes.subarray(start, end);
      if (m[1] !== ROLAND || m[3] !== D50_MODEL || !DATA_SET.includes(m[4]) || m.length < 9) continue;
      if ((m.subarray(5).reduce((sum, b) => sum + b, 0) & 0x7f) !== 0) {
        errors.push(`${fileName}: checksum error in the message at byte ${start}, not read`);
        continue;
      }
      const address = (m[5] << 14) | (m[6] << 7) | m[7];
      if (address + m.length - 9 > REVERB) reverbs = true;
      m.subarray(8, -1).forEach((b, i) => { if (address + i < REVERB) memory[address + i] = b; });
    }

    const presets: ParsedPreset[] = [];
    const read = (base: number, place: string) => {
      const patch = memory.subarray(base, base + D50_PATCH_BYTES);
      if (patch.every((b) => b < 0)) return;
      if (D50_USED_BYTES.some((p) => patch[p] < 0)) { errors.push(`${fileName}: ${place} is not complete, not read`); return; }
      const parameters: Record<string, number> = {};
      let repaired = 0;
      for (const position of D50_USED_BYTES) {
        const param = PARAM_AT.get(position);
        const value = param ? d50Snap(param, patch[position]) : Math.min(D50_CHARACTERS.length - 1, patch[position]);
        if (value !== patch[position]) repaired++;
        parameters[d50ByteKey(position)] = value;
      }
      const name = d50NameOf(D50_NAMES[0], (p) => parameters[d50ByteKey(p)]).trim() || place;
      presets.push({
        name, synthType: 'D50', config: { synthType: 'D50', type: 'synth', name, parameters },
        attribution: { originalFile: fileName, format: 'd50-sysex' },
        notes: [...(repaired ? [`${repaired} values out of range, set to the nearest one`] : []), ...(reverbs ? ['ignored: reverb data'] : [])],
      });
    };
    for (let i = 0; i < PATCHES; i++) read(INTERNAL + i * D50_PATCH_BYTES, `patch ${(i >> 3) + 1}${(i & 7) + 1}`);
    read(EDIT_BUFFER, 'the edit buffer');
    if (!presets.length && !errors.length) errors.push(`${fileName}: no D-50 patch in this file`);
    return { presets, errors };
  },
  apply: async (preset, target) => {
    const patch = preset.config?.parameters as Record<string, number> | undefined;
    if (!patch) return `${preset.name}: no patch data`;
    // The slider after the engine is not part of a patch; it starts at its default
    const parameters: Record<string, number> = { volume: 0.8, ...patch };
    target.update({ parameters });
    const { getToneEngine } = await import('@engine/ToneEngine');
    const engine = getToneEngine();
    for (const [key, value] of Object.entries(parameters)) engine.updateMAMEChipParam(target.instrumentId, key, value);
    return null;
  },
};
