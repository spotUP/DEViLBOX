import { describe, it, expect } from 'vitest';
import { ccPlayOffsetWrites } from '../ccPlayOffset';

function image(): Uint8Array {
  const mem = new Uint8Array(0x10000);
  const setOffset = (i: number, v: number) => { mem[0x0fa0 + i * 2] = v & 0xff; mem[0x0fa1 + i * 2] = v >> 8; };
  setOffset(3, 0x1100);           // Songsets
  setOffset(19, 0x2000);          // Track1 voice 0
  setOffset(20, 0x2100);          // voice 1
  setOffset(21, 0x2200);          // voice 2
  setOffset(27, 0x1200);          // TRACKLO
  setOffset(38, 0x1300);          // NEWSEQ
  return mem;
}

describe('ccPlayOffsetWrites (original player.d initPlayOffset)', () => {
  it('version >= 6: track pointers to TRACKLO/TRACKHI, list starts to Songsets', () => {
    const { beforeInit, afterInit } = ccPlayOffsetWrites(image(), 6, [2, 0, 1], [5, 5, 5]);
    const at = new Map(beforeInit.map((w) => [w.addr, w.value]));
    expect(at.get(0x1200)).toBe(0x04); // 0x2000 + 2*2 low
    expect(at.get(0x1203)).toBe(0x20);
    expect(at.get(0x1202)).toBe(0x02); // 0x2202 low
    expect(at.get(0x1100)).toBe(0x00);
    expect(at.get(0x1101)).toBe(0x20);
    expect(afterInit).toEqual([0, 1, 2].map((v) => ({ addr: 0x1300 + v, value: 5 * 4 + 1 })));
  });

  it('version < 6: track pointer goes to Songsets', () => {
    const { beforeInit } = ccPlayOffsetWrites(image(), 5, [1, 1, 1], [0, 0, 0]);
    const at = new Map(beforeInit.map((w) => [w.addr, w.value]));
    expect(at.get(0x1100)).toBe(0x02);
    expect(at.get(0x1101)).toBe(0x20);
    expect(at.has(0x1200)).toBe(false);
  });
});
