/**
 * The Amiga hybrid player's 68k core (amiga-hybrid/core/hy_core.s), assembled
 * and run on the Musashi host. Expected bytes are worked out by hand, or by the
 * closed forms and the short model of the voices below.
 *
 * Needs vasmm68k_mot and musashi-host/tools/build/hy_cli
 * (sh musashi-host/tools/build_hy_cli.sh); skipped without them.
 */
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT } from './workletHarness';

const VASM = '/opt/homebrew/bin/vasmm68k_mot';
const CLI = resolve(ROOT, 'musashi-host/tools/build/hy_cli');
const PYTHON = '/opt/homebrew/bin/python3.11';

const SONG = 0x40000, SAMPLE = 0x50000, WORK = 0x60000;
const OUT = [0x7c000, 0x7d000, 0x7e000, 0x7f000]; // behind the work area of 255 voices
const ENTRY = { size: 0, init: 4, mixBlock: 8, noteOn: 12, noteOff: 16, setParam: 20, setPos: 24, state: 28, mute: 60 };
const BLOCK = 572, SLICE = 32;
const MIX_RATE = 3546895 / 124;
const GUARD = 0x55;
/** Offsets in hy_core.s: hs_voices, and the voice record hv_*. */
const VOICES = 0x834, VOICE_SIZE = 352;
const HV = { on: 0, gainl: 4, step: 28, step2: 36, amp: 48, width: 92, filterNext: 124, acidStep: 220 };
/** The loop statistics of the public state, from offset 8. */
const LOOPS = ['directPlain', 'directInterpolated', 'sourcePlain', 'sourceInterpolated', 'sourceOneOscillator', 'sourceTwoOscillators',
  'sourcePulse', 'postGain', 'postDrive', 'postFilter', 'postFilterBand', 'postFilterHigh', 'postFilterDrive', 'postFilterBandDrive',
  'postFilterHighDrive', 'acid'];
const BASE = 49;
const LOW = 0, BAND = 1, HIGH = 2;

/** Patch bytes of the sample voice, plan section 9. */
const PATCH = {
  volume: 0, pan: 1, transpose: 2, fine: 3, delay1: 4, delay2: 5, reverb: 6, chorus: 7, attack: 8, decay: 9, sustain: 10, release: 11, switches: 12, base: 13,
  type: 14, cutoff: 15, resonance: 16, filterEnvelope: 17, filterAttack: 18, filterDecay: 19, filterSustain: 20,
  filterRelease: 21, follow: 22, drive: 23, lfoRate: 24, lfoShape: 25, lfoPitch: 26, lfoCutoff: 27,
};
type Patch = Partial<Record<keyof typeof PATCH, number>>;
/** Patch bytes only the subtractive voice has; its filter to LFO bytes are those above, 6 further on. */
const SYNTH = {
  wave1: 13, width: 14, wave2: 15, pitch2: 16, detune2: 17, level2: 18, glide: 19, lfoWidth: 34, pitchEnvelope: 35, pitchDecay: 36,
  unison: 37, detune: 38, spread: 39,
};
type SynthPatch = Partial<Record<keyof typeof SYNTH, number>>;
/** Patch bytes of the acid voice from byte 12 on; bytes 0 to 11 are those of every kind. Byte 20 (`unused`) and bit 1 of the last one are ignored. */
const ACID = { wave: 12, cutoff: 13, resonance: 14, envelope: 15, decay: 16, accent: 17, slide: 18, drive: 19, unused: 20, oversampling: 21, grit: 22 };
type AcidPatch = Partial<Record<keyof typeof ACID, number>>;
const SAW = 0, PULSE = 1, TRIANGLE = 2, SINE = 3, NOISE = 4;
/** Full level from the first slice to the last. */
const PLAIN: Patch = { volume: 255, pan: 128, sustain: 255, base: BASE, cutoff: 255, filterSustain: 255 };

interface Voice { sample: number[]; loop: number; rate?: number; kind?: number; pan?: number; note?: number; patch?: Patch; synth?: SynthPatch; acid?: AcidPatch }

let dir = '';
let core: Buffer | undefined;

function run(ram: Buffer, calls: number[][]): { ram: Buffer; regs: string[][] } {
  writeFileSync(join(dir, 'in'), ram);
  const text = execFileSync(CLI, [join(dir, 'in'), join(dir, 'out'),
    ...calls.map((c) => [...c, 0, 0, 0, 0, 0, 0].slice(0, Math.max(6, c.length)).map((v) => v.toString(16)).join(','))], { encoding: 'utf8' });
  return { ram: readFileSync(join(dir, 'out')), regs: text.trim().split('\n').map((l) => l.split(' ')) };
}

