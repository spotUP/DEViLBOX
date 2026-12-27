/**
 * Amiga Hybrid (.hyb) in the app: public/amiga-hybrid/AmigaHybrid.wasm runs the 68k core of the Amiga player, and must
 * make the blocks that the same core makes on the native Musashi host. The real worklet plays, swaps an edited song and
 * sounds single notes; the parser and the exporter give a file back as it was.
 *
 * The comparison needs vasmm68k_mot and musashi-host/tools/build/hy_cli (sh musashi-host/tools/build_hy_cli.sh); it is
 * skipped without them. The songs are the test songs of the core (public/data/songs/amiga-hybrid).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { getAmigaHybridWasm, readHybridBlock, writeHybridBlock, type AmigaHybridWasmModule, describeAmigaHybrid, readHybridSample, withHybridSample } from '@/lib/import/formats/amigaHybridWasm';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { exportAmigaHybrid } from '@/lib/export/AmigaHybridExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { HYBRID_COMPRESSOR_START } from '@/engine/amigahybrid/amigaHybridParams';
import type { TrackerCell } from '@/types';
import { ROOT, songBuffer, startWorklet, stereoOutputs } from './workletHarness';

interface Player extends AmigaHybridWasmModule {
  _hy_wasm_load(file: number, length: number, rate: number): number;
  _hy_wasm_mix_block(out: number): number;
  _hy_wasm_set_pos(order: number, row: number): void;
  _hy_wasm_note_on(track: number, instrument: number, note: number, volume: number): void;
  _hy_wasm_volume(channel: number): number;
  _hy_wasm_replace(file: number, length: number): number;
  _hy_wasm_render(out: number, frames: number): number;
  HEAPF32: Float32Array;
}

const SONGS = 'public/data/songs/amiga-hybrid';
const SONG = `${SONGS}/test-song.hyb`, EFFECTS = `${SONGS}/test-song-effects.hyb`, FOUR = `${SONGS}/test-song-four-channels.hyb`;
const VASM = '/opt/homebrew/bin/vasmm68k_mot';
const CLI = resolve(ROOT, 'musashi-host/tools/build/hy_cli');
const CORE_AT = 0x1000, SONG_AT = 0x40000, WORK_AT = 0x60000, OUT_AT = 0x100000;
const ENTRY = { init: 4, mixBlock: 8, noteOn: 12, setPos: 24 };
const RATE = 48000;

let dir = '';
let restoreFetch = (): void => {};
let player: Player;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hybrid-'));
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  player = (await getAmigaHybridWasm()) as Player;
});
afterAll(() => { restoreFetch(); rmSync(dir, { recursive: true, force: true }); });

const blockOf = (path: string): number => readFileSync(resolve(ROOT, path)).readUInt16BE(0x0a);

/** `count` blocks of the core on the native host, one after another; `first` is called between init and the blocks. */
function nativeBlocks(path: string, count: number, first: number[][] = []): Buffer {
  const core = join(dir, 'core');
  if (!existsSync(core)) execFileSync(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', core, resolve(ROOT, 'amiga-hybrid/core/hy_core.s')]);
  const ram = Buffer.alloc(0x200000);
  readFileSync(core).copy(ram, CORE_AT);
  readFileSync(resolve(ROOT, path)).copy(ram, SONG_AT);
  writeFileSync(join(dir, 'in'), ram);
  const block = blockOf(path);
  const calls = [
    [CORE_AT + ENTRY.init, SONG_AT, WORK_AT], ...first,
    ...Array.from({ length: count }, (_, i) => [CORE_AT + ENTRY.mixBlock, WORK_AT, ...[0, 1, 2, 3].map((c) => OUT_AT + (i * 4 + c) * block)]),
  ];
  execFileSync(CLI, [join(dir, 'in'), join(dir, 'out'),
    ...calls.map((c) => [...c, 0, 0, 0, 0, 0].slice(0, Math.max(6, c.length)).map((v) => v.toString(16)).join(','))]);
  return readFileSync(join(dir, 'out')).subarray(OUT_AT, OUT_AT + count * 4 * block);
}

function load(path: string, rate = RATE): void {
  const bytes = new Uint8Array(songBuffer(path));
  const at = player._malloc(bytes.length);
  player.HEAPU8.set(bytes, at);
  expect(player._hy_wasm_load(at, bytes.length, rate)).toBe(0);
  player._free(at);
}

function wasmBlocks(count: number): Buffer {
  const at = player._malloc(4 * 1024);
  const blocks = Array.from({ length: count }, () => {
    const block = player._hy_wasm_mix_block(at);
    return Buffer.from(player.HEAPU8.slice(at, at + 4 * block));
  });
  player._free(at);
  return Buffer.concat(blocks);
}

describe.skipIf(!existsSync(VASM) || !existsSync(CLI))('the wasm player is the 68k core of the Amiga player', () => {
  it.each([SONG, EFFECTS, FOUR])('%s: 400 blocks equal the native Musashi host', (path) => {
    const native = nativeBlocks(path, 400);
    load(path);
    const wasm = wasmBlocks(400);
    expect(wasm.length).toBe(native.length);
    expect(wasm.equals(native)).toBe(true);
    expect(new Set(native).size, 'the blocks hold sound').toBeGreaterThan(100);
  });

  it('a note on a held song equals the native host, for every instrument', () => {
    const instruments = readFileSync(resolve(ROOT, SONG))[0x11];
    for (let i = 1; i <= instruments; i++) {
      const native = nativeBlocks(SONG, 20, [
        [CORE_AT + ENTRY.setPos, WORK_AT, 0, 0, 0, 0, 0xffffffff, 0, 0],
        [CORE_AT + ENTRY.noteOn, WORK_AT, 0, 0, 0, 0, 0, i, 49],
      ]);
      load(SONG);
      player._hy_wasm_set_pos(-1, 0);
      player._hy_wasm_note_on(0, i, 49, 64);
      expect(wasmBlocks(20).equals(native), `instrument ${i}`).toBe(true);
      expect(new Set(native).size, `instrument ${i} sounds`).toBeGreaterThan(20);
    }
  });

  it.each([[SONG, [64, 64, 1, 1], 124], [FOUR, [64, 64, 64, 64], 161]] as const)('%s: Paula plays the blocks at volumes %j', (path, volumes, period) => {
    load(path);
    expect([0, 1, 2, 3].map((c) => player._hy_wasm_volume(c))).toEqual(volumes);
    const count = 100, block = blockOf(path);
    const native = nativeBlocks(path, count);
    // Channels 0 and 3 left, 1 and 2 right; the output sample is the mean of the Paula samples it covers.
    const sums = [[0, 3], [1, 2]].map((pair) => {
      const sum = new Float64Array(count * block + 1);
      for (let i = 0; i < count * block; i++) {
        const at = Math.floor(i / block) * 4 * block + (i % block);
        sum[i + 1] = sum[i] + pair.reduce((v, c) => v + native.readInt8(at + c * block) * volumes[c], 0) / 16384;
      }
      return (x: number): number => sum[Math.floor(x)] + (x % 1) * ((sum[Math.floor(x) + 1] ?? 0) - sum[Math.floor(x)]);
    });
    const step = 3546895 / period / RATE, frames = Math.floor((count - 1) * block / step);
    const at = player._malloc(128 * 8);
    let worst = 0;
    for (let n = 0; n + 128 <= frames; n += 128) {
      expect(player._hy_wasm_render(at, 128)).toBe(128);
      for (let i = 0; i < 128; i++) for (const side of [0, 1]) {
        const want = (sums[side]((n + i + 1) * step) - sums[side]((n + i) * step)) / step;
        worst = Math.max(worst, Math.abs(player.HEAPF32[at / 4 + i * 2 + side] - want));
      }
    }
    player._free(at);
    expect(worst).toBeLessThan(1e-5);
  });
});

const TOOLS = existsSync(VASM) && existsSync(CLI);

/** The saved file sounds the same in the app's player and on the native host. */
function soundsAsNative(bytes: Uint8Array, name: string, count = 300): Buffer {
  expect(bytes.length, 'the native memory map holds the song').toBeLessThan(WORK_AT - SONG_AT);
  const at = player._malloc(bytes.length);
  player.HEAPU8.set(bytes, at);
  expect(player._hy_wasm_load(at, bytes.length, RATE)).toBe(0);
  player._free(at);
  const wasm = wasmBlocks(count);
  if (TOOLS) {
    const path = join(dir, name);
    writeFileSync(path, bytes);
    expect(wasm.equals(nativeBlocks(path, count))).toBe(true);
  }
  return wasm;
}

describe('another shape and another sample', () => {
  it.each([SONG, EFFECTS, FOUR])('%s: tracks, orders and patterns are saved, load again equal, and sound as on the native host', async (path) => {
    const song = await parseAmigaHybridFile(songBuffer(path), 'test.hyb');
    const [first, second] = song.patterns;
    const blank = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, flag1: 0, flag2: 0 });
    for (const p of song.patterns) {
      p.channels.splice(1, 1);
      p.channels.push({ ...p.channels[0], id: `${p.id}-new`, channelMeta: undefined, rows: p.channels[0].rows.map(blank) });
    }
    first.length = 9;
    for (const ch of first.channels) ch.rows.length = 9;
    second.length += 7;
    for (const ch of second.channels) ch.rows.push(...Array.from({ length: 7 }, blank));
    second.channels[0].rows[second.length - 1] = { ...blank(), note: 49, instrument: 1 };
    song.patterns.push(structuredClone(second));
    song.songPositions = [song.patterns.length - 1, 0, 1, 1];

    const out = await exportAmigaHybrid(song);
    const back = await parseAmigaHybridFile(out.data, 'test.hyb');
    const jumps = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((c) => c.effTyp === 0x0b && c.eff * 256 + (c.eff2 ?? 0) >= 4);
    expect(out.warnings).toEqual(jumps.length ? [expect.stringMatching(new RegExp(`^${jumps.length} cell`))] : []);
    for (const jump of jumps) Object.assign(jump, { effTyp: 0, eff: 0, eff2: 0 });
    expect(back.songPositions).toEqual(song.songPositions);
    const cells = (s: typeof song): unknown => s.patterns.map((p) => [p.length, p.channels.map((c) => c.rows)]);
    expect(cells(back)).toEqual(cells(song));
    expect(back.instruments.map((i) => i.amigaHybrid?.params)).toEqual(song.instruments.map((i) => i.amigaHybrid?.params));
    const pans = (f: ArrayBuffer | Uint8Array): number[] => { const b = Buffer.from(f as Uint8Array); return [...b.subarray(b.readUInt32BE(0x20)).subarray(0, b[0x10])]; };
    const was = pans(new Uint8Array(songBuffer(path)));
    expect(pans(out.data)).toEqual([was[0], ...was.slice(2), path === FOUR ? (was.length - 1) & 3 : 128]);
    expect(Buffer.from((await exportAmigaHybrid(back)).data).equals(Buffer.from(out.data)), 'saved again it does not grow').toBe(true);
    expect(new Set(soundsAsNative(out.data, 'shape')).size).toBeGreaterThan(20);
  });

  it('a jump behind the end of a shorter order list goes, its note stays', async () => {
    const song = await parseAmigaHybridFile(songBuffer(SONG), 'test.hyb');
    song.songPositions = [0];
    for (const p of song.patterns) for (const c of p.channels) for (const cell of c.rows) if (cell.effTyp === 0x0b) Object.assign(cell, { effTyp: 0, eff: 0, eff2: 0 });
    Object.assign(song.patterns[0].channels[0].rows[2], { note: 50, instrument: 1, volume: 0, effTyp: 0x0b, eff: 0, eff2: 1 });
    const out = await exportAmigaHybrid(song);
    expect(out.warnings).toEqual([expect.stringMatching(/^1 cell/)]);
    expect((await parseAmigaHybridFile(out.data, 'test.hyb')).patterns[0].channels[0].rows[2]).toMatchObject({ note: 50, instrument: 1, effTyp: 0 });
  });

  it('a loaded sample is in the file, sounds as on the native host, and a second one takes its place', () => {
    const source = new Uint8Array(songBuffer(SONG));
    const h = describeAmigaHybrid(player, source);
    const i = h.patches.findIndex((p) => p.kind === 0) + 1;
    expect(i).toBeGreaterThan(0);
    const saw = Int8Array.from({ length: 5000 }, (_, n) => (n % 64) * 4 - 128);
    const one = withHybridSample(player, source, i, saw, 28604)!;
    expect(readHybridSample(player, one, i)).toEqual({ data: saw, rate: 28604, loopStart: 0, loopLength: 0 });
    expect(describeAmigaHybrid(player, one).patterns).toEqual(h.patterns);
    const before = soundsAsNative(source, 'old');
    expect(soundsAsNative(one, 'sample').equals(before), 'the sample is heard').toBe(false);
    const two = withHybridSample(player, one, i, saw.slice(0, 100), 22030)!;
    expect(two.length).toBe(one.length - 4900);
    expect(withHybridSample(player, source, h.patches.findIndex((p) => p.kind === 1) + 1, saw, 28604), 'a synth takes no sample').toBeNull();
  });

  it('a position behind the end of the order list plays from the start', () => {
    load(SONG);
    const start = wasmBlocks(50);
    load(SONG);
    player._hy_wasm_set_pos(200, 3);
    expect(new Set(wasmBlocks(50)).size).toBeGreaterThan(20);
    expect(new Set(start).size).toBeGreaterThan(20);
  });
});

