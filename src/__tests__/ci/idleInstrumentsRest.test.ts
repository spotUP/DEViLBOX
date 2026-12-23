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
type Family = { name: string; worklet: string; wasm: string; processor: string; options?: object; tolerance: number; settle: number; stir: Msg };

const RATE = 48000;
const FAMILIES: Family[] = [
  // The stored tremolo period is taken up to the nearest sample: about 85 dB below the note.
  { name: 'OpenWurli', worklet: 'openwurli/OpenWurli', wasm: 'openwurli/OpenWurli', processor: 'openwurli-processor', tolerance: 2e-5, settle: 1200, stir: { type: 'setParam', paramId: 3, value: 1 } },
  { name: 'AMSynth', worklet: 'amsynth/AMSynth', wasm: 'amsynth/Amsynth', processor: 'amsynth-processor', tolerance: 1e-6, settle: 3500, stir: { type: 'stir' } },
  { name: 'Helm', worklet: 'vstbridge/VSTBridge', wasm: 'helm/Helm', processor: 'vstbridge-processor', tolerance: 1e-6, settle: 3500, stir: { type: 'stir' },
    options: { processorOptions: { synthClassName: 'HelmSynth', moduleFactoryName: 'createHelmModule' } } },
];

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
          type: 'init', sampleRate: RATE, jsCode: preprocessEmscriptenJS(defaultWASMTransform(text(`${f.wasm}.js`)), `/${f.wasm.split('/')[0]}/`),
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
  for (const w of new Set(FAMILIES.map((f) => f.worklet))) {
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