/** Memory with the core and a song: voice i is instrument i + 1 on track i, looping its last `loop` bytes. */
function song(voices: Voice[], block = BLOCK, coreAt = 0x1000): Buffer {
  const ram = Buffer.alloc(0x200000);
  core?.copy(ram, coreAt);
  ram.writeUInt16BE(124, SONG + 0x08);
  ram.writeUInt16BE(block, SONG + 0x0a);
  ram[SONG + 0x10] = ram[SONG + 0x11] = voices.length;
  ram.writeUInt32BE(0x40, SONG + 0x20);
  ram.writeUInt32BE(0x200, SONG + 0x2c);
  voices.forEach((v, i) => {
    const at = SONG + 0x200 + i * 24, patch = 0x2000 + i * 48, data = SAMPLE - SONG + i * 256;
    ram[SONG + 0x40 + i] = v.pan ?? 128;
    ram[at] = v.kind ?? (v.acid ? 2 : v.synth ? 1 : 0);
    ram.writeUInt16BE(v.rate ?? 28604, at + 2);
    [patch, data, v.sample.length, v.sample.length - v.loop, v.loop].forEach((n, k) => ram.writeUInt32BE(n, at + 4 + k * 4));
    for (const [name, value] of Object.entries({ ...PLAIN, ...v.patch })) {
      const byte = PATCH[name as keyof typeof PATCH];
      if (v.acid && byte >= PATCH.switches) continue;
      if (!v.synth) ram[SONG + patch + byte] = value & 255;
      else if (name !== 'base') ram[SONG + patch + byte + (byte > PATCH.base ? 6 : 0)] = value & 255;
    }
    for (const [name, value] of Object.entries(v.synth ?? {})) ram[SONG + patch + SYNTH[name as keyof typeof SYNTH]] = value & 255;
    for (const [name, value] of Object.entries(v.acid ?? {})) ram[SONG + patch + ACID[name as keyof typeof ACID]] = value & 255;
    Buffer.from(Int8Array.from([...v.sample, v.loop ? v.sample[v.sample.length - v.loop] : 0]).buffer).copy(ram, SONG + data);
  });
  return ram;
}
/** The core made from changed source text. */
const CORE_DIR = resolve(ROOT, 'amiga-hybrid/core');
const assemble = (name: string, text: string) => {
  writeFileSync(join(dir, `${name}.s`), text);
  execFileSync(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', `-I${CORE_DIR}`, '-o', join(dir, name), join(dir, `${name}.s`)]);
  return readFileSync(join(dir, name));
};
const init = (at = 0x1000) => [at + ENTRY.init, SONG, WORK];
const noteOn = (track: number, instrument: number, note: number, at = 0x1000) => [at + ENTRY.noteOn, WORK, 0, 0, 0, 0, track, instrument, note];
const noteOff = (track: number) => [0x1000 + ENTRY.noteOff, WORK, 0, 0, 0, 0, track];
const block = (at = 0x1000) => [at + ENTRY.mixBlock, WORK, ...OUT];
const times = (n: number, call: number[]) => Array.from({ length: n }, () => call);

/** The cutoff in Hz a voice has at the end of its last slice: coefficient G and its shift. */
const filterHz = (ram: Buffer, at: number) => (Math.atan(ram.readUInt16BE(at + HV.filterNext + 4) / 2 ** ram.readUInt16BE(at + HV.filterNext + 6)) * MIX_RATE) / Math.PI;

/** The voice record of track 0 after `slices` slices of a note. */
function after(v: Voice, slices: number, more: number[][] = []) {
  const { ram } = run(song([v], SLICE), [init(), noteOn(0, 1, v.note ?? BASE), ...times(slices, block()), ...more]);
  const at = WORK + VOICES;
  return {
    on: ram.readUInt16BE(at + HV.on), gain: ram.readUInt16BE(at + HV.gainl), step: ram.readUInt32BE(at + HV.step),
    step2: ram.readUInt32BE(at + HV.step2), width: ram.readUInt32BE(at + HV.width),
    level: ram.readUInt32BE(at + HV.amp), frequency: filterHz(ram, at),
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

/** The source of a looped sample, plan section 5.3. */
function sampleSource(v: Voice, step: number): number[] {
  return Array.from({ length: BLOCK }, (_, i) => {
    const n = v.sample.length, at = Math.floor((i * step) / 65536) % n, frac = ((i * step) % 65536) >> 8;
    return v.sample[at] * 256 + ((v.patch?.switches ?? 0) & 1 ? (v.sample[(at + 1) % n] - v.sample[at]) * frac : 0);
  });
}

/** Harmonics of the oscillator tables in tab_waves, in order. */
const HARMONICS = [
  [1, 2, 4, 8, 16, 32, 64, 128, 256, 512], [1, 4, 8, 16, 32, 64, 128, 256, 512], [1, 4, 8, 16, 32, 64], [1], [Infinity],
];
const waveTable = (n: number) => tableOf('tab_waves').slice(n * 2048, n * 2048 + 2048).map((x) => (x << 16) >> 16);
/** The richest table of a wave that has nothing above half the mix rate for any step of this octave. */
function tableFor(wave: number, step: number): number[] {
  const limit = 2 ** (30 - Math.floor(Math.log2(step)));
  const rich = wave === NOISE ? 0 : HARMONICS[wave].filter((h) => h <= limit).length - 1;
  return waveTable(HARMONICS.slice(0, wave).flat().length + rich);
}

/** The source of a subtractive voice, plan section 5.4. */
function synthSource(v: Voice, step: number, step2: number): number[] {
  const { wave1 = SAW, width = 0, wave2 = SAW, level2 = 0 } = v.synth ?? {};
  const two = (v.patch?.switches ?? 0) & 1;
  const one = tableFor(wave1 === PULSE ? SAW : wave1, step), second = two ? tableFor(wave2, step2) : [];
  const shift = Math.max(1, Math.min(255, width)) * 2 ** 24;
  let a = 0, b = 0, seed = 0;
  const random = () => { seed = Number((BigInt(seed) * 1664525n + 1013904223n) % 2n ** 32n); return seed; };
  return Array.from({ length: BLOCK }, (_, i) => {
    if (i % SLICE === 0) {
      if (wave1 === NOISE) a = random();
      if (wave2 === NOISE) b = random();
    }
    let x = one[Math.floor(a / 2 ** 21)];
    if (wave1 === PULSE) x -= one[Math.floor(((a + shift) % 2 ** 32) / 2 ** 21)];
    if (two) x += (second[Math.floor(b / 2 ** 21)] * Math.floor((level2 + (level2 >> 7)) / 2)) >> 7;
    a = (a + step) % 2 ** 32;
    b = (b + step2) % 2 ** 32;
    return x;
  });
}

const TOP = 298;
/** Filter position of a cutoff byte: 32 steps per octave up to 232, then faster to the top. */
const filterPosition = (byte: number) => Math.min(TOP, byte <= 232 ? byte : 232 + ((byte - 232) * 735) / 256);
/** Frequency in Hz of a filter position; 255 is a sixth of the mix rate, below it the old two-integrator law. */
const positionHz = (at: number) => {
  const f = 2 ** ((at - 255) / 32);
  return (MIX_RATE / Math.PI) * (at <= 255 ? Math.asin(f / 2) : (Math.PI / 6) * f);
};
const tangent = (at: number) => Math.tan((Math.PI * positionHz(at)) / MIX_RATE);
/** Damping x 256; above position 255 it grows a little, which keeps the low pass in its room. */
const dampingAt = (type: number, resonance: number, at: number) =>
  Math.round(DAMPING[type][0] + ((DAMPING[type][1] - DAMPING[type][0]) * resonance) / 255) + (Math.max(0, Math.floor(at) - 255) >> 1);

/** The coefficients A, B and G of a position, with one shift that gives G 13 bits, and the damping x 256. */
function filterWords(type: number, resonance: number, at: number) {
  const whole = Math.floor(at), entry = (i: number) => Math.round(2 ** 24 * tangent(i));
  const g = entry(whole) + Math.floor(((entry(whole + 1) - entry(whole)) * Math.floor((at - whole) * 256)) / 256);
  const damping = dampingAt(type, resonance, at), shift = 36 - Math.floor(Math.log2(g));
  const G = Math.floor(g / 2 ** (24 - shift)), product = G * (Math.floor(g / 4096) + damping * 16);
  const share = Math.floor(2 ** 26 / (2048 + Math.floor(product / 2 ** (shift + 1))));
  return { words: [Math.floor((G * share) / 32768), Math.floor((Math.floor(product / 4096) * share) / 32768), G], shift, damping };
}

/** One block of a voice at full level, centre pan, by plan section 5.5; `positions` are those of its slices. */
function model(v: Voice, source: number[], positions?: number[]): number[][] {
  const { switches = 0, type = LOW, cutoff = 255, resonance = 0, drive = 0 } = v.patch ?? {};
  const held = filterWords(type, resonance, filterPosition(cutoff));
  const slices = positions?.map((at) => filterWords(type, resonance, at));
  const out: number[][] = [[], []];
  // The low pass without drive keeps its band state times G (`scaled`; `kept` between the slices), so its low state grows without a multiplication.
  const scaledLow = type === LOW && !(switches & 4);
  let s1 = 0, s2 = 0, room = 0, scaled = 0, kept = 0, scaledBy = 0;
  source.forEach((from, i) => {
    let x = from;
    if (switches & 2) {
      const slice = Math.floor(i / SLICE), to = slices?.[slice] ?? held, before = slices?.[slice - 1] ?? to;
      const run = (Math.min(SLICE, source.length - slice * SLICE) + 3) >> 2; // the last slice is shorter
      const shift = Math.min(to.shift, before.shift), runs = 3 - Math.floor((i % SLICE) / run);
      // both ends at the smaller shift; the four runs of a slice go in equal parts to its end
      const [A, B, G] = to.words.map((word, n) => {
        const end = Math.floor(word / 2 ** (to.shift - shift)), start = Math.floor(before.words[n] / 2 ** (before.shift - shift));
        return end + Math.floor(((start - end) * runs) / 4);
      });
      if (scaledLow) {
        const finer = Math.max(0, shift - 13);
        if (i % SLICE === 0) [scaled, scaledBy] = [Math.floor(kept / 2 ** (8 - finer)), Math.floor(before.words[2] / 2 ** (before.shift - shift))];
        // a new G rescales the state only when it moves by more than a sixteenth
        if (scaledBy && Math.abs(G - scaledBy) * 16 > scaledBy) scaled = Math.floor((scaled * Math.floor((G * 65536) / scaledBy)) / 65536);
        scaledBy = G;
        const change = Math.floor((A * G) / 2 ** (shift - finer)) * (x - s2) - B * scaled, step = Math.floor(change / 2 ** shift);
        const h = Math.floor((scaled + step) / 2 ** finer), low = s2 + h;
        [scaled, s2] = [scaled + 2 * step, low + h];
        kept = scaled * 2 ** (8 - finer);
        room = Math.max(room, Math.abs(change), Math.abs(kept));
        x = low >> 2 << 2;
      } else {
        const change = A * (x - s2) - B * s1;
        const band = s1 + Math.floor(change / 2 ** shift), h = Math.floor((G * band) / 2 ** shift), low = s2 + h;
        room = Math.max(room, Math.abs(change), Math.abs(G * band));
        const high = x - s2 - h - Math.floor((to.damping * band) / 256);
        [s1, s2] = [2 * band - s1, low + h];
        x = [low, band, high][type] >> 2 << 2;
      }
    }
    if (switches & 4) {
      const amount = Math.round(64 * 32 ** (drive / 255));
      x = Math.round(32767 * Math.tanh((Math.max(-32768, Math.min(32767, (x * amount) >> 8)) >> 4) / 512));
    }
    x = Math.max(-32768, Math.min(32767, x));
    out[0].push((x >> 8) & 255);
    out[1].push((x & 255) >> 2);
  });
  expect(room, 'largest product').toBeLessThan(2 ** 31);
  return [out[0], out[0], out[1], out[1]];
}

/** Notes of an acid line, by block; a missing note number is a note-off. */
interface AcidNote { block: number; note?: number; accent?: boolean; slide?: boolean }
const acidCall = (n: AcidNote) => (n.note === undefined ? noteOff(0) : noteOn(0, 1, n.note + (n.accent ? 256 : 0) + (n.slide ? 512 : 0)));

/** An acid line in the core: its left and right output as signed 14-bit levels. */
function acidLine(v: Voice, notes: AcidNote[], blocks: number, length = SLICE): number[][] {
  expect(blocks * length).toBeLessThanOrEqual(0x1000);
  const calls = [init()];
  for (let b = 0; b < blocks; b++) {
    calls.push(...notes.filter((n) => n.block === b).map(acidCall), [0x1000 + ENTRY.mixBlock, WORK, ...OUT.map((o) => o + b * length)]);
  }
  const { ram } = run(song([v], length), calls);
  return [0, 1].map((side) => Array.from({ length: blocks * length }, (_, i) => ram.readInt8(OUT[side] + i) * 64 + ram[OUT[2 + side] + i]));
}

/** The words of a table that stand before its label. */
function belowLabel(name: string): number[] {
  const before = readFileSync(resolve(ROOT, 'amiga-hybrid/core/hy_tables.i'), 'utf8').split(`\n${name}:\n`)[0].split('\n\n').pop() ?? '';
  return [...before.matchAll(/\$([0-9a-f]+)/g)].map((m) => parseInt(m[1], 16) | 0);
}

/** The furthest place the model has read in the saturation table; it holds -4096 to 4095. */
let furthest = 0;

/** The same line by plan sections 5.6 and 9.4, for a voice at full level that is never let go. */
function acidModel(v: Voice, notes: AcidNote[], blocks: number, length = SLICE): number[][] {
  const { wave = SAW, cutoff = 0, resonance = 0, envelope = 0, decay = 0, accent = 0, slide = 0, drive = 0, oversampling = 0 } = v.acid ?? {};
  const { transpose = 0, fine = 0 } = v.patch ?? {};
  const pitches = tableOf('tab_pitch'), slides = tableOf('tab_fall'), falls = tableOf('tab_acidfall'), skews = tableOf('tab_acidskew');
  const fullPush = tableOf('tab_ladderdrive')[drive], rows = tableOf(oversampling ? 'tab_acidtwice' : 'tab_acid');
  const [knob, share] = skews.slice(resonance * 2);
  const waves = new Map<number, number[]>();
  const FULL = 255 * 0x808080, high = (x: number) => Math.floor(x / 65536);
  /** A capacitor: each slice takes the same share of what is left. */
  const fall = (level: number, part: number) => level - high(level) * part - high((level % 65536) * part);
  const y = [0, 0, 0, 0];
  let push = fullPush, phase = 0xc0000000, bass = 0, filterLevel = 0, lost = 0, charge = 0, slideLevel = 0, slideFrom = 0, slideNow = 0, note = 0, accented = false;
  /** The steps of the four stages, the feedback and the loudness, as they are in this run. */
  let now: number[] | undefined;
  const out: number[][] = [[], []];
  for (let b = 0; b < blocks; b++) {
    for (const n of notes.filter((x) => x.block === b)) {
      const to = n.note ?? 0;
      if (n.slide && note) slideFrom = (note - to) * 64 + slideNow;
      else [filterLevel, lost, slideFrom] = [FULL, 0, 0]; // the wave and the ladder go on
      [slideNow, slideLevel, note, accented] = [slideFrom, FULL, to, !!n.accent];
    }
    for (let from = 0; from < length; from += SLICE) {
      if (slideFrom) {
        slideLevel = fall(slideLevel, slides[slide]);
        slideNow = Math.floor((slideFrom * high(slideLevel)) / 32768);
      }
      const pitch = (note - BASE + transpose) * 64 + fine + slideNow, octave = Math.floor(pitch / 768);
      // C-4 is 33488 / 128 Hz; the mantissa is the top 16 bits of the step
      const mantissa = Math.floor((33488 * Math.floor((124 * 19375) / 64)) / 2 ** 15);
      const step = Math.floor(mantissa * pitches[pitch - octave * 768] * 2 ** (octave - 5));
      const key = Math.floor(Math.log2(step));
      const table = waves.get(key) ?? tableFor(wave, step);
      waves.set(key, table);

      filterLevel = fall(filterLevel, falls[accented ? 1 : decay]);
      const env = high(filterLevel);
      charge = Math.max(0, charge + high((accented ? filterLevel : 0) - charge) * share);
      const depth = ((envelope * 31038) >> 8) + high(envelope * cutoff * 3472) + ((cutoff * 1048) >> 8) + 6037;
      const swing = Math.floor(((env - ((cutoff * 1587) >> 8) - 9647) * depth) / 32768);
      const wanted = ((high(charge) * (accented ? accent : 0)) >> 10) + ((cutoff * 24110) >> 8) + 5324 + swing, TOP = 6 * 8192 - 1;
      const at = Math.min(TOP, Math.max(0, wanted));
      // over the top the peak is out of the band: the feedback goes to a half, and the level into the ladder with it
      const fade = 2 * Math.max(2048, TOP + 4096 - wanted), feedback = wanted > TOP ? (knob * fade) >>> 13 : knob;
      push = wanted > TOP ? Math.floor((((950 + feedback) >> 1) * fullPush) / ((950 + knob) >> 1)) : fullPush;
      const row = (at >> 9) * 5, column = (i: number) => rows[row + i] + (((rows[row + 5 + i] - rows[row + i]) * (at & 511)) >> 9);
      const makeUp = ((high((high(at * 1619) + 47) * knob) + 256) * tableOf('tab_drivemake')[drive]) >>> 8, left = high(FULL - lost);
      lost += left * 60;
      const level = Math.floor((((((accented ? (accent * 1028) >> 8 : 0) + 115) * env) >> 8) + left) * makeUp / 32768);
      const next = [column(0), column(1), column(2), column(3), high(column(4) * feedback), level];
      now ??= [...next.slice(0, 5), 0]; // a new voice does not come from another, and fades in

      const ladderStep = (half: boolean) => {
        let x = table[Math.floor(phase / 2 ** 21)] * push - bass;
        if (!half) bass += x >> 6;
        const place = high(x - y[3] * now![4]);
        furthest = Math.max(furthest, Math.abs(place));
        x = Math.round(24000 * Math.tanh((place * 16) / 4500));
        phase = (phase + (oversampling ? Math.floor(step / 2) : step)) % 2 ** 32;
        for (let s = 0; s < 4; s++) {
          y[s] += Math.floor(((s === 3 ? x * 16 : x) - y[s]) * now![s] / 32768); // the last stage has four more bits
          x = y[s];
        }
      };
      // a slice is four runs; the last one has the exact values
      const count = Math.min(SLICE, length - from), run = (count + 3) >> 2;
      let gain = 0, loud = false;
      for (let i = 0; i < count; i++) {
        if (i % run === 0) {
          const shift = [2, 1, 1, 0][i / run];
          now = now.map((x, n) => x + ((next[n] - x) >> shift));
          gain = 4 * now[5];
          loud = gain > 32767; // such a run takes two bits less off the sample and two off the gain
          gain = Math.min(32767, loud ? gain >> 2 : gain);
        }
        if (oversampling) ladderStep(true);
        ladderStep(false);
        for (const side of out) side.push(Math.max(-32768, Math.min(32767, Math.floor(((loud ? ((y[3] >> 2) << 16) >> 16 : y[3] >> 4) * gain) / 2048))) >> 2);
      }
    }
  }
  return out;
}

const TOOLS = existsSync(VASM) && existsSync(CLI);
beforeAll(() => {
  if (!TOOLS) return;
  dir = mkdtempSync(join(tmpdir(), 'hy-core-'));
  execFileSync(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', join(dir, 'core'), resolve(ROOT, 'amiga-hybrid/core/hy_core.s')]);
  core = readFileSync(join(dir, 'core'));
});
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!TOOLS)('Amiga hybrid core on the Musashi host', () => {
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

  it('a muted track is silent and comes back where it would have been', () => {
    const voices: Voice[] = [
      { sample: saw, loop: 1024, patch: { volume: 60 } },
      { sample: [0], loop: 0, synth: { wave1: SAW }, patch: { volume: 60 } },
      { sample: [0], loop: 0, acid: { cutoff: 128, decay: 64, slide: 40 }, patch: { volume: 60 } },
      // Its level stands still, so control skips it until the mask changes.
      { sample: [50, -50, 20], loop: 3, patch: { volume: 60 } },
    ];
    const all = 15;
    const mute = (mask: number) => [0x1000 + ENTRY.mute, WORK, 0, 0, 0, 0, mask];
    // The tracks in `on` play; four blocks before `calls`, one block after.
    const last = (on: number, calls: number[][] = []) => {
      const { ram } = run(song(voices), [init(), ...voices.flatMap((v, i) => (on >> i) & 1 ? [noteOn(i, i + 1, v.note ?? BASE)] : []), ...times(4, block()), ...calls, block()]);
      return OUT.map((o) => ram.subarray(o, o + BLOCK).toString('hex'));
    };
    const quiet = last(0);
    for (let track = 0; track < voices.length; track++) {
      const others = all & ~(1 << track);
      expect(last(1 << track), `track ${track} sounds`).not.toEqual(quiet);
      expect(last(all, [mute(1 << track)]), `mute ${track}`).toEqual(last(others));
      expect(last(all, [mute(others)]), `solo ${track}`).toEqual(last(1 << track));
      expect(last(all, [mute(1 << track), mute(0)]), `back ${track}`).toEqual(last(all));
    }
  });

  it('a mask reaches the first 32 tracks only, as in the wasm host', () => {
    const voices: Voice[] = Array.from({ length: 33 }, () => ({ sample: saw, loop: 1024, patch: { volume: 60 } }));
    const last = (tracks: number[], mask: number) => {
      const { ram } = run(song(voices), [init(), ...tracks.map((t) => noteOn(t, t + 1, BASE)), ...times(4, block()), [0x1000 + ENTRY.mute, WORK, 0, 0, 0, 0, mask], block()]);
      return OUT.map((o) => ram.subarray(o, o + BLOCK).toString('hex'));
    };
    expect(last([0, 32], 1), 'track 1 is silent, track 33 is not').toEqual(last([32], 0));
    expect(last([32], 1)).not.toEqual(last([], 0));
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
      expect(mix([v]).out, JSON.stringify(patch)).toEqual(model(v, sampleSource(v, STEP)));
    }
  });

  const synth = (synthPatch: SynthPatch, patch: Patch = {}, note = 60): Voice => ({ sample: [], loop: 0, note, patch, synth: synthPatch });
  const acid = (acidPatch: AcidPatch, patch: Patch = {}, note = 40): Voice => ({ sample: [], loop: 0, note, patch, acid: acidPatch });
  const RICH: AcidPatch = { cutoff: 120, resonance: 200, envelope: 90, decay: 30, accent: 160, slide: 12, drive: 150 };
  /** The block of a voice against the model, with the steps the core uses; the step test checks those. */
  const equalsModel = (v: Voice) => {
    const { step, step2 } = after(v, 1);
    expect(mix([v]).out, JSON.stringify(v)).toEqual(model(v, synthSource(v, step, step2)));
  };

  it('every wave of both oscillators equals the model, low and high', () => {
    for (const note of [12, 60, 90]) {
      for (const wave1 of [SAW, PULSE, TRIANGLE, SINE, NOISE]) equalsModel(synth({ wave1, width: 77 }, {}, note));
      for (const wave1 of [SAW, PULSE, NOISE]) for (const wave2 of [SAW, PULSE, TRIANGLE, SINE, NOISE]) {
        equalsModel(synth({ wave1, width: 200, wave2, pitch2: -5, detune2: 9, level2: 180 }, { switches: 1 }, note));
      }
    }
  });

  it('every source and post loop of the subtractive voice equals the model', () => {
    for (const wave1 of [SAW, PULSE]) for (const two of [0, 1]) for (const drive of [0, 4]) for (const type of [-1, LOW, BAND, HIGH]) {
      const switches = two + drive + (type < 0 ? 0 : 2);
      equalsModel(synth({ wave1, width: 60, wave2: TRIANGLE, pitch2: 7, detune2: -3, level2: 255 },
        { switches, type: Math.max(type, 0), cutoff: 190, resonance: 160, drive: 140 }));
    }
  });

  it('goes on in the next block without a jump', () => {
    const v = synth({ wave1: PULSE, width: 128, wave2: SINE, pitch2: 12, level2: 100 }, { switches: 1 });
    const { step, step2 } = after(v, 1);
    const at = WORK + VOICES + 20; // hv_phase1, hv_phase2
    const { ram } = run(song([v]), [init(), noteOn(0, 1, 60), ...times(3, block())]);
    expect([ram.readUInt32BE(at), ram.readUInt32BE(at + 4)]).toEqual([step, step2].map((n) => (n * 3 * BLOCK) % 2 ** 32));
  });

  it('the loop statistics show the expected loops for each switch combination', () => {
    const ran = (v: Voice) => {
      const r = run(song([v]), [init(), noteOn(0, 1, BASE), ...times(2, block()), [0x1000 + ENTRY.state, WORK]]);
      const state = parseInt(r.regs[4][0], 16) + 8;
      return Object.fromEntries(LOOPS.map((name, i) => [name, r.ram.readUInt32BE(state + i * 4)]).filter(([, n]) => n));
    };
    const N = 2 * BLOCK;
    for (const drive of [0, 4]) for (const type of [-1, LOW, BAND, HIGH]) {
      const patch = { switches: drive + (type < 0 ? 0 : 2), type: Math.max(type, 0) };
      const post = type < 0 ? (drive ? 'postDrive' : '') : `postFilter${['', 'Band', 'High'][type]}${drive ? 'Drive' : ''}`;
      for (const bit of [0, 1]) {
        const p = { ...patch, switches: patch.switches + bit }, kind = bit ? 'Interpolated' : 'Plain';
        expect(ran({ ...known, patch: p })).toEqual(post ? { [`source${kind}`]: N, [post]: N } : { [`direct${kind}`]: N });
        for (const wave1 of [SAW, PULSE, TRIANGLE, SINE, NOISE]) {
          const source = wave1 === PULSE ? 'sourcePulse' : bit ? 'sourceTwoOscillators' : 'sourceOneOscillator';
          expect(ran(synth({ wave1 }, p))).toEqual({ [source]: N, [post || 'postGain']: N });
        }
      }
    }
    expect(ran(acid({}))).toEqual({ acid: N });
    // a sample that ends after 4 samples: the loop ran 4 samples
    expect(ran({ sample: [1, 2, 3, 4], loop: 0 })).toEqual({ directPlain: 4 });
  });

  it('the oscillator tables have their harmonics, nothing above, and fit two reads and oscillator 2 in a word', () => {
    const amplitude = (t: number[], h: number) => {
      let re = 0, im = 0;
      t.forEach((x, i) => { re += x * Math.cos((2 * Math.PI * h * i) / 2048); im += x * Math.sin((2 * Math.PI * h * i) / 2048); });
      return Math.hypot(re, im) / 1024;
    };
    expect(tableOf('tab_waves').length).toBe(2048 * HARMONICS.flat().length);
    const steep = 2048 * Math.PI; // saw and square: 8192 x pi / 4
    const level = [(h: number) => (2 / Math.PI / h) * steep, (h: number) => (h & 1 ? (4 / Math.PI / h) * steep : 0),
      (h: number) => (h & 1 ? (8 / Math.PI ** 2 / h ** 2) * 8192 : 0), () => 8192];
    let n = 0;
    for (let wave = SAW; wave <= SINE; wave++) for (const top of HARMONICS[wave]) {
      const t = waveTable(n++);
      expect(Math.max(...t.map(Math.abs)), `wave ${wave}, ${top}`).toBeLessThanOrEqual(8192);
      for (const h of [1, 2, 3, top - 1, top].filter((x) => x > 0 && x <= top)) expect(Math.abs(amplitude(t, h) - level[wave](h)), `wave ${wave}, ${top}, ${h}`).toBeLessThan(1);
      for (const h of [top + 1, top + 2, 2 * top + 1, 1023].filter((x) => x > top)) expect(amplitude(t, h), `wave ${wave}, ${top}, ${h}`).toBeLessThan(1);
    }
    const noise = waveTable(n);
    expect(Math.max(...noise.map(Math.abs))).toBeLessThanOrEqual(8192);
    expect(Math.abs(noise.reduce((a, b) => a + b, 0) / 2048)).toBeLessThan(400);
  });

  it('every note of a subtractive voice has the step of its pitch', () => {
    const exact = (semitones: number) => 2 ** 32 * (440 / MIX_RATE) * 2 ** ((semitones - 9) / 12); // from C-4
    const close = (got: number, semitones: number) => expect(Math.abs(got / exact(semitones) - 1), `${semitones}`).toBeLessThan(0.0002);
    for (let note = 1; note <= 96; note++) close(after(synth({}, {}, note), 1).step, note - BASE);
    const v = after(synth({ pitch2: -19, detune2: 32 }, { switches: 1, transpose: 3, fine: -16 }, 40), 1);
    close(v.step, 40 + 3 - 0.25 - BASE);
    close(v.step2, 40 + 3 - 0.25 - 19 + 0.5 - BASE);
    // the ends of every range: still a step, still below half the mix rate
    for (const end of [-128, 127]) {
      const far = after(synth({ pitch2: end, detune2: end, pitchEnvelope: end, pitchDecay: 255 }, { switches: 1, transpose: end, fine: end }, end < 0 ? 1 : 96), 1);
      for (const step of [far.step, far.step2]) {
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThan(2 ** 31);
      }
    }
  });

  it('pitch envelope, glide and pulse width move as the tables say', () => {
    const semitones = (v: Voice, slices: number, more: number[][] = []) => 12 * Math.log2(after(v, slices, more).step / after(synth({}, {}, 60), 1).step);
    // byte 10 is 15 slices, as for the envelope; the level falls before it is used
    const falling = synth({ pitchEnvelope: 24, pitchDecay: 10 });
    expect(semitones(falling, 1)).toBeCloseTo(24 * (14 / 15), 1);
    expect(semitones(falling, 10)).toBeCloseTo(24 * (5 / 15), 1);
    expect(semitones(falling, 15)).toBeCloseTo(0, 2);
    const glide = synth({ glide: 10 });
    expect(semitones(glide, 1)).toBeCloseTo(0, 2); // the first note does not glide
    const up = [noteOn(0, 0, 72)];
    expect(semitones(glide, 3, [...up, ...times(5, block())])).toBeCloseTo(12 - 12 * (10 / 15), 1);
    expect(semitones(glide, 3, [...up, ...times(15, block())])).toBeCloseTo(12, 2);
    // a note during the glide starts where the voice is: 8 of 12 down, then to 60
    expect(semitones(glide, 3, [...up, ...times(5, block()), noteOn(0, 1, 60), block()])).toBeCloseTo(4 * (14 / 15), 1);
    expect(semitones(synth({}), 3, [...up, block()])).toBeCloseTo(12, 2);

    const width = (s: SynthPatch) => after(synth({ wave1: PULSE, ...s }, { lfoShape: 3, lfoRate: 255 }), 5).width / 2 ** 24;
    expect([0, 1, 128, 255].map((w) => width({ width: w }))).toEqual([1, 1, 128, 255]);
    expect(width({ width: 100, lfoWidth: 50 })).toBeCloseTo(150, 1);
    expect(width({ width: 250, lfoWidth: 255 })).toBe(255);
  });

  it('an instrument of another kind on the same track starts clean', () => {
    const two = [known, synth({ glide: 200 })];
    const r = run(song(two, SLICE), [init(), noteOn(0, 1, BASE), block(), noteOn(0, 2, 60), block()]);
    expect(r.ram.readUInt32BE(WORK + VOICES + HV.step)).toBe(after(two[1], 1).step);
    const back = run(song(two), [init(), noteOn(0, 2, BASE), block(), noteOn(0, 1, BASE), block()]);
    expect([...back.ram.subarray(OUT[0], OUT[0] + BLOCK)]).toEqual(repeat(leftHigh));
  });

  it('the acid voice equals the model for waves, filter settings, drive and pitch', () => {
    const equal = (v: Voice, notes: AcidNote[], blocks: number, length?: number) =>
      expect(acidLine(v, notes, blocks, length), JSON.stringify(v)).toEqual(acidModel(v, notes, blocks, length));
    for (const wave of [SAW, PULSE]) for (const cutoff of [0, 90, 170, 255]) for (const resonance of [0, 127, 128, 255]) {
      equal(acid({ wave, cutoff, resonance, drive: 200 }), [{ block: 0, note: 45 }], 24);
    }
    for (const drive of [0, 100, 255]) for (const envelope of [0, 60, 255]) for (const decay of [0, 20, 90]) {
      equal(acid({ ...RICH, drive, envelope, decay }), [{ block: 0, note: 33 }], 40);
    }
    for (const note of [1, 25, 60, 96]) equal(acid(RICH, { transpose: note > 60 ? -3 : 5, fine: 9 }), [{ block: 0, note }], 24);
    // whole blocks, whose last slice is short: phase, stages and envelope go on
    equal(acid(RICH), [{ block: 0, note: 40, accent: true }, { block: 3, note: 52, slide: true }], 7, BLOCK);
  });

  it('accents and slides of the acid voice equal the model', () => {
    const line: AcidNote[] = [{ block: 0, note: 40 }, { block: 20, note: 52, slide: true }, { block: 26, note: 38, slide: true, accent: true },
      { block: 60, note: 45, accent: true }, { block: 80, note: 45 }, { block: 100, note: 33, slide: true }];
    for (const wave of [SAW, PULSE]) for (const accent of [0, 160, 255]) for (const slide of [0, 12, 60]) {
      const v = acid({ ...RICH, wave, accent, slide, decay: 60 });
      expect(acidLine(v, line, 120), JSON.stringify(v)).toEqual(acidModel(v, line, 120));
    }
    // the filter fully open, where the accent can only make it louder; it is a burst, and 35 ms after the start part of it is over
    const loudest = (n: AcidNote) => Math.max(...acidLine(acid({ ...RICH, envelope: 0, accent: 255, cutoff: 255 }), [n], 60)[0].slice(1000).map(Math.abs));
    expect(loudest({ block: 0, note: 40, accent: true }) / loudest({ block: 0, note: 40 })).toBeGreaterThan(1.6);
  });

  const LINE: AcidNote[] = [{ block: 0, note: 40, accent: true }, { block: 20, note: 52, slide: true }, { block: 40, note: 38, accent: true },
    { block: 60, note: 45, slide: true, accent: true }, { block: 80, note: 33 }];

  it('oversampling equals the model, at the edges of every knob', () => {
    for (const oversampling of [0, 1]) for (const wave of [SAW, PULSE]) for (const [cutoff, resonance, drive] of [[0, 255, 255], [120, 200, 150], [255, 255, 255], [255, 0, 0]]) {
      const v = acid({ ...RICH, wave, cutoff, resonance, drive, accent: 255, oversampling });
      expect(acidLine(v, LINE, 100), JSON.stringify(v)).toEqual(acidModel(v, LINE, 100));
    }
    const long = acid({ ...RICH, oversampling: 1 });
    const notes: AcidNote[] = [{ block: 0, note: 40, accent: true }, { block: 3, note: 52, slide: true }];
    expect(acidLine(long, notes, 7, BLOCK)).toEqual(acidModel(long, notes, 7, BLOCK));
  });

  it('does not get quieter as the cutoff opens at high resonance', () => {
    // DB303 holds its level over the Cutoff knob (measured -18.5 to -16.7 dB); ours fell 6.6 dB before the make-up gain followed the cutoff.
    const rms = (cutoff: number) => {
      const [left] = acidLine(acid({ cutoff, resonance: 230, envelope: 128, decay: 128, accent: 200, slide: 20, drive: 90, oversampling: 1 }), LINE, 100);
      return Math.sqrt(left.reduce((sum, x) => sum + x * x, 0) / left.length);
    };
    expect(rms(255) / rms(0)).toBeGreaterThan(0.8);
  });

  it('a send and four channels leave the oversampled voice as it is', () => {
    const v = (delay1: number) => acid({ ...RICH, oversampling: 1 }, { delay1 });
    expect(acidLine(v(200), LINE, 100)).toEqual(acidLine(v(0), LINE, 100));
    const four = song([v(0)], SLICE), stereo = song([v(0)], SLICE);
    four[SONG + 7] |= 1;
    const calls = [init(), acidCall({ block: 0, note: 40, accent: true }), ...times(40, block())];
    const [a, b] = [run(four, calls).ram, run(stereo, calls).ram];
    const at = WORK + VOICES;
    expect(a.subarray(at + 20, at + 28)).toEqual(b.subarray(at + 20, at + 28)); // the phase and the high pass of the feedback
  });

  it('the acid voice opens, rings and stays bounded, the same with a send', () => {
    for (const twice of [0, 1]) {
      const play = (more: AcidPatch = {}, patch: Patch = {}) =>
        acidLine(acid({ cutoff: 89, resonance: 217, envelope: 153, decay: 76, accent: 178, slide: 20, drive: 183, oversampling: twice, ...more }, patch), LINE, 120);
      const plain = play(), power = (out: number[][]) => Math.hypot(...out[0]) / Math.sqrt(out[0].length);
      expect(power(plain)).toBeGreaterThan(100);
      expect(play({}, { delay1: 200 }), 'a send changes nothing dry').toEqual(plain);
      expect(play({ unused: 255, oversampling: twice + 2 }), 'a file from before with the two unused settings').toEqual(plain);
      // Without resonance the gentle ladder gets louder as it opens; with it the feedback takes the bass away and the ring goes up.
      const bright = (out: number[][]) => Math.hypot(...out[0].slice(1).map((x, i) => x - out[0][i])) / Math.hypot(...out[0]);
      const [open, closed] = [255, 0].map((cutoff) => play({ cutoff, resonance: 0, envelope: 0, accent: 0 }));
      expect(power(open), 'the cutoff opens').toBeGreaterThan(2 * power(closed));
      expect(bright(play({ cutoff: 255 })), 'the ring goes up').toBeGreaterThan(1.5 * bright(play({ cutoff: 0 })));
      const wild = play({ cutoff: 255, resonance: 255, envelope: 255, decay: 255, accent: 255, drive: 255 });
      const mean = wild[0].reduce((a, b) => a + b, 0) / wild[0].length;
      expect(power(wild), 'everything at its top still swings').toBeGreaterThan(4 * Math.abs(mean) + 100);
    }
  });

  it('grit squashes the acid voice after the ladder, and grit 0 is the voice from before', () => {
    for (const oversampling of [0, 1]) {
      const play = (grit: number, patch: Patch = {}, drive = 183) =>
        acidLine(acid({ cutoff: 89, resonance: 217, envelope: 153, decay: 76, accent: 178, slide: 20, drive, oversampling, grit }, patch), LINE, 120)[0];
      const power = (out: number[]) => Math.hypot(...out) / Math.sqrt(out.length);
      const crest = (out: number[]) => Math.max(...out.map(Math.abs)) / power(out);
      const [clean, half, full] = [0, 128, 255].map((grit) => play(grit));
      expect(clean, 'grit 0').toEqual(acidLine(acid({ cutoff: 89, resonance: 217, envelope: 153, decay: 76, accent: 178, slide: 20, drive: 183, oversampling }), LINE, 120)[0]);
      expect(crest(half), 'half').toBeLessThan(crest(clean));
      expect(crest(full), 'full: the peaks come down to the body').toBeLessThan(0.6 * crest(clean));
      expect(play(255, { delay1: 200 }), 'a send changes nothing dry').toEqual(full);
      // The Distortion of the 303 songs: accents no more than 8 dB over the body. Grit ended below that once.
      expect(crest(play(230)), 'at 230 the line is as flat as the 303 songs').toBeLessThan(2.5);
      // Owner, round 6 (2026-12-25): beside the dirt the clean parts "play very silent". Drive 255 was 15 dB and Grit 255 another
      // 38 dB over clean, and the top was a square: accents 0.5 dB over the body, the filter not heard. Now both hold the loudness.
      const within3dB = (out: number[], of: number[]) => Math.abs(20 * Math.log10(power(out) / power(of)));
      for (const grit of [64, 128, 192, 230, 255]) expect(within3dB(play(grit), clean), `grit ${grit} is as loud as clean`).toBeLessThan(3);
      const [low, high] = [0, 255].map((drive) => play(0, {}, drive));
      expect(within3dB(high, low), 'drive 255 is as loud as drive 0').toBeLessThan(3);
      const top = play(255, {}, 255);
      expect(within3dB(top, low), 'and both at the top are as loud as neither').toBeLessThan(3);
      for (const out of [full, top]) expect(crest(out), 'at the top the accents still stand over the body').toBeGreaterThan(1.3);
    }
  });

  /** Power of `bin` in a windowed piece of sound. */
  const binPower = (s: number[], bin: number) => {
    let re = 0, im = 0;
    s.forEach((x, i) => { re += x * Math.cos((2 * Math.PI * bin * i) / s.length); im += x * Math.sin((2 * Math.PI * bin * i) / s.length); });
    return re * re + im * im;
  };

  it('the Screaming preset of the Grit demo clips its accents flat and stays bright to the top all through the line', () => {
    const source = readFileSync(resolve(ROOT, 'tools/amiga-hybrid-acid-grit-demo.py'), 'utf8');
    const bytes = new Map([...(/"Screaming": \{([^}]*)\}/.exec(source)?.[1] ?? '').matchAll(/(\d+): (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const named = (at: (byte: number) => number): AcidPatch =>
      Object.fromEntries(Object.entries(ACID).filter(([, byte]) => bytes.has(byte)).map(([name, byte]) => [name, at(byte)]));
    // Round 2, which the owner called "still lame": against the 303 chain it was 6 to 10 dB short above 2.5 kHz, its accents 4 dB too tall.
    const round2: Record<number, number> = { 13: 140, 14: 250, 15: 205, 16: 85, 17: 255, 19: 200, 21: 1, 22: 172 };
    const [was, now] = [named((byte) => round2[byte]), named((byte) => bytes.get(byte) ?? 0)].map((p) => acidLine(acid(p), LINE, 120)[0]);
    const crest = (out: number[]) => Math.max(...out.map(Math.abs)) / (Math.hypot(...out) / Math.sqrt(out.length));
    // Level above 10 kHz against the loudness of the line, in dB, averaged over pieces of 9 ms: a few bright accents do not
    // make up for dull notes. With any start phase of the oscillator this patch is 15.8 to 20.1 dB over round 2, and 9.4 to
    // 11.4 with the cutoff of round 2. The rms of the first difference hardly tells them apart (1.09 to 1.22 times).
    const top = (out: number[]) => {
      const N = 256, loudness = out.reduce((a, x) => a + x * x, 0), levels: number[] = [];
      for (let at = 0; at + N <= out.length; at += N) {
        const s = out.slice(at, at + N).map((x, i) => x * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)));
        let power = 1e-9 * loudness;
        for (let bin = Math.ceil((10000 * N) / MIX_RATE); bin < N / 2; bin++) power += binPower(s, bin);
        levels.push(10 * Math.log10(power / loudness));
      }
      return levels.reduce((a, b) => a + b) / levels.length;
    };
    expect(crest(now), 'accents clipped flat').toBeLessThan(0.8 * crest(was));
    expect(top(now), 'brighter').toBeGreaterThan(top(was) + 13);
  });

  it('oversampling leaves less between the harmonics of high notes', () => {
    // Folded harmonics that land close together beat slowly, so what one note leaves in one window depends on its start phase:
    // A-5 alone gave 8 to 18 dB. Three notes added up give 13 to 17 with any start phase. The window (Blackman-Harris)
    // keeps the harmonics themselves out of the gaps, also those of notes that do not fall on a bin.
    const between = (oversampling: number) => {
      const N = 2048;
      let harmonic = 0, rest = 0;
      for (const note of [70, 77, 80]) {
        const [left] = acidLine(acid({ cutoff: 255, resonance: 0, drive: 255, oversampling }), [{ block: 0, note }], 120);
        const s = left.slice(1500, 1500 + N).map((x, i) => {
          const t = (2 * Math.PI * i) / N;
          return x * (0.35875 - 0.48829 * Math.cos(t) + 0.14128 * Math.cos(2 * t) - 0.01168 * Math.cos(3 * t));
        });
        const f = 440 * 2 ** ((note - 58) / 12);
        for (let bin = 8; bin < N / 2; bin++) {
          const hz = (bin * MIX_RATE) / N, off = (Math.abs(hz - Math.round(hz / f) * f) * N) / MIX_RATE;
          if (off < 5) harmonic += binPower(s, bin); else rest += binPower(s, bin);
        }
      }
      return 10 * Math.log10(rest / harmonic);
    };
    expect(between(1)).toBeLessThan(between(0) - 10);
  });

  it('a slide keeps the envelopes, but not out of a released note or another kind of voice', () => {
    const v = acid({ ...RICH, slide: 10 }, { attack: 40, release: 60 });
    const level = after(v, 5).level;
    const slid = after(v, 5, [acidCall({ block: 0, note: 52, slide: true }), block()]);
    expect(slid.level).toBeGreaterThan(level);
    expect(12 * Math.log2(slid.step / after(v, 1).step)).toBeCloseTo(12 * (1 - Math.exp(-5 / 15)), 1);
    for (const more of [[acidCall({ block: 0, note: 52 })], [noteOff(0), acidCall({ block: 0, note: 52, slide: true })]]) {
      const again = after(v, 5, [...more, block()]);
      expect(again.level).toBe(after(v, 1).level);
      expect(12 * Math.log2(again.step / after(v, 1).step)).toBeCloseTo(12, 2);
    }
    const two = [synth({}), v];
    const r = run(song(two, SLICE), [init(), noteOn(0, 1, 60), block(), noteOn(0, 2, 40 + 512), block()]);
    expect(r.ram.readUInt32BE(WORK + VOICES + HV.step)).toBe(after(v, 1).step);
    // the other kinds do not know the two bits
    expect(after(synth({ glide: 10 }), 3, [noteOn(0, 0, 72 + 768), block()])).toEqual(after(synth({ glide: 10 }), 3, [noteOn(0, 0, 72), block()]));
  });

  it('the numbers of the ladder stay in a longword for every cutoff and resonance', () => {
    const up = tableOf('tab_ladder'), ladder = [...belowLabel('tab_ladder'), ...up];
    expect([ladder.length, up.length, up[0], Math.min(...ladder), Math.max(...ladder)]).toEqual([8192, 4096, 0, -24000, 24000]);
    for (const name of ['tab_acid', 'tab_acidtwice']) {
      const rows = tableOf(name), most = [0, 1, 2, 3, 4].map((c) => Math.max(...rows.filter((_, i) => i % 5 === c)));
      expect(rows.length, name).toBe(97 * 5);
      expect(Math.min(...rows), name).toBeGreaterThan(0);
      // two values of up to 24000 apart times a step; the last stage and the feedback have four more bits
      for (const step of most.slice(0, 3)) expect(48000 * step, name).toBeLessThan(2 ** 31);
      expect(48000 * 16 * most[3], name).toBeLessThan(2 ** 31);
      expect(24000 * 16 * most[4], name).toBeLessThan(2 ** 31);
    }
    // what really reaches the saturation, at the top of every knob
    furthest = 0;
    for (const oversampling of [0, 1]) for (const wave of [SAW, PULSE]) for (const cutoff of [0, 60, 120, 180, 255]) for (const envelope of [0, 128, 255]) for (const note of [13, 40, 80]) {
      acidModel(acid({ wave, cutoff, envelope, resonance: 255, decay: 255, accent: 255, drive: 255, oversampling }), [{ block: 0, note, accent: true }, { block: 60, note }], 120);
    }
    expect(furthest).toBeGreaterThan(0);
    expect(furthest).toBeLessThan(4096);
  });

  it('the highest resonance stays below the edge of oscillation at every cutoff, also between two rows of the table', () => {
    // Owner 2026-12-25: "when some knob or more than one maybe is maxed i hear a flat beep from the 303". From 3.7 kHz up the
    // feedback was 1.01 to 1.29 times what makes the loop oscillate, so the filter held a tone of its own.
    // The linear loop, one step of delay, after an impulse; tables: 16 rows per octave, feedback x 48 (the saturation has a slope of 85.3 / 4096).
    const grows = (words: number[], part: number) => {
      const y = [0, 0, 0, 0];
      let early = 0, late = 0;
      for (let i = 0; i < 40000; i++) {
        let x = (i ? 0 : 1) - (y[3] * words[4] * part) / 48;
        for (let s = 0; s < 4; s++) x = y[s] += ((x - y[s]) * words[s]) / 32768;
        if (i < 4000) early = Math.max(early, Math.abs(y[3]));
        if (i >= 36000) late = Math.max(late, Math.abs(y[3]));
      }
      return late > early;
    };
    for (const name of ['tab_acid', 'tab_acidtwice']) {
      const rows = tableOf(name), at = (row: number) => rows.slice(row * 5, row * 5 + 5);
      for (let row = 0; row <= 96; row += 4) {
        // how near the edge the 303 is at full resonance: never nearer than 0.98 of it up to 6.4 kHz, over it by 0.005 at the top
        const top = Math.min((0.712 + (0.0433 * row) / 16 + 0.12 * Math.max(0, row / 16 - 3)) * 0.967, 0.98 + 0.025 * Math.max(0, row / 16 - 5));
        for (const [part, result] of [[0.995 / top, false], [1.005 / top, true]] as const) expect(grows(at(row), part), `${name} row ${row}, ${part}`).toBe(result);
        if (row <= 80) expect(grows(at(row), 1), `${name} row ${row}`).toBe(false);
      }
      for (let row = 0; row < 80; row++) expect(grows(at(row).map((word, i) => (word + at(row + 1)[i]) / 2), 1), `${name} between rows ${row} and ${row + 1}`).toBe(false);
    }
  });

  it('with the knobs at their top a held note stays on its harmonics: the filter adds no tone of its own', () => {
    // The share of the power of a held plain note that lies off its harmonics, 0.2 s after its start. On the tables from before
    // Measured 2026-12-25 with this test on the tables from before and on these. Resonance 255, Drive 0: 0.67 to 0.99 before,
    // 0.03 to 0.55 now (DB303 at the same knobs: 0.29 to 0.69). Resonance 255, Drive 255: 0.26 to 0.75 before, at most 0.12 now.
    // Resonance 128, Drive 0: 0.06 to 0.95 before, at most 0.06 now.
    // 2026-12-25: the limit at Resonance 255, Drive 0 went from 0.6 to 0.7, the top of DB303. With every knob at its top the
    // filter now sings a little above 6.4 kHz as DB303 does (0.62 once per sample); 0.6 had taken that away with the beep.
    const RATE = 28604, N = 16384, FROM = 5640;
    const off = (samples: number[], f: number) => {
      const re = Float64Array.from({ length: N }, (_, i) => samples[FROM + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))), im = new Float64Array(N);
      for (let i = 1, j = 0; i < N; i++) {
        let bit = N >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) [re[i], re[j]] = [re[j], re[i]];
      }
      for (let len = 2; len <= N; len <<= 1) for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) {
        const c = Math.cos((-2 * Math.PI * k) / len), d = Math.sin((-2 * Math.PI * k) / len), p = i + k, q = p + len / 2;
        const tr = re[q] * c - im[q] * d, ti = re[q] * d + im[q] * c;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
      }
      let all = 0, away = 0;
      for (let k = 3; k < N / 2; k++) {
        const power = re[k] ** 2 + im[k] ** 2, harmonic = (k * RATE) / N / f;
        all += power;
        if (Math.abs(harmonic - Math.round(harmonic)) * f >= (3 * RATE) / N) away += power;
      }
      return away / all;
    };
    for (const oversampling of [0, 1]) for (const [cutoff, envelope] of [[128, 255], [255, 128], [255, 255]]) for (const resonance of [128, 255]) for (const drive of [0, 255]) for (const note of [13, 25, 37, 49]) {
      const v = acid({ cutoff, resonance, envelope, decay: 255, accent: 255, drive, oversampling });
      const [left] = acidModel(v, [{ block: 0, note }], Math.ceil((FROM + N) / SLICE));
      if (resonance === 128 && drive) continue; // there the fold-back of the drive, not the filter, is what lies off the harmonics
      expect(off(left, 440 * 2 ** ((note - 58) / 12)), JSON.stringify(v)).toBeLessThan(resonance === 128 ? 0.1 : drive ? 0.2 : 0.7);
    }
  }, 60_000); // 26 s on a free machine

  it('with every knob at its top a held note is not quieter than at half resonance', () => {
    // Measured 2026-12-25 on the 68k core, twice per sample, first 0.4 s of C-2 and C-3: 2 dB under half resonance while the
    // feedback stayed under the edge at every cutoff (a saw has no harmonics at 12 kHz for the peak to lift), over it now.
    // DB303 at the same knobs is 8 dB over.
    // 2026-12-26: the feedback now goes from the table's top on (the whistle of the next test), and the make-up gain with it: 0.998
    // on the 68k core, 0.02 dB under half resonance, which nobody hears. Keeping the make-up gain at the knob gave 1.175, but then
    // the note starts, where the feedback is gone, were 14 dB over the rest of the note. So the limit is 0.2 dB under, not level.
    // 2026-12-26, later: the feedback goes to a half, not to none, and the level into the ladder with it (next but one test): 0.965
    // and 0.962, 0.3 dB under. The 0.998 before was partly the bass that came up at the start. The limit is now 0.4 dB under.
    const level = (resonance: number, note: number) => Math.hypot(...acidModel(acid({ cutoff: 255, resonance, envelope: 255, decay: 255, accent: 255, drive: 0, oversampling: 1 }), [{ block: 0, note }], 360)[0]);
    for (const note of [25, 37]) {
      const over = level(255, note) / level(128, note);
      expect(over, `note ${note}`).toBeGreaterThan(0.955);
      expect(over, `note ${note}`).toBeLessThan(2); // 6 dB: more is the steady whistle of the tables before 2026-12-25
    }
  });

  it('with every knob at its top short notes carry no steady whistle', () => {
    // Owner 2026-12-26 on Awake: "the beep is still here when knobs max out". The cutoff asked for is up to 0.9 octaves over the
    // table's top there; parked at the top the peak was a tone at 12.5 kHz (11 kHz once per sample) under every short note
    // (DB303: 17.2 kHz, over what the mix rate holds).
    // Measure: the share of loud frames (1024 samples) whose strongest partial between 3 and 14 kHz is within 12 dB of the frame's
    // strongest partial. On the 68k core, 2026-12-26, frames of 28: 22, 22, 15 and 12 without the fade, 2, 3, 0 and 3 with it; what
    // is left are sweeps at the note starts, no bin of 150 Hz holds more than 5 percent of the frames. (The power of the sample
    // differences, the first measure here, also counts the plain brightness of the open filter: 0.58 with no tone at all.)
    // The last line has the knobs of the peak of "Awake": there the cutoff asked for stays within half an octave over the top, and
    // a fade that began half an octave over left the parked tone: 5 frames between 8 and 14 kHz without a fade, 3 with that one, 0 now.
    // Measured from 10 kHz on: a sweep that passes 8045 Hz in one frame is in every version of the core, with or without a fade.
    const N = 1024, window = Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    const wave = Array.from({ length: N }, (_, i) => [Math.cos((2 * Math.PI * i) / N), Math.sin((2 * Math.PI * i) / N)]);
    const toneShare = (samples: number[], lowest = 3000) => {
      const frames: { power: number; tone: boolean }[] = [];
      for (let from = 0; from + N <= samples.length; from += N) {
        let power = 0, top = 0, high = 0;
        for (let k = 1; k < N / 2; k++) {
          let re = 0, im = 0;
          for (let i = 0; i < N; i++) { const x = samples[from + i] * window[i], [c, s] = wave[(k * i) % N]; re += x * c; im += x * s; }
          const p = re * re + im * im, hertz = (k * MIX_RATE) / N;
          power += p; top = Math.max(top, p);
          if (hertz >= lowest && hertz < 14000) high = Math.max(high, p);
        }
        frames.push({ power, tone: high * 16 > top });
      }
      const loud = frames.filter((f) => f.power > Math.max(...frames.map((g) => g.power)) / 100);
      return loud.filter((f) => f.tone).length / loud.length;
    };
    for (const [oversampling, drive, resonance, decay] of [[1, 0, 240, 255], [0, 0, 240, 255], [1, 200, 240, 255], [1, 200, 255, 70]]) {
      const v = acid({ cutoff: 255, resonance, envelope: 255, decay, accent: 250, drive, oversampling });
      const notes = Array.from({ length: 8 }, (_, i) => ({ block: i * 112, note: [33, 33, 45, 40][i % 4], accent: i % 3 === 0 }));
      const [left] = acidModel(v, notes, 896);
      expect(acidLine(v, notes, 120), `the core, oversampling ${oversampling}, drive ${drive}`).toEqual(acidModel(v, notes, 120)); // as far as one run of the core reaches
      expect(toneShare(left), `oversampling ${oversampling}, drive ${drive}`).toBeLessThan(0.3);
      if (decay === 70) expect(toneShare(left, 10000), 'the peak of Awake').toBe(0);
    }
  });

  it('a plain short note does not turn loud and dull when the envelope opens the filter past its top', () => {
    // Owner 2026-12-26 on Awake, 0:24 to 0:26: from bar 13 on the plain notes jumped up 6 dB and turned from bright to a dull bass.
    // The cure of the whistle took the feedback of the ladder to none over the table's top; feedback also holds the notes' lows down.
    // One note at the knobs of bars 12, 13.14 and 14 of Awake, on the 68k core. Level against envelope 212: 11 to 15 dB up with that
    // cure (5 and 7 dB with Awake's Grit on top), 0.7 to 3.3 dB down now. Without any fade it is level, with the whistle.
    for (const drive of [0, 200]) {
      const level = (envelope: number, decay: number) => {
        const [left] = acidModel(acid({ cutoff: 255, resonance: 240, envelope, decay, accent: 200, drive, oversampling: 1 }), [{ block: 0, note: 32 }], 109);
        return 20 * Math.log10(Math.hypot(...left));
      };
      const before = level(212, 172);
      for (const [envelope, decay] of [[236, 190], [255, 200]]) {
        expect(level(envelope, decay) - before, `drive ${drive}, envelope ${envelope}`).toBeLessThan(2);
        expect(level(envelope, decay) - before, `drive ${drive}, envelope ${envelope}`).toBeGreaterThan(-6);
      }
    }
  });

  // Against DB303 (cutoff 0.35, resonance 0.85, envelope 0.6, decay 0.3, accent 0.7), measured offline 2026-12-24.
  describe('the acid voice moves like a 303', () => {
    const RATE = 28604, SLICES_60_MS = 54;
    const SQUELCH: AcidPatch = { cutoff: 112, resonance: 215, envelope: 112, decay: 65, accent: 200, slide: 20, drive: 140 };
    /** Cutoff in Hz (the place in tab_acid that has the step of the first stage, 16 rows per octave) and pitch in Hz of the voice, `slices` after the last call. */
    const state = (v: Voice, calls: number[][], slices: number) => {
      const { ram } = run(song([v], SLICE), [init(), ...calls, ...times(slices, block())]);
      const at = WORK + VOICES, steps = tableOf('tab_acid').filter((_, i) => i % 5 === 0), now = ram.readUInt32BE(at + HV.acidStep);
      const row = steps.findIndex((s) => s >= now);
      return {
        cutoff: 200 * 2 ** ((row - (row && (steps[row] - now) / (steps[row] - steps[row - 1]))) / 16),
        pitch: (ram.readUInt32BE(at + HV.step) / 2 ** 32) * RATE,
      };
    };
    const octaves = (a: number, b: number) => Math.log2(a / b);
    const hz = (note: number) => 440 * 2 ** ((note - 58) / 12);
    /** Highest harmonic over the fundamental in dB, one period from `ms` on. */
    const peak = (samples: number[], ms: number, f: number) => {
      const from = Math.round((ms / 1000) * RATE), n = Math.round(RATE / f);
      const harmonic = (h: number) => {
        let re = 0, im = 0;
        for (let i = 0; i < n; i++) { re += samples[from + i] * Math.cos((2 * Math.PI * h * i) / n); im += samples[from + i] * Math.sin((2 * Math.PI * h * i) / n); }
        return h * Math.hypot(re, im); // a saw falls with the number of the harmonic
      };
      const all = Array.from({ length: Math.floor(5000 / f) }, (_, i) => harmonic(i + 1));
      return 20 * Math.log10(Math.max(...all.slice(2)) / all[0]);
    };

    it('every note is in tune, and a slide arrives within a short step', () => {
      for (const note of [22, 25, 29, 34, 46]) expect(Math.abs(1200 * octaves(state(acid(SQUELCH), [acidCall({ block: 0, note })], 4).pitch, hz(note))), `note ${note}`).toBeLessThan(5);
      const slid = (slices: number) => 12 * octaves(state(acid(SQUELCH), [acidCall({ block: 0, note: 22 }), ...times(20, block()), acidCall({ block: 0, note: 34, slide: true })], slices).pitch, hz(22));
      expect(slid(18)).toBeGreaterThan(8); // 20 ms; DB303 is at 9.5 semitones
      expect(slid(18)).toBeLessThan(11);
      expect(Math.abs(12 - slid(SLICES_60_MS + 5))).toBeLessThan(0.1);
    });

    it('the cutoff falls an octave within a short note, fast first and then slower', () => {
      const cutoff = (slices: number) => state(acid(SQUELCH), [acidCall({ block: 0, note: 22 })], slices).cutoff;
      const [start, middle, end] = [cutoff(1), cutoff(SLICES_60_MS), cutoff(2 * SLICES_60_MS)];
      expect(octaves(start, middle)).toBeGreaterThan(1);
      expect(octaves(start, middle)).toBeGreaterThan(1.3 * octaves(middle, end));
    });

    it('the resonance peak stands during the whole sweep, also of an accent', () => {
      for (const accent of [false, true]) {
        const [left] = acidLine(acid(SQUELCH), [{ block: 0, note: 34, accent }], 100);
        // DB303 has 14 dB at the start of a note and 8 at 40 ms of an accent
        for (const ms of [10, 25, 40, 60, 80]) expect(peak(left, ms, hz(34)), `accent ${accent}, ${ms} ms`).toBeGreaterThan(8);
      }
    });

    it('a note is at its level in its first period, as the free running oscillator of the 303 has it', () => {
      // DB303 is within 0.5 dB. From phase 0 the first jump of the saw came a whole period late: 5.7 dB short, 2.5 with the square.
      for (const wave of [SAW, PULSE]) for (const note of [33, 41]) {
        const [left] = acidLine(acid({ ...SQUELCH, wave }), [{ block: 0, note }], 60), n = Math.round(RATE / hz(note));
        const level = (period: number) => {
          const x = left.slice(period * n, (period + 1) * n), mean = x.reduce((a, b) => a + b, 0) / n;
          return Math.hypot(...x.map((v) => v - mean));
        };
        expect(20 * Math.log10(level(0) / level(3)), `wave ${wave}, note ${note}`).toBeGreaterThan(-1.5);
      }
    });

    it('accents close to each other climb, and a plain note later does not', () => {
      const line = (accents: number, last: boolean, rest = 0) => state(acid(SQUELCH),
        [...Array.from({ length: accents }, () => [acidCall({ block: 0, note: 22, accent: true }), ...times(40, block())]).flat(), ...times(rest, block()), acidCall({ block: 0, note: 22, accent: last })], 18).cutoff;
      expect(line(1, true)).toBeGreaterThan(line(0, true));
      expect(line(3, true)).toBeGreaterThan(line(0, true) * 1.05);
      expect(line(3, true)).toBeLessThan(line(0, true) * 2);
      expect(octaves(line(3, false, 900), line(0, false))).toBeCloseTo(0, 1);
    });
  });

  /** The left output as signed 14-bit levels. */
  const levels = (out: number[][]) => out[0].map((v, i) => ((v << 24) >> 24) * 64 + out[2][i]);

  it('a constant passes the open low pass and keeps its level', () => {
    const { out } = mix([{ sample: [100], loop: 1, patch: { switches: 2 } }]);
    for (const v of levels(out).slice(60)) expect(Math.abs(v - 6400)).toBeLessThanOrEqual(1);
  });

  it('a filtered sample that ends is silent from there on', () => {
    const { out } = mix([{ sample: [100, 100, 100, 100], loop: 0, pan: 0, patch: { switches: 2 } }]);
    expect(Math.max(...levels(out).slice(0, 5))).toBeGreaterThan(6000);
    for (const v of levels(out).slice(64)) expect(Math.abs(v)).toBeLessThanOrEqual(1); // rounding
  });

  it('no filter setting can leave the room of the post loops', () => {
    const damping = tableOf('tab_damping'), cutoffs = tableOf('tab_cutoff');
    expect(cutoffs.length).toBe(TOP + 2);
    cutoffs.forEach((g, i) => expect(Math.abs(g - 2 ** 24 * tangent(i)), `position ${i}`).toBeLessThan(1));
    for (const type of [LOW, BAND, HIGH]) for (const r of [0, 128, 255]) for (let at = 0; at <= TOP; at += at < 255 ? 5 : 1) {
      expect(dampingAt(type, r, 0)).toBe(damping[type * 256 + r]);
      // the sum of the impulse response's magnitudes is the largest gain any input can get
      const g = tangent(at), k = dampingAt(type, r, at) / 256, a = g / (1 + g * (g + k));
      let s1 = 0, s2 = 0, sum = 0;
      for (let i = 0; i < 4000; i++) {
        const x = i ? 0 : 1, band = s1 + a * (x - s2 - (g + k) * s1), low = s2 + g * band;
        sum += Math.abs([low, band, x - low - k * band][type]);
        [s1, s2] = [2 * band - s1, low + g * band];
      }
      expect(sum, `type ${type} resonance ${r} position ${at}`).toBeLessThanOrEqual(4);
    }
  });

  it('the filter equals the model at every cutoff, also wide open with full resonance', () => {
    // full-scale squares near the resonance push it hardest
    for (const type of [LOW, BAND, HIGH]) for (const cutoff of [0, 60, 140, 232, 233, 250, 255]) for (const resonance of [0, 255]) {
      for (const half of [1, 2, 9, 60]) {
        const v: Voice = { sample: [...Array<number>(half).fill(127), ...Array<number>(half).fill(-128)], loop: 2 * half, patch: { switches: 2, type, cutoff, resonance } };
        expect(mix([v]).out, `type ${type}, cutoff ${cutoff}, resonance ${resonance}, ${half}`).toEqual(model(v, sampleSource(v, 65536)));
      }
    }
  });

  it('the resonance peak opens to 12 kHz and stands where the cutoff says', () => {
    // one impulse through the band pass at full resonance: the strongest line of the first block
    const peak = (cutoff: number) => {
      const ring = levels(mix([{ sample: [127, 0], loop: 1, patch: { switches: 2, type: BAND, cutoff, resonance: 255 } }]).out);
      const size = (hz: number) => {
        let re = 0, im = 0;
        ring.forEach((v, i) => { re += v * Math.cos((2 * Math.PI * hz * i) / MIX_RATE); im += v * Math.sin((2 * Math.PI * hz * i) / MIX_RATE); });
        return Math.hypot(re, im);
      };
      let best = 0, most = 0;
      for (let hz = 100; hz < MIX_RATE / 2; hz *= 1.005) if (size(hz) > most) [best, most] = [hz, size(hz)];
      return best;
    };
    for (const cutoff of [160, 200, 232, 245, 255]) {
      const wanted = positionHz(filterPosition(cutoff));
      expect(Math.abs(1200 * Math.log2(peak(cutoff) / wanted)), `cutoff ${cutoff}, ${wanted} Hz`).toBeLessThan(40);
    }
    expect(peak(255)).toBeGreaterThan(11_500);
  });

  /** The voice record after each of `slices`, from one run per point. */
  const records = <T>(v: Voice, slices: number[], read: (ram: Buffer, at: number) => T) => slices.map((n) =>
    read(run(song([v], SLICE), [init(), noteOn(0, 1, v.note ?? BASE), ...times(n, block())]).ram, WORK + VOICES));
  const cents = (hz: number[]) => hz.slice(1).map((x, i) => Math.abs(1200 * Math.log2(x / hz[i])));

  it('a slow filter sweep moves in every slice, and never by a step the ear can hear', () => {
    const slices = Array.from({ length: 60 }, (_, i) => 20 + i);
    for (const cutoff of [20, 120]) {
      const sweep = records({ ...known, patch: { switches: 2, cutoff, filterEnvelope: 60, filterDecay: 90, filterSustain: 0 } }, slices, filterHz);
      expect(new Set(sweep).size, `from ${cutoff}`).toBe(slices.length);
      expect(Math.max(...cents(sweep)), `from ${cutoff}`).toBeLessThan(6);
    }
    const ladder = records(acid({ cutoff: 40, envelope: 60, decay: 120, resonance: 200 }), slices, (ram, at) => ram.readUInt32BE(at + HV.acidStep));
    expect(new Set(ladder).size).toBe(slices.length);
    expect(Math.max(...cents(ladder))).toBeLessThan(10);
  });

  it('a jump of the cutoff is spread over a slice in four parts', () => {
    // a square LFO of depth 32: 32 steps up less 1/256, then 32 down
    const wave = [0, 90, 127, 90, 0, -90, -128, -90], jump = { switches: 2, resonance: 200, lfoShape: 3, lfoRate: 255, lfoCutoff: 32 };
    for (const type of [LOW, BAND, HIGH]) for (const cutoff of [100, 190]) {
      const v: Voice = { sample: wave, loop: 8, patch: { ...jump, type, cutoff } };
      const up = records(v, [...Array(17).keys()].map((n) => n + 1), filterHz).filter((hz) => hz > positionHz(cutoff)).length;
      expect(up).toBeGreaterThan(2);
      const positions = Array.from({ length: Math.ceil(BLOCK / SLICE) }, (_, i) => cutoff + (i < up ? 32 - 1 / 256 : -32));
      expect(mix([v]).out, `type ${type}, cutoff ${cutoff}`).toEqual(model(v, sampleSource(v, 65536), positions));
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
    const steps = (hz: number) => 255 + 32 * Math.log2(2 * Math.sin((Math.PI * hz) / MIX_RATE)); // up to 255
    const cutoff = (patch: Patch, note = BASE) => steps(after({ ...known, note, patch: { switches: 2, cutoff: 100, ...patch } }, 5).frequency);
    expect(cutoff({})).toBeCloseTo(100, 1);
    expect(cutoff({ filterEnvelope: 64 })).toBeCloseTo(228, 1);
    expect(cutoff({ filterEnvelope: -64 })).toBeCloseTo(0, 1);
    expect(after({ ...known, patch: { switches: 2, cutoff: 200, filterEnvelope: 127 } }, 5).frequency).toBeCloseTo(positionHz(TOP), -1);
    expect(cutoff({ follow: 255 }, BASE + 12)).toBeCloseTo(132, 1);
    expect(cutoff({ follow: 255 }, BASE - 12)).toBeCloseTo(68, 1);
    expect(cutoff({ lfoShape: 3, lfoRate: 255, lfoCutoff: 32 })).toBeCloseTo(132, 1);
  });

  it('refuses notes it cannot play and keeps the registers', () => {
    const none: Voice[] = [known, { ...known, kind: 4 }, { ...known, rate: 0 }, { ...known, sample: [], loop: 0 }];
    const calls = [[4, 1, BASE], [0, 0, BASE], [0, 5, BASE], [0, 1, 0], [0, 1, 97], [0, 2, BASE], [0, 3, BASE], [0, 4, BASE]];
    const r = run(song(none), [init(), ...calls.map(([t, i, n]) => noteOn(t, i, n)), noteOff(4), noteOn(0, 1, 96), noteOn(0, 0, 1), noteOff(0)]);
    expect(r.regs.slice(1).map((l) => l[0])).toEqual([...times(9, []).map(() => 'ffffffff'), '0', '0', '0']);
    for (const l of r.regs.slice(1)) {
      expect(l.slice(3, 8)).toEqual([3, 4, 5, 6, 7].map((n) => `d0d0d00${n}`));
      expect(l.slice(10)).toEqual(['0', '0', '0', 'a0a0a005', 'a0a0a006']);
    }
  });
});

// ------------------------------------------------------------------ the song layer

/** One cell: note, instrument, volume column, command with its two parameter bytes. */
type Cell = [note?: number, instrument?: number, volume?: number, command?: number, ...extras: number[]];
const OFF = 97;
const PLACE = { orders: 0x100, patterns: 0x140, effects: 0x180, cells: 0x3000 };
/** The public state's trace fields in the work memory, and the position part of a trace. */
const TRACE = 152, POSITION = 44, TRACES = 0x80000;
const saw = Array.from({ length: 1024 }, (_, i) => (i % 64) * 3 - 96);
const SAMPLE_VOICE: Voice = { sample: saw, loop: 1024 };
const ACID_VOICE: Voice = { sample: [0], loop: 0, acid: { cutoff: 128, decay: 64, slide: 40 } };
const SYNTH_VOICE: Voice = { sample: [0], loop: 0, synth: { wave1: SAW } };

/** `extras`: extra commands per cell, format version 2. */
interface Score { extras?: number; patterns: Cell[][][]; orders?: number[]; restart?: number; speed?: number; tempo?: number }

/** Memory with a playable song: patterns[p][row][track]. */
function scored(voices: Voice[], { patterns, orders = patterns.map((_, i) => i), restart = 0, speed = 4, tempo = SLICE, extras = 0 }: Score, length = SLICE): Buffer {
  const ram = song(voices, length);
  const f = ram.subarray(SONG);
  f.write('HYB1', 0, 'latin1');
  f.writeUInt16BE(extras ? 2 : 1, 0x04);
  f[0x0c] = 6;
  f[0x0d] = extras;
  [patterns.length, orders.length, restart].forEach((n, i) => f.writeUInt16BE(n, 0x12 + i * 2));
  f[0x18] = speed;
  f.writeUInt16BE(tempo, 0x1a);
  f.writeUInt32BE(PLACE.orders, 0x24);
  f.writeUInt32BE(PLACE.patterns, 0x28);
  f.writeUInt32BE(PLACE.effects, 0x30);
  f[PLACE.effects + 16] = 255;
  orders.forEach((o, i) => f.writeUInt16BE(o, PLACE.orders + i * 2));
  let at = PLACE.cells;
  patterns.forEach((rows, i) => {
    f.writeUInt32BE(at, PLACE.patterns + i * 8);
    f.writeUInt16BE(rows.length, PLACE.patterns + i * 8 + 4);
    for (const row of rows) for (let t = 0; t < voices.length; t++, at += 6 + extras * 4) {
      const [note = 0, instrument = 0, volume = 0, command = 0, ...more] = row[t] ?? [];
      f.set([note, instrument, volume, command >> 16, command >> 8 & 255, command & 255, ...more.flatMap((c) => [c >> 16, 0, c >> 8 & 255, c & 255])], at);
    }
  });
  return ram;
}

/** The same as a file that passes the validator. */
function file(voices: Voice[], score: Score): Buffer {
  const f = Buffer.from(scored(voices, score, BLOCK).subarray(SONG, SONG + SAMPLE - SONG + voices.length * 1025));
  voices.forEach((v, i) => { if (v.acid || v.synth) { const at = 0x200 + i * 24; f.fill(0, at + 2, at + 4); f.fill(0, at + 8, at + 24); } });
  f.writeUInt32BE(f.length, 0x38);
  return f;
}

/** Play blocks and read the state after each tick, before its samples are mixed. */
function play(ram: Buffer, voices: number, ticks: number, calls: number[][] = times(ticks, block())) {
  const start = run(ram, [init()]).ram;
  start.writeUInt32BE(TRACES, WORK + TRACE);
  start.writeUInt32BE(ticks, WORK + TRACE + 4);
  const r = run(start, calls);
  const size = POSITION + voices * VOICE_SIZE;
  const played = ticks - r.ram.readUInt32BE(WORK + TRACE + 4);
  const states = Array.from({ length: played }, (_, i) => {
    const s = r.ram.subarray(TRACES + i * size, TRACES + (i + 1) * size);
    return {
      order: s.readUInt16BE(0), row: s.readUInt16BE(2), tick: s.readUInt16BE(4), speed: s.readUInt16BE(6), tempo: s.readUInt16BE(8),
      effects: [...s.subarray(12, 44)],
      voices: Array.from({ length: voices }, (_v, t) => {
        const v = s.subarray(POSITION + t * VOICE_SIZE);
        return {
          on: v.readUInt16BE(0), note: v.readUInt16BE(2), pan: v.readUInt16BE(14), pos: v.readUInt32BE(20), stage: v.readUInt16BE(52),
          kind: v.readUInt16BE(72), accent: v.readUInt16BE(82), instrument: v.readUInt16BE(114), volume: v.readUInt16BE(132), period: v.readUInt16BE(320),
          slide: v.readInt16BE(134), bend: v.readInt16BE(136), patch: [...v.subarray(140, 188)],
        };
      }),
    };
  });
  return { states, ...r };
}
/** One track, one pattern: the voice at every tick. */
const line = (voice: Voice, cells: Cell[], ticks: number, score: Partial<Score> = {}) =>
  play(scored([voice], { patterns: [cells.map((c) => [c])], ...score }), 1, ticks).states.map((s) => s.voices[0]);

describe.skipIf(!TOOLS)('Amiga hybrid core: song layer', () => {
  // [period, volume, period Paula sounds] on every tick, printed by pt2-replayer-wasm/src/pt2_replayer.c for the same cells at speed 3.
  it('slides, vibrato and their memory do on every tick what ProTracker does', () => {
    const cells: Cell[] = [[49, 1, 41], [0, 0, 0, 0x170004], [0, 0, 0, 0x130005], [0, 0, 0, 0x140009], [52, 0, 0, 0x150014], [0, 0, 0, 0x150000],
      [0, 0, 0, 0x16008f], [0, 0, 0, 0x16000a], [0, 0, 0, 0x190030], [47, 0, 0, 0x150007], [0, 0, 0, 0x180002], [0, 0, 0, 0x160000], [0, 0, 0, 0x160000]];
    const reference = [
      [428, 40, 428], [428, 40, 428], [428, 40, 428], [428, 40, 428], [428, 36, 428], [428, 32, 428], [428, 32, 428], [423, 32, 423], [418, 32, 418],
      [418, 32, 418], [427, 32, 427], [436, 32, 436], [436, 32, 436], [416, 32, 416], [396, 32, 396], [396, 32, 396], [376, 32, 376], [360, 32, 360],
      [360, 32, 360], [360, 32, 360], [360, 32, 381], [360, 32, 360], [360, 32, 379], [360, 32, 374], [360, 32, 360], [360, 35, 360], [360, 38, 346],
      [360, 38, 360], [367, 38, 367], [374, 38, 374], [374, 38, 374], [381, 36, 381], [388, 34, 388], [388, 34, 388], [388, 34, 369], [388, 34, 374],
      [388, 34, 388], [388, 34, 388], [388, 34, 402]];
    const ram = scored([SAMPLE_VOICE], { patterns: [cells.map((c) => [c])], speed: 3 });
    ram.writeUInt16BE(4, SONG + 0x06);
    const played = play(ram, 1, reference.length).states.map((s) => s.voices[0]);
    expect(played.map((v) => [v.period, v.volume])).toEqual(reference.map(([p, v]) => [p, v]));
    expect(played.map((v) => v.note * 64 + v.slide + v.bend)).toEqual(reference.map(([, , p]) => Math.round(BASE * 64 + 768 * Math.log2(428 / p))));
  });

  it('a pattern loop repeats its rows as often as it says, each track with its own mark and count', () => {
    const rows: Cell[][] = Array.from({ length: 6 }, () => [[], []]);
    rows[1][0] = [0, 0, 0, 0x1a0000];
    rows[2][0] = [0, 0, 0, 0x1a0002];
    rows[3][1] = [0, 0, 0, 0x1a0000];
    rows[4][1] = [0, 0, 0, 0x1a0001];
    const { states } = play(scored([SAMPLE_VOICE, SAMPLE_VOICE], { patterns: [rows], speed: 1 }), 2, 13);
    expect(states.map((s) => s.row)).toEqual([0, 1, 2, 1, 2, 1, 2, 3, 4, 3, 4, 5, 0]);
  });

  it('plays the order list to its end, goes on at the restart position, and ticks on exact samples', () => {
    const empty: Cell[][] = [[], []];
    const ram = scored([SAMPLE_VOICE], { patterns: [empty, [[]]], orders: [1, 0, 1], restart: 1, speed: 2, tempo: 100 }, BLOCK);
    const { states } = play(ram, 1, 99, [block(), block()]);
    expect(states.length).toBe(12); // samples 0, 100, ... 1100 of 1144
    expect(states.map((s) => [s.order, s.row, s.tick].join(' '))).toEqual(
      ['0 0 0', '0 0 1', '1 0 0', '1 0 1', '1 1 0', '1 1 1', '2 0 0', '2 0 1', '1 0 0', '1 0 1', '1 1 0', '1 1 1']);
  });

  it('a tick on a sample that is not a multiple of 4 leaves no gap and no old bytes in the output', () => {
    const played = (tempo: number) => {
      const ram = scored([{ sample: saw.map((x) => x || 1), loop: 1024 }], { patterns: [[[[49, 1]], [], [], [], []]], tempo, speed: 255 }, BLOCK);
      const start = run(ram, [init()]).ram;
      for (const o of OUT) start.fill(GUARD, o, o + 2 * BLOCK + 4);
      const after = run(start, [0, 1].map((b) => [0x1000 + ENTRY.mixBlock, WORK, ...OUT.map((o) => o + b * BLOCK)])).ram;
      return OUT.map((o) => [...after.subarray(o, o + 2 * BLOCK + 4)]);
    };
    const even = played(288);
    expect(even[0].slice(2 * BLOCK)).toEqual([GUARD, GUARD, GUARD, GUARD]);
    for (const tempo of [286, 33, 7, 3, 2, 1]) expect(played(tempo), `tempo ${tempo}`).toEqual(even);
  });

  it('jump and break, alone and in one row; a break row the pattern does not have is row 0', () => {
    const rows = (n: number, first: Cell[]) => [first, ...Array.from({ length: n - 1 }, (): Cell[] => [])];
    const path = (patterns: Cell[][][]) => play(scored([SAMPLE_VOICE, SAMPLE_VOICE], { patterns, speed: 1 }), 2, 4)
      .states.map((s) => `${s.order}:${s.row}`);
    expect(path([rows(4, [[0, 0, 0, 0x0b0002]]), rows(4, []), rows(4, [])])).toEqual(['0:0', '2:0', '2:1', '2:2']);
    expect(path([rows(4, [[0, 0, 0, 0x0c0002]]), rows(4, []), rows(4, [])])).toEqual(['0:0', '1:2', '1:3', '2:0']);
    expect(path([rows(4, [[0, 0, 0, 0x0b0002], [0, 0, 0, 0x0c0003]]), rows(4, []), rows(4, [])])).toEqual(['0:0', '2:3', '0:0', '2:3']);
    expect(path([rows(4, [[0, 0, 0, 0x0c0009]]), rows(4, []), rows(4, [])])).toEqual(['0:0', '1:0', '1:1', '1:2']);
  });

  it('speed and tempo act from their own row on', () => {
    const { states } = play(scored([SAMPLE_VOICE], { patterns: [[[[0, 0, 0, 0x0d0002]], [[0, 0, 0, 0x0e0140]]]] }), 1, 5, times(12, block()));
    expect(states.map((s) => [s.row, s.tick, s.speed, s.tempo])).toEqual([[0, 0, 2, 32], [0, 1, 2, 32], [1, 0, 2, 320]]);
  });

  it('slides the pitch up, down and to a note, on every tick', () => {
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x010040]], 4).map((v) => v.slide)).toEqual([64, 128, 192, 256]);
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x020140]], 4).map((v) => v.slide)).toEqual([-320, -640, -960, -1280]);
    const far = line(SAMPLE_VOICE, [[49, 1, 0, 0x01ffff]], 2);
    expect(far.map((v) => v.slide)).toEqual([6144, 6144]);
    const to = line(SAMPLE_VOICE, [[49, 1], [51, 1, 0, 0x030030]], 8);
    expect(to.map((v) => [v.note, v.slide])).toEqual([[49, 0], [49, 0], [49, 0], [49, 0], [51, -80], [51, -32], [51, 0], [51, 0]]);
    expect(to[4].pos).toBeGreaterThan(to[3].pos); // not retriggered
    expect(line(SAMPLE_VOICE, [[49, 0, 0, 0x030030], [49, 1, 0, 0x030030]], 5).map((v) => v.on)).toEqual([0, 0, 0, 0, 1]); // nothing to slide from
  });

  it('vibrato and arpeggio bend one tick at a time', () => {
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x044020], []], 5).map((v) => v.bend)).toEqual([0, 31, 0, -32, 0]);
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x050307], []], 5).map((v) => v.bend)).toEqual([0, 192, 448, 0, 0]);
  });

  it('a slide of an octave doubles the step, in all three kinds of voice', () => {
    for (const voice of [SAMPLE_VOICE, SYNTH_VOICE, ACID_VOICE]) {
      const step = (command: number) => {
        const { ram } = play(scored([voice], { patterns: [[[[37, 1, 0, command]]]], speed: 9 }), 1, 1);
        return ram.readUInt32BE(WORK + VOICES + HV.step);
      };
      expect(step(0x010300) / step(0)).toBeCloseTo(2, 3);
    }
  });

  it('volume column, volume slide and pan', () => {
    expect(line(SAMPLE_VOICE, [[49, 1, 11, 0x060200], [0, 0, 0, 0x060030], [0, 1]], 9).map((v) => v.volume)).toEqual([12, 14, 16, 18, 0, 0, 0, 0, 64]);
    expect(line(SAMPLE_VOICE, [[49, 1, 64, 0x060200]], 2).map((v) => v.volume)).toEqual([64, 64]);
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x070020]], 1)[0].pan).toBe(0x20);
    const gain = (volume: number) => play(scored([SAMPLE_VOICE], { patterns: [[[[49, 1, volume]]]] }), 1, 1).ram.readUInt16BE(WORK + VOICES + HV.gainl);
    expect(gain(65)).toBe(gain(0));
    expect(gain(33) / gain(0)).toBeCloseTo(0.5, 2);
    expect(gain(1)).toBe(0);
  });

  it('cuts, delays and releases a note', () => {
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x080002]], 4).map((v) => v.on)).toEqual([1, 1, 0, 0]);
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x090002]], 4).map((v) => v.on)).toEqual([0, 0, 1, 1]);
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x090004]], 4).map((v) => v.on)).toEqual([0, 0, 0, 0]);
    const [held, released] = [line(SAMPLE_VOICE, [[49, 1], []], 5), line(SAMPLE_VOICE, [[49, 1], [OFF]], 5)].map((l) => l[4].stage);
    expect(held).not.toBe(4);
    expect(released).toBe(4); // the release stage
  });

  it('starts inside the sample, never behind its end', () => {
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x0a0002]], 1)[0].pos).toBe(512);
    expect(line(SAMPLE_VOICE, [[49, 1, 0, 0x0affff]], 1)[0].pos).toBe(1024);
    expect(line(SYNTH_VOICE, [[49, 1, 0, 0x0a0002]], 1)[0].pos).toBe(0);
  });

  it('steps the start of the sample from note to note', () => {
    const starts = (...commands: number[]) =>
      line(SAMPLE_VOICE, commands.map((c): Cell => [49, 1, 0, c]), commands.length * 2, { speed: 2 }).filter((_, tick) => tick % 2 === 0).map((v) => v.pos);
    expect(starts(0x1b0001, 0x1b0001, 0x1b0001, 0x1b0001, 0x1b0001), 'the sample has 4 places').toEqual([256, 512, 768, 0, 256]);
    expect(starts(0x1bffff, 0x1bffff, 0x1bffff, 0x1bffff, 0x1bffff)).toEqual([768, 512, 256, 0, 768]);
    expect(starts(0x0a0002, 0x1b0001, 0, 0x1b0000), 'from an offset; a note without the command is at the beginning and does not count').toEqual([512, 768, 0, 768]);
    expect(starts(0x1b7fff, 0x1b8000)).toEqual([0, 0]);
    expect(line({ ...SAMPLE_VOICE, loop: 0 }, [[49, 1, 0, 0x1bffff]], 1)[0].pos).toBe(768);
    expect(line(SYNTH_VOICE, [[49, 1, 0, 0x1b0001]], 1)[0].pos).toBe(0);
  });

  it('sets and slides working patch and effect bytes within their limits, and an instrument brings the patch back', () => {
    const cutoff = SYNTH.wave1 + 8; // byte 21 of the subtractive patch
    const swept = line(SYNTH_VOICE, [[49, 1, 0, 0x100000 | cutoff << 8 | 100], [0, 0, 0, 0x110000 | cutoff << 8 | 0xc0], [0, 1]], 9);
    expect(swept.map((v) => v.patch[cutoff])).toEqual([100, 100, 100, 100, 36, 0, 0, 0, 255]);
    expect(line(SYNTH_VOICE, [[49, 1, 0, 0x100dff]], 1)[0].patch[13]).toBe(12); // wave, the last wavetable
    expect(line(SYNTH_VOICE, [[49, 1, 0, 0x1030ff]], 1)[0].patch).toEqual(line(SYNTH_VOICE, [[49, 1]], 1)[0].patch); // no such number
    const { states, ram } = play(scored([SYNTH_VOICE], { patterns: [[[[0, 0, 0, 0x109040]]]] }), 1, 1);
    expect(states[0].effects[16]).toBe(0x40);
    expect(ram.readUInt32BE(WORK + 8)).toBe(0x40); // hs_master
  });

  it('an acid note takes accent and slide from its command', () => {
    const notes = line(ACID_VOICE, [[25, 1, 0, 0x120001], [30, 0, 0, 0x120002]], 5);
    expect(notes.map((v) => v.accent)).toEqual([1, 1, 1, 1, 0]);
    expect(notes[4].note).toBe(30);
  });

  it('runs a Slide in the second column beside another command in the first, on every tick', () => {
    const cutoff = SYNTH.wave1 + 8, set = 0x100000 | cutoff << 8 | 100, slide = 0x110000 | cutoff << 8 | 0xf6; // -10 per tick
    const rows = (extras: number, ...second: number[]) => line(SYNTH_VOICE, [[49, 1, 0, set], [0, 0, 0, 0x044020, ...second], [0, 0, 0, 0]], 12, { extras });
    const [alone, both, last] = [rows(0), rows(1, slide), rows(3, 0, 0, slide)];
    expect(alone.map((v) => v.patch[cutoff])).toEqual(Array(12).fill(100));
    expect(both.map((v) => v.patch[cutoff])).toEqual([100, 100, 100, 100, 90, 80, 70, 60, 60, 60, 60, 60]);
    expect(both.map((v) => v.bend)).toEqual(alone.map((v) => v.bend)); // the vibrato of the first column is still there
    expect(alone.some((v) => v.bend !== 0)).toBe(true);
    expect(last.map((v) => v.patch[cutoff])).toEqual(both.map((v) => v.patch[cutoff]));
    // Two tracks: the cells of the second one are found behind the extra commands of the first.
    const { states } = play(scored([SYNTH_VOICE, SYNTH_VOICE], { extras: 1, patterns: [[[[49, 1, 0, set, slide], [52, 2, 0, set]]]] }), 2, 4);
    expect(states[3].voices.map((v) => [v.note, v.patch[cutoff]])).toEqual([[49, 60], [52, 100]]);
  });

  it('a Set, Pan, Offset or Step in an extra column acts on the tick of the Note Delay beside it', () => {
    const cutoff = SYNTH.wave1 + 8, set = 0x100000 | cutoff << 8 | 100;
    const delayed = line(SYNTH_VOICE, [[49, 1, 0, 0x090002, set]], 4, { extras: 1 });
    expect(delayed.map((v) => v.on)).toEqual([0, 0, 1, 1]);
    expect(delayed.slice(2).map((v) => v.patch[cutoff])).toEqual([100, 100]);
    const beside = (extra: number) => line(SAMPLE_VOICE, [[49, 1, 0, 0x090002, extra]], 4, { extras: 1 })[2];
    expect(beside(0x070020).pan).toBe(0x20);
    expect(beside(0x0a0002).pos).toBe(512);
    // A Step goes on from the last start, here that of the row before; without the delay it does the same.
    const step = (first: number) => line(SAMPLE_VOICE, [[49, 1, 0, 0x0a0001], [49, 1, 0, first, 0x1b0001]], 8, { extras: 1 });
    expect(step(0x090002)[6].pos).toBe(step(0)[4].pos);
    // Without a Note Delay they act on the first tick.
    expect(line(SYNTH_VOICE, [[49, 1, 0, 0, set]], 4, { extras: 1 }).map((v) => v.patch[cutoff])).toEqual([100, 100, 100, 100]);
  });

  it('finds the accent and slide of an acid note in an extra column', () => {
    const cutoff = 0x110000 | 1 << 8 | 1;
    const notes = line(ACID_VOICE, [[25, 1, 0, cutoff, 0, 0x120001], [30, 0, 0, cutoff, 0x120002], [30, 0, 0, 0x120000, 0x120001, 0x120002]], 9, { extras: 2 });
    const plain = line(ACID_VOICE, [[25, 1, 0, 0x120001], [30, 0, 0, 0x120002], [30, 0, 0, 0x120003]], 9);
    for (const key of ['on', 'note', 'accent', 'stage'] as const) expect(notes.map((v) => v[key]), key).toEqual(plain.map((v) => v[key]));
  });

  it('an instrument without a note keeps its own note sounding and ends that of another', () => {
    const cells = (instrument: number): Cell[][] => [[[49, 1]], [[0, instrument]]];
    const last = (instrument: number) => play(scored([SAMPLE_VOICE, SYNTH_VOICE], { patterns: [cells(instrument)] }), 2, 5).states[4].voices[0];
    expect(last(1)).toMatchObject({ on: 1, instrument: 1, kind: 1 });
    expect(last(2)).toMatchObject({ on: 0, instrument: 2, kind: 2 });
  });

  it('an instrument of a kind that does not exist stays silent instead of playing the one before', () => {
    const unknown: Voice = { sample: [0], loop: 0, kind: 4 };
    const { states } = play(scored([SAMPLE_VOICE, unknown], { patterns: [[[[49, 1]], [[49, 2]]]] }), 2, 5);
    expect(states[4].voices[0]).toMatchObject({ on: 0, kind: 0 });
  });

  it('hy_set_param and hy_set_pos', () => {
    const ram = scored([SYNTH_VOICE], { patterns: [[[[49, 1]], [], []], [[], []]], speed: 1 });
    const setParam = (track: number, number: number, value: number) => [0x1000 + ENTRY.setParam, WORK, 0, 0, 0, 0, track, number, value];
    const setPos = (order: number, row: number) => [0x1000 + ENTRY.setPos, WORK, 0, 0, 0, 0, order, row];
    const r = play(ram, 1, 9, [setParam(0, 21, 9), block(), setParam(0, 21, 9), setParam(1, 21, 9), setParam(0, 0x30, 9), setPos(1, 1), block(), setPos(2, 0), block()]);
    expect(r.regs.map((l) => l[0])).toEqual(['ffffffff', expect.any(String), '0', 'ffffffff', 'ffffffff', '0', expect.any(String), 'ffffffff', expect.any(String)]);
    expect(r.states.map((s) => [s.order, s.row, s.voices[0].patch[21], s.voices[0].on])).toEqual([[0, 0, 255, 1], [1, 1, 9, 1]]); // then it stopped
  });
});

