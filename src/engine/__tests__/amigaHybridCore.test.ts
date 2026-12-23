/**
 * The Amiga hybrid player's 68k core (amiga-hybrid/core/hy_core.s), assembled
 * and run on the Musashi host. Expected bytes are worked out by hand, or by the
 * closed forms and the short model of the sample voice below.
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
const ENTRY = { size: 0, init: 4, mixBlock: 8, noteOn: 12, noteOff: 16, state: 28 };
const BLOCK = 572, SLICE = 32;
const MIX_RATE = 3546895 / 124;
const GUARD = 0x55;
/** Offsets in hy_core.s: hs_filter, hs_voices, and the voice record hv_*. */
const FILTER = 0x34, VOICES = 0x188, VOICE_SIZE = 120;
const HV = { on: 0, gainl: 4, step: 28, amp: 48 };
const BASE = 49;
const LOW = 0, BAND = 1, HIGH = 2;

/** Patch bytes of the sample voice, plan section 9. */
const PATCH = {
  volume: 0, pan: 1, transpose: 2, fine: 3, attack: 8, decay: 9, sustain: 10, release: 11, switches: 12, base: 13,
  type: 14, cutoff: 15, resonance: 16, filterEnvelope: 17, filterAttack: 18, filterDecay: 19, filterSustain: 20,
  filterRelease: 21, follow: 22, drive: 23, lfoRate: 24, lfoShape: 25, lfoPitch: 26, lfoCutoff: 27,
};
type Patch = Partial<Record<keyof typeof PATCH, number>>;
/** Full level from the first slice to the last. */
const PLAIN: Patch = { volume: 255, pan: 128, sustain: 255, base: BASE, cutoff: 255, filterSustain: 255 };

interface Voice { sample: number[]; loop: number; rate?: number; kind?: number; pan?: number; note?: number; patch?: Patch }

let dir = '';
let core: Buffer;

function run(ram: Buffer, calls: number[][]): { ram: Buffer; regs: string[][] } {
  writeFileSync(join(dir, 'in'), ram);
  const text = execFileSync(CLI, [join(dir, 'in'), join(dir, 'out'),
    ...calls.map((c) => [...c, 0, 0, 0, 0, 0, 0].slice(0, Math.max(6, c.length)).map((v) => v.toString(16)).join(','))], { encoding: 'utf8' });
  return { ram: readFileSync(join(dir, 'out')), regs: text.trim().split('\n').map((l) => l.split(' ')) };
}

/** Memory with the core and a song: voice i is instrument i + 1 on track i, looping its last `loop` bytes. */
function song(voices: Voice[], block = BLOCK, coreAt = 0x1000): Buffer {
  const ram = Buffer.alloc(0x200000);
  core.copy(ram, coreAt);
  ram.writeUInt16BE(124, SONG + 0x08);
  ram.writeUInt16BE(block, SONG + 0x0a);
  ram[SONG + 0x10] = ram[SONG + 0x11] = voices.length;
  ram.writeUInt32BE(0x40, SONG + 0x20);
  ram.writeUInt32BE(0x200, SONG + 0x2c);
  voices.forEach((v, i) => {
    const at = SONG + 0x200 + i * 24, patch = 0x800 + i * 48, data = SAMPLE - SONG + i * 256;
    ram[SONG + 0x40 + i] = v.pan ?? 128;
    ram[at] = v.kind ?? 0;
    ram.writeUInt16BE(v.rate ?? 28604, at + 2);
    [patch, data, v.sample.length, v.sample.length - v.loop, v.loop].forEach((n, k) => ram.writeUInt32BE(n, at + 4 + k * 4));
    for (const [name, value] of Object.entries({ ...PLAIN, ...v.patch })) ram[SONG + patch + PATCH[name as keyof typeof PATCH]] = value & 255;
    Buffer.from(Int8Array.from([...v.sample, v.loop ? v.sample[v.sample.length - v.loop] : 0]).buffer).copy(ram, SONG + data);
  });
  return ram;
}
const init = (at = 0x1000) => [at + ENTRY.init, SONG, WORK];
const noteOn = (track: number, instrument: number, note: number, at = 0x1000) => [at + ENTRY.noteOn, WORK, 0, 0, 0, 0, track, instrument, note];
const noteOff = (track: number) => [0x1000 + ENTRY.noteOff, WORK, 0, 0, 0, 0, track];
const block = (at = 0x1000) => [at + ENTRY.mixBlock, WORK, ...OUT];
const times = (n: number, call: number[]) => Array.from({ length: n }, () => call);