describe('load and save', () => {
  it.each([SONG, EFFECTS, FOUR])('%s comes back byte for byte', async (path) => {
    const song = await parseAmigaHybridFile(songBuffer(path), 'test.hyb');
    const out = await exportAmigaHybrid(song);
    expect(Buffer.from(out.data).equals(readFileSync(resolve(ROOT, path)))).toBe(true);
    expect(out.warnings).toEqual([]);
    expect(out.filename).toBe('test.hyb');
  });

  it('shows the cells of the file', async () => {
    const song = await parseAmigaHybridFile(songBuffer(SONG), 'test.hyb');
    expect([song.numChannels, song.instruments.length, song.initialSpeed, song.initialBPM, song.restartPosition]).toEqual([5, 7, 6, 125, 1]);
    expect(song.patterns.map((p) => p.length)).toEqual([16, 16, 24, 16]);
    // the bytes at 560 + 4 * 6: 3a 06 1f 05 03 07; the file's volume 1-65 is the volume column's $10-$50
    expect(song.patterns[1].channels[4].rows[0]).toMatchObject({ note: 0x3a, instrument: 6, volume: 0x2e, effTyp: 5, eff: 3, eff2: 7 });
    // no text block in the file: no names are made up
    expect(song.instruments.map((i) => i.name)).toEqual(Array(7).fill(''));
  });

  it('saves an edited cell and a note on an empty row, and names a cell the player does not have', async () => {
    const song = await parseAmigaHybridFile(songBuffer(SONG), 'test.hyb');
    setGridBaseline(baselineOf(song.patterns)); // as applySong does
    const note: TrackerCell = { note: 60, instrument: 3, volume: 0x50, effTyp: 1, eff: 0, eff2: 8, effTyp2: 0, flag1: 0, flag2: 0 };
    Object.assign(song.patterns[1].channels[0].rows[0], note);
    const empty = song.patterns[0].channels[0].rows[5];
    expect(empty.note).toBe(0);
    Object.assign(empty, note);
    const out = await exportAmigaHybrid(song);
    expect(out.warnings).toEqual([]);
    const back = await parseAmigaHybridFile(out.data, 'test.hyb');
    expect(back.patterns[1].channels[0].rows[0]).toMatchObject(note);
    expect(back.patterns[0].channels[0].rows[5]).toMatchObject(note);
    const source = new Uint8Array(songBuffer(SONG));
    expect(out.data.reduce((n, b, i) => n + (b !== source[i] ? 1 : 0), 0), 'only the two cells changed').toBeLessThanOrEqual(12);

    empty.effTyp = 0x0f; // no command of the player
    const refused = await exportAmigaHybrid(song);
    expect(refused.warnings).toEqual([expect.stringMatching(/^1 cell/)]);
    expect((await parseAmigaHybridFile(refused.data, 'test.hyb')).patterns[0].channels[0].rows[5].note).toBe(0);
  });

  it('refuses a damaged file with the reason of the validator', async () => {
    const bad = new Uint8Array(songBuffer(SONG)).slice(0, 5000);
    await expect(parseAmigaHybridFile(bad, 'bad.hyb')).rejects.toThrow(/^Amiga Hybrid: .+/);
  });
});