/** The effects need more work memory than the other tests leave room for. */
const FX_WORK = 0x100000, FX_OUT = [0x180000, 0x1a0000, 0x1c0000, 0x1e0000];
/** Bits of the switches byte, and hs_* offsets of the sample counters: one per effect, then the send loop. */
const DELAY1 = 1, DELAY2 = 2, REVERB = 4, CHORUS = 8, SOFT_LIMIT = 16;
const RAN_EFFECTS = 0xa0, RAN_SEND = 0xb0;
const DELAY_BYTES = 0x20000, REVERB_BYTES = (4 * 2048 + 2 * 256) * 2 + 4096, CHORUS_BYTES = 2049 * 2 + 2;
/** Offsets in the effect block, plan section 9.5. */
const FX = { delay1: 0, delay2: 4, reverb: 8, chorus: 12, master: 16, knee: 17, width: 25, preDelay: 26 };
const IMPULSE: Voice = { sample: [100, 0, 0, 0, 0, 0, 0, 0], loop: 0 };

/** The two sides of `blocks` blocks of one voice through the effects, as 16-bit samples. */
function throughEffects(voice: Voice, switches: number, settings: Partial<Record<keyof typeof FX, number[]>>, blocks = 3,
  score: Partial<Score> = {}) {
  const ram = scored([voice], { patterns: [[[[49, 1]], [], [], []]], speed: 255, tempo: BLOCK, ...score }, BLOCK);
  ram[SONG + 0x19] = switches;
  for (const [name, bytes] of Object.entries(settings)) ram.set(bytes, SONG + PLACE.effects + FX[name as keyof typeof FX]);
  ram.fill(0xaa, FX_WORK, FX_OUT[0]);
  const r = run(ram, [[0x1000 + ENTRY.size, SONG], [0x1000 + ENTRY.init, SONG, FX_WORK],
    ...Array.from({ length: blocks }, (_, b) => [0x1000 + ENTRY.mixBlock, FX_WORK, ...FX_OUT.map((o) => o + b * BLOCK)])]);
  const side = (high: number, low: number) => Array.from({ length: blocks * BLOCK }, (_, i) =>
    r.ram.readInt8(FX_OUT[high] + i) * 256 + r.ram[FX_OUT[low] + i] * 4);
  const size = parseInt(r.regs[0][0], 16);
  return {
    size, left: side(0, 3), right: side(1, 2), untouched: r.ram.subarray(FX_WORK + size, FX_WORK + size + 64).every((b) => b === 0xaa),
    ran: [0, 1, 2, 3].map((e) => r.ram.readUInt32BE(FX_WORK + RAN_EFFECTS + e * 4)), sent: r.ram.readUInt32BE(FX_WORK + RAN_SEND),
  };
}
const heard = (samples: number[]) => samples.flatMap((v, i) => (v ? [[i, v]] : []));
const energy = (samples: number[]) => samples.reduce((n, v) => n + v * v, 0);
const EFFECTS = [
  { name: 'delay 1', bit: DELAY1, send: { delay1: 255 }, settings: { delay1: [1, 3, 128] } },
  { name: 'delay 2', bit: DELAY2, send: { delay2: 255 }, settings: { delay2: [2, 1, 64] } },
  { name: 'reverb', bit: REVERB, send: { reverb: 255 }, settings: { reverb: [0, 128, 60] } },
  { name: 'chorus', bit: CHORUS, send: { chorus: 255 }, settings: { chorus: [40, 100, 10] } },
];

