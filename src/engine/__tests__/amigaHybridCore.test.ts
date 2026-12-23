/**
 * The Amiga hybrid player's 68k core (amiga-hybrid/core/hy_core.s), assembled
 * and run on the Musashi host. Every expected byte is worked out by hand.
 *
 * Needs vasmm68k_mot and musashi-host/tools/build/hy_cli
 * (sh musashi-host/tools/build_hy_cli.sh); skipped without them.
 */
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT } from './workletHarness';

const VASM = '/opt/homebrew/bin/vasmm68k_mot';
const CLI = resolve(ROOT, 'musashi-host/tools/build/hy_cli');

const SONG = 0x10000, SAMPLE = 0x20000, WORK = 0x30000;
const OUT = [0x40000, 0x41000, 0x42000, 0x43000];
const ENTRY = { size: 0, init: 4, mixBlock: 8 };
const BLOCK = 572;
const GUARD = 0x55;
/** Offsets in hy_core.s: hs_voices, and the voice record hv_*. */
const VOICES = 296, VOICE_SIZE = 32;

interface Voice { sample: number[]; loop: number; step: number; left: number; right: number }

let dir = '';
let core: Buffer;

function run(ram: Buffer, calls: number[][]): { ram: Buffer; regs: string[][] } {
  writeFileSync(join(dir, 'in'), ram);
  const text = execFileSync(CLI, [join(dir, 'in'), join(dir, 'out'),
    ...calls.map((c) => [...c, 0, 0, 0, 0, 0, 0].slice(0, 6).map((v) => v.toString(16)).join(','))], { encoding: 'utf8' });
  return { ram: readFileSync(join(dir, 'out')), regs: text.trim().split('\n').map((l) => l.split(' ')) };
}

/** Mix blocks of `voices`; the four Paula buffers of the last block. */
function mix(voices: Voice[], blocks = 1, coreAt = 0x1000): { out: number[][]; regs: string[][] } {
  const ram = Buffer.alloc(0x200000);
  core.copy(ram, coreAt);
  ram.writeUInt16BE(BLOCK, SONG + 0x0a);
  ram[SONG + 0x10] = voices.length;
  ram.fill(0xaa, WORK, WORK + 0x4000);
  const init = run(ram, [[coreAt + ENTRY.size, SONG], [coreAt + ENTRY.init, SONG, WORK]]);
  const size = parseInt(init.regs[0][0], 16);
  expect(size).toBe(VOICES + voices.length * VOICE_SIZE);
  expect(init.ram[WORK + size - 1]).toBe(0);
  expect(init.ram[WORK + size]).toBe(0xaa);

  voices.forEach((v, i) => {
    const at = WORK + VOICES + i * VOICE_SIZE;
    Buffer.from(Int8Array.from(v.sample).buffer).copy(init.ram, SAMPLE + i * 256);
    init.ram.writeUInt16BE(1, at);
    init.ram.writeUInt16BE(v.left, at + 2);
    init.ram.writeUInt16BE(v.right, at + 4);
    init.ram.writeUInt32BE(SAMPLE + i * 256, at + 8);
    init.ram.writeUInt32BE(v.step * 0x10000, at + 20);
    init.ram.writeUInt32BE(v.sample.length, at + 24);
    init.ram.writeUInt32BE(v.loop, at + 28);
  });
  for (const o of OUT) init.ram.fill(GUARD, o - 4, o + BLOCK + 4);
  const r = run(init.ram, Array.from({ length: blocks }, () => [coreAt + ENTRY.mixBlock, WORK, ...OUT]));
  for (const o of OUT) {
    expect([...r.ram.subarray(o - 4, o)]).toEqual([GUARD, GUARD, GUARD, GUARD]);
    expect([...r.ram.subarray(o + BLOCK, o + BLOCK + 4)]).toEqual([GUARD, GUARD, GUARD, GUARD]);
  }
  return { out: OUT.map((o) => [...r.ram.subarray(o, o + BLOCK)]), regs: r.regs };
}

/** `cycle` repeated over one block, starting `from` samples in. */
const repeat = (cycle: number[], from = 0) => Array.from({ length: BLOCK }, (_, i) => cycle[(i + from) % cycle.length]);
/** `head`, then silence. */
const once = (head: number[]) => Array.from({ length: BLOCK }, (_, i) => head[i] ?? 0);

