// @vitest-environment node
/**
 * Owner 2026-12-23, mega mix 1.strc: "i cant even play them on the keyboard the instruments". ToneEngine had no voice
 * for AyletSynth, so it dropped every key of a .strc, .pt3 or .ay song. A key now plays a copy of the song that holds
 * only that note, on the aylet replayer: WholeSongKeyboardSynth -> AyletKeyEngine -> the real worklet and wasm.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet, stereoOutputs, songBuffer, ROOT, type WorkletProc } from './workletHarness';
import { installAyletNodeFetch } from '../../lib/import/__tests__/helpers/ayletNodeFetch';
import { extractAYRegisterFrames } from '../../lib/import/formats/AyletWasmExtractor';
import { parseAYFile } from '../../lib/import/formats/AYParser';
import { parseZxtuneFile } from '../../lib/import/formats/ZxtuneParser';
import { registerFormatStore, registerTrackerStore } from '../../stores/storeAccess';
import { pt3EditModule } from '../pt3/pt3EditWasm';
import { ayletKeyCopy, hasAyletInstruments } from '../aylet/ayletKeyCopy';
import { hasWholeSongKeyboard, WholeSongKeyboardSynth } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import type { TrackerSong } from '../TrackerReplayer';

const STRC = 'public/data/songs/ay-strc/mega mix 1.strc';
const PT3 = 'public/data/songs/pt3/D-Juice_-_Plaintive__1999_.pt3';
const createPt3 = async () => (await import('../../../public/pt3/Pt3Edit.js')).default({ locateFile: (f: string) => resolve(ROOT, 'public/pt3', f) });

const context = {
  currentTime: 0, sampleRate: 48000,
  createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }),
};
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context,
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (orig) => {
  const real = await orig<typeof import('@engine/wasm/WASMSingletonBase')>();
  class Base extends real.WASMSingletonBase {
    protected createNode(): void {}
    protected getLoaderConfig() { return { dir: '', workletFile: '', wasmFile: '', jsFile: '' }; }
    protected async initialize(): Promise<void> { this.createNode(); }
  }
  return { ...real, WASMSingletonBase: Base };
});

/** The key engine's node: its messages go to the real worklet and wasm. */
let keyProc: WorkletProc;
let sent: Promise<void> = Promise.resolve();
let loads = 0;
class FakeNode {
  port = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (m: { type: string }) => {
      if (m.type === 'loadModule') loads++;
      sent = sent.then(async () => {
        if (m.type !== 'init') return send(m);
        ({ proc: keyProc, send } = await startWorklet('aylet', 'Aylet'));
        this.port.onmessage?.({ data: { type: 'ready' } });
      });
    },
  };
  connect() {}
  disconnect() {}
}
let send: (m: unknown) => Promise<void>;

function render(proc: WorkletProc, blocks: number): Float32Array {
  const all = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    for (let i = 0; i < 128; i++) all[b * 128 + i] = out[0][0][i] + out[0][1][i];
  }
  return all;
}
/** Loudness of the moving part of the sound: a level that only stands still is silence. */
const rms = (x: Float32Array) => {
  const mean = x.reduce((a, v) => a + v, 0) / x.length;
  return Math.sqrt(x.reduce((a, v) => a + (v - mean) ** 2, 0) / x.length);
};
const power = (x: Float32Array, hz: number) => {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length);
    re += w * x[i] * Math.cos((2 * Math.PI * hz * i) / 48000); im += w * x[i] * Math.sin((2 * Math.PI * hz * i) / 48000);
  }
  return re * re + im * im;
};
const keyLanded = async (count: number) => { await vi.waitFor(() => expect(loads).toBe(count), { timeout: 20_000 }); await sent; };
const open = (song: TrackerSong) => {
  registerFormatStore({ getState: () => ({ ayFileData: song.ayFileData }) });
  registerTrackerStore({ getState: () => ({ patterns: song.patterns, patternOrder: song.songPositions }) });
};
const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
/** XM note 58 = A4 (midi 69). */
const keyName = (xm: number) => `${NAMES[(xm + 11) % 12].replace('-', '')}${Math.floor((xm + 11) / 12) - 1}`;
const usedSamples = (song: TrackerSong) => [...new Set(song.songPositions.flatMap((p) => song.patterns[p].channels.flatMap((c) => c.rows.map((r) => r.instrument))))]
  .filter((i) => i > 0).sort((a, b) => a - b);