/** The real worklet: `calls` process calls of 128 frames, left and right one after the other. */
async function worklet(): Promise<{
  send: (m: unknown) => Promise<void>;
  play: (calls: number) => Float32Array;
  posted: Array<{ type?: string; message?: string; songPos?: number; row?: number }>;
}> {
  const { proc, send, posted } = await startWorklet('amiga-hybrid', 'AmigaHybrid');
  return {
    send, posted,
    play: (calls) => {
      const all = new Float32Array(calls * 256);
      for (let i = 0; i < calls; i++) {
        const out = stereoOutputs(1);
        proc.process([], out);
        all.set(out[0][0], i * 256);
        all.set(out[0][1], i * 256 + 128);
      }
      return all;
    },
  };
}
const level = (a: Float32Array): number => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
const load0 = (path: string): { type: string; moduleData: ArrayBuffer } => ({ type: 'loadModule', moduleData: songBuffer(path) });

/** The test song with `change` made in its grid, saved. */
async function edited(change: (rows: (p: number, c: number) => TrackerCell[]) => void): Promise<Uint8Array> {
  const song = await parseAmigaHybridFile(songBuffer(SONG), 'test.hyb');
  setGridBaseline(baselineOf(song.patterns)); // as applySong does
  change((p, c) => song.patterns[p].channels[c].rows);
  return (await exportAmigaHybrid(song)).data;
}