describe.skipIf(!existsSync(VASM) || !existsSync(CLI))('Amiga hybrid core on the Musashi host', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'hy-core-'));
    execFileSync(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', join(dir, 'core'), resolve(ROOT, 'amiga-hybrid/core/hy_core.s')]);
    core = readFileSync(join(dir, 'core'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // 16-bit level = sample x 256 x gain / 2048, rounded down.
  // High byte = level / 256; low 6 bits = (level mod 256) / 4, rounded down.
  // Left gain 2048: level = sample x 256, so the low bits are 0.
  // Right gain 1037: level = sample x 1037 / 8:
  //   127: 16462 = $404E   -128: -16592 = $BF30   1: 129 = $0081   -1: -130 = $FF7E
  //    64:  8296 = $2068    -64:  -8296 = $DF98   0: 0             3: 388 = $0184
  const known: Voice = { sample: [127, -128, 1, -1, 64, -64, 0, 3], loop: 8, step: 1, left: 2048, right: 1037 };
  const leftHigh = [0x7f, 0x80, 0x01, 0xff, 0x40, 0xc0, 0x00, 0x03];
  const rightHigh = [0x40, 0xbf, 0x00, 0xff, 0x20, 0xdf, 0x00, 0x01];
  const rightLow = [19, 12, 32, 31, 26, 38, 0, 33];

  it('writes every byte of a looped sample in the 14-bit split', () => {
    const { out } = mix([known]);
    expect(out).toEqual([repeat(leftHigh), repeat(rightHigh), repeat(rightLow), repeat([0])]);
  });

  it('goes on in the next block, from any address, and keeps d2-d7/a2-a6', () => {
    const { out, regs } = mix([known], 2, 0x5432);
    // 572 = 71 loops of 8 and 4 samples
    expect(out).toEqual([repeat(leftHigh, 4), repeat(rightHigh, 4), repeat(rightLow, 4), repeat([0])]);
    for (const r of regs) {
      expect(r.slice(2, 8)).toEqual([2, 3, 4, 5, 6, 7].map((n) => `d0d0d00${n}`));
      expect(r.slice(10)).toEqual([OUT[1].toString(16), OUT[2].toString(16), OUT[3].toString(16), 'a0a0a005', 'a0a0a006']);
    }
  });

  it('steps by fractions and stops at the end of a sample without a loop', () => {
    // positions 0, 0.75, 1.5, 2.25, 3, 3.75; 4.5 is past the end
    const { out } = mix([{ sample: [10, 20, 30, 40], loop: 0, step: 0.75, left: 2048, right: 0 }]);
    expect(out).toEqual([once([10, 10, 20, 30, 40, 40]), once([]), once([]), once([])]);
  });

  it('keeps the fraction over the loop point', () => {
    // step 1.5 in a loop of 4: 0, 1.5, 3, 4.5 = 0.5, 2, 3.5, 5 = 1, 2.5, 4 = 0
    const { out } = mix([{ sample: [10, 20, 30, 40], loop: 4, step: 1.5, left: 2048, right: 0 }]);
    expect(out[0]).toEqual(repeat([10, 20, 40, 10, 30, 40, 20, 30]));
  });

  it('adds voices and clips a loud sum instead of wrapping', () => {
    // 100 + 20 = 120; -100 - 20 = -120; 16 voices of 127 clip at $7FFF, of -128 at $8000
    const two = mix([
      { sample: [100, -100], loop: 2, step: 1, left: 2048, right: 2048 },
      { sample: [20, -20], loop: 2, step: 1, left: 2048, right: 2048 },
    ]);
    expect(two.out).toEqual([repeat([120, 0x88]), repeat([120, 0x88]), repeat([0]), repeat([0])]);
    const loud = mix(Array.from({ length: 16 }, () => ({ sample: [127, -128], loop: 2, step: 1, left: 2048, right: 2048 })));
    expect(loud.out).toEqual([repeat([0x7f, 0x80]), repeat([0x7f, 0x80]), repeat([63, 0]), repeat([63, 0])]);
  });
});