describe.skipIf(!TOOLS)('Amiga hybrid core: sends and effects', () => {
  it('stereo width takes the sides away or leaves them, and the pre-delay moves the whole reverb', () => {
    const panned = { ...IMPULSE, patch: { pan: 40, reverb: 255 } };
    const plain = throughEffects(panned, 0, {});
    expect(plain.left).not.toEqual(plain.right);
    const mono = throughEffects(panned, 0, { width: [128] });
    expect(mono.left).toEqual(mono.right);
    expect(energy(mono.left)).toBeGreaterThan(0);
    const reverb = (preDelay: number) => throughEffects(panned, REVERB, { reverb: [0, 128, 60], preDelay: [preDelay] }, 40).left.slice(1);
    const [now, late] = [reverb(0), reverb(20)].map((side) => side.findIndex((v) => v !== 0));
    expect(now).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(now);
  });

  it('a delay repeats at exactly time x 128 samples, each side with its own time, and by the feedback ratio', () => {
    // The impulse is 100 x 256. The effects run at half rate: the first echo of a full send is the mean of two samples,
    // played twice, each further one feedback / 256 of it.
    const pairs = (...echoes: number[][]) => [[0, 25600], ...echoes.flatMap(([at, v]) => [[at, v], [at + 1, v]])];
    const first = throughEffects({ ...IMPULSE, patch: { delay1: 255 } }, DELAY1, { delay1: [1, 3, 128] });
    expect(heard(first.left).slice(0, 11)).toEqual(pairs([128, 12800], [256, 6400], [384, 3200], [512, 1600], [640, 800]));
    expect(heard(first.right).slice(0, 9)).toEqual(pairs([384, 12800], [768, 6400], [1152, 3200], [1536, 1600]));
    const second = throughEffects({ ...IMPULSE, patch: { delay2: 128 } }, DELAY2, { delay2: [255, 1, 64] }, 60);
    expect(heard(second.left)).toEqual(pairs([255 * 128, 6448])); // send 128 counts as 129 of 256; an echo is a multiple of 8
    expect(heard(second.right).slice(0, 7)).toEqual(pairs([128, 6448], [256, 1608], [384, 400]));
    for (const [name, bit] of [['delay1', DELAY1], ['delay2', DELAY2]] as const) {
      const at = (left: number, right: number) => throughEffects({ ...IMPULSE, patch: { [name]: 255 } }, bit, { [name]: [left, right, 128] });
      expect(at(0, 0), `${name}: time 0 counts as 1`).toEqual(at(1, 1));
    }
  });

  it('each effect sounds alone; switched off it takes no memory, runs no sample and the song sounds as without the send', () => {
    const dry = throughEffects(IMPULSE, 0, {});
    const none = VOICES + VOICE_SIZE;
    const memory = [DELAY_BYTES, DELAY_BYTES, REVERB_BYTES, CHORUS_BYTES];
    expect(dry.size).toBe(none);
    EFFECTS.forEach(({ name, bit, send, settings }, e) => {
      const voice = { ...IMPULSE, patch: send };
      const on = throughEffects(voice, bit, settings), off = throughEffects(voice, 31 - bit - SOFT_LIMIT, settings);
      expect(on.ran, name).toEqual([0, 1, 2, 3].map((k) => (k === e ? 3 * BLOCK : 0)));
      expect([on.size, on.untouched, off.untouched], name).toEqual([none + memory[e], true, true]);
      expect(energy(on.left) > energy(dry.left) && energy(on.right) > energy(dry.right), name).toBe(true);
      expect([off.ran[e], off.sent], name).toEqual([0, 0]);
      expect([off.left, off.right], name).toEqual([dry.left, dry.right]);
    });
  });

  it('every kind of voice reaches the delay as loud as it plays, and plays on unchanged', () => {
    const wave = Array.from({ length: 64 }, (_, i) => Math.round(100 * Math.sin(i * Math.PI / 32)));
    const sample = (switches: number): Voice => ({ sample: wave, loop: 64, patch: { switches, cutoff: 200, drive: 60 } });
    const synth = (switches: number): Voice => ({ sample: [0], loop: 0, synth: { wave1: SAW }, patch: { switches, cutoff: 200, drive: 60 } });
    const kinds: [string, Voice][] = [
      ...[0, 1, 2, 4, 6].map((sw): [string, Voice] => [`sample ${sw}`, sample(sw)]),
      ...[0, 2, 4, 6].map((sw): [string, Voice] => [`synth ${sw}`, synth(sw)]),
      ['acid', { sample: [0], loop: 0, acid: { cutoff: 150, resonance: 100, decay: 120, drive: 60 } }],
    ];
    for (const [name, voice] of kinds) {
      const patch = { ...voice.patch, volume: 60 };
      const settings = { delay1: [4, 8, 0] };
      const dry = throughEffects({ ...voice, patch }, DELAY1, settings, 2), wet = throughEffects({ ...voice, patch: { ...patch, delay1: 255 } }, DELAY1, settings, 2);
      expect(Math.max(...dry.left.map(Math.abs)), name).toBeGreaterThan(200); // the acid voice opens slowly: 268
      // the acid voice rounds its mono result in another place than its own output: at most one step of the 14 bits apart
      const apart = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
      expect(apart(wet.left.slice(0, 512), dry.left), name).toBeLessThanOrEqual(name === 'acid' ? 4 : 0);
      expect(apart(wet.right.slice(0, 1024), dry.right), name).toBeLessThanOrEqual(name === 'acid' ? 4 : 0);
      const echo = wet.left.slice(512).map((v, i) => v - dry.left[512 + i]);
      // at half rate: the mean of two samples, played twice
      const mean = echo.map((_, i) => (dry.left[i & ~1] + dry.left[i | 1]) / 2);
      const ratio = Math.sqrt(energy(echo) / energy(mean));
      expect(ratio, name).toBeCloseTo(1, 1);
      const off = echo.map((v, i) => Math.abs(v - ratio * mean[i]));
      expect(Math.max(...off), name).toBeLessThan(0.02 * Math.max(...dry.left) + 12);
    }
  });

  it('the reverb starts later with its size, rings longer with its decay and is duller with its damping', () => {
    const tail = (size: number, decay: number, damping: number, blocks = 20) => {
      const { left, right } = throughEffects({ ...IMPULSE, patch: { reverb: 255 } }, REVERB, { reverb: [size, decay, damping] }, blocks);
      return { left: left.slice(8), right: right.slice(8) };
    };
    const start = (samples: number[]) => samples.findIndex((v) => Math.abs(v) > 40) + 8;
    const small = tail(0, 128, 0), large = tail(255, 128, 0);
    expect(start(small.left)).toBe(360); // the shortest comb: 1447 / 8 at half rate
    expect(Math.abs(start(large.left) - 2 * 1447)).toBeLessThanOrEqual(16);
    expect(small.left).not.toEqual(small.right);
    const late = (t: { left: number[] }) => energy(t.left.slice(5 * BLOCK, 10 * BLOCK));
    expect(late(tail(0, 230, 0))).toBeGreaterThan(4 * late(tail(0, 30, 0)));
    // The first pass through a comb is not damped yet, so listen from the third block.
    const steps = (t: { left: number[] }) => {
      const late = t.left.slice(2 * BLOCK, 4 * BLOCK);
      return energy(late.slice(1).map((v, i) => v - late[i])) / energy(late);
    };
    expect(steps(tail(0, 200, 255))).toBeLessThan(0.5 * steps(tail(0, 200, 0)));
    expect(Math.max(...tail(0, 128, 0, 80).left.slice(60 * BLOCK).map(Math.abs))).toBeLessThan(328); // 1 % of full scale
  });

  it('the two taps of the chorus lie between the base delay and the depth, one up when the other is down', () => {
    const taps = (settings: number[]) => {
      // The note comes in the second row, when the taps have reached their places.
      const s = throughEffects({ ...IMPULSE, patch: { chorus: 255 } }, CHORUS, { chorus: settings }, 6,
        { patterns: [[[], [[49, 1]], [], []]], speed: 2 });
      return [s.left, s.right].map((side) => {
        const echo = side.slice(2 * BLOCK + 8);
        const sum = echo.reduce((n, v) => n + v, 0);
        return echo.reduce((n, v, i) => n + v * (i + 8), 0) / sum;
      });
    };
    expect(taps([0, 0, 10])).toEqual([42.5, 42.5]); // 2 + 4 x base, and the middle of a pair
    const [left, right] = taps([0, 100, 10]);
    expect(Math.abs(left - right)).toBeGreaterThan(20);
    expect(Math.abs(left + right - 2 * 42 - 200)).toBeLessThan(2);
    for (const tap of [left, right]) expect(tap > 41 && tap < 243).toBe(true);
  });

  it('a loud voice in an effect at full feedback stops at full scale instead of wrapping', () => {
    const loud: Voice = { sample: Array(64).fill(127), loop: 64 };
    for (const { name, bit, send } of EFFECTS) {
      const { left, right } = throughEffects({ ...loud, patch: send }, bit, { delay1: [1, 2, 255], delay2: [3, 1, 255], reverb: [0, 255, 0], chorus: [255, 255, 0] }, 60);
      expect(Math.min(...left.slice(-20 * BLOCK), ...right.slice(-20 * BLOCK)), name).toBeGreaterThan(30000);
    }
  });

  it('the soft limit bends a loud level and leaves a low one; without it the level clips', () => {
    const square: Voice = { sample: [...Array(32).fill(127), ...Array(32).fill(-128)], loop: 64 };
    const levels = (switches: number, volume: number) => [...new Set(throughEffects({ ...square, patch: { volume } }, switches, { knee: [0] }, 1).left)].sort((a, b) => a - b);
    expect(levels(0, 255)).toEqual([-32768, 32512]);
    // 8192 + 24575 x tanh((32512 - 8192) / 24575) and the same for -32768
    const bent = (v: number) => 8192 + 24575 * Math.tanh((v - 8192) / 24575);
    const [low, high] = levels(SOFT_LIMIT, 255);
    expect(Math.abs(high - bent(32512))).toBeLessThan(60);
    expect(Math.abs(-low - bent(32768))).toBeLessThan(60);
    expect(levels(SOFT_LIMIT, 60)).toEqual(levels(0, 60));
  });

  it('a song command moves an effect setting', () => {
    const { left } = throughEffects({ ...IMPULSE, patch: { delay1: 255 } }, DELAY1, { delay1: [1, 1, 0] }, 1, { patterns: [[[[49, 1, 0, 0x108003]]]] });
    expect(heard(left)).toEqual([[0, 25600], [384, 12800], [385, 12800]]); // half rate: the mean of two samples, played twice
  });

  it('delays and reverb sound the same however the ticks cut the block', () => {
    const played = (tempo: number) => {
      const { left, right } = throughEffects({ ...IMPULSE, patch: { delay1: 255, delay2: 90, reverb: 200 } }, DELAY1 + DELAY2 + REVERB,
        { delay1: [1, 3, 128], delay2: [2, 1, 200], reverb: [0, 200, 60] }, 4, { patterns: [[[[49, 1]], ...Array.from({ length: 63 }, (): Cell[] => [])]], tempo });
      return [left, right];
    };
    const even = played(BLOCK);
    for (const tempo of [286, 33, 7, 3, 1]) expect(played(tempo), `tempo ${tempo}`).toEqual(even);
  });
});