/** The answer of hy_wasm_replace: 0 when the player took the song in place. */
function replace(data: Uint8Array): number {
  const at = player._malloc(data.length);
  player.HEAPU8.set(data, at);
  const answer = player._hy_wasm_replace(at, data.length);
  player._free(at);
  return answer;
}

describe('blocks of the file', () => {
  it.each([SONG, EFFECTS, FOUR])('%s: every block written back as it was read leaves the file as it is', (path) => {
    const file = new Uint8Array(songBuffer(path));
    for (let block = -2; block <= file[0x11]; block++) {
      const bytes = readHybridBlock(player, file, block);
      if (block > 0) expect(bytes.length).toBe(48);
      if (bytes.length) expect(Buffer.from(writeHybridBlock(player, file, block, bytes)!).equals(Buffer.from(file)), `block ${block}`).toBe(true);
    }
  });

  it('saves an edited patch in its own byte, and names one the player refuses', async () => {
    const song = await parseAmigaHybridFile(songBuffer(SONG), 'test.hyb');
    const { patch, params } = song.instruments[2].amigaHybrid!;
    const source = new Uint8Array(songBuffer(SONG));
    expect([...source.slice(patch, patch + 48)]).toEqual(params);
    const release = (params[11] + 40) & 255;
    song.instruments[2].amigaHybrid = { ...song.instruments[2].amigaHybrid!, params: params.map((b, i) => (i === 11 ? release : b)) };
    const out = await exportAmigaHybrid(song);
    expect(out.warnings).toEqual([]);
    expect([...out.data].flatMap((b, i) => (b === source[i] ? [] : [[i, b]]))).toEqual([[patch + 11, release]]);

    song.instruments[2].amigaHybrid = { ...song.instruments[2].amigaHybrid, params: params.map((b, i) => (i === 13 ? 255 : b)) }; // no such wave
    const refused = await exportAmigaHybrid(song);
    expect(refused.warnings).toEqual([expect.stringMatching(/instrument 3 was not saved/)]);
    expect(Buffer.from(refused.data).equals(Buffer.from(source))).toBe(true);
  });

  it('a held note hears an edited patch, an edited effect block and nothing when the song is the same', () => {
    const run = (path: string, block: number, edit: (bytes: Uint8Array) => void): Buffer => {
      const file = new Uint8Array(songBuffer(path));
      load(path);
      player._hy_wasm_set_pos(-1, 0);
      player._hy_wasm_note_on(0, 1, 49, 64);
      const before = wasmBlocks(20);
      const bytes = readHybridBlock(player, file, block);
      edit(bytes);
      expect(replace(writeHybridBlock(player, file, block, bytes)!)).toBe(0);
      return Buffer.concat([before, wasmBlocks(40)]);
    };
    for (const [path, block, edit] of [
      [SONG, 1, (b: Uint8Array) => { b[0] >>= 2; }], [EFFECTS, 0, (b: Uint8Array) => { b[16] >>= 2; }],
    ] as const) {
      const same = run(path, block, () => {}), edited = run(path, block, edit);
      load(path);
      player._hy_wasm_set_pos(-1, 0);
      player._hy_wasm_note_on(0, 1, 49, 64);
      expect(wasmBlocks(60).equals(same), `${path}: the same song`).toBe(true);
      const cut = 20 * 4 * blockOf(path);
      expect(edited.subarray(0, cut).equals(same.subarray(0, cut))).toBe(true);
      expect(edited.equals(same), `${path}: the edit is heard`).toBe(false);
    }
  });

  it('speed and tempo are taken without a restart, a changed effect switch is not', () => {
    const file = new Uint8Array(songBuffer(SONG));
    load(SONG);
    wasmBlocks(20);
    const song = readHybridBlock(player, file, -2);
    song[7] = 3;
    expect(replace(writeHybridBlock(player, file, -2, song)!)).toBe(0);
    song[8] ^= 16;
    expect(replace(writeHybridBlock(player, file, -2, song)!)).not.toBe(0);
  });
});

