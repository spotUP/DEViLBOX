/**
 * The enhancer's progress waveform is driven by extendBandwidth's onProgress: one call per model chunk,
 * from 0 to the chunk count, never backwards, and the last call lands as the model finishes.
 */
import { describe, it, expect } from 'vitest';
import type * as OrtModule from 'onnxruntime-web/wasm';
import { extendBandwidth, BWE_RATE } from '../bandwidthExtension';

class Tensor {
  data: Float32Array;
  constructor(_type: string, data: Float32Array) { this.data = data; }
}
const ort = { Tensor } as unknown as typeof OrtModule;

describe('extendBandwidth progress', () => {
  it('reports chunks done monotonically from 0 to total, one step per model run', async () => {
    let runs = 0;
    const session = {
      inputNames: ['x'], outputNames: ['y'],
      run: async (feeds: Record<string, Tensor>) => { runs++; return { y: { data: feeds.x.data } }; },
    } as unknown as OrtModule.InferenceSession;
    const calls: [number, number][] = [];
    // 5 s at 8 kHz -> 5 s at 48 kHz: three 2 s chunks.
    await extendBandwidth(ort, session, new Float32Array(5 * 8000).fill(0.1), 8000, undefined, 1, (d, t) => calls.push([d, t]));
    const total = Math.ceil((5 * BWE_RATE) / (2 * BWE_RATE));
    expect(calls).toEqual(Array.from({ length: total + 1 }, (_, i) => [i, total]));
    expect(runs).toBe(total);
  });
});
