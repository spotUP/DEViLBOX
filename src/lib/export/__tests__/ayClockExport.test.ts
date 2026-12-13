import { describe, it, expect } from 'vitest';
import { exportToVGM, type RegisterWrite } from '../VGMExporter';
import { exportToS98 } from '../S98Exporter';
import { FurnaceChipType } from '../../../engine/chips/FurnaceChipEngine';
import { furnaceAyClock, nativeAyClock } from '../../furnace/ayClock';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

const writes: RegisterWrite[] = [
  { timestamp: 0, chipType: FurnaceChipType.AY, port: 0, data: 0x40 },
  { timestamp: 882, chipType: FurnaceChipType.AY, port: 8, data: 0x0f },
];
const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint32(o, true);

describe('AY clock from Furnace chipFlags', () => {
  it('maps clockSel, customClock and the AY8930 sel 15 fallback', () => {
    expect(furnaceAyClock('clockSel=4')).toBe(1500000);
    expect(furnaceAyClock(undefined)).toBeCloseTo(1789772.7, 0);
    expect(furnaceAyClock('clockSel=3\ncustomClock=1234567')).toBe(1234567);
    expect(furnaceAyClock('clockSel=15', true)).toBeCloseTo(1789772.7, 0);
  });

  it('finds the AY8910 among native chips', () => {
    expect(nativeAyClock({ chipIds: [FurnaceDispatchPlatform.AY8910], chipFlags: ['clockSel=4'] })).toBe(1500000);
    expect(nativeAyClock({ chipIds: [], chipFlags: [] })).toBeUndefined();
  });

  it('writes the song AY clock into the VGM header', () => {
    expect(u32(exportToVGM(writes, { ayClock: 1500000 }), 0x74)).toBe(1500000);
    expect(u32(exportToVGM(writes), 0x74)).toBe(1789773);
  });

  it('writes the song AY clock into the S98 device table', () => {
    expect(u32(exportToS98(writes, { ayClock: 1500000 }), 0x24)).toBe(1500000);
    expect(u32(exportToS98(writes), 0x24)).toBe(2000000);
  });
});