/** Header flags, and the two mix rates of plan section 5: Paula period and samples in a block. */
const FOUR = 1, CORRECTED = 2;
const RATES = [{ hertz: 28604, period: 124, length: 572 }, { hertz: 22030, period: 161, length: 440 }];
/** The bytes of the four Paula channels over `blocks` blocks of the song in `ram`, in one output mode. */
function paula(ram: Buffer, flags: number, blocks = 3, { period, length } = RATES[0]) {
  const own = Buffer.from(ram);
  own.writeUInt16BE(flags, SONG + 0x06);
  own.writeUInt16BE(period, SONG + 0x08);
  own.writeUInt16BE(length, SONG + 0x0a);
  for (const o of FX_OUT) own.fill(GUARD, o - 4, o + blocks * length + 4);
  const r = run(own, [[0x1000 + ENTRY.init, SONG, FX_WORK],
    ...Array.from({ length: blocks }, (_, b) => [0x1000 + ENTRY.mixBlock, FX_WORK, ...FX_OUT.map((o) => o + b * length)])]);
  for (const o of FX_OUT) for (const at of [o - 4, o + blocks * length]) expect([...r.ram.subarray(at, at + 4)]).toEqual(times(4, []).map(() => GUARD));
  return { channels: FX_OUT.map((o) => [...r.ram.subarray(o, o + blocks * length)]), sent: r.ram.readUInt32BE(FX_WORK + RAN_SEND) };
}
const held = (track: number, tracks: number): Cell[] => Array.from({ length: tracks }, (_, t): Cell => (t === track ? [49, t + 1] : []));
const together = (tracks: number): Score => ({ patterns: [[Array.from({ length: tracks }, (_, t): Cell => [49, t + 1]), [], [], []]], speed: 255, tempo: BLOCK });

