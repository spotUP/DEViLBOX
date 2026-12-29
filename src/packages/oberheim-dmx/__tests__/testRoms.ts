/** Synthetic ROM contents for the tests: tones made here and a small Z80 program of our own. Nothing of a real unit. */
import { FIRMWARE_SIZE, IMAGE_SIZE } from '../romFiles';

/** AM6070 byte of a value from -1 to 1 (voice_card.h dac()) */
export function compand(v: number): number {
  const want = Math.min(8031, Math.abs(v) * 8031);
  let best = 0, error = Infinity;
  for (let code = 0; code < 128; code++) {
    const chord = code >> 4, level = 33 * (2 ** chord - 1) + (code & 15) * (2 << chord);
    if (Math.abs(level - want) < error) { error = Math.abs(level - want); best = code; }
  }
  return best | (v >= 0 ? 0x80 : 0);
}

/** Sound ROMs: in every half of a ROM a sine of `period(card, half)` samples, faded to nothing at the end of the half */
export function sampleImage(period: (card: number, half: number) => number = (card, half) => 32 + card * 4 + half * 32, level = 0.9): Uint8Array {
  const image = new Uint8Array(IMAGE_SIZE);
  for (let card = 0; card < 8; card++) {
    const from = FIRMWARE_SIZE + card * 0x1000, half = card === 7 ? 0x4000 : 0x800;
    for (let i = 0; i < 2 * half; i++) {
      const h = Math.floor(i / half);
      // The unsplit cards play both halves in one go: one tone, faded over the whole ROM
      const split = card >= 5, fade = split ? 1 - (i % half) / half : 1 - i / (2 * half);
      image[from + i] = compand(level * fade * Math.sin((2 * Math.PI * i) / period(card, split ? h : 0)));
    }
  }
  return image;
}

/** Where the program leaves what it read: ports 0 to 7, then the count of its interrupts */
export const PORTS_AT = 0, INTERRUPTS_AT = 0x10;

/**
 * The program: IM 1, writes "OK" at the right end of the display and switches the metronome mix on, then reads the eight
 * input ports into 0x2000-0x2007 for ever. A set bit 0 of port 5 (Bass 1 button) strikes bass variation 1 through GEN0;
 * the Play button (bit 4 of port 2) starts the metronome click. Interrupts are counted at 0x2010.
 */
export function firmware(): Uint8Array {
  const rom = new Uint8Array(FIRMWARE_SIZE).fill(0xff);
  const code = [
    0xf3, 0x31, 0x00, 0x40, 0xed, 0x56,             // DI; LD SP,4000h; IM 1
    0x3e, 0x4f, 0xd3, 0x01, 0x3e, 0x4b, 0xd3, 0x00, // LD A,'O'; OUT (1),A; LD A,'K'; OUT (0),A
    0x3e, 0x01, 0xd3, 0x60,                         // LD A,1; OUT (60h),A
    0x3e, 0x14, 0xd3, 0x50,                         // LD A,14h; OUT (50h),A: timer on, loud click
    0x3e, 0x20, 0xd3, 0x30,                         // LD A,20h; OUT (30h),A: 33 ticks to an interrupt
    0xfb, 0x18, 0x40,                               // EI; JR loop
  ];
  rom.set(code, 0);
  rom.set([0xf5, 0x3a, 0x10, 0x20, 0x3c, 0x32, 0x10, 0x20, 0xf1, 0xfb, 0xed, 0x4d], 0x38); // PUSH AF; LD A,(2010h); INC A; LD (2010h),A; POP AF; EI; RETI
  const loop = code.length + 0x40;
  const body: number[] = [];
  for (let port = 0; port < 8; port++) body.push(0xdb, port, 0x32, port, 0x20); // IN A,(port); LD (2000h+port),A
  body.push(0x3a, 0x05, 0x20, 0xe6, 0x01, 0x28, 0x02, 0xd3, 0x10);              // LD A,(2005h); AND 1; JR Z,+2; OUT (10h),A
  body.push(0x3a, 0x02, 0x20, 0xe6, 0x10, 0x28, 0x02, 0xd3, 0x40);              // LD A,(2002h); AND 10h; JR Z,+2; OUT (40h),A
  body.push(0xc3, loop & 255, loop >> 8);                                       // JP loop
  rom.set(body, loop);
  return rom;
}

export function fullImage(): Uint8Array {
  const image = sampleImage();
  image.set(firmware(), 0);
  return image;
}
