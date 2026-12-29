/**
 * Amiga Hybrid while it plays: the cost meter gives the percentages of plan section 11.4 for the songs named there, every
 * track has its own scope, and play from the cursor starts at that row. The real wasm and worklet run.
 */
import costTable from '../../../amiga-hybrid/cost-table.json';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { describeAmigaHybrid, getAmigaHybridWasm, readHybridBlock, withHybridSample, writeHybridBlock, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { exportAmigaHybrid } from '@/lib/export/AmigaHybridExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { hybridParam, withHybridValue, type HybridKind } from '@/engine/amigahybrid/amigaHybridParams';
import { hybridLoadPercent, useAmigaHybridLoad, useAmigaHybridSum } from '@/engine/amigahybrid/amigaHybridCost';
import { WASM_ENGINES } from '@/engine/replayer/wasmEngineRegistry';
import { AmigaHybridSongControls } from '@components/instruments/controls/AmigaHybridSongControls';
import { useFormatStore } from '@/stores/useFormatStore';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { ROOT, loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs, type WorkletMsg } from './workletHarness';

interface Player extends AmigaHybridWasmModule {
  _hy_wasm_load(file: number, length: number, rate: number): number;
  _hy_wasm_mix_block(out: number): number;
  _hy_wasm_set_pos(order: number, row: number): void;
  _hy_wasm_note_on(track: number, instrument: number, note: number, volume: number): void;
  _hy_wasm_load_counts(out: number): void;
  _hy_wasm_render(out: number, frames: number): number;
  _hy_wasm_seek(order: number, row: number): void;
  _hy_wasm_set_mute_mask(mask: number): void;
  _hy_wasm_sum(what: number): number;
}
type Posted = WorkletMsg & { songPos?: number; row?: number; tracks?: number; counts?: number[] | null };

const SONGS = 'public/data/songs/amiga-hybrid';
const SONG = `${SONGS}/test-song.hyb`, EFFECTS = `${SONGS}/test-song-effects.hyb`, FOUR = `${SONGS}/test-song-four-channels.hyb`;
const plan = readFileSync(resolve(ROOT, 'thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md'), 'utf8');
let player: Player;
let restoreFetch = (): void => {};
beforeAll(async () => {
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  player = (await getAmigaHybridWasm()) as Player;
});
afterAll(() => restoreFetch());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** `count` voices of a kind, with these patch values on top of a steady tone, then raw patch bytes. */
interface Voices { kind: HybridKind; count: number; patch: Record<string, number>; bytes?: Record<number, number>; frozen?: boolean }

/** The percentage the meter shows while these voices sound. They stand off the centre, as the plan prices them, unless the patch has a pan. */
async function meter(voices: Voices[], switches: number, slowRate = false, effects: Record<number, number> = {}): Promise<number> {
  const song = await parseAmigaHybridFile(songBuffer(EFFECTS), 'test.hyb');
  const tracks = voices.reduce((n, v) => n + v.count, 0);
  for (const p of song.patterns) {
    const blank = p.channels[0].rows.map(() => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }));
    while (p.channels.length < tracks) p.channels.push({ ...p.channels[0], id: `${p.id}-${p.channels.length}`, channelMeta: undefined, rows: structuredClone(blank) });
  }
  let file: Uint8Array = (await exportAmigaHybrid(song)).data;
  const instruments = voices.map((v) => describeAmigaHybrid(player, file).patches.findIndex((p) => p.kind === v.kind) + 1);
  voices.forEach((v, i) => {
    expect(instruments[i]).toBeGreaterThan(0);
    if (v.kind === 0) file = withHybridSample(player, file, instruments[i], Int8Array.from({ length: 60000 }, (_, n) => (n % 64) * 4 - 128), 22030)!;
    let params = [...readHybridBlock(player, file, instruments[i])].fill(0, 4);
    for (const [key, value] of Object.entries({ volume: 255, sustain: 255, pan: 100, ...(v.kind === 0 ? { baseNote: 49 } : {}), ...v.patch })) {
      params = withHybridValue(params, hybridParam(v.kind, key)!, value);
    }
    for (const [at, value] of Object.entries(v.bytes ?? {})) params[Number(at)] = value;
    file = writeHybridBlock(player, file, instruments[i], Uint8Array.from(params))!;
    expect(file, `patch of kind ${v.kind}`).not.toBeNull();
    if (v.frozen) file = writeHybridBlock(player, file, 256 + instruments[i], Uint8Array.of(3, 10, 49, 49))!; // one second of the note
  });
  const settings = Uint8Array.from(readHybridBlock(player, file, -2));
  settings[1] = slowRate ? 1 : 0;
  settings[8] = switches;
  file = writeHybridBlock(player, file, -2, settings)!;
  expect(file, 'song settings').not.toBeNull();

  if (Object.keys(effects).length) {
    const block = Uint8Array.from(readHybridBlock(player, file, 0));
    for (const [n, value] of Object.entries(effects)) block[Number(n)] = value;
    file = writeHybridBlock(player, file, 0, block)!;
    expect(file, 'effects').not.toBeNull();
  }

  const at = player._malloc(Math.max(file.length, 4096));
  player.HEAPU8.set(file, at);
  expect(player._hy_wasm_load(at, file.length, 48000)).toBe(0);
  player._hy_wasm_set_pos(-1, 0);
  let track = 0;
  voices.forEach((v, i) => { for (let n = 0; n < v.count; n++) player._hy_wasm_note_on(track++, instruments[i], 49, 64); });
  player._hy_wasm_mix_block(at);
  player._hy_wasm_load_counts(at);
  for (let i = 0; i < 8; i++) player._hy_wasm_mix_block(at);
  player._hy_wasm_load_counts(at);
  const counts = Array.from(new Int32Array(player.HEAPU8.buffer, at, 58));
  player._free(at);
  return hybridLoadPercent(counts)!;
}

