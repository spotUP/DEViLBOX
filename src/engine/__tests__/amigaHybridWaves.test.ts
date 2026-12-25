/**
 * Wavetables and phase modulation of the Amiga hybrid player (amiga-hybrid/core/hy_waves.s) on the Musashi host, against
 * exact sums of sines; the wavetable block of a song in the validator, the player's wasm and the export.
 *
 * Needs vasmm68k_mot and musashi-host/tools/build/hy_cli (sh musashi-host/tools/build_hy_cli.sh); the core part is skipped without them.
 */
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import {
  describeAmigaHybrid, getAmigaHybridWasm, readHybridWavetables, withHybridWavetables, type AmigaHybridWasmModule,
} from '@/lib/import/formats/amigaHybridWasm';
import { HYBRID_WAVE_GENERATORS, hybridWaveValue, withHybridWaveValue } from '@/engine/amigahybrid/amigaHybridParams';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { exportAmigaHybrid } from '@/lib/export/AmigaHybridExporter';
import { ROOT, songBuffer } from './workletHarness';

const VASM = '/opt/homebrew/bin/vasmm68k_mot';
const CLI = resolve(ROOT, 'musashi-host/tools/build/hy_cli');
const CORE = 0x1000, SONG = 0x40000, WORK = 0x60000, OUT = [0x70000, 0x71000, 0x72000, 0x73000], WAVES = 0x80000;
const ENTRY = { size: 0, init: 4, mixBlock: 8, noteOn: 12, waveSize: 32, waveBuild: 36, waveAttach: 40 };
/** Offsets in hy_core.s: hs_scratch (the source of the last voice, 16 bits), and of voice 0 hv_step1, hv_step2, hv_wavenow. */
const SCRATCH = 0xd4, STEP1 = 0x834 + 0x1c, STEP2 = 0x834 + 0x24, WAVE_NOW = 0x834 + 0x104, VOWEL_TO = 0x834 + 0x10e;
const SAW = 0, SINE = 3, TABLE = 5;
/** Copies of a frame, with 1, 2, 4 to 128 harmonics: words in a cycle as a power of two. */
const COPIES = [6, 6, 7, 7, 8, 8, 9, 10];

interface Table { levels: number[]; frames: number; power: number }
/** Four frames of 8 harmonics, every level a whole number of halvings (16 steps). */
const HALVINGS = [[0, 1, 2, 3, 4, 5, 6, 7], [0, -1, 1, -1, 2, -1, 3, -1], [3, 0, 3, 3, 3, 3, 3, 3], [-1, -1, -1, 0, -1, -1, -1, -1]];
const TABLES: Table[] = [{ levels: HALVINGS.flat().map((n) => (n < 0 ? 0 : 255 - 16 * n)), frames: 4, power: 3 }];

const PATCH = {
  volume: 0, pan: 1, sustain: 10, switches: 12, wave1: 13, width: 14, wave2: 15, pitch2: 16, level2: 18, cutoff: 21, filterDecay: 25, filterSustain: 26,
  lfoRate: 30, unison: 37, detune: 38, spread: 39, phase: 40, position: 41, positionEnvelope: 42, positionLfo: 43,
  vowel: 44, vowelAmount: 45, vowelEnvelope: 46,
};
type Patch = Partial<Record<keyof typeof PATCH, number>>;

let dir = '';
let core: Buffer;
function run(ram: Buffer, calls: number[][]): { ram: Buffer; answers: number[] } {
  writeFileSync(join(dir, 'in'), ram);
  const text = execFileSync(CLI, [join(dir, 'in'), join(dir, 'out'),
    ...calls.map(([entry, ...c]) => [CORE + entry, ...c, 0, 0, 0, 0, 0].slice(0, Math.max(6, c.length + 1)).map((v) => v.toString(16)).join(','))], { encoding: 'utf8' });
  return { ram: readFileSync(join(dir, 'out')), answers: text.trim().split('\n').map((l) => parseInt(l, 16)) };
}
const block = [ENTRY.mixBlock, WORK, ...OUT];

