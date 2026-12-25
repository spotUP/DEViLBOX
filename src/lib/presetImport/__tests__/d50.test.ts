// D-50 patch files, from bytes made here (never the maker's own data).
import { describe, expect, it } from 'vitest';
import { D50_INIT_PATCH } from '@/engine/d50/d50Patch';
import { D50_NAMES, D50_USED_BYTES, d50NameWrites } from '@/engine/d50/d50Params';
import { presetFormatFor } from '../index';
import { d50PresetFormat } from '../d50';

const dt1 = (address: number, data: number[], command = 0x12): number[] => {
  const body = [(address >> 14) & 127, (address >> 7) & 127, address & 127, ...data];
  return [0xf0, 0x41, 0, 0x14, command, ...body, (128 - (body.reduce((a, b) => a + b, 0) & 127)) & 127, 0xf7];
};
function patch(name: string, bytes: Record<number, number> = {}): number[] {
  const p = Array.from(D50_INIT_PATCH);
  for (const [key, v] of Object.entries(d50NameWrites(D50_NAMES[0], name))) p[Number(key.slice(1))] = v;
  for (const [i, v] of Object.entries(bytes)) p[Number(i)] = v;
  return p;
}
const dump = (address: number, data: number[], command?: number): Uint8Array => Uint8Array.from(
  Array.from({ length: Math.ceil(data.length / 256) }, (_, i) => dt1(address + i * 256, data.slice(i * 256, (i + 1) * 256), command)).flat());
const INTERNAL = 2 << 14;
const parse = async (bytes: Uint8Array) => d50PresetFormat.parse(bytes, 'mine.syx', { file: new File([], 'mine.syx'), others: [] });

describe('D-50 patch files', () => {
  it('reads one patch from the edit buffer, with every byte and its name', async () => {
    const bytes = dump(0, patch('Soft Pad', { 13: 77, 414: 11 }));
    expect(presetFormatFor(bytes, 'mine.syx')).toBe(d50PresetFormat);
    const { presets, errors } = await parse(bytes);
    expect(errors).toEqual([]);
    expect(presets.map((p) => p.name)).toEqual(['Soft Pad']);
    const values = presets[0].config!.parameters as Record<string, number>;
    expect(values).toMatchObject({ b13: 77, b414: 11 });
    expect(Object.keys(values)).toHaveLength(D50_USED_BYTES.length);
  });

  it('reads a whole bank of 64 in order, from either kind of message, past the reverb data', async () => {
    const all = Array.from({ length: 64 }, (_, i) => patch(`Patch ${i + 1}`, { 13: i })).flat();
    for (const command of [0x12, 0x42]) {
      const { presets, errors } = await parse(dump(INTERNAL, [...all, ...new Array<number>(376).fill(5)], command));
      expect(errors).toEqual([]);
      expect(presets).toHaveLength(64);
      presets.forEach((p, i) => { expect(p.name).toBe(`Patch ${i + 1}`); expect((p.config!.parameters as Record<string, number>).b13).toBe(i); });
      expect(presets[0].notes).toEqual(['ignored: reverb data']);
    }
  });

  it('repairs a value out of range and says so', async () => {
    const { presets } = await parse(dump(0, patch('Hot', { 13: 120 })));
    expect((presets[0].config!.parameters as Record<string, number>).b13).toBe(100);
    expect(presets[0].notes).toEqual(['1 values out of range, set to the nearest one']);
  });

  it('refuses a damaged or cut file and a file of another machine', async () => {
    const damaged = dump(0, patch('Bad'));
    damaged[20] ^= 1;
    const result = await parse(damaged);
    expect(result.presets).toEqual([]);
    expect(result.errors.join()).toMatch(/checksum.*not complete/);
    expect((await parse(dump(0, patch('Cut')).subarray(0, 300))).presets).toEqual([]);
    expect(d50PresetFormat.sniff(Uint8Array.from([0xf0, 0x41, 0, 0x16, 0x12]))).toBe(false);
  });
});