const synth = { filterOn: 1, cutoff: 200, oscillator2On: 1, sendDelay1: 128 };
const DEMO: Voices[] = [{ kind: 1, count: 4, patch: synth }, { kind: 0, count: 4, patch: {} }];
const COMPETITION: Voices[] = [
  { kind: 1, count: 8, patch: synth },
  { kind: 2, count: 2, patch: { cutoff: 128, drive: 255, sendDelay1: 128 } },
  { kind: 0, count: 8, patch: { interpolation: 1, sendDelay1: 128 } },
];
const MOVING = COMPETITION.map((v) => (v.kind === 1 ? { ...v, patch: { ...v.patch, lfoToPitch: 20, lfoRate: 100 } } : v));

describe('the cost meter gives plan section 11.4', () => {
  it.each([
    ['Demo soundtrack: 4 synth voices', DEMO, 1],
    ['Competition song: 8 synth', COMPETITION, 15],
    ['The same competition song, the pitch', MOVING, 15],
  ] as const)('%s', async (row, voices, switches) => {
    const line = plan.split('\n').find((l) => l.startsWith(`| ${row}`));
    expect(line).toBeDefined();
    const [, , , fast, slow] = line!.split('|').map((c) => c.trim());
    for (const [cell, slowRate] of [[fast, false], [slow, true]] as const) {
      const [plain, half] = [...cell.matchAll(/([\d.]+) %/g)].map((m) => m[1]);
      const percent = await meter([...voices], switches, slowRate);
      // The plan divides by a whole number of cycles per sample (2269 for 2269.6): the last digit may differ by one.
      expect(Math.abs(percent - Number(plain)), `${percent} for ${cell}`).toBeLessThan(0.1);
      expect(Math.abs(percent * 1.5 - Number(half)), `${percent * 1.5} for ${cell}`).toBeLessThan(0.1);
    }
  });

  it('prices the mix section and the vowel filter', async () => {
    // 71 cycles are the fixed work; reverb switch 4: the reverb runs without a voice.
    const none: Voices[] = [{ kind: 1, count: 0, patch: {} }];
    const cycles = async (effects: Record<number, number>, switches = 0) => Math.round((await meter(none, switches, false, effects)) * 174.8) / 10;
    const near = (got: number, want: number) => expect(Math.abs(got - want), `${got} for ${want}`).toBeLessThan(0.4);
    near(await cycles({ 25: 40 }), 71 + 7.5);
    near(await cycles({ 21: 128 }), 71 + 21.75 + 5.5);
    near(await cycles({ 26: 20, 11: 100 }, 4), 71 + 70.625 + 2.25);
    const voice = (amount: number): Voices[] => [{ kind: 1, count: 1, patch: { filterOn: 1 }, bytes: { 45: amount } }];
    near((await meter(voice(255), 0) - await meter(voice(0), 0)) * 17.48, 46);
  });

  it('prices a frozen voice by its loops', async () => {
    // Cycles per sample of a frozen voice: the four Frozen rows of the plan's cost table. Delay 1 runs in both songs that are compared.
    // Each is one lower than before 1056254143: every frozen loop lost its swap, one cycle a sample on the 68060.
    const cost = async (patch: Record<string, number>): Promise<number> => {
      const voices = (count: number): Voices[] => [{ kind: 1, count, patch, frozen: true }];
      return (await meter(voices(1), 1) - await meter(voices(0), 1)) * 17.48;
    };
    // Every voice, live or frozen, also has the control work; the table's own numbers for it and for a send.
    const control = costTable.guesses.control.cycles, send = costTable.loops.sendLoop.total['68060'] / 2; // a turn takes two samples
    const two = { unisonVoices: 7, unisonDetune: 20, unisonSpread: 200 };
    for (const [patch, want] of [[{}, 20], [two, 28], [{ sendDelay1: 128 }, 23 + send], [{ ...two, sendDelay1: 128 }, 36 + 2 * send]] as const) {
      const got = await cost(patch);
      expect.soft(Math.abs(got - want - control), `${got} for ${want + control}`).toBeLessThan(0.4);
    }
  });

  it('prices the loops that multiply once for both sides', async () => {
    const table = costTable.loops as unknown as Record<string, { total: Record<string, number> }>;
    const saves = (name: string, form: string) => table[name].total['68060'] - table[`${name}${form}`].total['68060'];
    // The meter takes one number for all of them.
    expect([saves('directPlain', 'Centre'), saves('directInterpolated', 'Centre'), saves('postGain', 'Centre'), saves('postDrive', 'Centre'), saves('postGain', 'Side')]).toEqual([3, 3, 3, 3, 3]);
    const sent = { sendDelay1: 128 }, drive = { driveOn: 1, drive: 100 }, sides = { unisonVoices: 7, unisonDetune: 20, unisonSpread: 200 };
    // One voice, so track 1, whose own pan is the centre. What it costs less than off the centre at pan 128, 0 and 255.
    for (const [name, kind, patch, frozen, want] of [
      ['plain sample', 0, {}, false, [3, 0, 0]],
      ['interpolated sample', 0, { interpolation: 1 }, false, [3, 0, 0]],
      ['synth with a send', 1, sent, false, [3, 3, 3]],
      ['frozen with a send', 1, sent, true, [3, 3, 3]],
      ['synth with drive', 1, drive, false, [3, 0, 0]],
      ['acid with a send', 2, sent, false, [3, 3, 3]],
      ['synth with filter', 1, { filterOn: 1 }, false, [0, 0, 0]],
      ['acid', 2, {}, false, [0, 0, 0]],
      // Two sides are two runs of the loop, each with one gain 0, wherever the voice stands.
      ['frozen, two sides, with a send', 1, { ...sides, ...sent }, true, [0, 0, 0]],
      // In drive only the run of the silent side has equal gains.
      ['synth, two sides, with drive', 1, { ...sides, ...drive }, false, [0, 3, 3]],
    ] as const) {
      const at = (pan: number) => meter([{ kind, count: 1, patch: { ...patch, pan }, frozen }], 1);
      const off = await at(100);
      for (const [i, pan] of [128, 0, 255].entries()) {
        const got = (off - await at(pan)) * 17.48;
        expect.soft(Math.abs(got - want[i]), `${name}, pan ${pan}: ${got} for ${want[i]}`).toBeLessThan(0.1);
      }
    }
  });

  it('prices an acid voice by its own loops, with and without oversampling and a send', async () => {
    const cost = async (count: number, switches: number, sent: boolean) =>
      await meter([{ kind: 2, count, patch: sent ? { sendDelay1: 128 } : {}, bytes: { 21: switches } }], 1) * 17.48;
    // plan section 11.1: the loop, 10 more for a first send, and the control work
    for (const [switches, loop] of [[0, 55], [1, 97], [2, 55]]) for (const sent of [false, true]) {
      const got = (await cost(3, switches, sent) - await cost(1, switches, sent)) / 2, want = loop + (sent ? 10 : 0) + costTable.guesses.controlFilter.cycles;
      expect.soft(Math.abs(got - want), `${got} for ${want}`).toBeLessThan(0.4);
    }
  });

  it('a song without voices costs only the fixed work', async () => {
    expect((await meter([{ kind: 1, count: 0, patch: {} }], 0)).toFixed(1)).toBe(((100 * 71) / 1748).toFixed(1));
  });

  it('is shown in the song settings, named as calculated', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    useFormatStore.setState({ amigaHybridFileData: songBuffer(EFFECTS) });
    const { container, findByText } = render(<AmigaHybridSongControls colors={[]} />);
    await findByText('Processor Load');
    expect(container.textContent).toContain('not measured');
    act(() => useAmigaHybridLoad.setState({ percent: 62.1 }));
    await waitFor(() => expect(container.textContent).toContain('Calculated62.1 %Calculated, times 1.593.2 %'));
    act(() => useAmigaHybridLoad.setState({ percent: null }));
    expect(container.textContent).toContain('Calculated-');
    useFormatStore.setState({ amigaHybridFileData: null });
  });

  it('shows the output checksum the player holds, and none once the sound was touched', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    useFormatStore.setState({ amigaHybridFileData: songBuffer(EFFECTS) });
    const { container, findByText } = render(<AmigaHybridSongControls colors={[]} />);
    await findByText('Output Checksum');
    expect(container.textContent).toContain('Block-Checksum-');
    act(() => useAmigaHybridSum.setState({ held: { block: 256, sum: 0x0a2b3c4d, comparable: true } }));
    await waitFor(() => expect(container.textContent).toContain('Block000256Checksum0A2B3C4D'));
    act(() => useAmigaHybridSum.setState({ held: { block: 512, sum: 1, comparable: false } }));
    await waitFor(() => expect(container.textContent).toContain('Block-Checksum-No checksum'));
    useAmigaHybridSum.setState({ held: null });
    useFormatStore.setState({ amigaHybridFileData: null });
  });

  // The disk sums the same bytes in its main loop (hy_disk.s); tools/amiga-hybrid-watch.py "sum" compares the two in the emulator.
  it('sums the output from the start of the song, another song gives another sum, and a mute ends it', async () => {
    const m = player;
    /** The sum at block 256, the same sum made here from the blocks themselves, then block, sum and "not comparable" at 512. */
    const sums = (file: Uint8Array): number[] => {
      const p = m._malloc(file.length), o = m._malloc(4 * 572);
      m.HEAPU8.set(file, p);
      expect(m._hy_wasm_load(p, file.length, 48000)).toBe(0);
      const out: number[] = [];
      let own = 0x811c9dc5;
      for (let b = 1; b <= 512; b++) {
        const view = new DataView(m.HEAPU8.buffer, o, 4 * m._hy_wasm_mix_block(o));
        for (let i = 0; i < view.byteLength; i += 4) own = Math.imul(own ^ view.getUint32(i), 16777619);
        if (b === 256) out.push(m._hy_wasm_sum(1) >>> 0, own >>> 0);
      }
      out.push(m._hy_wasm_sum(0), m._hy_wasm_sum(1) >>> 0, m._hy_wasm_sum(2));
      m._free(p); m._free(o);
      return out;
    };
    const song = new Uint8Array(songBuffer(EFFECTS)), other = new Uint8Array(songBuffer(SONG));
    const a = sums(song);
    expect(a[0]).toBe(a[1]);
    expect(a.slice(2)).toEqual([512, a[3], 0]);
    expect(sums(song)).toEqual(a);
    const b = sums(other);
    expect(b[0]).not.toBe(a[0]);
    expect(b[3]).not.toBe(a[3]);
    m._hy_wasm_set_mute_mask(0xFFFFFFFE);
    expect(m._hy_wasm_sum(2)).toBe(1);
    m._hy_wasm_set_mute_mask(0xFFFFFFFF);
    expect(m._hy_wasm_sum(2)).toBe(1);
    expect(sums(song)).toEqual(a);
  });
});