describe('the compressor pumps', () => {
  const LADDER = `${SONGS}/ladder-weather.hyb`;
  const BEAT = 24 * 550, RATE_124 = 28604; // samples a beat at the period of the song, and its own rate
  const start = (): Map<number, number> => new Map(HYBRID_COMPRESSOR_START);
  const dB = (ratio: number): number => 20 * Math.log10(ratio);

  /** Eight beats from order 4, a kick on every one, with these compressor bytes. */
  const render = (values: Map<number, number>): Float32Array => {
    const file = new Uint8Array(songBuffer(LADDER)), bytes = readHybridBlock(player, file, 0);
    for (const [at, value] of values) bytes[at] = value;
    const edited = writeHybridBlock(player, file, 0, bytes)!;
    const at = player._malloc(edited.length), out = player._malloc(4096), sound = new Float32Array(8 * BEAT * 2);
    player.HEAPU8.set(edited, at);
    expect(player._hy_wasm_load(at, edited.length, RATE_124)).toBe(0);
    player._hy_wasm_set_pos(4, 0);
    for (let i = 0; i < 8 * BEAT; i += 512) {
      const n = Math.min(512, 8 * BEAT - i);
      player._hy_wasm_render(out, n);
      sound.set(player.HEAPF32.subarray(out >> 2, (out >> 2) + n * 2), i * 2);
    }
    player._free(at);
    player._free(out);
    return sound;
  };
  const rms = (sound: Float32Array, from = 0, count = sound.length / 2): number =>
    Math.sqrt(sound.subarray(from * 2, (from + count) * 2).reduce((sum, v) => sum + v * v, 0) / (count * 2));

  /** What the compressor takes off, in dB: the most in the 100 ms from a kick without a snare, and the least in the 60 ms before it. */
  const reduction = (off: Float32Array, on: Float32Array, makeup: number): { kick: number; before: number } => {
    const taken = (from: number): number => (6.0206 * makeup) / 64 - dB(rms(on, from, 572) / rms(off, from, 572));
    const mean = (pick: (at: number) => number): number => [2, 4, 6].reduce((sum, beat) => sum + pick(beat * BEAT), 0) / 3;
    return {
      kick: mean((at) => Math.max(...[0, 1, 2, 3, 4].map((i) => taken(at + i * 572)))),
      before: mean((at) => Math.min(...[1, 2, 3].map((i) => taken(at - i * 572)))),
    };
  };

  it('the start setting takes at least 5 dB off on the kick, and lets go before the next one', () => {
    const { kick, before } = reduction(render(new Map([[21, 0]])), render(start()), start().get(24)!);
    expect(kick).toBeGreaterThan(5);
    expect(kick).toBeLessThan(7.5);
    expect(kick - before, 'the movement').toBeGreaterThan(3.5);
  }, 60000);

  it('a new song starts with it', () => {
    const effects = readHybridBlock(player, new Uint8Array(songBuffer('public/templates/amigaHybrid.hyb')), 0);
    expect([...start()].map(([at]) => [at, effects[at]])).toEqual([...start()]);
  });

  it('every control changes the sound from one end to the other', () => {
    const off = render(new Map([[21, 0]]));
    const at = (byte: number, value: number): { kick: number; before: number } =>
      reduction(off, render(start().set(byte, value)), byte === 24 ? value : start().get(24)!);
    const level = (value: number): number => dB(rms(render(start().set(24, value))));
    expect(at(20, 255).kick - at(20, 0).kick, 'threshold').toBeGreaterThan(20);
    expect(at(21, 255).kick - at(21, 1).kick, 'ratio').toBeGreaterThan(5);
    expect(at(22, 0).kick - at(22, 255).kick, 'attack').toBeGreaterThan(3);
    expect(at(23, 255).before - at(23, 0).before, 'release').toBeGreaterThan(5);
    expect(level(255) - level(0), 'makeup').toBeGreaterThan(20);
  }, 120000);
});