describe.skipIf(!TOOLS)('Amiga hybrid core: output modes', () => {
  const wave = Array.from({ length: 64 }, (_, i) => Math.round(100 * Math.sin(i * Math.PI / 32)));
  const kinds: [string, Voice][] = [
    ...[0, 1, 4, 5].map((switches): [string, Voice] => [`sample ${switches}`, { sample: wave, loop: 64, patch: { switches, drive: 60 } }]),
    ...[LOW, BAND, HIGH].flatMap((type) => [2, 6].map((switches): [string, Voice] =>
      [`synth filter ${type} ${switches}`, { sample: [0], loop: 0, synth: { wave1: SAW }, patch: { switches, type, cutoff: 200, drive: 60 } }])),
    ...[0, 4].map((switches): [string, Voice] => [`synth ${switches}`, { sample: [0], loop: 0, synth: { wave1: SAW }, patch: { switches, drive: 200 } }]),
    ['acid', { sample: [0], loop: 0, acid: { cutoff: 150, resonance: 100, decay: 120, drive: 60 } }],
  ];

  it('four channels: every kind of voice, with and without a send, plays on the channel of its track and as in 14-bit', () => {
    kinds.forEach(([name, voice], i) => {
      for (const delay1 of [0, 255]) {
        const v = { ...voice, patch: { ...voice.patch, delay1 } }, channel = i % 4;
        const ram = (pan: number) => {
          const m = scored([{ ...v, pan }], together(1), BLOCK);
          m[SONG + 0x19] = DELAY1;
          m.set([255, 255, 0], SONG + PLACE.effects); // its echo comes after the last block here
          return m;
        };
        const stereo = paula(ram(128), 0), four = paula(ram(channel), FOUR);
        expect(new Set(stereo.channels[0]).size, name).toBeGreaterThan(5);
        expect(four.sent, name).toBe(delay1 ? 3 * BLOCK : 0);
        four.channels.forEach((bytes, c) => expect(bytes, `${name} send ${delay1} channel ${c}`).toEqual(c === channel ? stereo.channels[0] : bytes.map(() => 0)));
      }
    });
  });

  it('four channels: voices on different channels do not touch each other, voices on one channel add up', () => {
    const voices = [0, 1, 2, 3].map((pan): Voice => ({ ...kinds[[0, 4, 10, 12][pan]][1], pan }));
    const all = paula(scored(voices, together(4), BLOCK), FOUR).channels;
    voices.forEach((_, t) => {
      const alone = paula(scored(voices, { ...together(4), patterns: [[held(t, 4), [], [], []]] }, BLOCK), FOUR).channels;
      expect(alone.map((bytes) => bytes.some(Boolean))).toEqual([0, 1, 2, 3].map((c) => c === t));
      expect(alone[t]).toEqual(all[t]);
    });
    const quarter: Voice = { sample: wave.map((v) => v & ~3), loop: 64, pan: 2, patch: { volume: 128 } };
    const loud = paula(scored([quarter, quarter], together(2), BLOCK), FOUR).channels[2].map((b) => (b << 24) >> 24);
    const one = paula(scored([quarter], together(1), BLOCK), FOUR).channels[2].map((b) => (b << 24) >> 24);
    loud.forEach((v, i) => expect(Math.abs(v - 2 * one[i])).toBeLessThanOrEqual(1));
  });

  it('four channels: pan has no effect', () => {
    const panned = (value: number, pan: number) => {
      const m = scored([{ ...kinds[0][1], pan, patch: { pan: value } }], { ...together(1), patterns: [[[[49, 1, 0, 0x070000 + value]], [], [], []]] }, BLOCK);
      return [paula(m, 0).channels[0], paula(m, FOUR).channels];
    };
    const [left, right] = [panned(10, 1), panned(250, 1)];
    expect(left[0]).not.toEqual(right[0]);
    expect(left[1]).toEqual(right[1]);
  });

  it('four channels: the effects come back left on channel 0 and right on channel 1, as in 14-bit', () => {
    for (const { name, bit, send, settings } of EFFECTS) {
      const ram = (pan: number) => {
        const m = scored([{ ...IMPULSE, pan, patch: send }], together(1), BLOCK);
        m[SONG + 0x19] = bit;
        for (const [key, bytes] of Object.entries(settings)) m.set(bytes, SONG + PLACE.effects + FX[key as keyof typeof FX]);
        return m;
      };
      const stereo = paula(ram(128), 0).channels, four = paula(ram(2), FOUR).channels;
      expect(four[2], name).toEqual(four[2].map((_, i) => (i ? 0 : 100)));
      expect(four[3], name).toEqual(four[3].map(() => 0));
      for (const side of [0, 1]) {
        expect(four[side].slice(1).some(Boolean), name).toBe(true);
        expect(four[side].slice(1), `${name} side ${side}`).toEqual(stereo[side].slice(1));
      }
    }
  });

  it('four channels: the song sounds the same however the ticks cut the block', () => {
    const played = (tempo: number) => {
      const m = scored([{ ...IMPULSE, pan: 2, patch: { delay1: 255, delay2: 90, reverb: 200 } }, { ...kinds[0][1], pan: 3 }],
        { patterns: [[held(0, 2).map((c, t): Cell => (t ? [49, 2] : c)), ...Array.from({ length: 63 }, (): Cell[] => [])]], speed: 255, tempo }, BLOCK);
      m[SONG + 0x19] = DELAY1 + DELAY2 + REVERB;
      m.set([1, 3, 128, 0, 2, 1, 200, 0, 0, 200, 60], SONG + PLACE.effects);
      return paula(m, FOUR).channels;
    };
    const even = played(BLOCK);
    expect(even.every((bytes) => bytes.some(Boolean))).toBe(true);
    for (const tempo of [286, 33, 7, 3, 1]) expect(played(tempo), `tempo ${tempo}`).toEqual(even);
  });

  it('the plain correction table gives the bytes of the plain split, and four channels its high bytes, from quiet to clipping', () => {
    const levels: Set<number>[] = [];
    for (const [voices, volume] of [[1, 3], [1, 255], [3, 200], [16, 255]]) for (const [soft, knee] of [[0, 0], [SOFT_LIMIT, 0], [SOFT_LIMIT, 150]]) {
      const ram = (pan: number) => {
        const m = scored(Array.from({ length: voices }, (): Voice => ({ sample: saw, loop: 1024, pan, patch: { volume } })), together(voices), BLOCK);
        m[SONG + 0x19] = soft;
        m[SONG + PLACE.effects + FX.knee] = knee;
        return m;
      };
      const name = `${voices} voices at ${volume}, limit ${soft} knee ${knee}`;
      const plain = paula(ram(128), 0).channels;
      expect(paula(ram(128), CORRECTED).channels, name).toEqual(plain);
      for (const flags of [FOUR, FOUR + CORRECTED]) expect(paula(ram(1), flags).channels[1], name).toEqual(plain[0]);
      levels.push(new Set(plain[0]));
    }
    expect(levels.at(-3)?.has(127) && levels.at(-3)?.has(128)).toBe(true); // the loudest one clips
    expect(levels.at(-1)).not.toEqual(levels.at(-3)); // and the knee changes it
  });

  it('the correction table is read only with its flag, one entry per 14-bit level', () => {
    const ram = scored([{ sample: saw, loop: 1024, patch: { volume: 200 } }], together(1), BLOCK);
    const plain = Buffer.alloc(0x8000);
    for (let i = 0; i < 0x4000; i++) plain.writeUInt16BE((((i - 0x2000) >> 6) & 255) << 8 | (i & 63), i * 2);
    const at = ram.indexOf(plain);
    expect(at).toBeGreaterThan(0);
    const before = paula(ram, 0).channels;
    for (let i = 0; i < plain.length; i++) ram[at + i] ^= i & 1 ? 63 : 255;
    expect(paula(ram, 0).channels).toEqual(before);
    expect(paula(ram, CORRECTED).channels).toEqual(before.map((bytes, c) => bytes.map((b) => b ^ (c < 2 ? 255 : 63))));
  });

  it('a note has the same pitch at both rates', () => {
    for (const [name, voice] of [kinds[0], kinds[4], kinds[12]]) {
      const steps = RATES.map(({ period }) => {
        const m = song([voice], SLICE);
        m.writeUInt16BE(period, SONG + 0x08);
        return run(m, [init(), noteOn(0, 1, 60), block()]).ram.readUInt32BE(WORK + VOICES + HV.step);
      });
      expect(steps[1] / steps[0] / (161 / 124), name).toBeCloseTo(1, 3);
    }
  });

  /** A four-channel song as 14-bit stereo with every track in the centre, where a side has the gain of a channel, and
   *  only the instruments of the tracks on `channel` heard. Every command stays, since some move the whole song. */
  const alone = (ram: Buffer, channel: number) => {
    const m = Buffer.from(ram), at = (offset: number) => SONG + m.readUInt32BE(SONG + offset);
    const tracks = m[SONG + 0x10], pans = [...m.subarray(at(0x20), at(0x20) + tracks)], heard = new Set<number>();
    m.fill(128, at(0x20), at(0x20) + tracks);
    for (let p = 0; p < m.readUInt16BE(SONG + 0x12); p++) {
      const cells = SONG + m.readUInt32BE(at(0x28) + p * 8), count = m.readUInt16BE(at(0x28) + p * 8 + 4) * tracks;
      for (let i = 0; i < count; i++) {
        const cell = cells + i * 6;
        if (pans[i % tracks] === channel) heard.add(m[cell + 1]);
        if (m[cell + 3] === 7) m[cell + 5] = 128; // the pan command
      }
    }
    for (let i = 0; i < m[SONG + 0x11]; i++) if (!heard.has(i + 1)) m[SONG + m.readUInt32BE(at(0x2c) + i * 24 + 4) + PATCH.volume] = 0;
    return m;
  };

  it.skipIf(!existsSync(PYTHON))('the test song of the disk plays in both modes at both rates; the correction path changes no byte', () => {
    for (const rate of RATES) {
      let dry: number[][] = [];
      for (const kind of ['song', 'effects']) {
        const played = (flags: number, options: string[]) => {
          const path = join(dir, `${kind}-${rate.hertz}-${flags}`);
          execFileSync(PYTHON, [resolve(ROOT, 'tools/amiga-hybrid-disk.py'), '--song-only', path, '--kind', kind, '--rate', String(rate.hertz), ...options]);
          const f = readFileSync(path), ram = Buffer.alloc(0x200000);
          expect([f.readUInt16BE(6), f.readUInt16BE(8), f.readUInt16BE(10)]).toEqual([flags, rate.period, rate.length]);
          core?.copy(ram, 0x1000);
          f.copy(ram, SONG);
          return { ram, channels: paula(ram, flags, 200, rate).channels };
        };
        const name = `${kind} ${rate.hertz}`;
        const plain = played(0, []).channels, { ram, channels: four } = played(FOUR, ['--four']);
        expect(played(CORRECTED, ['--correction']).channels, name).toEqual(plain);
        for (const bytes of plain) expect(new Set(bytes).size, name).toBeGreaterThan(20);
        // What a channel must hold comes from the song: the high bytes of its own tracks alone in 14-bit. No fixed count of
        // levels fits: at 28604 Hz the bass alone spans 14-bit levels -638 to 333, so its high bytes are -10 to 5, only 16 values.
        if (kind === 'song') {
          dry = four;
          four.forEach((bytes, c) => {
            const [left, , low] = paula(alone(ram, c), 0, 200, rate).channels;
            expect(new Set(left.map((b, i) => b << 6 | low[i])).size, `${name} channel ${c}`).toBeGreaterThan(20);
            expect(bytes, `${name} channel ${c}`).toEqual(left);
          });
        } else { // the effects come back on the first two channels only
          for (const c of [0, 1]) expect(four[c], `${name} channel ${c}`).not.toEqual(dry[c]);
          expect(four.slice(2), name).toEqual(dry.slice(2));
        }
        // the low six bits of a 14-bit pair never pass 63, a voice does
        for (const bytes of plain.slice(2)) expect(Math.max(...bytes), name).toBeLessThan(64);
        for (const bytes of four.slice(2)) expect(Math.max(...bytes), name).toBeGreaterThan(63);
      }
    }
  }, 60_000);
});

