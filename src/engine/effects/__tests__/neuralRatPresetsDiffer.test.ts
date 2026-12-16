/**
 * Drive on a fixed-capture neural model changes how it sounds.
 *
 * Owner, 2026-12-16: "all proco rat instruments fx presets sound the same but
 * the knobs move". The ProCo RAT capture (1-input LSTM) has no condition
 * input, so Drive sets how hard the signal hits the net. The old span
 * (-24..0 dB) kept the net in full saturation over the whole knob: 28-40 %
 * THD, and the Clean Boost and Max Gain presets came out the same. This runs
 * the real worklet on the real model with the Drive mapping the wrapper uses.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { neuralDriveWorkletGainDb } from '@/constants/guitarMLRegistry';

interface WorkletProcessor {
  handleMessage(msg: { type: string; modelData: unknown }): void;
  setParameter(name: string, value: number): void;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}
type WorkletCtor = new () => WorkletProcessor;

const SR = 48000;

function loadWorklet(): WorkletCtor {
  let ctor: WorkletCtor | null = null;
  const context = {
    sampleRate: SR,
    console: { log() {}, warn() {}, error() {} },
    Math, Float32Array,
    AudioWorkletProcessor: class { port = { postMessage() {}, onmessage: null }; },
    registerProcessor: (_name: string, c: WorkletCtor) => { ctor = c; },
  };
  vm.createContext(context);
  vm.runInContext(readFileSync(join(process.cwd(), 'public/GuitarML.worklet.js'), 'utf8'), context);
  if (!ctor) throw new Error('worklet did not register');
  return ctor;
}

function goertzel(x: Float32Array, f: number): number {
  let re = 0, im = 0;
  for (let n = 0; n < x.length; n++) {
    re += x[n] * Math.cos(2 * Math.PI * f * n / SR);
    im += x[n] * Math.sin(2 * Math.PI * f * n / SR);
  }
  return Math.hypot(re, im);
}

/** THD of a 375 Hz sine at 0.25 peak through the RAT at this Drive (0..100). */
function ratThd(Proc: WorkletCtor, model: unknown, drive: number): number {
  const p = new Proc();
  p.handleMessage({ type: 'loadModel', modelData: model });
  p.setParameter('gain', neuralDriveWorkletGainDb(drive / 100));
  const N = 24064; // multiple of 128
  const input = new Float32Array(N);
  for (let i = 0; i < N; i++) input[i] = 0.25 * Math.sin(2 * Math.PI * 375 * i / SR);
  const out = new Float32Array(N);
  for (let o = 0; o < N; o += 128) {
    const block = new Float32Array(128);
    p.process([[input.subarray(o, o + 128)]], [[block]]);
    out.set(block, o);
  }
  const tail = out.subarray(12032); // 375 Hz fits whole periods in 12032 samples
  let harmonics = 0;
  for (let k = 2; k <= 10; k++) harmonics += goertzel(tail, 375 * k) ** 2;
  return Math.sqrt(harmonics) / goertzel(tail, 375);
}

describe('neural fixed-capture Drive', () => {
  it('takes the ProCo RAT from clean boost to max gain', () => {
    const Proc = loadWorklet();
    const model: unknown = JSON.parse(readFileSync(
      join(process.cwd(), 'public/models/guitarml/ProcoRatPedal_HighGain.json'), 'utf8'));
    const cleanBoost = ratThd(Proc, model, 15); // NeuralEditor preset Clean Boost
    const maxGain = ratThd(Proc, model, 100);   // NeuralEditor preset Max Gain
    expect(cleanBoost).toBeLessThan(0.1);
    expect(maxGain).toBeGreaterThan(0.3);
  });
});