async function worklet(): Promise<{ send: (m: unknown) => Promise<void>; play: (calls: number) => Float32Array; posted: Posted[] }> {
  loadSharedWorkletScripts();
  const { proc, send, posted } = await startWorklet('amiga-hybrid', 'AmigaHybrid');
  return {
    send, posted: posted as Posted[],
    /** The middle of left and right. */
    play: (calls) => {
      const all = new Float32Array(calls * 128);
      for (let i = 0; i < calls; i++) {
        const out = stereoOutputs(1);
        proc.process([], out);
        for (let n = 0; n < 128; n++) all[i * 128 + n] = (out[0][0][n] + out[0][1][n]) / 2;
      }
      return all;
    },
  };
}
const load = (path: string): object => ({ type: 'loadModule', moduleData: songBuffer(path) });
const energy = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v * v, 0);
const scopes = (posted: Posted[]): number[][] => {
  const chunks = posted.filter((p) => p.type === 'oscData');
  return chunks[0].channels!.map((_, c) => chunks.flatMap((p) => Array.from(p.channels![c])));
};

describe('a steady voice, whose control work the core leaves out', () => {
  // Its gains were made once: the mute has to reach them, by a key and after a seek.
  const held = async (): Promise<Uint8Array> => {
    const song = await parseAmigaHybridFile(songBuffer(EFFECTS), 'test.hyb');
    setGridBaseline(baselineOf(song.patterns)); // the exporter writes only the cells edited since then
    const synth = song.instruments.find((i) => i.amigaHybrid?.kind === 1)!.id;
    for (const c of song.patterns.flatMap((p) => p.channels)) for (const row of c.rows) Object.assign(row, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    Object.assign(song.patterns[song.songPositions[0]].channels[0].rows[0], { note: 49, instrument: synth });
    const file = (await exportAmigaHybrid(song)).data;
    const notes = (await parseAmigaHybridFile(file, 'held.hyb')).patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note)));
    expect(notes.length, 'one voice and no other: their echoes would sound on after the mute').toBe(1);
    const at = describeAmigaHybrid(player, file).patches.findIndex((p) => p.kind === 1) + 1;
    let params = [...readHybridBlock(player, file, at)].fill(0, 4);
    for (const [key, value] of Object.entries({ volume: 255, sustain: 255 })) params = withHybridValue(params, hybridParam(1, key)!, value);
    return writeHybridBlock(player, file, at, Uint8Array.from(params))!;
  };
  /** The loudest of the next `frames`. */
  const loudest = (frames: number): number => {
    const at = player._malloc(frames * 8);
    player._hy_wasm_render(at, frames);
    const peak = new Float32Array(player.HEAPU8.buffer, at, frames * 2).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    player._free(at);
    return peak;
  };
  const open = async (): Promise<void> => {
    const file = await held(), at = player._malloc(file.length);
    player.HEAPU8.set(file, at);
    expect(player._hy_wasm_load(at, file.length, 48000)).toBe(0);
    player._free(at);
  };
  afterEach(() => { player._hy_wasm_set_mute_mask(-1); setGridBaseline(null); });

  it('is muted and heard again while it sounds', async () => {
    await open();
    loudest(12000);
    const before = loudest(2400);
    expect(before).toBeGreaterThan(0.01);
    player._hy_wasm_set_mute_mask(0);
    loudest(4800); // the blocks that were ready
    expect(loudest(2400)).toBeLessThan(before / 50);
    player._hy_wasm_set_mute_mask(-1);
    loudest(4800);
    expect(loudest(2400)).toBeGreaterThan(before / 2);
  });

  it('stays muted after a seek', async () => {
    await open();
    player._hy_wasm_seek(0, 24);
    let heard = 0;
    for (let i = 0; i < 100 && heard <= 0.01; i++) heard = loudest(2400);
    expect(heard, 'the held note is there after the seek').toBeGreaterThan(0.01);
    await open();
    player._hy_wasm_set_mute_mask(0);
    player._hy_wasm_seek(0, 24);
    for (let i = 0; i < 100; i++) expect(loudest(2400)).toBeLessThan(heard / 50);
  });
});