describe.skipIf(!TOOLS)('Amiga hybrid core: unison', () => {
  const STEPS = 0xdc, NOTE = 46;
  const PAIRS = [[1], [1, 0.38], [1, 0.57, 0.18]];
  /** Left and right of `blocks` blocks, every one of them kept, and the voice's steps. */
  const sound = (synth: SynthPatch, patch: Patch = {}, blocks = 120) => {
    const at = (b: number, c: number) => 0x100000 + (b * 4 + c) * BLOCK;
    const { ram } = run(song([{ sample: [0], loop: 1, synth, patch }]), [init(), noteOn(0, 1, NOTE), ...Array.from({ length: blocks }, (_, b) => [0x1000 + ENTRY.mixBlock, WORK, at(b, 0), at(b, 1), at(b, 2), at(b, 3)])]);
    const side = (high: number, low: number) => Array.from({ length: blocks * BLOCK }, (_, i) => {
      const b = Math.floor(i / BLOCK), n = i % BLOCK;
      return ram.readInt8(at(b, high) + n) * 64 + ram[at(b, low) + n];
    });
    const voice = WORK + VOICES;
    const cents = Array.from({ length: 6 }, (_, i) => 1200 * Math.log2(ram.readUInt32BE(voice + STEPS + i * 4) / ram.readUInt32BE(voice + HV.step)));
    return { left: side(0, 3), right: side(1, 2), cents };
  };
  const rms = (x: number[]) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
  const difference = ({ left, right }: { left: number[]; right: number[] }) => rms(left.map((v, i) => v - right[i])) / rms(left.map((v, i) => v + right[i]));

  it('with one voice is the plain oscillator, whatever detune and spread say', () => {
    for (const wave1 of [SAW, PULSE, NOISE]) {
      const plain = sound({ wave1 }, { cutoff: 180, switches: 2 }, 4);
      expect(sound({ wave1, unison: 1, detune: 60, spread: 200 }, { cutoff: 180, switches: 2 }, 4)).toMatchObject({ left: plain.left, right: plain.right });
    }
  });

  it('detunes the pairs by the cents of the setting, one up and one down', () => {
    for (const unison of [2, 3, 4, 5, 6, 7]) for (const detune of [0, 1, 25, 100]) {
      const { cents } = sound({ unison, detune, spread: 128 }, {}, 1);
      PAIRS[(unison >> 1) - 1].forEach((part, i) => {
        const pair = [cents[i], cents[i + 3]].sort((a, b) => a - b);
        expect(Math.abs(pair[1] - part * detune), `${unison} voices, ${detune} cents, pair ${i}`).toBeLessThan(0.05);
        expect(Math.abs(pair[0] + part * detune), `${unison} voices, ${detune} cents, pair ${i} down`).toBeLessThan(0.4);
      });
    }
  });

  it('keeps its level from 1 to 7 voices and never clips', () => {
    for (const wave1 of [SAW, PULSE, TRIANGLE, SINE]) {
      // Half open: a narrow pulse has a higher peak, and many of them get less level so that they fit.
      const one = rms(sound({ wave1, width: 128 }).left);
      for (const unison of [2, 3, 5, 7]) {
        const { left, right } = sound({ wave1, width: 128, unison, detune: 25, spread: 128 });
        for (const x of [left, right]) {
          expect(Math.abs(20 * Math.log10(rms(x) / one)), `wave ${wave1}, ${unison} voices`).toBeLessThan(0.5);
          expect(Math.max(...x.map(Math.abs))).toBeLessThan(8000);
        }
      }
    }
  });

  it('fits seven of the narrowest pulses in the range', () => {
    for (const width of [0, 1, 20, 255]) {
      const { left, right } = sound({ wave1: PULSE, width, unison: 7, detune: 3, spread: 128, level2: 255 }, { switches: 1 });
      for (const x of [left, right]) expect(Math.max(...x.map(Math.abs)), String(width)).toBeLessThan(8191);
    }
  });

  it('is the same on both sides without spread, and further apart the higher the spread', () => {
    for (const patch of [{}, { switches: 2, cutoff: 200 }, { switches: 4, drive: 90 }]) {
      const apart = [0, 64, 128, 255].map((spread) => difference(sound({ unison: 6, detune: 25, spread }, patch)));
      expect(apart[0]).toBe(0);
      // Equal power: the difference of the sides over their sum is tan(45 degrees x spread / 256), for an even number of voices.
      if (!patch.drive) [64, 128, 255].forEach((s, i) => expect(Math.abs(apart[i + 1] / Math.tan((Math.PI / 4) * (s / 256)) - 1)).toBeLessThan(0.1));
      expect(apart[3]).toBeGreaterThan(apart[2]);
      expect(apart[2]).toBeGreaterThan(apart[1]);
    }
  });

  it('starts without a larger jump than one oscillator has', () => {
    const jump = (x: number[]) => Math.max(...x.slice(0, 1000).map((v, i) => Math.abs(v - (i ? x[i - 1] : 0))));
    const one = jump(sound({}, {}, 2).left);
    for (const unison of [2, 3, 4, 5, 6, 7]) {
      expect(jump(sound({ unison, detune: 25, spread: 0 }, {}, 2).left), String(unison)).toBeLessThanOrEqual(one);
      // Apart, one oscillator is nearer to a side than the others: at most 1 dB.
      const { left, right } = sound({ unison, detune: 25, spread: 128 }, {}, 2);
      for (const x of [left, right]) expect(jump(x), `${unison}, spread`).toBeLessThan(one * 1.12);
    }
  });

  it('leaves the level of oscillator 2 as it is in the patch', () => {
    const voice = (unison: number) => run(song([{ sample: [0], loop: 1, synth: { unison, detune: 20, level2: 200 }, patch: { switches: 1 } }]), [init(), noteOn(0, 1, NOTE), ...times(3, block())]).ram.readUInt16BE(WORK + VOICES + 96);
    for (const unison of [3, 4, 7]) expect(voice(unison)).toBe(voice(1));
    const both = [1, 2, 3, 4, 7].map((unison) => rms(sound({ unison, detune: 20, level2: 200, pitch2: 7 }, { switches: 1 }).left));
    for (const level of both) expect(Math.abs(20 * Math.log10(level / both[0]))).toBeLessThan(0.5);
  });
});

