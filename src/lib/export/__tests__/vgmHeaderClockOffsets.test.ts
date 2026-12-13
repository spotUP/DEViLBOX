import { describe, it, expect } from 'vitest';
import { exportToVGM } from '../VGMExporter';
import { FurnaceChipType } from '../../../engine/chips/FurnaceChipEngine';
import { batchesToRegisterWrites } from '../dispatchRegCapture';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint32(o, true);

describe('VGM header clock offsets (VGM 1.71 spec)', () => {
  it('writes the HuC6280 clock at 0xA4 and leaves the 0x94 flags word alone', () => {
    const vgm = exportToVGM([{ timestamp: 0, chipType: FurnaceChipType.PCE, port: 0, data: 0 }]);
    expect(u32(vgm, 0xA4)).toBe(3579545);
    expect(u32(vgm, 0x94)).toBe(0);
  });

  it('POKEY: clock at 0xB0 (bit 30 for a second chip) and 0xBB aa dd, second chip register | 0x80', () => {
    const one = exportToVGM([{ timestamp: 0, chipType: FurnaceChipType.POKEY, port: 0x01, data: 0xA5 }]);
    expect(u32(one, 0xB0)).toBe(1789773);
    expect([...one.slice(0x100, 0x103)]).toEqual([0xBB, 0x01, 0xA5]);
    const two = exportToVGM([{ timestamp: 0, chipType: FurnaceChipType.POKEY, port: 0x10 | 0x08, data: 0x07 }]);
    expect(u32(two, 0xB0)).toBe((1789773 | 0x40000000) >>> 0);
    expect([...two.slice(0x100, 0x103)]).toEqual([0xBB, 0x88, 0x07]);
  });

  it('NES: a dispatch capture of $4015 becomes clock 0x84 and 0xB4 0x15 dd; control pseudo-addresses are dropped', () => {
    const writes = batchesToRegisterWrites([{
      platformType: FurnaceDispatchPlatform.NES, sample: 0,
      pairs: new Int32Array([0x4015, 0x0F, 0xffff0004 | 0, 3]),
    }]);
    expect(writes).toEqual([{ timestamp: 0, chipType: FurnaceChipType.NES, port: 0x15, data: 0x0F }]);
    const vgm = exportToVGM(writes);
    expect(u32(vgm, 0x84)).toBe(1789773);
    expect([...vgm.slice(0x100, 0x103)]).toEqual([0xB4, 0x15, 0x0F]);
  });
});