describe('the worklet', () => {
  it('plays the song and posts its position', async () => {
    const w = await worklet();
    await w.send(load0(SONG));
    expect(level(w.play(1500))).toBeGreaterThan(0.01);
    expect(w.posted.some((p) => p.type === 'moduleLoaded')).toBe(true);
    const at = w.posted.filter((p) => p.type === 'position');
    expect(at[0]).toMatchObject({ songPos: 0, row: 0 });
    expect(new Set(at.map((p) => p.songPos)).size).toBeGreaterThan(1);
    expect(w.posted.filter((p) => p.type === 'error')).toEqual([]);
  });

  it('plays an edited song on from where it is', async () => {
    const plain = await worklet(), swapped = await worklet();
    for (const w of [plain, swapped]) { await w.send(load0(SONG)); }
    expect(swapped.play(100)).toEqual(plain.play(100));
    // Row 5 of the first pattern has no note on track 1; it plays 5 x 6 ticks of 20 ms after the start (call 225).
    const data = await edited((rows) => { Object.assign(rows(0, 0)[5], { note: 60, instrument: 3, volume: 0x50 }); });
    await swapped.send({ type: 'swapModule', moduleData: data });
    expect(swapped.posted.some((p) => p.type === 'moduleSwapped')).toBe(true);
    expect(swapped.play(100), 'nothing else changed').toEqual(plain.play(100));
    const a = swapped.play(200), b = plain.play(200);
    expect(level(a.map((v, i) => v - b[i])), 'the new note is heard').toBeGreaterThan(0.005);
    const rows = (w: typeof plain): unknown[] => w.posted.filter((p) => p.type === 'position');
    expect(rows(swapped)).toEqual(rows(plain));
  });

  it('takes a song of another layout to the position of the playing one', async () => {
    const w = await worklet();
    await w.send(load0(SONG));
    w.play(300);
    const before = w.posted.filter((p) => p.type === 'position').pop()!;
    const data = new Uint8Array(songBuffer(SONG));
    data[0x19] |= 16; // the soft limit: another mixer, so the song is opened again
    await w.send({ type: 'swapModule', moduleData: data });
    w.play(20);
    const after = w.posted.filter((p) => p.type === 'position').pop()!;
    expect(after.songPos).toBe(before.songPos);
    expect(Math.abs(after.row! - before.row!)).toBeLessThanOrEqual(1);
    expect(w.posted.filter((p) => p.type === 'error')).toEqual([]);
  });

  it('plays a command typed in an extra column of a song that had none, without a reload', async () => {
    const swapped = async (value: number): Promise<Float32Array> => {
      const w = await worklet();
      await w.send({ type: 'setMuteMask', mask: 1 });
      await w.send(load0(SONG));
      w.play(100);
      const before = w.posted.filter((p) => p.type === 'position').pop()!;
      // A note on row 5 of track 1, still ahead, with a Set of its level in the second effect column.
      const data = await edited((rows) => { Object.assign(rows(0, 0)[5], { note: 60, instrument: 3, volume: 0x50, effTyp3: 0x10, eff3: 0, eff4: value }); });
      expect([new Uint8Array(songBuffer(SONG))[5], data[5], data[0x0d]]).toEqual([1, 2, 1]);
      await w.send({ type: 'swapModule', moduleData: data });
      const sound = w.play(250);
      expect(w.posted.some((p) => p.type === 'moduleSwapped')).toBe(true);
      expect(w.posted.filter((p) => p.type === 'error')).toEqual([]);
      const after = w.posted.filter((p) => p.type === 'position')[w.posted.filter((p) => p.type === 'position').indexOf(before) + 1];
      expect(after.songPos).toBe(before.songPos);
      expect(Math.abs(after.row! - before.row!)).toBeLessThanOrEqual(1);
      return sound;
    };
    const loud = await swapped(255), quiet = await swapped(0);
    expect(level(loud.map((v, i) => v - quiet[i])), 'the Set is heard').toBeGreaterThan(0.005);
    expect(level(loud)).toBeGreaterThan(level(quiet));
  });

  it('mutes the tracks the mask leaves out', async () => {
    const all = await worklet(), some = await worklet(), none = await worklet();
    await some.send({ type: 'setMuteMask', mask: ~2 }); // track 2 off, before the load as the mixer sends it
    await none.send({ type: 'setMuteMask', mask: 0 });
    for (const w of [all, some, none]) await w.send(load0(SONG));
    const a = all.play(400), b = some.play(400);
    expect(level(none.play(400))).toBeLessThan(level(a) / 50);
    expect(level(a.map((v, i) => v - b[i]))).toBeGreaterThan(0.005);
  });

  it('stops', async () => {
    const w = await worklet();
    await w.send(load0(SONG));
    w.play(100);
    await w.send({ type: 'stop' });
    expect(level(w.play(50))).toBe(0);
  });

  it('sounds a key while the song is held still, louder with more velocity', async () => {
    const w = await worklet();
    await w.send({ ...load0(SONG), previewOnly: true });
    expect(level(w.play(50))).toBe(0);
    const key = async (velocity: number): Promise<number> => {
      await w.send({ type: 'noteOn', instrument: 1, note: 49, velocity });
      const sound = level(w.play(80));
      await w.send({ type: 'noteOff' });
      w.play(3000); // the release and its echo
      return sound;
    };
    const loud = await key(64), soft = await key(16);
    expect(loud).toBeGreaterThan(0.004);
    expect(soft).toBeLessThan(loud / 2);
    expect(soft).toBeGreaterThan(0);
    expect(level(w.play(50)), 'the key is over').toBe(0);
    expect(w.posted.filter((p) => p.type === 'position' || p.type === 'error')).toEqual([]);
  });

  it('answers a damaged song with the reason', async () => {
    const w = await worklet();
    await w.send({ type: 'loadModule', moduleData: songBuffer(SONG).slice(0, 5000) });
    expect(w.posted.find((p) => p.type === 'error')?.message).toMatch(/^Amiga Hybrid: .+/);
  });
});
