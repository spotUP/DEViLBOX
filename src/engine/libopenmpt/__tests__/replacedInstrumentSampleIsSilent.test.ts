// @vitest-environment node
/**
 * An instrument of a MOD or XM that was turned into a synth still sounded its original sample underneath: libopenmpt
 * plays the module's own samples and nothing told it which instruments a synth had taken over. Real worklet, real
 * libopenmpt; no synth plays here, so what is measured on the replaced instrument's notes is the leftover sample.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EMPTY_CELL } from '@/types/tracker';
import { createModuleForSong } from '@engine/libopenmpt/OpenMPTEditBridge';

type Slot = { channelMask: number; only?: number[]; without?: number[] };
type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  oscModules: { modulePtr: number }[] | null;
};

let Ctor: (new (o: unknown) => Proc) | null = null;
const loadWorklet = async (): Promise<new (o: unknown) => Proc> => {
  if (Ctor) return Ctor;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = 48000;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ workletPath);
  for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
  return Ctor!;
};

type Message = { cmd: string; val?: unknown };
const silent = (...ids: number[]): Message => ({ cmd: 'setSilentInstruments', val: ids });

/**
 * Play a module; `before` goes to the worklet ahead of the load, `after` right behind it, `mid` at the given block.
 * outputs[0] is the main mix, outputs[n] slot n-1, outputs[17 + channel] a dub send; left channel.
 */
async function render(
  module: ArrayBuffer,
  { before = [], after = [], mid = {}, blocks = 800 }: { before?: Message[]; after?: Message[]; mid?: Record<number, Message>; blocks?: number } = {},
): Promise<Float32Array[]> {
  const p = new (await loadWorklet())({});
  const send = (data: Message) => p.handleMessage_({ data });
  before.forEach(send);
  send({ cmd: 'play', val: module.slice(0) });
  after.forEach(send);
  const out = Array.from({ length: 24 }, () => new Float32Array(blocks * 128));
  for (let b = 0; b < blocks; b++) {
    if (mid[b]) send(mid[b]);
    const o = out.map(() => [new Float32Array(128), new Float32Array(128)]);
    p.process([], o, {});
    out.forEach((a, i) => a.set(o[i][0], b * 128));
  }
  send({ cmd: 'stop' });
  return out;
}
const energy = (a: Float32Array, from = 0, to = a.length): number => a.subarray(from, to).reduce((s, v) => s + v * v, 0);
const sum = (...parts: Float32Array[]): Float32Array => parts[0].map((_, i) => parts.reduce((s, p) => s + p[i], 0));
const worst = (a: Float32Array, b: Float32Array): number => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

