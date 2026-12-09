import { describe, it, expect, beforeAll } from 'vitest';

/**
 * The isolation slots (channel-routed master effects) and dub sends must play
 * at the tune's rate.
 *
 * The worklet fills those rings frame for frame with the tune ring, but read
 * them at 1x while the tune read at the scratch / tape-stop / slider rate. Off
 * 1x the routed channel starved or piled up and played out of time with the
 * mix, and the scratch tape recorded that: "audio changes while the scratch
 * buffer plays for ahx, master fx applied differently" (owner, 2026-12-09).
 */

interface Ring { ringL: Float32Array; ringR: Float32Array; ringWritePos: number; ringReadPos: number; ringAvailable: number }
interface Processor {
  initialized: boolean; playing: boolean; tuneLoaded: boolean; ringSize: number;
  ringL: Float32Array; ringR: Float32Array; ringAvailable: number; ringReadPos: number; ringWritePos: number;
  rateFactor: number; rateTarget: number;
  isolationSlots: ({ channelMask: number } | null)[]; isoRings: (Ring | null)[];
  process(inputs: unknown[], outputs: Float32Array[][], params: unknown): boolean;
}

let Ctor: new () => Processor;

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: new () => Processor) => { Ctor = c; };
  g.sampleRate = 48000;
  g.currentTime = 0;
  // @ts-expect-error plain JS worklet, no types
  await import('../../../../public/hively/Hively.worklet.js');
});

const ramp = (n: number) => Float32Array.from({ length: n }, (_, i) => i);

function block(p: Processor) {
  const outs = Array.from({ length: 38 }, () => [new Float32Array(128), new Float32Array(128)]);
  p.process([], outs, {});
  return outs;
}

describe('Hively side rings follow the tune rate', () => {
  for (const rate of [0.5, 1, 1.7]) {
    it(`an isolation slot plays the same frames as the tune at rate ${rate}`, () => {
      const p = new Ctor();
      Object.assign(p, { initialized: true, playing: true, tuneLoaded: true, rateFactor: rate, rateTarget: rate });
      const n = 2000;
      p.ringL.set(ramp(n)); p.ringR.set(ramp(n));
      p.ringAvailable = n; p.ringWritePos = n;
      const iso: Ring = { ringL: new Float32Array(p.ringSize), ringR: new Float32Array(p.ringSize), ringWritePos: n, ringReadPos: 0, ringAvailable: n };
      iso.ringL.set(ramp(n)); iso.ringR.set(ramp(n));
      p.isolationSlots[0] = { channelMask: 1 };
      p.isoRings[0] = iso;

      for (let b = 0; b < 4; b++) {
        const outs = block(p);
        expect(Array.from(outs[1][0])).toEqual(Array.from(outs[0][0]));
      }
      expect(iso.ringAvailable).toBe(p.ringAvailable);
      expect(iso.ringReadPos).toBe(p.ringReadPos);
    });
  }
});
