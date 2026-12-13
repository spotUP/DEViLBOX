import { describe, it, expect } from 'vitest';
import { batchesToRegisterWrites, dispatchCaptureToLog } from '../dispatchRegCapture';
import { exportToVGM, parseRegisterLog } from '../VGMExporter';
import { FurnaceChipType } from '../../../engine/chips/FurnaceChipEngine';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';
import { nativeAy8930 } from '../../furnace/ayClock';

const A = FurnaceDispatchPlatform.AY8930;
const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer).getUint32(o, true);

describe('AY8930 capture to VGM', () => {
  // ay8930.cpp immWrite: bank B select (0x0D <- 0xB0), duty reg 0x16 lands on bus reg 0x06, back to bank A
  const pairs = [0x0d, 0xb0, 0x06, 0x04, 0x0d, 0xa0, 0x00, 0x34];

  it('maps the AY8930 platform to its own chip type with the bus writes unchanged; slot 1 gets port bit 0x200', () => {
    const log = batchesToRegisterWrites([{ platformType: A, sample: 0, pairs }, { platformType: A, sample: 0, pairs: [8, 15], slot: 1 }]);
    expect(log.map((w) => [w.chipType, w.port, w.data])).toEqual([
      [FurnaceChipType.AY8930, 0x0d, 0xb0], [FurnaceChipType.AY8930, 0x06, 0x04],
      [FurnaceChipType.AY8930, 0x0d, 0xa0], [FurnaceChipType.AY8930, 0x00, 0x34],
      [FurnaceChipType.AY8930, 0x208, 15],
    ]);
  });

  it('writes AY type 0x03, the master clock, flags and the bank switches in order as 0xA0 commands', () => {
    const writes = parseRegisterLog(dispatchCaptureToLog(batchesToRegisterWrites([{ platformType: A, sample: 0, pairs }]), 44100));
    const vgm = exportToVGM(writes, { ay8930Clock: 2000000, ay8930HalfClock: true });
    expect(u32(vgm, 0x74)).toBe(2000000);
    expect(vgm[0x78]).toBe(0x03);
    expect(vgm[0x79]).toBe(0x11);
    expect([...vgm.subarray(0x100, 0x100 + 13)]).toEqual([0xa0, 0x0d, 0xb0, 0xa0, 0x06, 0x04, 0xa0, 0x0d, 0xa0, 0xa0, 0x00, 0x34, 0x66]);
  });

  it('leaves a plain AY file as it was when the song also has an AY8930 (one AY type per VGM)', () => {
    const ay = { timestamp: 0, chipType: FurnaceChipType.AY, port: 0, data: 0x12 };
    const mixed = exportToVGM([ay, { timestamp: 0, chipType: FurnaceChipType.AY8930, port: 1, data: 0x34 }]);
    expect(mixed).toEqual(exportToVGM([ay]));
    expect(mixed[0x78]).toBe(0);
  });

  it('reads the AY8930 clock and halfClock from the song flags', () => {
    expect(nativeAy8930({ chipIds: [A], chipFlags: ['clockSel=3\nhalfClock=true'] })).toEqual({ clock: 2000000, halfClock: true });
    expect(nativeAy8930({ chipIds: [FurnaceDispatchPlatform.AY8910] })).toBeUndefined();
  });
});
