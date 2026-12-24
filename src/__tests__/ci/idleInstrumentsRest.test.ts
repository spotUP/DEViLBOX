// @vitest-environment node
/**
 * Silent instruments cost next to nothing, and the next note sounds the same.
 *
 * Every synth instance is a worklet that ran its full DSP with no key down: one resting OpenWurli took a sixth of a
 * core (2026-12-23), so a song with a handful of them overloaded the audio thread. Runs the real worklets and WASM
 * behind the real idle gate, against a twin kept awake by a message that changes nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inlineWorkletImports, ROOT } from '@engine/__tests__/workletHarness';
import { defaultWASMTransform } from '@engine/wasm/WASMSingletonBase';
import { preprocessEmscriptenJS } from '@engine/mame/mame-wasm-loader';

type Msg = Record<string, unknown>;
type Proc = { port: { onmessage: ((e: { data: Msg }) => unknown) | null; postMessage(m: Msg): void }; process(i: Float32Array[][], o: Float32Array[][], p: object): boolean };
type Family = { name: string; worklet: string; wasm: string; processor: string; options?: object; tolerance: number; settle: number; stir: Msg; suffix?: string };

const RATE = 48000;
const FAMILIES: Family[] = [
  // The stored tremolo period is taken up to the nearest sample: about 85 dB below the note.
  { name: 'OpenWurli', worklet: 'openwurli/OpenWurli', wasm: 'openwurli/OpenWurli', processor: 'openwurli-processor', tolerance: 2e-5, settle: 1200, stir: { type: 'setParam', paramId: 3, value: 1 } },
  { name: 'AMSynth', worklet: 'amsynth/AMSynth', wasm: 'amsynth/Amsynth', processor: 'amsynth-processor', tolerance: 1e-6, settle: 3500, stir: { type: 'stir' } },
  { name: 'Helm', worklet: 'vstbridge/VSTBridge', wasm: 'helm/Helm', processor: 'vstbridge-processor', tolerance: 1e-6, settle: 3500, stir: { type: 'stir' },
    options: { processorOptions: { synthClassName: 'HelmSynth', moduleFactoryName: 'createHelmModule' } } },
];
type Family303 = Family & { off: Msg; set: (what: 'cutoff' | 'silence' | 'loud') => Msg };
const FAMILIES_303: Family303[] = [
  { name: 'DB303', worklet: 'db303/DB303', wasm: 'db303/DB303', processor: 'db303-processor', tolerance: 0, settle: 3500, stir: { type: 'stir' },
    suffix: '\nvar DB303 = createDB303Module;', off: { type: 'gateOff' },
    set: (what) => (what === 'cutoff' ? param('cutoff', 0.95) : param('volume', what === 'loud' ? 0.8 : 0)) },
  { name: 'Atek303', worklet: 'atek303/Atek303', wasm: 'atek303/Atek303', processor: 'atek303-processor', tolerance: 0, settle: 3500, stir: { type: 'stir' },
    off: { type: 'allNotesOff' },
    // 1 = cutoff; 21 = the effects' LEVEL, which counts once a drive type is on
    set: (what) => (what === 'cutoff' ? { type: 'setParam', index: 1, value: 0.95 } : { type: 'setParam', index: 21, value: what === 'loud' ? 0.6 : 0 }) },
];
function param(paramId: string, value: number): Msg { return { type: 'setParameter', paramId, value }; }

const g = globalThis as unknown as Record<string, unknown>;
const saved = new Map<string, unknown>();
const registered = new Map<string, new (options?: object) => Proc>();
const text = (path: string) => readFileSync(resolve(ROOT, 'public', path), 'utf8');

/** One instance on its own clock: `at` is its next frame, so twins can be rendered one after the other. */
class Instance {
  at = 0;
  proc!: Proc;
  readonly out = [new Float32Array(128), new Float32Array(128)];
  async start(f: Family): Promise<this> {
    this.proc = new (registered.get(f.processor)!)(f.options);
    const wasm = readFileSync(resolve(ROOT, 'public', `${f.wasm}.wasm`));
    const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
    Object.defineProperty(process, 'versions', { value: {}, configurable: true });   // emscripten must not see node
    try {
      // The gate's message handler returns nothing, so only the worklet's own answer tells when the synth can play
      await new Promise<void>((done, fail) => {
        this.proc.port.postMessage = (m) => { if (m.type === 'ready') done(); else if (m.type === 'error') fail(new Error(`${f.name}: ${m.message ?? m.error}`)); };
        this.send({
          type: 'init', sampleRate: RATE, jsCode: preprocessEmscriptenJS(defaultWASMTransform(text(`${f.wasm}.js`)), `/${f.wasm.split('/')[0]}/`) + (f.suffix ?? ''),
          wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength),
        });
      });
    } finally { Object.defineProperty(process, 'versions', versions); }
    return this;
  }
  send(data: Msg): unknown { g.currentTime = this.at / RATE; return this.proc.port.onmessage!({ data }); }
  /** Runs `quanta` and returns the left channel. */
  run(quanta: number): Float32Array {
    const left = new Float32Array(quanta * 128);
    for (let q = 0; q < quanta; q++) {
      g.currentTime = this.at / RATE;
      this.out.forEach((c) => c.fill(0));
      this.proc.process([], [this.out], {});
      left.set(this.out[0], q * 128);
      this.at += 128;
    }
    return left;
  }
  /** Processor time per quantum, in microseconds: not wall time, so a busy machine does not count. */
  cost(quanta: number): number {
    const t = process.cpuUsage();
    this.run(quanta);
    const d = process.cpuUsage(t);
    return (d.user + d.system) / quanta;
  }
}

