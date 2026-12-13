import { describe, expect, it } from 'vitest';
import { buildC64Prg, C64_BARS, sidStoreSites } from '../c64Prg';

const BASIC = 0x0801;
const at = (prg: Uint8Array, addr: number, n: number): number[] => [...prg.subarray(2 + addr - BASIC, 2 + addr - BASIC + n)];

describe('buildC64Prg VU meters', () => {
  // init = play = $1000: LDA #$41 / STA $D404 / RTS.
  const player = new Uint8Array([0x00, 0x10, 0xa9, 0x41, 0x8d, 0x04, 0xd4, 0x60]);
  const entry = { init: 0x1000, play: 0x1000, song: 0, songs: 1, ciaFromInit: false };

  it('turns a SID store into a JSR to a stub that stores to the chip, then to the shadow', () => {
    const on = buildC64Prg(player, 'T', 'A', undefined, { hz: 50, ntsc: false }, entry);
    const off = buildC64Prg(player, 'T', 'A', undefined, { hz: 50, ntsc: false }, entry, false);
    expect(at(off, 0x1002, 3)).toEqual([0x8d, 0x04, 0xd4]);
    const [jsr, lo, hi] = at(on, 0x1002, 3);
    expect(jsr).toBe(0x20);
    const stub = at(on, lo | (hi << 8), 7);
    expect(stub.slice(0, 4)).toEqual([0x8d, 0x04, 0xd4, 0x8d]);
    expect(stub[6]).toBe(0x60);
  });

  it('leaves a store alone when the player modifies its operand', () => {
    // STA $D404 / INC $1001 (its own operand) / RTS.
    const selfMod = new Uint8Array([0x00, 0x10, 0x8d, 0x04, 0xd4, 0xee, 0x01, 0x10, 0x60]);
    expect(sidStoreSites(player, 0x1000, 0x1000, 0, 0x37, 4).sites.size).toBe(1);
    expect(sidStoreSites(selfMod, 0x1000, 0x1000, 0, 0x37, 4).sites.size).toBe(0);
  });

  it('keeps the three bars and their cap row on screen', () => {
    const top = C64_BARS.bottom - C64_BARS.rows; // cap cell row above the highest bar row
    expect(top).toBeGreaterThanOrEqual(0);
    expect(C64_BARS.x + 2 * 4 + 2).toBeLessThan(40);
  });
});
