/**
 * A made-up program image in the layout of a Virus B ROM, for the tests: no ROM is in this repository, and none is
 * fetched. It carries a version text of its own, a boot program that reads the "firmware" from the host port into
 * program memory as a real boot program does, and a firmware of 30 words that switches the audio port on, writes a
 * sawtooth and changes one word of its own code on every pass. longFirmware() makes larger ones for the translator
 * test: thousands of instructions with loops, subroutines and branches, with or without an interrupt for the sound.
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

export interface LongFirmware {
  /** changes what is generated; the same seed gives the same words */
  seed?: number;
  /** pieces of the main loop, about six instructions each */
  pieces?: number;
  /** the sound is written by the handler of the audio port's transmit interrupt, not by the main loop */
  interrupts?: boolean;
  /** the sound is a ramp in a, which the rest of the program also uses */
  plainSound?: boolean;
  /** what goes into the clock register: 256 instructions per sample for each count above 0. 1 is 512; a Virus B runs with 2,304, which is 8 */
  clock?: number;
  /** for measuring what one kind of instruction costs: only arithmetic without a move, with a move between registers, or with a move through memory */
  only?: 'arithmetic' | 'registers' | 'memory';
  /** r3 runs through its 256 words by linear addressing with a wrap of its own, not by modulo addressing */
  linear?: boolean;
  /** no loops, subroutines or branches */
  straight?: boolean;
  /** the 256 words of r3 lie at $020100, in the external memory that X, Y and P share in a Virus */
  external?: boolean;
}

/**
 * A long made-up firmware: a main loop of straight arithmetic with moves through X and Y memory, DO loops, REP,
 * subroutines and forward branches on every condition, one word that it changes on every pass, and the sound either
 * written in the main loop or by an interrupt handler that comes in between at every slot of the audio port.
 * What it computes has no meaning. It only has to come out the same in the interpreter and translated.
 *
 * The words are put together from the bit patterns in dsp56kEmu/opcodeinfo.h.
 */
