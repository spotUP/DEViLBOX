/** Runs the real V2RonanSynth against the real worklet and WASM in Node, and renders what the worklet puts out. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inlineWorkletImports, ROOT } from '@/engine/__tests__/workletHarness';

export const RATE = 48000;
const BLOCK = 128;
type Port = { onmessage: ((e: { data: unknown }) => unknown) | null; postMessage: (m: unknown) => void };
type Proc = { port: Port; process(i: Float32Array[][], o: Float32Array[][]): boolean };

const clock = { now: 0 };
let live: Proc | null = null;
let settled: Promise<unknown> = Promise.resolve();

const param = () => ({ value: 1, setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} });
const node = () => ({ gain: param(), connect() {}, disconnect() {} });
export const context = {
  state: 'running', sampleRate: RATE, destination: {}, get currentTime() { return clock.now; },
  audioWorklet: { addModule: async () => {} },
  createGain: node, createConstantSource: () => ({ ...node(), offset: param(), start() {}, stop() {} }),
};

export function installRig(): void {
  const g = globalThis as Record<string, unknown>;
  g.fetch = async (url: string) => {
    const bytes = readFileSync(resolve(ROOT, 'public', url.replace(/^.*\/v2\//, 'v2/').replace(/\?.*$/, '')));
    return { ok: true, status: 200, text: async () => bytes.toString('utf8'), arrayBuffer: async () => new Uint8Array(bytes).buffer };
  };
  Object.defineProperty(g, 'currentTime', { get: () => clock.now, configurable: true });
  g.sampleRate = RATE;
  g.AudioWorkletNode = class {
    port: Port;
    context = context;
    constructor() {
      let Processor!: new () => Proc;
      const here: Port = { onmessage: null, postMessage: (m) => { settled = Promise.resolve(proc.port.onmessage?.({ data: m })); } };
      const scope: Record<string, unknown> = {
        AudioWorkletProcessor: class { port: Port = { onmessage: null, postMessage: (m) => here.onmessage?.({ data: m }) }; },
        registerProcessor: (_n: string, cls: new () => Proc) => { Processor = cls; },
      };
      new Function(...Object.keys(scope), inlineWorkletImports(readFileSync(resolve(ROOT, 'public/V2Synth.worklet.js'), 'utf8'), '.'))(...Object.values(scope));
      const proc = new Processor();
      live = proc;
      this.port = here;
    }
    connect() {}
    disconnect() {}
  };
}

export const now = (): number => clock.now;

/** The left channel for the next `seconds`. */
export async function render(seconds: number): Promise<Float32Array> {
  await settled;
  const blocks = Math.round((seconds * RATE) / BLOCK);
  const out = new Float32Array(blocks * BLOCK);
  const right = new Float32Array(BLOCK);
  for (let b = 0; b < blocks; b++) {
    live!.process([], [[out.subarray(b * BLOCK, (b + 1) * BLOCK), right]]);
    clock.now += BLOCK / RATE;
  }
  return out;
}

export const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

/** Pitch from the best repeat of the wave within half an octave of `near`, with the peak interpolated. */
export function pitchOf(x: Float32Array, near: number): number {
  const lo = Math.floor(RATE / near / 1.4), hi = Math.ceil(RATE / near * 1.4);
  const size = Math.min(x.length - hi - 2, 8192);
  const at = (lag: number): number => {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < size; i++) { ab += x[i] * x[i + lag]; aa += x[i] ** 2; bb += x[i + lag] ** 2; }
    return ab / Math.sqrt(aa * bb + 1e-20);
  };
  let best = lo;
  let peak = -1;
  for (let lag = lo; lag <= hi; lag++) { const c = at(lag); if (c > peak) { peak = c; best = lag; } }
  const a = at(best - 1), c = at(best + 1);
  return RATE / (best + (a - c) / (2 * (a - 2 * peak + c)));
}

export const cents = (a: number, b: number): number => 1200 * Math.log2(a / b);

/**
 * Energy in third-octave bands from 200 Hz to 4 kHz, as shares: the vowel's colour, free of its level.
 * Read every 15 Hz so no harmonic falls between two readings, and raised 12 dB an octave as in speech
 * analysis: without that the first formant hides the second, and "ee" and "oo" look the same.
 */
export function colour(x: Float32Array): number[] {
  const power = new Array<number>(14).fill(0);
  for (let f = 200; f < 4000; f += 15) {
    const c = 2 * Math.cos((2 * Math.PI * f) / RATE);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < x.length; i++) {
      const s = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length)) + c * s1 - s2;
      s2 = s1; s1 = s;
    }
    power[Math.min(13, Math.floor(3 * Math.log2(f / 200)))] += (s1 * s1 + s2 * s2 - c * s1 * s2) * f ** 4;
  }
  const total = power.reduce((a, b) => a + b, 0) || 1;
  return power.map((p) => p / total);
}

/** 0 = the same colour, 2 = nothing in common. */
export const colourDistance = (a: number[], b: number[]): number => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);