describe.skipIf(!existsSync('/usr/bin/cc'))('Amiga hybrid song validator', () => {
  let work = '', validator = '';
  beforeAll(() => {
    work = mkdtempSync(join(tmpdir(), 'hyvalidate-'));
    validator = join(work, 'validate');
    execFileSync('cc', ['-std=c89', '-pedantic', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-DHY_VALIDATE_MAIN', '-o', validator,
      resolve(ROOT, 'amiga-hybrid/core/hy_validate.c')]);
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  const good = () => file([SAMPLE_VOICE, SYNTH_VOICE, ACID_VOICE], { patterns: [[[[49, 1], [49, 2], [25, 3, 0, 0x120003]], [[OFF]]]] });
  const verdict = (f: Buffer) => {
    writeFileSync(join(work, 'song'), f);
    try {
      return execFileSync(validator, [join(work, 'song')], { encoding: 'utf8', stdio: 'pipe' }).trim();
    } catch (e) {
      return (e as { stdout: string }).stdout.trim();
    }
  };
  const with8 = (at: number, value: number) => { const f = good(); f[at] = value; return f; };
  const with32 = (at: number, value: number) => { const f = good(); f.writeUInt32BE(value, at); return f; };

  it('accepts a good song', () => expect(verdict(good())).toBe('ok'));

  it('rejects a file cut anywhere, also when its header gives the new length', () => {
    const f = good();
    expect(verdict(f.subarray(0, f.length - 1))).toBe('file length differs from the header');
    for (const length of [0, 63, 64, 0x101, 0x147, 0x190, 0x210, 0x2010, 0x3010, 0x10010]) {
      const cut = Buffer.from(f.subarray(0, length));
      if (length >= 64) cut.writeUInt32BE(length, 0x38);
      expect(verdict(cut)).toMatch(/shorter than its header|outside the file/);
    }
  });

  it('rejects offsets outside the file, also those that wrap', () => {
    for (const at of [0x20, 0x24, 0x28, 0x2c, 0x30, 0x34, PLACE.patterns, 0x204, 0x208])
      for (const value of [0x20, 0x7ffffff0, 0xffffffff]) expect(verdict(with32(at, value)), `${at} = ${value}`).toMatch(/outside the file/);
    expect(verdict(with32(0x210, 0xffffff00))).toBe('loop outside the sample');
  });

  it('rejects nonzero reserved bytes', () => {
    for (const at of [0x06, 0x0d, 0x19, 0x1c, PLACE.patterns + 7, 0x201, PLACE.effects + 3, PLACE.effects + 31])
      expect(verdict(with8(at, 0x80)), String(at)).toMatch(/reserved/);
    for (const at of [0x2000 + 28, 0x2060 + 23, 0x2060 + 47]) expect(verdict(with8(at, 1)), String(at)).toBe('patch byte above its limit');
    expect(verdict(with8(0x2060 + ACID.grit, 255)), 'the last byte in use').toBe('ok');
  });

  it('rejects a wave the voice does not have', () => {
    const [synth, acid] = [0x2030 + SYNTH.wave1, 0x2060 + ACID.wave];
    expect([verdict(with8(synth, 4)), verdict(with8(synth, 13))]).toEqual(['ok', 'patch byte above its limit']); // 5 to 12 are wavetables: amigaHybridWaves.test.ts
    expect([verdict(with8(acid, 1)), verdict(with8(acid, 2))]).toEqual(['ok', 'patch byte above its limit']);
    const switches = 0x2060 + ACID.oversampling;
    expect([verdict(with8(switches, 3)), verdict(with8(switches, 4))]).toEqual(['ok', 'patch byte above its limit']); // bit 1 did something once: old files have it, the player ignores it
  });

  it('rejects more than 7 unison voices and more than 100 cents', () => {
    const [voices, detune, spread] = [0x2030 + SYNTH.unison, 0x2030 + SYNTH.detune, 0x2030 + SYNTH.spread];
    for (const [at, value] of [[voices, 7], [detune, 100], [spread, 255]]) expect(verdict(with8(at, value))).toBe('ok');
    for (const [at, value] of [[voices, 8], [detune, 101]]) expect(verdict(with8(at, value))).toBe('patch byte above its limit');
  });

  it('takes a delay that is on with a time of 0, which the player counts as 1', () => {
    const delays = (switches: number, times: number[]) => {
      const f = good();
      f[0x19] = switches;
      f.set(times, PLACE.effects);
      return verdict(f);
    };
    expect([delays(1, [1, 1]), delays(2, [0, 0, 0, 0, 1, 1]), delays(0x1c, [])]).toEqual(['ok', 'ok', 'ok']);
    expect([delays(1, [0, 1]), delays(1, [1, 0]), delays(2, [1, 1]), delays(3, [1, 1, 0, 0, 1, 0])]).toEqual(Array(4).fill('ok'));
  });

  it('takes 1 to 3 extra commands in format version 2, and in them only commands every column can hold', () => {
    const song = (extras: number, ...more: number[]) => file([SAMPLE_VOICE], { extras, patterns: [[[[49, 1, 0, 0x060001, ...more]], [[OFF]]]] });
    const extra = (command: number) => verdict(song(1, command));
    expect([1, 2, 3].map((n) => verdict(song(n, 0x110110)))).toEqual(['ok', 'ok', 'ok']);
    expect(verdict(song(4))).toBe('not 1 to 3 extra commands per cell');
    const with2 = (at: number, value: number) => { const f = song(1, 0x110110); f[at] = value; return verdict(f); };
    expect(with2(0x0d, 0)).toBe('not 1 to 3 extra commands per cell');
    expect([with2(0x05, 3), with2(0x05, 1)]).toEqual(['unknown format version', 'reserved header byte is not zero']);
    expect(with2(PLACE.cells + 7, 1)).toBe('reserved byte of an extra command is not zero');
    expect([0x030000, 0x090001, 0x150001, 0x180001].map(extra)).toEqual(Array(4).fill('command that only the first column can hold'));
    expect([0x000001, 0x0b0001, 0x0f0000, 0x1c0000, 0x120004].map(extra).filter((v) => v === 'ok')).toEqual([]);
    expect([0, 0x040048, 0x100110, 0x120003, 0x1b0001].map(extra)).toEqual(Array(5).fill('ok'));
  });

  it('rejects cells the player cannot play', () => {
    const cell = (c: Cell) => verdict(file([SAMPLE_VOICE], { patterns: [[[c]]] }));
    expect([[98], [1, 2], [0, 0, 66], [0, 0, 0, 1], [0, 0, 0, 0x0b0001], [0, 0, 0, 0x0d0000], [0, 0, 0, 0x0e0000], [0, 0, 0, 0x0f0000], [0, 0, 0, 0x120004],
      [0, 0, 0, 0x1c0000], [0, 0, 0, 0x080100],
      [0, 0, 0, 0x130101], [0, 0, 0, 0x170101], [0, 0, 0, 0x1a0010]].map((c) => cell(c as Cell)).filter((v) => v === 'ok')).toEqual([]);
    expect(cell([OFF, 1, 65, 0x0b0000])).toBe('ok');
    expect([0x1300ff, 0x1400ff, 0x150000, 0x1600ff, 0x1700ff, 0x1800ff, 0x1900ff, 0x1a000f, 0x1b0000, 0x1bffff].map((c) => cell([0, 0, 0, c]))).toEqual(Array(10).fill('ok'));
  });
});

describe.skipIf(!TOOLS || !existsSync('/usr/bin/cc'))('Amiga hybrid samples at twice their rate', () => {
  let work = '', program = '';
  beforeAll(() => {
    work = mkdtempSync(join(tmpdir(), 'hydouble-'));
    program = join(work, 'double');
    execFileSync('cc', ['-std=c89', '-pedantic', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-DHY_DOUBLE_MAIN', '-o', program,
      resolve(ROOT, 'amiga-hybrid/core/hy_double.c')]);
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  /** The doubled song; the program also runs hy_validate over it. */
  const doubled = (f: Buffer) => {
    writeFileSync(join(work, 'in'), f);
    execFileSync(program, [join(work, 'in'), join(work, 'out')], { stdio: 'pipe' });
    return readFileSync(join(work, 'out'));
  };
  const memory = (f: Buffer) => {
    const ram = Buffer.alloc(0x200000);
    core?.copy(ram, 0x1000);
    f.copy(ram, SONG);
    return ram;
  };
  const RATE = 8287, CYCLES = 128;
  const sine = Array.from({ length: 1024 }, (_, i) => Math.round(100 * Math.sin((2 * Math.PI * CYCLES * i) / 1024)));
  /** Everything that is not the sine, in dB below it. */
  const error = (f: Buffer) => {
    const blocks = 8, at = (b: number, c: number) => 0x100000 + (b * 4 + c) * BLOCK;
    const { ram } = run(memory(f), [init(), noteOn(0, 1, BASE), ...Array.from({ length: blocks }, (_, b) => [0x1000 + ENTRY.mixBlock, WORK, at(b, 0), at(b, 1), at(b, 2), at(b, 3)])]);
    const x = Array.from({ length: blocks * BLOCK }, (_, i) => ram.readInt8(at(Math.floor(i / BLOCK), 0) + i % BLOCK) * 64 + ram[at(Math.floor(i / BLOCK), 3) + i % BLOCK]).slice(BLOCK);
    const turn = (2 * Math.PI * RATE * CYCLES) / 1024 / MIX_RATE;
    const [a, b] = [Math.cos, Math.sin].map((g) => (2 / x.length) * x.reduce((sum, v, i) => sum + v * g(turn * i), 0));
    const rest = x.reduce((sum, v, i) => sum + (v - a * Math.cos(turn * i) - b * Math.sin(turn * i)) ** 2, 0) / x.length;
    return 10 * Math.log10(rest / ((a * a + b * b) / 2));
  };

  it('comes closer to the wave, with the plain loop and with interpolation', () => {
    const tone = (switches: number) => file([{ sample: sine, loop: 1024, rate: RATE, patch: { switches } }], { patterns: [[[[]]]] });
    for (const switches of [0, 1]) {
      const [as, twice] = [error(tone(switches)), error(doubled(tone(switches)))];
      expect(as).toBeLessThan(-10); // the pitch of both is right, or the rest would be the whole sine
      expect(twice).toBeLessThan(as - 5);
    }
  });

  it('keeps every byte, doubles sizes, rate and offsets, and leaves interpolation on', () => {
    const f = file([{ ...SAMPLE_VOICE, loop: 512, rate: RATE, patch: { switches: 1 } }], { patterns: [[[[49, 1, 0, 0x0a0002]], [[49, 1, 0, 0x1bffff]], [[49, 1, 0, 0x0affff]]]] });
    const g = doubled(f), own = 0x200, patch = g.readUInt32BE(own + 4), data = g.readUInt32BE(own + 8);
    expect([g.readUInt16BE(own + 2), ...[12, 16, 20].map((at) => g.readUInt32BE(own + at))]).toEqual([RATE * 2, 2048, 1024, 1024]);
    expect(Array.from({ length: 1024 }, (_, i) => g.readInt8(data + i * 2))).toEqual(saw);
    expect(g[patch + PATCH.switches]).toBe(1);
    expect([0, 1, 2].map((row) => g.readUInt16BE(PLACE.cells + row * 6 + 4))).toEqual([4, 0xfffe, 0xffff]);
    expect(g.length).toBe(g.readUInt32BE(0x38));
  });

  it('doubles the offsets in the extra columns too', () => {
    const f = file([{ ...SAMPLE_VOICE, rate: RATE }], { extras: 2, patterns: [[[[49, 1, 0, 0x0a0002, 0x060003, 0x1bffff]], [[49, 1, 0, 0, 0x0a0100]]]] });
    const g = doubled(f);
    expect([4, 8, 12, 14 + 4, 14 + 8].map((at) => g.readUInt16BE(PLACE.cells + at))).toEqual([4, 3, 0xfffe, 0, 0x200]);
    const high = file([{ ...SAMPLE_VOICE, rate: 33488 }], { extras: 1, patterns: [[[[49, 1, 0, 0, 0x0a0001]]]] });
    expect(() => doubled(high)).toThrow();
  });

  it('steps through the same places', () => {
    const steps = file([{ ...SAMPLE_VOICE, rate: RATE }], { patterns: [[3, -1, -1, -1, -1, 2, 2].map((n) => [[49, 1, 0, 0x1b0000 | (n & 0xffff)]])], speed: 1 });
    const places = (f: Buffer) => play(memory(f), 1, 7, times(16, block())).states.map((s) => s.voices[0].pos);
    expect(places(steps)).toEqual([768, 512, 256, 0, 768, 0, 512]);
    expect(places(doubled(steps))).toEqual(places(steps).map((p) => p * 2));
  });

  it('leaves a sample above 32767 Hz as it is, and refuses it beside sample offsets', () => {
    const high = (command: number) => file([{ ...SAMPLE_VOICE, rate: 33488 }], { patterns: [[[[49, 1, 0, command]]]] });
    expect(doubled(high(0)).equals(high(0))).toBe(true);
    for (const command of [0x0a0001, 0x1b0001]) expect(() => doubled(high(command))).toThrow();
  });
});

// Owner 2026-12-25: "the 303 never sweeps the knobs during the songs". The Grit demo held no parameter command at all, and Awake moved
// its cutoff by 58 of 255 over minutes (3.4 dB above 2 kHz on the acid voice alone). The songs are data from their writers, so the
// writers are asked: how far does each knob of the acid voice travel in each part, counted from the commands in its track.
describe.skipIf(!existsSync(PYTHON))('the song writers turn the knobs of the acid voice', () => {
  /** Per part of `bars` bars: patch byte -> lowest and highest value the commands in the acid track leave it at. */
  const travel = (writer: string, bars: number): Record<string, [number, number]>[] => JSON.parse(execFileSync(PYTHON, ['-c', `
import importlib.util, json, sys
sys.argv = [sys.argv[1]]
spec = importlib.util.spec_from_file_location("writer", sys.argv[0]); w = importlib.util.module_from_spec(spec); spec.loader.exec_module(w)
turned, moves = [], w.demo.knob_moves
def watch(rows, patches, lines):
    late = moves(rows, patches, lines)
    turned[:] = [rows, patches]
    return late
w.demo.knob_moves = watch
w.song()
rows, patches = turned
now, parts = {}, []
for row, cell in enumerate(rows):
    if row % (${bars} * w.BAR) == 0: parts.append({})
    if cell[1]: now = dict(patches[cell[1]])
    value = cell[5] - 256 * (cell[5] > 127)
    if cell[3] == 0x10: now[cell[4]] = cell[5]
    if cell[3] == 0x11: now[cell[4]] = max(0, min(255, now.get(cell[4], 0) + w.SPEED * value))
    if cell[3] in (0x10, 0x11):
        low, high = parts[-1].get(cell[4], (255, 0))
        parts[-1][cell[4]] = (min(low, now[cell[4]]), max(high, now[cell[4]]))
print(json.dumps(parts))`, resolve(ROOT, writer)], { encoding: 'utf8' }));
  const span = (part: Record<string, [number, number]>, byte: number) => (part[byte] ? part[byte][1] - part[byte][0] : 0);
  const CUTOFF = ACID.cutoff, OTHERS = [ACID.resonance, ACID.envelope, ACID.decay, ACID.accent, ACID.drive, ACID.grit];

  it('Grit demo: in each of its four parts the cutoff travels far, and at least two more knobs move', () => {
    const parts = travel('tools/amiga-hybrid-acid-grit-demo.py', 6);
    expect(parts).toHaveLength(8);
    parts.slice(0, 4).forEach((part, i) => {
      expect(span(part, CUTOFF), `part ${i}: cutoff`).toBeGreaterThan(120);
      expect(OTHERS.filter((byte) => span(part, byte) >= 40).length, `part ${i}: other knobs`).toBeGreaterThanOrEqual(2);
    });
    // With Envelope Modulation and Drive at 255 the cutoff knob has 4 dB of room (measured), so the Screaming part starts below them.
    expect(parts[1][ACID.envelope][0], 'Screaming starts with little envelope').toBeLessThan(130);
    expect(parts[1][ACID.drive][0], 'and less drive').toBeLessThan(170);
    // Owner 2026-12-25: "i hear no long filter sweeps yet". Two sweeps of twelve bars follow: the Cutoff from nearly closed to fully
    // open, then Envelope Modulation and Decay open, one knob at a time.
    for (const at of [4, 6]) {
      const over = (byte: number) => [parts[at][byte], parts[at + 1][byte]].filter(Boolean);
      expect(Math.min(...over(CUTOFF).map((s) => s[0])), `sweep at part ${at}: starts nearly closed`).toBeLessThan(40);
      expect(Math.max(...over(CUTOFF).map((s) => s[1])), `sweep at part ${at}: ends fully open`).toBe(255);
      expect(parts[at][ACID.envelope], `sweep at part ${at}: the envelope waits for the cutoff`).toBeUndefined();
      expect(span(parts[at + 1], ACID.envelope), `sweep at part ${at}: then the envelope opens`).toBeGreaterThan(150);
      expect(span(parts[at + 1], ACID.decay), `sweep at part ${at}: and the decay`).toBeGreaterThan(100);
    }
  });

  it('Awake: the cutoff rises over 100 into the break and the peak, and every other knob is played somewhere', () => {
    const parts = travel('tools/amiga-hybrid-showcase-song.py', 4);  // parts of four bars; the break is at bar 32, the peak from bar 84
    const over = (from: number, to: number, byte: number) => {
      const seen = parts.slice(from / 4, to / 4).filter((part) => part[byte]).map((part) => part[byte]);
      return Math.max(...seen.map((s) => s[1])) - Math.min(...seen.map((s) => s[0]));
    };
    expect(over(22, 32, CUTOFF), 'into the break').toBeGreaterThan(100);
    expect(over(36, 52, CUTOFF), 'the main part').toBeGreaterThan(100);
    expect(over(60, 84, CUTOFF), 'breakdown to peak').toBeGreaterThan(150);
    // Grit (22) spans 36 dB over the knob since 2026-12-26 (was 48) and the voice of this song sits at 227: its top is 28 steps away.
    for (const byte of OTHERS) expect(over(4, 108, byte), `knob ${byte}`).toBeGreaterThanOrEqual(byte === 22 ? 25 : 40);
  });
});

/**
 * The five loops of a frozen voice (hy_freeze.s). The expected bytes are what the loops gave before they were
 * reordered for the 68060 on 2026-12-27: every later form has to give the same bytes. The two with a send are
 * of 2026-12-28, when the delay went to half rate: the same as before up to the first echo, and from there the sum
 * of every two samples is the old one within 8 of the 14-bit levels.
 */
describe.skipIf(!TOOLS)('Amiga hybrid frozen voice on the Musashi host', () => {
  const FROZEN = 0x100000, RAN_FROZEN = 0x820, BLOCKS = 6;
  const NAMES = ['frozenDirect', 'frozenMono', 'frozenStereo', 'frozenScratch', 'frozenSides'];
  const wide = { unison: 3, detune: 20, spread: 200 };
  it.each([
    ['frozenDirect', {}, false, false, 'b91ecce33abeb4b5ce1ad2df27695ebd465356fb'],
    ['frozenMono', {}, false, true, '40b91f0a19a7c760845e0206ecff78ccf3e29a4c'],
    ['frozenStereo', wide, false, false, 'b54fa388190cebefb12619a7fe69bf7d20fdd2ce'],
    ['frozenScratch', {}, true, false, 'f5d88ada1fc14f75f83e42238b309299b2746615'],
    ['frozenSides', wide, true, false, '917e2dc39e73a927cc7b6e349b8ef3e0c2228553'],
  ] as const)('%s plays the bytes it played before', (loop, unison, send, four, expected) => {
    const ram = song([{ sample: [0], loop: 0, kind: 3, pan: four ? 1 : 100, synth: { wave1: SAW, ...unison }, patch: send ? { delay1: 255 } : {} }]);
    ram[SONG + 0x200 + 2] = 1; // a tenth of a second
    ram[SONG + 0x200 + 8] = 48; // renderings at notes 48 and 53
    ram[SONG + 0x200 + 9] = 53;
    if (four) ram[SONG + 0x07] |= 1;
    if (send) {
      ram[SONG + 0x19] = 1; // delay 1
      ram.writeUInt32BE(0x180, SONG + 0x30);
      ram.set([1, 3, 128], SONG + 0x180);
      ram[SONG + 0x180 + 16] = 255; // master level
    }
    const build = Array.from({ length: 11 }, (_, step) => [0x1000 + 48, SONG, FROZEN, 0, 0, 0, step]);
    const r = run(ram, [[0x1000 + 44, SONG], init(), ...build, [0x1000 + 52, WORK, FROZEN], noteOn(0, 1, 50), // 2 semitones above its rendering
      ...Array.from({ length: BLOCKS }, (_, b) => [0x1000 + ENTRY.mixBlock, WORK, ...OUT.map((o) => o + b * BLOCK)])]);
    expect(parseInt(r.regs[0][0], 16)).toBeGreaterThan(0);
    expect([r.regs[11][0], r.regs[12][0]].map((d) => d !== '0')).toEqual([true, false]); // ten blocks, then all is made
    // the voice passes the end of its rendering (2860 frames), so the wrap to the loop is in the bytes
    expect(Object.fromEntries(NAMES.map((name, i) => [name, r.ram.readUInt32BE(WORK + RAN_FROZEN + i * 4)]).filter(([, n]) => n)))
      .toEqual({ [loop]: BLOCKS * BLOCK });
    const hash = createHash('sha1');
    for (const o of OUT) hash.update(r.ram.subarray(o, o + BLOCKS * BLOCK));
    expect(hash.digest('hex')).toBe(expected);
  });
});

/**
 * A voice in the centre (left gain = right gain) takes one gain multiply and writes the product to both sides. The
 * core without the four picks runs the stereo loops of before 2026-12-27; every pan has to give their bytes.
 */
describe.skipIf(!TOOLS)('Amiga hybrid centre voices on the Musashi host', () => {
  const PICK = /^\s+beq\.[sw]\s+\.\w+Centre\b.*\n/gm, OTHER = /add\.l\s+d\d,\((a\d)\)\+\s+; the other side/g;
  /** In the order of hy_core.s: the loop each "other side" write belongs to. */
  const WRITES = ['postDriveCentre', 'directPlainCentre', 'directInterpolatedCentre', 'postGainCentre'];
  let before: Buffer;
  const broken: Buffer[] = [];
  beforeAll(() => {
    const text = readFileSync(join(CORE_DIR, 'hy_core.s'), 'utf8');
    expect(text.match(PICK)?.length).toBe(WRITES.length);
    expect(text.match(OTHER)?.length).toBe(WRITES.length);
    before = assemble('before', text.replace(PICK, ''));
    // deliberately wrong: write k leaves its side out
    WRITES.forEach((_, k) => { let n = 0; broken.push(assemble(`broken${k}`, text.replace(OTHER, (all, a: string) => (n++ === k ? `addq.l #4,${a}` : all)))); });
  });

  const wave = Array.from({ length: 64 }, (_, i) => Math.round(100 * Math.sin(i * 0.7) + 20 * Math.sin(i * 2.3)));
  /** The Paula bytes of one block per pan; the pan is patch byte 1, set before each block. */
  function bytes(using: Buffer | undefined, patch: Patch, send: boolean, pans: number[]): Buffer {
    const keep = core;
    core = using;
    try {
      const ram = song([{ sample: wave, loop: 64, patch }]);
      if (send) {
        ram[SONG + 0x19] = 1; // delay 1
        ram.writeUInt32BE(0x180, SONG + 0x30);
        ram.set([1, 3, 128], SONG + 0x180);
        ram[SONG + 0x180 + 16] = 255; // master level
      }
      const r = run(ram, [init(), noteOn(0, 1, 52), ...pans.flatMap((pan, b) => [[0x1000 + ENTRY.setParam, WORK, 0, 0, 0, 0, 0, PATCH.pan, pan],
        [0x1000 + ENTRY.mixBlock, WORK, ...OUT.map((o) => o + b * BLOCK)]])]);
      return Buffer.concat(OUT.map((o) => r.ram.subarray(o, o + pans.length * BLOCK)));
    } finally { core = keep; }
  }
  const CENTRE = [128, 128, 128], NEAR = [127, 129, 127], THROUGH = [120, 124, 128, 128, 132, 136];

  it.each([
    ['directPlainCentre', { switches: 0 }, false],
    ['directInterpolatedCentre', { switches: 1 }, false],
    ['postGainCentre', { switches: 1, delay1: 255 }, true],
    ['postDriveCentre', { switches: 4, drive: 160 }, false],
    ['postDriveCentre', { switches: 5, drive: 160, delay1: 255 }, true],
  ] as const)('%s plays the bytes of the stereo loop: centre, beside the centre and through it (%o)', (loop, patch, send) => {
    const old = (pans: number[]) => bytes(before, patch, send, pans);
    for (const pans of [CENTRE, NEAR, THROUGH]) expect(bytes(core, patch, send, pans).equals(old(pans)), pans.join()).toBe(true);
    expect(old(NEAR).subarray(0, BLOCK * 4).equals(old(CENTRE).subarray(0, BLOCK * 4))).toBe(false); // the pan byte is heard
    WRITES.forEach((name, k) => {
      // only the wrong form of this voice's own loop is heard, and only in the centre
      expect(bytes(broken[k], patch, send, CENTRE).equals(old(CENTRE)), `${name} wrong, centre`).toBe(name !== loop);
      expect(bytes(broken[k], patch, send, NEAR).equals(old(NEAR)), `${name} wrong, beside`).toBe(true);
    });
  });
});

/**
 * A steady voice leaves out its control work (`settle` in hy_core.s). The core whose `settle` never calls a voice
 * steady has to give the same bytes; each case is heard when one test of `settle` is missing.
 */
describe.skipIf(!TOOLS)('Amiga hybrid steady voices on the Musashi host', () => {
  const set = (byte: number, value: number) => [0x1000 + ENTRY.setParam, WORK, 0, 0, 0, 0, 0, byte, value];
  const FILTER = 2, LATER = 6, POSITION_ENVELOPE = 42; // the bytes of filter and envelope are 6 further on in a synth voice
  const STAGE = 'cmp.w   #3,hv_fenv+en_stage(a2)';
  it.each([
    ['A and B of the filter', { switches: FILTER, cutoff: 100 }, {}, [], [set(PATCH.resonance + LATER, 200)], 'cmp.l   hv_fnow(a2),d1'],
    // one step of the sustain level moves G here, and neither A nor B
    ['G of the filter', { switches: FILTER, cutoff: 250, filterEnvelope: 1, filterSustain: 60 }, {}, [], [set(PATCH.filterSustain + LATER, 60 + 1)], 'cmp.l   hv_fnow+4(a2),d1'],
    ['a glide', {}, { glide: 200 }, [], [noteOn(0, 1, 61)], 'tst.l   hv_glide(a2)'],
    ['a filter envelope without a filter', { filterAttack: 170, filterDecay: 150, filterSustain: 60, filterEnvelope: 60, cutoff: 60 }, {}, [set(POSITION_ENVELOPE, 100)], [set(PATCH.switches, FILTER)], STAGE],
  ] as const)('%s', (_, patch, synth, first, then, test) => {
    const text = readFileSync(join(CORE_DIR, 'hy_core.s'), 'utf8'), at = text.indexOf('\nsettle:\n') + 9;
    expect(at).toBeGreaterThan(9);
    const from = text.indexOf(test, at), to = text.indexOf('\n', text.indexOf('\n', from) + 1); // the test and its branch
    expect(text.slice(from, to)).toMatch(/\n\s+bne\.w\s+\.moves$/);
    const played = (using: Buffer) => {
      const keep = core;
      core = using;
      try {
        const mixed = (b: number) => [0x1000 + ENTRY.mixBlock, WORK, ...OUT.map((o) => o + b * BLOCK)];
        const r = run(song([{ sample: [0], loop: 0, patch, synth: { wave1: SAW, ...synth } }]),
          [init(), noteOn(0, 1, 40), ...first.map((c) => [...c]), mixed(0), mixed(1), ...then.map((c) => [...c]), ...[2, 3, 4, 5].map(mixed)]);
        return Buffer.concat(OUT.map((o) => r.ram.subarray(o, o + 6 * BLOCK)));
      } finally { core = keep; }
    };
    const always = played(assemble('always', `${text.slice(0, at)}        moveq   #1,d0\n        rts\n${text.slice(at)}`));
    expect(played(core!).equals(always), 'the bytes of a voice that never skips').toBe(true);
    expect(played(assemble('missing', `${text.slice(0, from)}nop${text.slice(to)}`)).equals(always), 'without the test').toBe(false);
  });
});