const fixture = (file: string): ArrayBuffer => {
  const b = readFileSync(join(process.cwd(), 'src/__tests__/fixtures', file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

function wav(frames: number, halfPeriod: number): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(44 + frames * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + frames * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) v.setInt16(44 + i * 2, Math.floor(i / halfPeriod) & 1 ? 12000 : -12000, true);
  return v.buffer as ArrayBuffer;
}

/** A song built in the editor: instrument 1 on row 0 and instrument 2 on row 8 of channel 1, instrument 2 also on channel 2. */
async function builtSong(): Promise<ArrayBuffer> {
  const rows = (notes: Record<number, number>) => Array.from({ length: 16 }, (_, r) => ({ ...EMPTY_CELL, ...(notes[r] && { note: 49, instrument: notes[r] }) }));
  const sampler = (id: number, half: number) => ({ id, name: `s${id}`, synthType: 'Sampler',
    sample: { audioBuffer: wav(20000, half), baseNote: 'C3', sampleRate: 44100, loop: false, loopStart: 0, loopEnd: 0 } });
  const data = await createModuleForSong({
    numChannels: 2, patterns: [{ length: 16, channels: [{ rows: rows({ 0: 1, 8: 2 }) }, { rows: rows({ 8: 2 }) }] }],
    songPositions: [0, 0], initialSpeed: 6, initialBPM: 125, instruments: [sampler(1, 40), sampler(2, 25)],
  } as never, () => false);
  return data!;
}

const ROW8 = Math.round(8 * 6 * 0.02 * 48000);
const PATTERN = 2 * ROW8;
const slot = (slotIndex: number, val: Slot): Message => ({ cmd: 'addIsolation', val: { slotIndex, ...val } });

describe('an instrument replaced by a synth', () => {
  it('has a silent sample from the first note, and the other instruments sound as before', async () => {
    const song = await builtSong();
    const [ref] = await render(song);
    const [mix] = await render(song, { before: [silent(2)] });
    const level = (a: Float32Array) => Math.sqrt(energy(a, ROW8 + 512, ROW8 + 8000) / 7488);
    console.log(`replaced instrument, RMS over its notes: ${level(mix).toFixed(6)}; its sample unreplaced: ${level(ref).toFixed(6)}`);
    expect(level(ref)).toBeGreaterThan(0.01);
    expect(level(mix), 'the sample under the synth').toBeLessThan(1e-4);
    expect(energy(mix, 0, ROW8 - 512)).toBeGreaterThan(1);
    expect(worst(mix.subarray(0, ROW8 - 512), ref.subarray(0, ROW8 - 512))).toBeLessThan(1e-3);
  }, 60000);

  it.each(['micro15-goto80.mod', 'ultraux-vision.mod'])('%s: the mix loses the replaced instrument only', async (file) => {
    const mod = fixture(file);
    for (const id of [1, 2, 3]) {
      const [, without] = await render(mod, { after: [slot(0, { channelMask: -1, without: [id] })] });
      const [mix] = await render(mod, { before: [silent(id)] });
      expect(worst(mix, without), `instrument ${id}`).toBeLessThan(1e-3);
    }
  }, 60000);

  it.each([['a built song', builtSong], ['a MOD', async () => fixture('micro15-goto80.mod')]])(
    '%s: slots and dub sends leave the sample out too, so main plus slots is the mix', async (_name, load) => {
      const song = await load();
      const [mix] = await render(song, { before: [silent(2)] });
      const [main, one, two] = await render(song, { before: [silent(2)], after: [
        slot(0, { channelMask: 1 }), slot(1, { channelMask: -1, only: [2] })] });
      expect(energy(two), 'the slot of the replaced instrument').toBeLessThan(1e-6);
      expect(worst(sum(main, one), mix)).toBeLessThan(1e-3);
      const dub = await render(song, { before: [silent(1, 2)], after: [{ cmd: 'dubChannelEnable', val: { channel: 0 } }] });
      const dubRef = await render(song, { before: [silent(1, 2)], after: [slot(0, { channelMask: 1 })] });
      expect(worst(dub[17], dubRef[1])).toBeLessThan(1e-3);
    }, 60000);

  it('goes silent when it is replaced during the song, and sounds again when it is a sample again', async () => {
    const song = await builtSong();
    const [ref] = await render(song, { blocks: 1500 });
    const at = (from: number) => [from + 512, from + 8000] as const;
    expect(energy(ref, ...at(ROW8))).toBeGreaterThan(1);
    expect(energy(ref, ...at(PATTERN + ROW8))).toBeGreaterThan(1);
    const [replaced] = await render(song, { blocks: 1500, mid: { 100: silent(2), 550: silent() } });
    expect(energy(replaced, ...at(ROW8))).toBeLessThan(1e-4);
    expect(energy(replaced, ...at(PATTERN + ROW8))).toBeGreaterThan(0.99 * energy(ref, ...at(PATTERN + ROW8)));

    const mod = fixture('micro15-goto80.mod');
    const [plain] = await render(mod, { blocks: 1500 });
    const all = Array.from({ length: 31 }, (_, i) => i + 1);
    const [quiet] = await render(mod, { blocks: 1500, mid: { 100: silent(...all), 700: silent() } });
    expect(energy(quiet, 101 * 128, 700 * 128), 'every MOD sample replaced').toBeLessThan(1e-3 * energy(plain, 101 * 128, 700 * 128));
    expect(energy(quiet, 900 * 128)).toBeGreaterThan(0.5 * energy(plain, 900 * 128));
  }, 60000);

  it('draws no scope for its sample, also when the scopes were built before Play', async () => {
    const song = await builtSong();
    const p = new (await loadWorklet())({});
    const send = (data: Message) => p.handleMessage_({ data });
    const quantum = () => p.process([], Array.from({ length: 24 }, () => [new Float32Array(128), new Float32Array(128)]), {});
    send({ cmd: 'prebuildOsc', val: song.slice(0) });
    for (let i = 0; i < 4; i++) quantum();
    send(silent(2));
    send({ cmd: 'load', val: song.slice(0) });
    const lib = (globalThis as unknown as { __libopenmpt: {
      HEAPF32: Float32Array; _malloc: (n: number) => number;
      _openmpt_module_read_float_stereo: (m: number, sr: number, n: number, l: number, r: number) => number } }).__libopenmpt;
    expect(p.oscModules).toHaveLength(2);
    const l = lib._malloc(512), r = lib._malloc(512);
    // Channel 1 plays the replaced instrument only, channel 0 plays the other one too.
    const peaks = p.oscModules!.map((m) => {
      let peak = 0;
      for (let b = 0; b < 500; b++) {
        lib._openmpt_module_read_float_stereo(m.modulePtr, 48000, 128, l, r);
        for (const v of lib.HEAPF32.subarray(l >> 2, (l >> 2) + 128)) peak = Math.max(peak, Math.abs(v));
      }
      return peak;
    });
    expect(peaks[1]).toBeLessThan(1e-4);
    expect(peaks[0], 'the other channel keeps its scope').toBeGreaterThan(1e-3);
    // Every sample replaced: no scope instance at all.
    send(silent(1, 2));
    send({ cmd: 'load', val: song.slice(0) });
    expect(p.oscModules).toHaveLength(0);
    send({ cmd: 'stop' });
  }, 60000);
});