describe('one scope per track', () => {
  it.each([SONG, FOUR])('%s: a track heard alone is what its scope shows, the others are flat', async (path) => {
    const tracks = songBufferTracks(path);
    let heard = 0;
    for (let track = 0; track < tracks; track++) {
      const w = await worklet();
      await w.send({ type: 'setMuteMask', mask: 1 << track });
      await w.send(load(path));
      expect(w.posted.find((p) => p.type === 'tracks')?.tracks).toBe(tracks);
      const out = w.play(800);
      const shown = scopes(w.posted);
      expect(shown.length).toBe(tracks);
      shown.forEach((s, c) => { if (c !== track) expect(energy(s), `track ${c + 1} is muted`).toBe(0); });
      const own = shown[track], sound = out.subarray(0, own.length);
      if (energy(own) === 0) continue;
      heard++;
      // The output averages where a frame spans two samples of the player, the scope takes the nearest: noise differs there.
      const step = 3546895 / w.posted.find((p) => p.type === 'load')!.counts![31] / 48000;
      const whole = (_: number, i: number): boolean => Math.floor(i * step + 1e-6) === Math.floor((i + 1) * step - 1e-6);
      const b = sound.filter(whole);
      // Four channels play the upper 8 of these 16 bits, cut off, not rounded: a quiet bass (2 steps) is 0.931 like the scope, and 0.9998 like the scope cut the same way.
      const a = own.filter(whole).map((v) => (path === FOUR ? Math.floor(v / 256) * 256 : v));
      expect(a.length).toBeGreaterThan(own.length / 4);
      const dot = a.reduce((s, v, i) => s + v * b[i], 0);
      const gain = dot / energy(b), rest = a.map((v, i) => v - b[i] * gain);
      // What is not the same sound: a correlation of 0.95, on four channels 0.999.
      const rms = (samples: ArrayLike<number>): number => Math.sqrt(energy(samples) / samples.length);
      expect(rms(rest), `track ${track + 1}`).toBeLessThan(Math.sqrt(1 - (path === FOUR ? 0.999 : 0.95) ** 2) * rms(a));
    }
    expect(heard).toBeGreaterThan(2);
  });

  it('a held key of the keyboard sends no scopes, tracks or load', async () => {
    const w = await worklet();
    await w.send({ ...load(SONG), previewOnly: true });
    await w.send({ type: 'noteOn', instrument: 1, note: 49, velocity: 64 });
    w.play(400);
    expect(w.posted.filter((p) => ['tracks', 'oscData', 'load'].includes(p.type!))).toEqual([]);
  });

  it('the load is posted while the song plays, and taken back when it stops', async () => {
    const w = await worklet();
    await w.send(load(EFFECTS));
    w.play(400);
    const loads = w.posted.filter((p) => p.type === 'load');
    expect(loads.length).toBe(2);
    expect(hybridLoadPercent(loads[1].counts!)).toBeGreaterThan(5);
    await w.send({ type: 'stop' });
    expect(w.posted.filter((p) => p.type === 'load').at(-1)?.counts).toBeNull();
  });
});