/** The wavetable block at offset `at` of a song. */
function waveBlock(at: number, tables: Table[]): Buffer {
  const b = Buffer.alloc(4 + 8 * tables.length + tables.reduce((n, t) => n + t.levels.length, 0));
  b[0] = tables.length;
  let levels = 4 + 8 * tables.length;
  tables.forEach((t, i) => {
    b.writeUInt32BE(at + levels, 4 + 8 * i);
    b[8 + 8 * i] = t.frames;
    b[9 + 8 * i] = t.power;
    b.set(t.levels, levels);
    levels += t.levels.length;
  });
  return b;
}

/** Memory after init, with the wavetables built and attached (unless `waves` is false) and note 49 on. */
function started(patch: Patch, samples = 32, waves = true, note = 49): Buffer {
  const ram = Buffer.alloc(0x200000);
  core.copy(ram, CORE);
  ram.writeUInt16BE(124, SONG + 0x08);
  ram.writeUInt16BE(samples, SONG + 0x0a);
  ram[SONG + 0x10] = ram[SONG + 0x11] = 1;
  ram.writeUInt32BE(0x40, SONG + 0x20);
  ram.writeUInt32BE(0x200, SONG + 0x2c);
  ram.writeUInt32BE(0x1000, SONG + 0x3c);
  ram[SONG + 0x40] = 128;
  ram[SONG + 0x200] = 1;
  ram.writeUInt32BE(0x600, SONG + 0x204);
  for (const [name, value] of Object.entries({ volume: 255, pan: 128, sustain: 255, cutoff: 255, filterSustain: 255, width: 128, ...patch })) {
    ram[SONG + 0x600 + PATCH[name as keyof typeof PATCH]] = value & 255;
  }
  waveBlock(0x1000, TABLES).copy(ram, SONG + 0x1000);
  const size = run(ram, [[ENTRY.waveSize, SONG]]).answers[0];
  ram.fill(0xaa, WAVES - 64, WAVES + size + 64);
  const steps = TABLES.reduce((n, t) => n + t.frames, 0);
  const built = run(ram, [[ENTRY.init, SONG, WORK],
    ...(waves ? Array.from({ length: steps }, (_, i) => [ENTRY.waveBuild, SONG, WAVES, 0, 0, 0, i]) : []),
    [ENTRY.waveAttach, WORK, waves ? WAVES : 0], [ENTRY.noteOn, WORK, 0, 0, 0, 0, 0, 1, note]]);
  if (waves) {
    expect(built.answers.slice(1, 1 + steps)).toEqual(Array.from({ length: steps }, (_, i) => (i + 1) % steps));
    for (const at of [WAVES - 64, WAVES + size]) expect(built.ram.subarray(at, at + 64).every((b) => b === 0xaa)).toBe(true);
  }
  return built.ram;
}

/** The oscillators' sound of the first `slices` slices, before filter and gain, and the memory after them. */
function source(patch: Patch, slices = 12): { out: number[]; ram: Buffer } {
  let ram = started(patch);
  const out: number[] = [];
  for (let s = 0; s < slices; s++) {
    ram = run(ram, [block]).ram;
    for (let i = 0; i < 32; i++) out.push(ram.readInt16BE(WORK + SCRATCH + i * 2));
  }
  return { out, ram };
}
/** The four Paula buffers of the 6th block. */
const sound = (patch: Patch, waves = true) => {
  const { ram } = run(started(patch, 572, waves), Array.from({ length: 6 }, () => block));
  return Buffer.concat(OUT.map((o) => ram.subarray(o, o + 572)));
};
const position = (patch: Patch, slices = 8) => run(started({ wave1: TABLE, ...patch }), Array.from({ length: slices }, () => block)).ram.readInt32BE(WORK + WAVE_NOW)
  / ((TABLES[0].frames - 1) * 32768);
const farthest = (a: number[], b: number[]) => a.reduce((worst, x, i) => Math.max(worst, Math.abs(x - b[i])), 0);

