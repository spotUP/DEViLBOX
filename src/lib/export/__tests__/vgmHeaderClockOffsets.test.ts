import { describe, it, expect } from 'vitest';
import { exportToVGM } from '../VGMExporter';
import { FurnaceChipType } from '../../../engine/chips/FurnaceChipEngine';

const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint32(o, true);

describe('VGM header clock offsets (VGM 1.71 spec)', () => {
  it('writes the HuC6280 clock at 0xA4 and leaves the 0x94 flags word alone', () => {
    const vgm = exportToVGM([{ timestamp: 0, chipType: FurnaceChipType.PCE, port: 0, data: 0 }]);
    expect(u32(vgm, 0xA4)).toBe(3579545);
    expect(u32(vgm, 0x94)).toBe(0);
  });
});
