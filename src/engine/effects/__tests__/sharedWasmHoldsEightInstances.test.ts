/**
 * Every instance of an effect in one audio context shares one WASM module. With a
 * fixed memory the 4th Shimmer Reverb and the 4th RE Tape Echo got no room
 * ("Aborted(OOM)") and passed the dry signal (2026-12-27). Runs the real worklets.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from '@engine/__tests__/workletHarness';

type Proc = {
  posted: { type: string }[];
  port: { onmessage: (e: { data: object }) => void };
  process(i: Float32Array[][], o: Float32Array[][]): boolean;
};

const BLOCK = 128;

/** The worklet's processor class, in one scope: all its instances share the module, as in one audio context. */
function loadProcessor(dir: string, stem: string): new () => Proc {
  let Processor!: new () => Proc;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class {
      posted: object[] = [];
      port = { postMessage: (m: object) => this.posted.push(m), onmessage: null };
    },
    registerProcessor: (_n: string, cls: new () => Proc) => { Processor = cls; },
    sampleRate: 48000,
  };
  new Function(...Object.keys(scope), readFileSync(resolve(ROOT, `public/${dir}/${stem}.worklet.js`), 'utf8'))(...Object.values(scope));
  return Processor;
}

async function addInstance(Processor: new () => Proc, dir: string, stem: string): Promise<Proc> {
  const proc = new Processor();
  // Emscripten looks for its host when the module starts: hide node from it
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  try {
    proc.port.onmessage({
      data: {
        type: 'init', sampleRate: 48000,
        wasmBinary: readFileSync(resolve(ROOT, `public/${dir}/${stem}.wasm`)),
        jsCode: readFileSync(resolve(ROOT, `public/${dir}/${stem}.js`), 'utf8'),
      },
    });
    for (let i = 0; i < 1000 && !proc.posted.length; i++) await new Promise((r) => setTimeout(r, 10));
  } finally { Object.defineProperty(process, 'versions', versions); }
  return proc;
}

/** Energy of the output for one block of a tone at `level`. */
function runBlock(proc: Proc, level: number): number {
  const x = new Float32Array(BLOCK).map((_, i) => level * Math.sin(i * 0.3));
  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  proc.process([[x, x]], [out]);
  return out[0].reduce((s, v) => s + v * v, 0);
}

describe('eight instances of an effect in one audio context', () => {
  for (const [dir, stem] of [['shimmer-reverb', 'ShimmerReverb'], ['re-tape-echo', 'RETapeEcho']]) {
    it(`${stem}: every one gives wet sound`, async () => {
      const Processor = loadProcessor(dir, stem);
      const procs: Proc[] = [];
      for (let i = 0; i < 8; i++) {
        procs.push(await addInstance(Processor, dir, stem));
        // The earlier ones keep playing while the memory grows under them
        for (const p of procs) runBlock(p, 0.5);
      }
      // Silence in from here: a dry instance is silent at once, a wet one still sounds
      const wet = procs.map((p) => {
        let energy = 0;
        for (let b = 0; b < 48000 / BLOCK; b++) energy += runBlock(p, 0);
        return energy > 1e-3;
      });
      expect(wet).toEqual(Array(8).fill(true));
    }, 60000);
  }
});