describe('keys on the instruments of aylet songs', { timeout: 180_000 }, () => {
  let restore: () => void;
  let strc: TrackerSong;
  let pt3: TrackerSong;
  beforeAll(async () => {
    await pt3EditModule(createPt3); // before the fetch stub, which makes the bundle think it runs in a browser
    restore = installAyletNodeFetch();
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    strc = await parseAYFile(songBuffer(STRC), 'mega mix 1.strc');
    pt3 = await parseZxtuneFile('D-Juice.pt3', songBuffer(PT3), createPt3);
  }, 60_000);
  afterAll(() => restore());

  it('ToneEngine builds a keyboard voice for them', () => {
    expect(hasWholeSongKeyboard('AyletSynth')).toBe(true);
  });

  it('every used STRC instrument sounds, its release ends it, and the playing song goes on unchanged', async () => {
    open(strc);
    const alone = await startWorklet('aylet', 'Aylet');
    await alone.send({ type: 'loadModule', moduleData: songBuffer(STRC), track: -1 });
    const playing = await startWorklet('aylet', 'Aylet');
    await playing.send({ type: 'loadModule', moduleData: songBuffer(STRC), track: -1 });

    const synth = new WholeSongKeyboardSynth('AyletSynth');
    const samples = usedSamples(strc);
    expect(samples.length).toBeGreaterThan(5);
    const silent: number[] = [], hangs: number[] = [];
    let disturbed = 0;
    for (const sample of samples) {
      synth.set('instrumentIndex', sample - 1);
      const before = loads;
      synth.triggerAttack('A4', 0, 1);
      await keyLanded(before + 1);
      if (rms(render(keyProc, 75)) < 1e-3) silent.push(sample);
      const a = render(alone.proc, 75), b = render(playing.proc, 75);
      if (a.some((v, i) => v !== b[i])) disturbed++;
      synth.triggerRelease('A4', 0);
      await sent;
      if (rms(render(keyProc, 40)) > 0) hangs.push(sample);
    }
    expect({ silent, hangs, disturbed }).toEqual({ silent: [], hangs: [], disturbed: 0 });

    // A key let go before its copy is made does not start; an earlier key's release leaves the newer note on.
    const before = loads;
    synth.triggerAttack('A4', 0, 1); synth.triggerRelease('A4', 0);
    synth.triggerAttack('C4', 0, 1); synth.triggerAttack('E4', 0, 1); synth.triggerRelease('C4', 0);
    await keyLanded(before + 1);
    expect(rms(render(keyProc, 75))).toBeGreaterThan(1e-3);
    synth.triggerRelease('E4', 0);
    synth.dispose();
  });

  it('STRC keys have the pitch of the typed note, from the lowest A#0 to the highest B-7', async () => {
    const file = new Uint8Array(strc.ayFileData!);
    const b = Buffer.from(file);
    const at = (p: number) => p + b.readInt16BE(p);
    const data = at(at(18) + 2), base = b.readUInt16BE(data + 4);
    const mem = Buffer.alloc(0x10000);
    b.copy(mem, base, data + 10);
    const tones = readFileSync(resolve(ROOT, 'third-party/bbmp/ay/stc_cr.cpp'), 'latin1').match(/kNotes\[96\] = \{([^}]*)\}/)![1].split(',').map(Number);
    const shifts = Array.from({ length: 16 }, (_, o) => mem[mem.readUInt16LE(base + 34 + 2 * o)]);

    const wrong: string[] = [];
    let plain = 0; // a sample whose first ticks are the bare note: its audio is measured below
    for (const sample of usedSamples(strc)) {
      const offset = mem.readUInt16LE(mem.readUInt16LE(base + 2 + 2 * sample));
      for (const xm of [11, 46, 58, 96]) {
        const copy = await ayletKeyCopy(file, strc.patterns, strc.songPositions, sample, xm);
        if (!copy) { wrong.push(`sample ${sample} note ${xm}: no copy`); continue; }
        const { frames } = await extractAYRegisterFrames(copy, -1, 60);
        const period = frames[0][0] | (frames[0][1] << 8);
        const fits = shifts.some((s) => ((tones[Math.min(95, (xm - 11 + s) & 0xff)] + offset) & 0xfff) === period);
        if (!fits) wrong.push(`sample ${sample} note ${xm}: period ${period}`);
        if (frames.some((f) => f[9] || f[10])) wrong.push(`sample ${sample} note ${xm}: another channel sounds`);
        if (xm === 58 && !plain && frames.slice(0, 6).every((f) => (f[0] | (f[1] << 8)) === tones[47] && !(f[7] & 1) && (f[8] & 15) > 3)) plain = sample;
      }
      expect(await ayletKeyCopy(file, strc.patterns, strc.songPositions, sample, 10)).toBeNull();
      expect(await ayletKeyCopy(file, strc.patterns, strc.songPositions, sample, 97)).toBeNull();
    }
    expect(wrong).toEqual([]);

    expect(plain, 'a sample with a bare tone').toBeGreaterThan(0);
    open(strc);
    const synth = new WholeSongKeyboardSynth('AyletSynth');
    synth.set('instrumentIndex', plain - 1);
    for (const xm of [34, 46, 58, 70, 82]) {
      const before = loads;
      synth.triggerAttack(keyName(xm), 0, 1);
      await keyLanded(before + 1);
      const x = render(keyProc, 45); // 6 ticks
      const hz = 440 * 2 ** ((xm - 58) / 12);
      expect(power(x, hz), keyName(xm)).toBeGreaterThan(4 * Math.max(power(x, hz * 0.89), power(x, hz * 1.12)));
      synth.triggerRelease(keyName(xm), 0);
    }
    synth.dispose();
  });

  it('a PT3 key plays the same AY registers as the song does where it first plays the sample', async () => {
    const file = new Uint8Array(pt3.ayFileData!);
    const speed = pt3.initialSpeed;
    const rows = pt3.songPositions.flatMap((p) => Array.from({ length: pt3.patterns[p].length }, (_, r) => pt3.patterns[p].channels.map((c) => c.rows[r])));
    // The PT3 player's frame 0 is only its init, with silent registers: tick t of the song is in frame t + 1.
    const { frames } = await extractAYRegisterFrames(pt3.ayFileData!, -1, rows.length * speed + 1);
    expect([...frames[0].slice(8, 11)]).toEqual([0, 0, 0]);
    const wrong: string[] = [];
    let compared = 0;
    const seen = new Set<number>(), held = [1, 1, 1];
    for (const [row, cells] of rows.entries()) for (const [ch, cell] of cells.entries()) {
      if (cell.instrument) held[ch] = cell.instrument;
      const sample = held[ch];
      if (!cell.note || cell.note > 96 || seen.has(sample)) continue;
      seen.add(sample);
      const copy = await ayletKeyCopy(file, pt3.patterns, pt3.songPositions, sample, cell.note, createPt3);
      const key = (await extractAYRegisterFrames(copy!, -1, speed + 1)).frames;
      if (cell.effTyp || cell.effTyp2) continue; // a slide on the song's note is not part of the instrument
      compared++;
      for (let t = 0; t < speed; t++) {
        const s = frames[row * speed + t + 1], k = key[t + 1];
        const of = (f: Uint8Array, c: number) => [f[2 * c] | (f[2 * c + 1] << 8), f[8 + c], (f[7] >> c) & 9, f[8 + c] & 16 ? f[11] | (f[12] << 8) : 0].join();
        if (of(s, ch) !== of(k, 0)) wrong.push(`sample ${sample} note ${cell.note} tick ${t}: song ${of(s, ch)}, key ${of(k, 0)}`);
        if (k[9] & 31 || k[10] & 31) wrong.push(`sample ${sample}: another channel sounds`);
      }
    }
    expect(wrong).toEqual([]);
    expect(compared).toBeGreaterThan(3);
  });

  it('every PT3 instrument sounds over the keyboard and stops', async () => {
    open(pt3);
    const synth = new WholeSongKeyboardSynth('AyletSynth');
    const silent: string[] = [];
    for (const sample of usedSamples(pt3)) for (const note of ['A2', 'A4', 'A6']) {
      synth.set('instrumentIndex', sample - 1);
      const before = loads;
      synth.triggerAttack(note, 0, 1);
      await keyLanded(before + 1);
      if (rms(render(keyProc, 75)) < 1e-3) silent.push(`${sample} ${note}`);
      synth.triggerRelease(note, 0);
      await sent;
      expect(rms(render(keyProc, 40))).toBe(0);
    }
    expect(silent).toEqual([]);
    synth.dispose();
  });

  it('a tune that is only a program has no instruments to play', () => {
    expect(hasAyletInstruments(new Uint8Array(songBuffer('public/data/songs/ay-amadeus/aztec theme.amad')))).toBe(false);
    expect(hasAyletInstruments(new Uint8Array(strc.ayFileData!))).toBe(true);
    expect(hasAyletInstruments(new Uint8Array(pt3.ayFileData!))).toBe(true);
  });
});