/** The voice record of track 0 after `slices` slices of a note. */
function after(v: Voice, slices: number, more: number[][] = []) {
  const { ram } = run(song([v], SLICE), [init(), noteOn(0, 1, v.note ?? BASE), ...times(slices, block()), ...more]);
  const at = WORK + VOICES;
  return {
    on: ram.readUInt16BE(at + HV.on), gain: ram.readUInt16BE(at + HV.gainl), step: ram.readUInt32BE(at + HV.step),
    level: ram.readUInt32BE(at + HV.amp), frequency: ram.readUInt32BE(WORK + FILTER),
  };
}

/** Mix blocks of `voices`; the four Paula buffers of the last block. */
function mix(voices: Voice[], blocks = 1, coreAt = 0x1000): { out: number[][]; regs: string[][] } {
  const ram = song(voices, BLOCK, coreAt);
  ram.fill(0xaa, WORK, WORK + 0x4000);
  const start = run(ram, [[coreAt + ENTRY.size, SONG], init(coreAt)]);
  const size = parseInt(start.regs[0][0], 16);
  expect(size).toBe(VOICES + voices.length * VOICE_SIZE);
  expect(start.ram[WORK + size - 1]).toBe(0);
  expect(start.ram[WORK + size]).toBe(0xaa);
  for (const o of OUT) start.ram.fill(GUARD, o - 4, o + BLOCK + 4);
  const r = run(start.ram, [...voices.map((v, i) => noteOn(i, i + 1, v.note ?? BASE, coreAt)), ...times(blocks, block(coreAt))]);
  for (let i = 0; i < voices.length; i++) expect(r.regs[i][0]).toBe('0');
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

/** A table of hy_tables.i. */
function tableOf(name: string): number[] {
  const text = readFileSync(resolve(ROOT, 'amiga-hybrid/core/hy_tables.i'), 'utf8').split(`\n${name}:\n`)[1].split('\n\n')[0];
  return [...text.matchAll(/\$([0-9a-f]+)/g)].map((m) => parseInt(m[1], 16));
}
const DAMPING = [[256, 92], [256, 104], [240, 160]];

/** One block of a looped voice at full level, centre pan, by plan sections 5.3 and 5.5. */
function model(v: Voice, step: number): number[][] {
  const { switches = 0, type = LOW, cutoff = 255, resonance = 0, drive = 0 } = v.patch ?? {};
  const f = Math.round(256 * 2 ** ((cutoff - 255) / 32));
  const q = Math.round(DAMPING[type][0] + ((DAMPING[type][1] - DAMPING[type][0]) * resonance) / 255);
  const out: number[][] = [[], []];
  let low = 0, band = 0;
  for (let i = 0; i < BLOCK; i++) {
    const n = v.sample.length, at = Math.floor((i * step) / 65536) % n, frac = ((i * step) % 65536) >> 8;
    let x = v.sample[at] * 256 + (switches & 1 ? (v.sample[(at + 1) % n] - v.sample[at]) * frac : 0);
    if (switches & 2) {
      low += (f * band) >> 8;
      const high = x - low - ((q * band) >> 8);
      band += (f * high) >> 8;
      x = [low, band, high][type] >> 2 << 2;
    }
    if (switches & 4) {
      const amount = Math.round(64 * 32 ** (drive / 255));
      x = Math.round(32767 * Math.tanh((Math.max(-32768, Math.min(32767, (x * amount) >> 8)) >> 4) / 512));
    }
    x = Math.max(-32768, Math.min(32767, x));
    out[0].push((x >> 8) & 255);
    out[1].push((x & 255) >> 2);
  }
  return [out[0], out[0], out[1], out[1]];
}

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
  // Track pan 65 is 63 left of the centre: right gain (128 - 63) x 16 = 1040.
  // Right gain 1040: level = sample x 130:
  //   127: 16510 = $407E   -128: -16640 = $BF00   1: 130 = $0082   -1: -130 = $FF7E
  //    64:  8320 = $2080    -64:  -8320 = $DF80   0: 0             3: 390 = $0186
  const known: Voice = { sample: [127, -128, 1, -1, 64, -64, 0, 3], loop: 8, pan: 65 };
  const leftHigh = [0x7f, 0x80, 0x01, 0xff, 0x40, 0xc0, 0x00, 0x03];
  const rightHigh = [0x40, 0xbf, 0x00, 0xff, 0x20, 0xdf, 0x00, 0x01];
  const rightLow = [31, 0, 32, 31, 32, 32, 0, 33];

  it('writes every byte of a looped sample in the 14-bit split', () => {
    const { out } = mix([known]);
    expect(out).toEqual([repeat(leftHigh), repeat(rightHigh), repeat(rightLow), repeat([0])]);
  });

  it('goes on in the next block, from any address, and keeps d2-d7/a2-a6', () => {
    const { out, regs } = mix([known], 2, 0x5432);
    // 572 = 71 loops of 8 and 4 samples
    expect(out).toEqual([repeat(leftHigh, 4), repeat(rightHigh, 4), repeat(rightLow, 4), repeat([0])]);
    for (const r of regs.slice(1)) { // the first is the note, which has d2 as input
      expect(r.slice(2, 8)).toEqual([2, 3, 4, 5, 6, 7].map((n) => `d0d0d00${n}`));
      expect(r.slice(10)).toEqual([OUT[1].toString(16), OUT[2].toString(16), OUT[3].toString(16), 'a0a0a005', 'a0a0a006']);
    }
  });

  it('counts mixed blocks in the public state and leaves the overrun counter to the layer', () => {
    const r = run(song([known]), [init(), ...times(3, block()), [0x1000 + ENTRY.state, WORK]]);
    const state = parseInt(r.regs[4][0], 16);
    expect(state).toBeGreaterThan(WORK);
    expect(state).toBeLessThan(WORK + VOICES);
    expect([r.ram.readUInt32BE(state), r.ram.readUInt32BE(state + 4)]).toEqual([3, 0]);
  });

  it('steps by fractions and stops at the end of a sample without a loop', () => {
    // positions 0, 0.75, 1.5, 2.25, 3, 3.75; 4.5 is past the end
    const { out } = mix([{ sample: [10, 20, 30, 40], loop: 0, rate: 21453, pan: 0 }]);
    expect(out).toEqual([once([10, 10, 20, 30, 40, 40]), once([]), once([]), once([])]);
  });

  it('keeps the fraction over the loop point', () => {
    // step 1.5 in a loop of 4: 0, 1.5, 3, 4.5 = 0.5, 2, 3.5, 5 = 1, 2.5, 4 = 0
    const { out } = mix([{ sample: [10, 20, 30, 40], loop: 4, rate: 42906, pan: 0 }]);
    expect(out[0]).toEqual(repeat([10, 20, 40, 10, 30, 40, 20, 30]));
  });

  it('adds voices and clips a loud sum instead of wrapping', () => {
    // 100 + 20 = 120; -100 - 20 = -120; 16 voices of 127 clip at $7FFF, of -128 at $8000
    const two = mix([
      { sample: [100, -100], loop: 2 },
      { sample: [20, -20], loop: 2 },
    ]);
    expect(two.out).toEqual([repeat([120, 0x88]), repeat([120, 0x88]), repeat([0]), repeat([0])]);
    const loud = mix(Array.from({ length: 16 }, () => ({ sample: [127, -128], loop: 2 })));
    expect(loud.out).toEqual([repeat([0x7f, 0x80]), repeat([0x7f, 0x80]), repeat([63, 0]), repeat([63, 0])]);
  });

  it('every variant of the sample voice equals the model', () => {
    const STEP = 49153; // 21453 Hz x 65536 / 28603.99 Hz = 49152.6
    const wave = [0, 90, 127, 90, 0, -90, -128, -90, 40, -40, 100, 3];
    for (const interpolate of [0, 1]) for (const drive of [0, 4]) for (const type of [-1, LOW, BAND, HIGH]) {
      const patch = { switches: interpolate + drive + (type < 0 ? 0 : 2), type: Math.max(type, 0), cutoff: 200, resonance: 150, drive: 120 };
      const v: Voice = { sample: wave, loop: wave.length, rate: 21453, patch };
      expect(mix([v]).out, JSON.stringify(patch)).toEqual(model(v, STEP));
    }
  });

  it('a constant passes the open low pass and keeps its level', () => {
    const { out } = mix([{ sample: [100], loop: 1, patch: { switches: 2 } }]);
    expect(out).toEqual([[0, ...repeat([100]).slice(1)], [0, ...repeat([100]).slice(1)], repeat([0]), repeat([0])]);
  });

  it('a filtered sample that ends is silent from there on', () => {
    // the open low pass is one sample late and forgets in one more
    const { out } = mix([{ sample: [100, 100, 100, 100], loop: 0, pan: 0, patch: { switches: 2 } }]);
    expect(out[0]).toEqual(once([0, 100, 100, 100, 100]));
  });

  it('no filter setting can leave the room of the post loops', () => {
    const f = [...new Set(tableOf('tab_cutoff'))];
    const damping = tableOf('tab_damping');
    expect(f[f.length - 1]).toBe(256);
    for (const type of [LOW, BAND, HIGH]) for (const r of [0, 128, 255]) for (const cutoff of f) {
      // the sum of the impulse response's magnitudes is the largest gain any input can get
      let low = 0, band = 0, x = 1, sum = 0;
      for (let i = 0; i < 4000; i++) {
        low += (cutoff / 256) * band;
        const high = x - low - (damping[type * 256 + r] / 256) * band;
        band += (cutoff / 256) * high;
        x = 0;
        sum += Math.abs([low, band, high][type]);
      }
      expect(sum, `type ${type} resonance ${r} f ${cutoff}`).toBeLessThanOrEqual(4);
    }
  });

  it('the envelope reaches full level, sustain and silence at the slices the table says', () => {
    // byte 10: 1 + round(9000 x (10/255)^2) = 15 slices for the full range.
    // Decay to 128 of 255 is 127/255 of it: 7.5, so 8 slices.
    const FULL = 255 * 0x808080, SUSTAIN = 128 * 0x808080;
    const v: Voice = { ...known, patch: { attack: 10, decay: 10, sustain: 128, release: 10 } };
    const at = [1, 14, 15, 22, 23, 40].map((n) => after(v, n));
    expect(at[0].level).toBe(Math.ceil(FULL / 15));
    expect(at[1].level).toBeLessThan(FULL);
    expect(at[2]).toMatchObject({ level: FULL, gain: 2048 });
    expect(at[3].level).toBeGreaterThan(SUSTAIN);
    expect(at[4]).toMatchObject({ level: SUSTAIN, gain: 1028 });
    expect(at[5].level).toBe(SUSTAIN);
    // release from 128/255: 7.5 slices
    expect(after(v, 40, [noteOff(0), ...times(7, block())])).toMatchObject({ on: 1 });
    expect(after(v, 40, [noteOff(0), ...times(8, block())])).toMatchObject({ on: 0, level: 0 });
  });

  it('every note has the step of its pitch, within one 65536th of a sample', () => {
    const check = (v: Voice, semitones: number) => {
      const exact = 65536 * ((v.rate ?? 28604) / MIX_RATE) * 2 ** (semitones / 12);
      // 0.0001 = 0.17 cent: the tables are 16-bit
      expect(Math.abs(after(v, 1).step - exact), JSON.stringify(v)).toBeLessThan(1 + exact * 0.0001);
    };
    for (let note = 1; note <= 96; note++) check({ ...known, note }, note - BASE);
    for (const rate of [4000, 8363, 44100, 65535]) check({ ...known, rate, note: 40, patch: { transpose: -5, fine: 16 } }, 40 - 5 + 0.25 - BASE);
    expect(after(known, 1).step).toBe(65536);
    expect(after({ ...known, rate: 65535, note: 96, patch: { transpose: 127, base: 1 } }, 1).step).toBeLessThanOrEqual(1024 * 65536);
    expect(after({ ...known, rate: 1, note: 1, patch: { transpose: -128, base: 96 } }, 1).step).toBe(1);
  });

  it('the LFO, the filter envelope and the key move pitch and cutoff', () => {
    // a square LFO of depth 64 = 1 semitone; the fastest, 25.6 Hz, turns after 17.6 slices
    const vibrato: Voice = { ...known, patch: { lfoShape: 3, lfoRate: 255, lfoPitch: 64 } };
    expect(after(vibrato, 5).step / 65536).toBeCloseTo(2 ** (63 / 768), 3);
    expect(after(vibrato, 20).step / 65536).toBeCloseTo(2 ** (-64 / 768), 3);
    const f = (cutoff: number) => Math.round(256 * 2 ** ((cutoff - 255) / 32));
    const cutoff = (patch: Patch, note = BASE) => after({ ...known, note, patch: { switches: 2, cutoff: 100, ...patch } }, 5).frequency;
    expect(cutoff({})).toBe(f(100));
    expect(cutoff({ filterEnvelope: 64 })).toBe(f(100 + 127));
    expect(cutoff({ filterEnvelope: -64 })).toBe(f(0));
    expect(cutoff({ filterEnvelope: 127 })).toBe(f(255));
    expect(cutoff({ follow: 255 }, BASE + 12)).toBe(f(132));
    expect(cutoff({ follow: 255 }, BASE - 12)).toBe(f(67));
    expect(cutoff({ lfoShape: 3, lfoRate: 255, lfoCutoff: 32 })).toBe(f(131));
  });

  it('refuses notes it cannot play and keeps the registers', () => {
    const none: Voice[] = [known, { ...known, kind: 1 }, { ...known, rate: 0 }, { ...known, sample: [], loop: 0 }];
    const calls = [[4, 1, BASE], [0, 0, BASE], [0, 5, BASE], [0, 1, 0], [0, 1, 97], [0, 2, BASE], [0, 3, BASE], [0, 4, BASE]];
    const r = run(song(none), [init(), ...calls.map(([t, i, n]) => noteOn(t, i, n)), noteOff(4), noteOn(0, 1, 96), noteOn(0, 0, 1), noteOff(0)]);
    expect(r.regs.slice(1).map((l) => l[0])).toEqual([...times(9, []).map(() => 'ffffffff'), '0', '0', '0']);
    for (const l of r.regs.slice(1)) {
      expect(l.slice(3, 8)).toEqual([3, 4, 5, 6, 7].map((n) => `d0d0d00${n}`));
      expect(l.slice(10)).toEqual(['0', '0', '0', 'a0a0a005', 'a0a0a006']);
    }
  });
});