const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const chord = (i: Instance, type: 'noteOn' | 'noteOff') => [60, 64, 67, 71].forEach((note) => i.send({ type, note, velocity: 100 }));

beforeAll(() => {
  for (const k of ['AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'currentTime', '__dbxIdleGate']) saved.set(k, g[k]);
  delete g.__dbxIdleGate;
  g.sampleRate = RATE;
  g.currentTime = 0;
  g.AudioWorkletProcessor = class { port = { postMessage() {}, onmessage: null, addEventListener() {}, start() {} }; };
  g.registerProcessor = (name: string, cls: new () => Proc) => { registered.set(name, cls); };
  new Function(text('worklets/idle-gate.js'))();
  for (const w of new Set([...FAMILIES, ...FAMILIES_303].map((f) => f.worklet))) {
    new Function(inlineWorkletImports(text(`${w}.worklet.js`), w.split('/')[0]))();
  }
});
afterAll(() => { for (const [k, v] of saved) { if (v === undefined) delete g[k]; else g[k] = v; } });

describe.each(FAMILIES)('$name at rest', (f) => {
  it('plays the next note exactly as if it had never rested', async () => {
    const [rested, awake] = [await new Instance().start(f), await new Instance().start(f)];
    const script = (i: Instance, stayAwake: boolean): Float32Array[] => {
      const heard: Float32Array[] = [];
      i.run(50);
      i.send({ type: 'noteOn', note: 60, velocity: 100 });
      heard.push(i.run(200));
      i.send({ type: 'noteOff', note: 60 });
      for (let k = 0; k < 53; k++) {
        if (stayAwake) i.send(f.stir);
        heard.push(i.run(101));
      }
      // Sent ahead, as the replayer does: 2003 frames is inside a quantum
      const time = (i.at + 2003) / RATE;
      i.send({ type: 'noteOn', note: 64, velocity: 100, time });
      heard.push(i.run(300));
      return heard;
    };
    const a = script(rested, false), b = script(awake, true);
    let worst = 0;
    a.forEach((block, k) => block.forEach((v, n) => { worst = Math.max(worst, Math.abs(v - b[k][n])); }));
    const second = a[a.length - 1];
    expect(peak(second), 'the second note sounds').toBeGreaterThan(0.01);
    expect(peak(second.subarray(0, 2003)), 'and not early').toBeLessThan(1e-5);
    expect(worst).toBeLessThan(f.tolerance);
  }, 120_000);

  it('forty resting instances cost less than one playing, and every one still answers a key', async () => {
    const forty: Instance[] = [];
    for (let n = 0; n < 40; n++) forty.push(await new Instance().start(f));
    chord(forty[0], 'noteOn');
    const playing = forty[0].cost(400);
    chord(forty[0], 'noteOff');
    for (const i of forty) i.run(f.settle);
    const resting = forty.reduce((sum, i) => sum + i.cost(400), 0);
    expect(resting).toBeLessThan(playing);
    for (const i of forty) {
      i.send({ type: 'noteOn', note: 60, velocity: 100 });
      expect(peak(i.run(30))).toBeGreaterThan(0.01);
    }
  }, 120_000);
});

/**
 * The 303s stop their free-running oscillator while they rest (owner, 2026-12-24), so the first note after a long rest
 * starts at another phase. Everything else stays: a pattern's own rests, held notes, knobs and the hidden delay.
 */
describe.each(FAMILIES_303)('$name at rest', (f) => {
  const QUANTA = (seconds: number) => Math.round((seconds * RATE) / 128);
  const phrase = (i: Instance): Float32Array[] => {
    const heard: Float32Array[] = [];
    for (const [note, velocity, slide] of [[45, 80, 0], [45, 120, 0], [57, 80, 1], [48, 120, 0]]) {
      i.send({ type: 'noteOn', note, velocity, slide: slide === 1, mode: slide });
      heard.push(i.run(QUANTA(0.12)));
      if (!slide) { i.send(f.off); heard.push(i.run(QUANTA(0.05))); }
    }
    i.send(f.off);
    return heard;
  };
  /** `seconds` of running time; the twin gets a message that does nothing often enough never to rest. */
  const wait = (i: Instance, seconds: number, awake: boolean): Float32Array[] =>
    Array.from({ length: Math.ceil(seconds) }, () => { if (awake) i.send(f.stir); return i.run(QUANTA(1)); });
  const worst = (a: Float32Array[], b: Float32Array[]) =>
    a.reduce((m, block, k) => block.reduce((n, v, x) => Math.max(n, Math.abs(v - b[k][x])), m), 0);
  const rms = (a: Float32Array[]) => Math.sqrt(a.reduce((m, b) => m + b.reduce((n, v) => n + v * v, 0), 0) / a.reduce((m, b) => m + b.length, 0));
  /** Level of the sample-to-sample steps: rises and falls with the filter's cutoff. */
  const bright = (a: Float32Array[]) => rms(a.map((b) => b.map((v, n) => (n ? v - b[n - 1] : 0))));
  const twins = async () => [await new Instance().start(f), await new Instance().start(f)] as const;
  const both = async (script: (i: Instance, awake: boolean) => Float32Array[]) => {
    const [rested, awake] = await twins();
    return [script(rested, false), script(awake, true)] as const;
  };

  it('plays a pattern with rests, slides, accents and a knob move sample for sample as before', async () => {
    const [a, b] = await both((i, awake) => {
      i.send(f.set('cutoff'));
      return [...phrase(i), ...wait(i, 2, awake), ...phrase(i), ...wait(i, 3, awake), ...phrase(i)];
    });
    expect(rms(a)).toBeGreaterThan(0.005);
    expect(worst(a, b)).toBe(0);
  }, 120_000);

  it('does no work after its tail, then wakes at full level, with a knob turned during the rest', async () => {
    const heard = (a: Float32Array[]) => ({ level: rms(a), bright: bright(a) });
    const decibels = (a: number, b: number) => Math.abs(20 * Math.log10(a / b));
    const after = async (turn: boolean, awake: boolean) => {
      const i = await new Instance().start(f);
      if (f.name === 'DB303') i.send(param('delayFeedback', 0.3));
      i.send({ type: 'noteOn', note: 45, velocity: 80 });
      const playing = i.cost(QUANTA(1));
      i.send(f.off);
      const rest = wait(i, 14, awake);
      const resting = i.cost(QUANTA(2));
      if (turn) i.send(f.set('cutoff'));
      rest.push(...wait(i, 6, awake));
      return { playing, resting, tail: peak(rest[rest.length - 1]), ...heard(phrase(i)) };
    };
    const [rested, twin, unturned] = [await after(true, false), await after(true, true), await after(false, false)];
    expect(rested.resting).toBeLessThan(rested.playing / 20);
    expect(rested.tail).toBe(0);
    expect(decibels(rested.level, twin.level), 'level against the twin').toBeLessThan(0.5);
    expect(decibels(rested.bright, twin.bright), 'brightness against the twin').toBeLessThan(0.5);
    expect(decibels(rested.bright, unturned.bright), 'the knob is heard').toBeGreaterThan(1);
    console.log(`[303 rest] ${f.name}: playing ${rested.playing.toFixed(1)} us, resting ${rested.resting.toFixed(2)} us, twin ${twin.resting.toFixed(1)} us; knob ${decibels(rested.bright, unturned.bright).toFixed(2)} dB, twin ${decibels(rested.bright, twin.bright).toFixed(2)} dB`);
  }, 120_000);

  it('never rests while a key is held, however quiet', async () => {
    const [a, b] = await both((i, awake) => {
      if (f.name === 'Atek303') i.send({ type: 'setParam', index: 18, value: 1 });   // drive on
      i.send(f.set('silence'));
      i.send({ type: 'noteOn', note: 45, velocity: 80 });
      const quiet = wait(i, 13, awake);
      expect(peak(quiet[8])).toBeLessThan(1e-6);
      i.send(f.set('loud'));
      i.send({ type: 'noteOn', note: 52, velocity: 80, slide: true, mode: 1 });
      return [i.run(QUANTA(0.5)), ...phrase(i)];
    });
    expect(rms(a)).toBeGreaterThan(0.005);
    expect(worst(a, b)).toBe(0);
  }, 120_000);
});

describe('DB303 delay and rest', () => {
  const f = FAMILIES_303[0];
  const run = async (awake: boolean, before: Msg[], rest: number, after: Msg[]) => {
    const i = await new Instance().start(f);
    const seconds = (n: number) => { for (let k = 0; k < n; k++) { if (awake) i.send(f.stir); i.run(375); } };
    before.forEach((m) => i.send(m));
    i.send({ type: 'noteOn', note: 45, velocity: 80 });
    i.run(100);
    i.send({ type: 'gateOff' });
    seconds(rest);
    after.forEach((m) => i.send(m));
    seconds(8);
    const old = i.run(375);
    i.send({ type: 'noteOn', note: 45, velocity: 80 });
    return [old, i.run(750)];
  };

  it('does not keep an old echo for the day the delay is turned up', async () => {
    const i = await new Instance().start(f);
    [param('delayFeedback', 0.9), param('delayMix', 0)].forEach((m) => i.send(m));
    i.send({ type: 'noteOn', note: 45, velocity: 80 });
    i.run(100);
    i.send({ type: 'gateOff' });
    i.run(375 * 45);
    i.send(param('delayMix', 1));
    expect(peak(i.run(750))).toBeLessThan(1e-5);
  }, 120_000);

  it('lets a new delay time arrive before it rests, so the next note echoes at that time', async () => {
    const settings = [param('delayFeedback', 0.3), param('delayMix', 0.5)];
    const [a, b] = [await run(false, settings, 1, [param('delayTime', 8)]), await run(true, settings, 1, [param('delayTime', 8)])];
    expect(peak(a[1])).toBeGreaterThan(0.01);
    expect(a[1].reduce((m, v, n) => Math.max(m, Math.abs(v - b[1][n])), 0)).toBe(0);
  }, 120_000);
});