export function longFirmware({ seed = 1, pieces = 600, interrupts = false, plainSound = false, clock = 1, only, linear = false, straight = false, external = false }: LongFirmware = {}): number[] {
  let state = seed >>> 0 || 1;
  const random = (below: number): number => {
    // xorshift32
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state % below;
  };
  const pick = <T,>(from: readonly T[]): T => from[random(from.length)];

  // the arithmetic byte of an instruction with a parallel move: everything but the four patterns that are none
  const ARITHMETIC = Array.from({ length: 255 }, (_, i) => i + 1).filter((b) => ![0x04, 0x0c, 0x15, 0x1d].includes(b));
  // x0 x1 y0 y1 a0 b0 a2 b2 a1 b1 a b, as the five register bits of a move between registers
  const REGISTERS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  // the same registers as the first byte of a move through X memory; Y memory has bit 3 set
  const MEMORY_REGISTERS = [0x44, 0x45, 0x46, 0x47, 0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57];
  // (r3)+n3, (r3)-, (r3)+, (r3), with r3 going round in 256 words
  const MODES = [0x0b, 0x13, 0x1b, 0x23];

  const one = (): number => {
    const arithmetic = pick(ARITHMETIC);
    const kind = only === 'arithmetic' ? 0 : only === 'registers' ? 1 : only === 'memory' ? 2 + random(2) : random(4);
    switch (kind) {
      case 0: return 0x200000 | arithmetic;
      case 1: return 0x200000 | (pick(REGISTERS) << 13) | (pick(REGISTERS) << 8) | arithmetic;
      case 2: return (pick(MEMORY_REGISTERS) << 16) | ((0xc0 | pick(MODES)) << 8) | arithmetic; // from X memory
      default: return ((pick(MEMORY_REGISTERS) | (random(2) << 3)) << 16) | ((random(2) ? 0xc0 : 0x40) | pick(MODES)) << 8 | arithmetic;
    }
  };

  // a ramp plus whatever the program left in y0, kept in x:$2002
  const SOUND = plainSound ? [0x200060, 0x04ccc0] : [
    0x45f400, 0x001000, // move #>$1000,x1
    0x56f000, 0x002002, // move x:$2002,a
    0x200060, //           add x1,a
    0x200050, //           add y0,a
    0x567000, 0x002002, // move a,x:$2002
    0x04ccc0, //           movep a1,x:$ffffa0
  ];

  const BASE = 0x400;
  const words: number[] = [];
  const here = () => BASE + words.length;
  const fixups: Array<{ at: number; sub: number }> = [];

  // as the short firmware: clock, all slots, two slots in a frame
  words.push(0x44f400, clock, 0x08c43d, 0x44f400, 0x00ffff, 0x04c4d9, 0x04c4da, 0x44f400, 0x000200, 0x04c4d6);
  words.push(0x63f400, external ? 0x020100 : 0x001000); //  move #>$1000,r3
  words.push(0x73f400, 0x000003); //  move #>3,n3
  if (!linear) words.push(0x05f423, 0x0000ff); // move #>$ff,m3   r3 stays in $1000 to $10ff
  words.push(0x45f400, 0x001000); //  move #>$1000,x1
  words.push(0x46f400, 0x20000b, 0x467000, 0x002000); // move #>$20000b,y0; move y0,x:$2000   "tst b"
  words.push(0x46f400, 0x000000, 0x467000, 0x002001); // move #>$000000,y0; move y0,x:$2001   "nop"
  words.push(0x200013); //            clr a
  const changedWordFixup = words.length + 1;
  words.push(0x62f400, 0); //         move #>(the changed word),r2
  let handlerFixup = -1;
  if (interrupts) {
    handlerFixup = words.length + 1;
    words.push(0x44f400, 0); //       move #>(jsr handler),x0
    words.push(0x61f400, 0x000038); // move #>$38,r1      the vector of "transmit data"
    words.push(0x076184); //          move x0,p:(r1)
    words.push(0x44f400, 0x400001, 0x04c4d5); // transmitter 0 on, with its interrupt
    words.push(0x00fcb8); //          andi #$fc,mr        interrupts allowed
  } else {
    words.push(0x44f400, 0x000001, 0x04c4d5); // transmitter 0 on
  }

  const SUBS = 8;
  const top = here();
  for (let piece = 0; piece < pieces; piece++) {
    const kind = straight ? 9 : random(10);
    const body = Array.from({ length: 2 + random(6) }, one);
    // without modulo addressing r3 is put back to its start now and then
    if (linear && piece % 8 === 0) words.push(0x63f400, external ? 0x020180 : 0x001080);
    if (kind < 2) {
      // do #n,(behind the body)
      words.push(0x060080 | ((1 + random(12)) << 8), here() + 1 + body.length, ...body);
    } else if (kind === 2) {
      words.push(...body, 0x0600a0 | ((1 + random(20)) << 8), 0x200000 | pick(ARITHMETIC)); // rep #n over one instruction
    } else if (kind === 3) {
      fixups.push({ at: words.length, sub: random(SUBS) });
      words.push(0x0d0000, ...body); // jsr
    } else if (kind === 4) {
      // jcc over the body, on a condition left by what came before
      words.push(0x0e0000 | (random(16) << 12) | (here() + 1 + body.length), ...body);
    } else {
      words.push(...body);
    }
    if (piece === pieces >> 1) {
      // the word between is "nop" and "tst b" in turn
      words.push(0x46f000, 0x002000); // move x:$2000,y0
      words[changedWordFixup] = here();
      words.push(0x000000); //           nop               the word that is changed on every pass
      words.push(0x076286); //           move y0,p:(r2)
      words.push(0x47f000, 0x002001); // move x:$2001,y1
      words.push(0x467000, 0x002001); // move y0,x:$2001
      words.push(0x477000, 0x002000); // move y1,x:$2000
    }
    if (!interrupts && piece % 16 === 0) words.push(...SOUND);
  }
  words.push(0x0c0000 | top); // jmp top

  const subs: number[] = [];
  for (let sub = 0; sub < SUBS; sub++) {
    subs.push(here());
    words.push(...Array.from({ length: 3 + random(8) }, one), 0x00000c); // rts
  }
  for (const { at, sub } of fixups) words[at] |= subs[sub];

  if (interrupts) {
    words[handlerFixup] = 0x0d0000 | here();
    words.push(...SOUND, 0x000004); // rti
  }
  if (here() > 0xfff) throw new Error('longFirmware: the short jumps reach $fff only');
  return words;
}