const songBufferTracks = (path: string): number => new Uint8Array(songBuffer(path))[0x10];

describe('play from the cursor', () => {
  it('starts at that row, and sounds the same whatever played before', async () => {
    const at = { type: 'seekToRow', songPos: 1, row: 4 };
    const fresh = await worklet();
    await fresh.send(load(EFFECTS));
    await fresh.send(at);
    const want = fresh.play(300);
    expect(fresh.posted.find((p) => p.type === 'position')).toMatchObject({ songPos: 1, row: 4 });
    expect(energy(want)).toBeGreaterThan(0);

    const used = await worklet();
    await used.send(load(EFFECTS));
    const top = used.play(300);
    await used.send(at);
    expect(Buffer.from(used.play(300).buffer).equals(Buffer.from(want.buffer)), 'no note or echo of the old place').toBe(true);
    expect(Buffer.from(top.buffer).equals(Buffer.from(want.buffer))).toBe(false);
  });

  it('is wired: the registry turns a start row into the engine call', () => {
    const engine = WASM_ENGINES.find((e) => e.key === 'AmigaHybrid')!;
    const seekToRow = vi.fn();
    const target = engine.startTargetOf!({} as TrackerSong, 1, 4, 48000);
    engine.startAt!({ seekToRow } as never, target as never);
    expect(seekToRow).toHaveBeenCalledWith(1, 4);
  });
});