/** The copies of frame `f` as exact sums, the loudest sample of all of them 8192. */
function exactFrame(f: number): number[][] {
  const copies = [0, 1, 2, 3].map((k) => Array.from({ length: 2 ** COPIES[k] + 1 }, (_, i) =>
    HALVINGS[f].slice(0, 2 ** k).reduce((sum, n, h) => sum + (n < 0 ? 0 : 2 ** -n * Math.sin((2 * Math.PI * (h + 1) * i) / 2 ** COPIES[k])), 0)));
  const peak = Math.max(...copies.flat().map(Math.abs));
  return copies.map((c) => c.map((x) => (x * 8192) / peak));
}

describe.skipIf(![VASM, CLI].every(existsSync))('wavetables and phase modulation on the Musashi host', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'hy-waves-'));
    execFileSync(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', join(dir, 'core'), resolve(ROOT, 'amiga-hybrid/core/hy_core.s')]);
    core = readFileSync(join(dir, 'core'));
  });
  afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  it('builds every copy of every frame within 4 of 8192 of the exact sums, inside its own memory', () => {
    const ram = started({ wave1: TABLE });
    let at = ram.readUInt32BE(WAVES);
    for (let f = 0; f < TABLES[0].frames; f++) {
      for (const copy of exactFrame(f)) {
        expect(farthest(copy.map((_, i) => ram.readInt16BE(at + i * 2)), copy)).toBeLessThan(4);
        at += copy.length * 2 + 2;
      }
    }
  });

  it('plays the frame at the position, and between two frames the mix of both', () => {
    for (const [value, first, part] of [[0, 0, 0], [255, 3, 0], [128, 1, (128 / 255) * 3 - 1]]) {
      const { out, ram } = source({ wave1: TABLE, position: value });
      const step = ram.readUInt32BE(WORK + STEP1);
      const [a, b] = [exactFrame(first)[3], exactFrame(Math.min(3, first + 1))[3]];
      // the position slides to its value over the first slice
      const read = (copy: number[], at: number) => copy[Math.floor(at)] * (1 - (at % 1)) + copy[Math.floor(at) + 1] * (at % 1);
      const want = out.map((_, i) => { const at = (((i * step) % 2 ** 32) / 2 ** 32) * 128; return read(a, at) * (1 - part) + read(b, at) * part; });
      expect(farthest(out.slice(64), want.slice(64))).toBeLessThan(16);
    }
  });

  it('moves the position with the patch byte, the filter envelope and the low frequency oscillator', () => {
    expect(position({})).toBe(0);
    expect(position({ position: 255 })).toBeCloseTo(1, 3);
    expect(position({ position: 128 })).toBeCloseTo(128 / 255, 3);
    for (const switches of [0, 2]) expect(position({ positionEnvelope: 127, filterSustain: 128, switches }, 2000)).toBeCloseTo(0.5, 1);
    expect(position({ position: 255, positionEnvelope: -128 }, 2000)).toBeCloseTo(0, 2);
    const swing = [100, 200, 300, 400, 500].map((n) => position({ position: 128, positionLfo: 255, lfoRate: 200 }, n));
    expect(Math.max(...swing) - Math.min(...swing)).toBeGreaterThan(0.2);
  });

  it('bends the phase of oscillator 1 by oscillator 2: two sines are sin(p1 + index x sin p2)', () => {
    const { out, ram } = source({ wave1: SINE, wave2: SINE, switches: 1, pitch2: 12, phase: 32 });
    const phase = (step: number, i: number) => (((i * step) % 2 ** 32) / 2 ** 32) * 2 * Math.PI;
    const [step1, step2] = [STEP1, STEP2].map((o) => ram.readUInt32BE(WORK + o));
    const want = (index: number) => out.map((_, i) => 8192 * Math.sin(phase(step1, i) + index * Math.sin(phase(step2, i))));
    expect(farthest(out, want((2 * Math.PI * 32) / 128))).toBeLessThan(8192 * 0.03); // the sine tables are read up to a word late, twice
    expect(farthest(out, want(0))).toBeGreaterThan(4000);
  });

  it('plays the ordinary saw without wave memory, and for a wavetable the song does not have', () => {
    const saw = sound({ wave1: SAW, position: 90 });
    expect(saw.some((b) => b !== 0)).toBe(true);
    expect(sound({ wave1: TABLE, position: 90 }, false).equals(saw)).toBe(true);
    expect(sound({ wave1: TABLE + 6, position: 90 }).equals(saw)).toBe(true);
    expect(sound({ wave1: TABLE, position: 90 }).equals(saw)).toBe(false);
  });

  it('runs the vowel filter behind every source, its envelope at one speed, and not at amount 0', () => {
    const sources: Patch[] = [{ wave1: SAW }, { wave1: TABLE, position: 90 }, { wave1: SAW, switches: 1, pitch2: 7, phase: 50 }];
    const envelope = { vowelAmount: 255, vowelEnvelope: 127, filterDecay: 200, filterSustain: 0 };
    const vowel = (patch: Patch) => run(started({ ...patch, ...envelope }), Array.from({ length: 300 }, () => block)).ram.readUInt16BE(WORK + VOWEL_TO);
    const moved = vowel(sources[0]);
    expect(moved).toBeGreaterThan(0);
    for (const one of sources) {
      const dry = sound(one);
      expect(sound({ ...one, vowel: 128 }).equals(dry)).toBe(true);
      expect(sound({ ...one, vowel: 128, vowelAmount: 255 }).equals(dry)).toBe(false);
      expect(vowel(one)).toBe(moved);
    }
  });

  it('plays one voice for unison with a wavetable or phase modulation, and unison as ever without them', () => {
    const unison = { unison: 7, detune: 60, spread: 200 };
    const two = { switches: 1, pitch2: 7, level2: 120 };
    for (const one of [{ wave1: TABLE, position: 90 }, { wave1: TABLE, phase: 50, ...two }, { wave1: SAW, phase: 50, ...two }, { wave1: 1, phase: 50, ...two }] as Patch[]) {
      expect(sound({ ...one, ...unison }).equals(sound(one))).toBe(true);
    }
    // without oscillator 2 nothing bends the phase, so the amount does nothing
    expect(sound({ wave1: SAW, phase: 50, ...unison }).equals(sound({ wave1: SAW, ...unison }))).toBe(true);
    expect(sound({ wave1: SAW, ...unison }).equals(sound({ wave1: SAW }))).toBe(false);
  });
});

