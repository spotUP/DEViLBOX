import { describe, expect, it } from 'vitest';
import { buildC64Prg, C64_BARS } from '../c64Prg';

const has = (prg: Uint8Array, seq: number[]): boolean => prg.some((_, i) => seq.every((b, j) => prg[i + j] === b));

describe('buildC64Prg VU meters', () => {
  // A player whose init and play are one RTS at $1000.
  const player = new Uint8Array([0x00, 0x10, 0x60]);
  const entry = { init: 0x1000, play: 0x1000, song: 0, songs: 1, ciaFromInit: false };

  it('runs init and play on ghost registers ($01 = $34) only when meters are on', () => {
    const on = buildC64Prg(player, 'T', 'A', undefined, { hz: 50, ntsc: false }, entry);
    const off = buildC64Prg(player, 'T', 'A', undefined, { hz: 50, ntsc: false }, entry, false);
    const ghost = [0xa9, 0x34, 0x85, 0x01]; // LDA #$34 / STA $01
    expect(has(on, ghost)).toBe(true);
    expect(has(off, ghost)).toBe(false);
  });

  it('keeps the three bars and their cap row on screen', () => {
    const top = C64_BARS.bottom - C64_BARS.rows; // cap cell row above the highest bar row
    expect(top).toBeGreaterThanOrEqual(0);
    expect(C64_BARS.x + 2 * 4 + 2).toBeLessThan(40);
  });
});
