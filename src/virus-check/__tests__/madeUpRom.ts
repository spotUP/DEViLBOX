/**
 * A made-up program image in the layout of a Virus B ROM, for the tests: no ROM is in this repository, and none is
 * fetched. It carries a version text of its own, a boot program that reads the "firmware" from the host port into
 * program memory as a real boot program does, and a firmware of 30 words that switches the audio port on, writes a
 * sawtooth and changes one word of its own code on every pass.
 *
 * The words were assembled with upstream's own assembler; the few it cannot assemble (peripheral moves and tests)
 * are coded by hand from the bit patterns in dsp56kEmu/opcodeinfo.h.
 */
import { ROM_SIZE } from '../romCheck';

/** Loaded at $100 and started there */
const BOOT = [
  0x60f400, 0x000400, // move #>$400,r0
  0x0a8380, 0x000102, // jclr #0,x:$ffffc3,$102   wait for a word from the host
  0x084406, //           movep x:$ffffc6,x0        the first word is the count
  0x06c400, 0x00010b, // do x0,$10c
  0x0a8380, 0x000107, // jclr #0,x:$ffffc3,$107
  0x084506, //           movep x:$ffffc6,x1
  0x075885, //           move x1,p:(r0)+
  0x000000, //           nop
  0x0c0400, //           jmp $400
];

/** Sent through the host port, lands at $400 */
const FIRMWARE = [
  0x44f400, 0x000001, // move #>1,x0
  0x08c43d, //           movep x0,x:$fffffd        clock: 512 instructions per sample
  0x44f400, 0x00ffff, // move #>$ffff,x0
  0x04c4d9, //           movep x0,x:$ffffb9        all transmit slots on
  0x04c4da, //           movep x0,x:$ffffba
  0x44f400, 0x000200, // move #>$200,x0
  0x04c4d6, //           movep x0,x:$ffffb6        two slots in a frame
  0x44f400, 0x000001, // move #>1,x0
  0x04c4d5, //           movep x0,x:$ffffb5        transmitter 0 on
  0x62f400, 0x000418, // move #>$418,r2
  0x45f400, 0x001000, // move #>$1000,x1
  0x200013, //           clr a
  0x46f400, 0x000000, // move #>$000000,y0         "nop"
  0x47f400, 0x20000b, // move #>$20000b,y1         "tst b"
  0x200060, // $416:     add x1,a
  0x04ccc0, //           movep a1,x:$ffffa0        the sawtooth goes out
  0x000000, // $418:     nop                       the word that is changed on every pass
  0x076286, //           move y0,p:(r2)
  0x20cf00, //           move y0,b
  0x20e600, //           move y1,y0
  0x21a700, //           move b1,y1
  0x0c0416, //           jmp $416
];
/** The pass from $416 to the jump */
export const LOOP_LENGTH = 8;
export const INSTRUCTIONS_PER_SAMPLE = 512;

const FIRST_BLOCK = 0x18000;
const BLOCK_STEP = 0x8000;

export interface MadeUp {
  version?: string;
  size?: number;
  /** The mark of the first program block; a ROM has 4 */
  firstBlock?: number;
  firmware?: readonly number[];
}

export function madeUpRom({ version = 'vb_test1', size = ROM_SIZE, firstBlock = 4, firmware = FIRMWARE }: MadeUp = {}): Uint8Array {
  const rom = new Uint8Array(ROM_SIZE).fill(0xff);
  const mark = `(C)ACCESS [12-30-2026-00:00:00][${version}]`;
  for (let i = 0; i < mark.length; i++) rom[0x100 + i] = mark.charCodeAt(i);

  // block 4 first: its length, the place of the boot program, the boot program, then the stream for the host port
  const words = [BOOT.length, 0x100, ...BOOT, firmware.length, ...firmware];
  for (let block = 0; block < 5; block++) {
    const at = FIRST_BLOCK + block * BLOCK_STEP;
    const content = block === 0 ? words : [];
    rom[at] = block === 0 ? firstBlock : 4 - block;
    rom[at + 1] = (content.length >> 8) + 1;
    rom[at + 2] = content.length & 0xff;
    content.forEach((w, i) => {
      rom[at + 3 + i * 3] = w >> 16;
      rom[at + 4 + i * 3] = (w >> 8) & 0xff;
      rom[at + 5 + i * 3] = w & 0xff;
    });
  }
  return rom.slice(0, size);
}

/** A firmware that never switches the audio port on */
export const SILENT_FIRMWARE = [0x0c0400]; // jmp $400

/**
 * The firmware above inside a DO FOREVER it never leaves, as firmware of a real synthesizer runs. The interpreter
 * runs a whole loop inside one step, so that step never returns.
 */
export const ENDLESS_LOOP_FIRMWARE: readonly number[] = (() => {
  const words = [...FIRMWARE];
  const pass = 0x416 - 0x400;
  words[words.indexOf(0x000418)] = 0x00041a; // the changed word moves two places on
  words.splice(words.length - 1, 1, 0x000000); // the loop takes the place of the jump
  words.splice(pass, 0, 0x000203, 0x000400 + words.length + 1); // do forever, to the last word
  return words;
})();

/** do forever around two nops, with the audio port off */
export const SILENT_ENDLESS_LOOP = [0x000203, 0x000403, 0x000000, 0x000000];