describe('a song with wavetables in the wasm player and the export', () => {
  interface Player extends AmigaHybridWasmModule {
    _hy_wasm_load(file: number, length: number, rate: number): number;
    _hy_wasm_mix_block(out: number): number;
    _hy_wasm_note_on(track: number, instrument: number, note: number, volume: number): void;
    _hy_wasm_load_counts(out: number): void;
    _hy_wasm_replace(file: number, length: number): number;
  }
  let player: Player;
  let restoreFetch = (): void => {};
  beforeAll(async () => {
    restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
    player = (await getAmigaHybridWasm()) as Player;
  });
  afterAll(() => restoreFetch());

  /** The test song with TABLES, its first subtractive instrument on wavetable 1. */
  function withWaves(): { file: Buffer; at: number; patch: number; instrument: number } {
    const old = Buffer.from(songBuffer('public/data/songs/amiga-hybrid/test-song.hyb'));
    const at = (old.length + 3) & ~3;
    const file = Buffer.concat([old, Buffer.alloc(at - old.length), waveBlock(at, TABLES)]);
    file.writeUInt32BE(file.length, 0x38);
    file.writeUInt32BE(at, 0x3c);
    const table = file.readUInt32BE(0x2c);
    const index = Array.from({ length: file[0x11] }, (_, i) => file[table + i * 24]).indexOf(1);
    const patch = file.readUInt32BE(table + index * 24 + 4);
    file[patch + 13] = TABLE;
    return { file, at, patch, instrument: index + 1 };
  }
  const verdict = (file: Buffer) => {
    try { describeAmigaHybrid(player, file); return 'ok'; } catch (e) { return (e as Error).message; }
  };

  it('accepts it, and refuses a damaged one', () => {
    const { file, at, patch } = withWaves();
    expect(verdict(file)).toBe('ok');
    const word = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const damage: [string, number, number[]][] = [
      ['block outside', 0x3c, word(0x7f000000)], ['block in the header', 0x3c, word(8)], ['block at the end', 0x3c, word(file.length - 2)],
      ['no block, but its wave', 0x3c, word(0)], ['no tables', at, [0]], ['9 tables', at, [9]], ['tables past the end', at, [8]], ['reserved byte', at + 1, [1]],
      ['levels outside', at + 4, word(file.length - 8)], ['levels far outside', at + 4, word(0xfffffff0)], ['1 frame', at + 8, [1]], ['65 frames', at + 8, [65]],
      ['256 harmonics', at + 9, [8]], ['too many levels', at + 8, [64, 7]], ['reserved word', at + 10, [0, 1]],
      ['a wavetable the song does not have', patch + 13, [6]], ['wave 13', patch + 13, [13]],
    ];
    for (const [name, offset, bytes] of damage) {
      const bad = Buffer.from(file);
      bad.set(bytes, offset);
      expect(verdict(bad), name).toMatch(/^Amiga Hybrid: /);
    }
  });

  it('plays the wavetable, and counts it for the load meter', () => {
    const morphs = [SAW, TABLE].map((wave) => {
      const { file, patch, instrument } = withWaves();
      file[patch + 13] = wave;
      const at = player._malloc(file.length), out = player._malloc(0x4000);
      player.HEAPU8.set(file, at);
      player._hy_wasm_load(at, file.length, 48000);
      player._hy_wasm_note_on(0, instrument, 49, 255);
      player._hy_wasm_mix_block(out);
      player._hy_wasm_load_counts(out);
      const counts = new Int32Array(player.HEAPU8.slice(out, out + 57 * 4).buffer);
      player._free(at);
      player._free(out);
      return counts[44]; // waveMorph, see WAVES in amigaHybridCost.ts
    });
    expect(morphs[0]).toBe(0);
    expect(morphs[1]).toBeGreaterThan(0);
  });

  it('keeps the wavetables through the grid, an edit and the export', async () => {
    const { file, instrument } = withWaves();
    const song = await parseAmigaHybridFile(new Uint8Array(file).buffer, 'waves.hyb');
    const blank = song.patterns[0].channels[0].rows.map(() => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }));
    for (const p of song.patterns) p.channels.push({ ...p.channels[0], id: `${p.id}-new`, channelMeta: undefined, rows: p.channels[0].rows.map((_, i) => ({ ...blank[i % blank.length] })) });
    song.songPositions.push(0);
    const saved = Buffer.from((await exportAmigaHybrid(song)).data);
    expect(verdict(saved)).toBe('ok');
    expect(saved[0x10]).toBe(file[0x10] + 1);
    const at = saved.readUInt32BE(0x3c);
    expect(at).not.toBe(file.readUInt32BE(0x3c)); // the block had to move
    expect(saved.subarray(at, at + waveBlock(at, TABLES).length)).toEqual(waveBlock(at, TABLES));
    expect(saved[saved.readUInt32BE(saved.readUInt32BE(0x2c) + (instrument - 1) * 24 + 4) + 13]).toBe(TABLE);
  });

  /* ---- the editor: its controls reach the file and the playing voice ---- */

  it('the editor writes the block the player reads: add, change, more, fewer, none', () => {
    const plain = new Uint8Array(songBuffer('public/data/songs/amiga-hybrid/test-song.hyb'));
    expect(readHybridWavetables(player, plain)).toEqual([]);
    const one = withHybridWavetables(player, plain, TABLES)!;
    expect(verdict(Buffer.from(one))).toBe('ok');
    const place = (plain.length + 3) & ~3;
    expect(Buffer.from(one.subarray(place)).equals(waveBlock(place, TABLES))).toBe(true); // the block of the hand-made file
    expect([Buffer.from(one).readUInt32BE(0x38), Buffer.from(one).readUInt32BE(0x3c)]).toEqual([one.length, place]);
    expect(readHybridWavetables(player, one)).toEqual(TABLES);
    const starters = HYBRID_WAVE_GENERATORS.map((g) => g.make());
    const five = withHybridWavetables(player, one, [...TABLES, ...starters])!;
    expect(verdict(Buffer.from(five))).toBe('ok');
    expect(readHybridWavetables(player, five)).toEqual([...TABLES, ...starters]);
    expect(five.length).toBe(one.length + 4 * 8 + 3 * 2048 + 256); // the old block is not left behind
    const back = withHybridWavetables(player, five, [])!;
    expect(back.length - plain.length).toBeLessThan(4);
    expect(Buffer.from(back.subarray(0x40, plain.length)).equals(Buffer.from(plain.subarray(0x40)))).toBe(true);
    expect(verdict(Buffer.from(back))).toBe('ok');
    // an instrument plays wavetable 1: the song without it is refused, and nothing is written
    expect(withHybridWavetables(player, new Uint8Array(withWaves().file), [])).toBeNull();
    expect(withHybridWavetables(player, plain, [{ frames: 64, power: 7, levels: new Array<number>(64 << 7).fill(255) }])).toBeNull();
  });

  it('the starter shapes and the three stored values of a wavetable', () => {
    const [sawToSquare, growing, formant, organ] = HYBRID_WAVE_GENERATORS.map((g) => g.make());
    for (const t of [sawToSquare, growing, formant, organ]) {
      expect(t.levels.length).toBe(t.frames << t.power);
      for (let f = 0; f < t.frames; f++) expect(Math.max(...t.levels.slice(f << t.power, (f + 1) << t.power))).toBe(255);
    }
    expect(sawToSquare.levels.slice(0, 4)).toEqual([255, 239, 230, 223]); // 1/n: 16 a halving
    expect(sawToSquare.levels.slice(15 * 128, 15 * 128 + 4)).toEqual([255, 0, 230, 0]);
    expect(growing.levels.slice(0, 128).filter((v) => v > 0)).toEqual([255]);
    expect(organ.levels.slice(15 * 16, 16 * 16).filter((v) => v > 0).length).toBe(9);
    const table = TABLES[0];
    const more = withHybridWaveValue(table, 'wavetableFrames', 6);
    expect([more.frames, more.levels.length, more.levels.slice(40)]).toEqual([6, 48, table.levels.slice(24)]);
    const wide = withHybridWaveValue(table, 'wavetableHarmonics', 4);
    expect([wide.power, wide.levels.slice(16, 32)]).toEqual([4, [...table.levels.slice(8, 16), 0, 0, 0, 0, 0, 0, 0, 0]]);
    expect(withHybridWaveValue({ ...table, frames: 64, levels: [] }, 'wavetableHarmonics', 7).power).toBe(5); // 2048 levels at most
    expect(withHybridWaveValue({ ...table, power: 7, levels: [] }, 'wavetableFrames', 64).frames).toBe(16);
    const level = withHybridWaveValue(table, 'wavetableHarmonicLevel', 77, 2, 5);
    expect(hybridWaveValue(level, 'wavetableHarmonicLevel', 2, 5)).toBe(77);
    expect(level.levels.filter((v, i) => v !== table.levels[i]).length).toBe(1);
  });

  describe('a held note', () => {
    const put = (bytes: Uint8Array, use: (at: number) => number): number => {
      const at = player._malloc(bytes.length);
      player.HEAPU8.set(bytes, at);
      const answer = use(at);
      player._free(at);
      return answer;
    };
    const blocks = (count: number): Buffer => {
      const out = player._malloc(0x4000);
      const all = Array.from({ length: count }, () => Buffer.from(player.HEAPU8.slice(out, out + 4 * player._hy_wasm_mix_block(out))));
      player._free(out);
      return Buffer.concat(all);
    };
    /** The song with a moving filter envelope and LFO, oscillator 2 switched on, in the middle of the wavetable. */
    const song = (): { file: Buffer; patch: number; instrument: number } => {
      const made = withWaves();
      const base: Patch = { switches: made.file[made.patch + PATCH.switches] | 1, position: 100, filterDecay: 120, filterSustain: 0, lfoRate: 200, unison: 0 };
      for (const [key, v] of Object.entries(base)) made.file[made.patch + PATCH[key as keyof typeof PATCH]] = v;
      return made;
    };
    const strike = (bytes: Uint8Array, instrument: number): Buffer => {
      expect(put(bytes, (at) => player._hy_wasm_load(at, bytes.length, 48000))).toBe(0);
      player._hy_wasm_note_on(0, instrument, 49, 255);
      return blocks(10);
    };
    /** Hold a note, edit the song under it, and give what sounds from then on; `held`: the player keeps the note. */
    const after = (edit: (file: Buffer, patch: number) => Uint8Array, held: boolean): Buffer => {
      const { file, patch, instrument } = song();
      strike(file, instrument);
      const next = edit(file, patch);
      const kept = put(next, (at) => player._hy_wasm_replace(at, next.length)) === 0;
      expect(kept).toBe(held);
      if (!kept) strike(next, instrument); // as the worklet does: open the edited song and strike the key again
      return blocks(30);
    };
    const tables = (file: Uint8Array): Table[] => readHybridWavetables(player, file);
    const withTables = (file: Uint8Array, change: (t: Table) => Table): Uint8Array => withHybridWavetables(player, new Uint8Array(file), tables(file).map(change))!;

    it('hears every new control', () => {
      const same = after((file) => file, true);
      expect(same.some((b) => b !== 0)).toBe(true);
      expect(after((file) => file, true).equals(same)).toBe(true);
      for (const [key, v] of [['phase', 90], ['position', 220], ['positionEnvelope', 110], ['positionEnvelope', 0x90], ['positionLfo', 220]] as const) {
        const edited = after((file, patch) => { file[patch + PATCH[key]] = v; return file; }, true);
        expect(edited.equals(same), `${key} ${v}`).toBe(false);
      }
      // The editor writing the same wavetables back changes nothing.
      expect(after((file) => withTables(file, (t) => t), true).equals(same)).toBe(true);
      // Frames and harmonics give the wave memory another layout: the song opens again and the key is struck again.
      const made = song();
      strike(made.file, made.instrument);
      const struck = blocks(30);
      for (const [key, v] of [['wavetableFrames', 2], ['wavetableHarmonics', 0]] as const) {
        const edited = after((file) => withTables(file, (t) => withHybridWaveValue(t, key, v)), false);
        expect(edited.equals(struck), key).toBe(false);
      }
    });

    it('goes on through other harmonic levels and sounds as if the song had them from the start', () => {
      const samples = (b: Buffer): Int8Array => new Int8Array(b.buffer, b.byteOffset, b.length);
      const apart = (a: Buffer, b: Buffer): number => {
        const [x, y] = [samples(a), samples(b)].map((all) => all.slice(all.length >> 1)); // the filter has forgotten the old wave
        return x.reduce((sum, v, i) => sum + Math.abs(v - y[i]), 0) / x.length;
      };
      const same = after((file) => file, true);
      const edits: Array<[string, (t: Table) => Table]> = [
        ['one level', (t) => withHybridWaveValue(t, 'wavetableHarmonicLevel', 0, 1, 0)],
        ['a level of the next frame', (t) => withHybridWaveValue(t, 'wavetableHarmonicLevel', 0, 2, 1)],
        ['every level', (t) => ({ ...t, levels: [...t.levels].reverse() })],
      ];
      for (const [name, edit] of edits) {
        const { file, instrument } = song();
        strike(withTables(file, edit), instrument);
        const fromStart = blocks(30);
        const edited = after((f) => withTables(f, edit), true);
        expect(apart(fromStart, same), name).toBeGreaterThan(0.5);
        expect(apart(edited, fromStart), name).toBeLessThan(apart(fromStart, same) / 20);
      }
    });
  });
});
