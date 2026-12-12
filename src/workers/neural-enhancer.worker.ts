/**
 * Neural enhancer worker: HiFi-GAN-BWE bandwidth extension (src/lib/audio/bandwidthExtension.ts) off the
 * main thread, so Enhance All Samples and the Sample Enhancer keep the UI responsive.
 *
 * Protocol:
 *   Main -> Worker: { id, audio, sampleRate, loop?, gain? }   (audio at its native rate; gain on the regrown band)
 *   Worker -> Main: { id, done, total } per model chunk, then { id, audio } (48 kHz) | { id, error }
 */
import { ort, createOrtSession } from '@/lib/onnx/ortSession';
import { extendBandwidth } from '@/lib/audio/bandwidthExtension';

const MODEL_URL = '/models/enhancement/hifi-gan-bwe-05.onnx';

export interface NeuralEnhancerRequest {
  id: number;
  audio: Float32Array;
  sampleRate: number;
  loop?: { start: number; end: number };
  gain?: number;
}

export type NeuralEnhancerResponse =
  | { id: number; audio: Float32Array<ArrayBuffer> }
  | { id: number; error: string }
  | { id: number; done: number; total: number };

let sessionPromise: Promise<ort.InferenceSession> | null = null;
function getSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = fetch(MODEL_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`Bandwidth extension model fetch failed: ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => createOrtSession(new Uint8Array(buf), { graphOptimizationLevel: 'all' }));
    sessionPromise.catch(() => { sessionPromise = null; });
  }
  return sessionPromise;
}

self.onmessage = async (e: MessageEvent<NeuralEnhancerRequest>) => {
  const { id, audio, sampleRate, loop, gain } = e.data;
  try {
    const progress = (done: number, total: number) => {
      const msg: NeuralEnhancerResponse = { id, done, total };
      (self as unknown as Worker).postMessage(msg);
    };
    const out = await extendBandwidth(ort, await getSession(), audio, sampleRate, loop, gain, progress);
    const msg: NeuralEnhancerResponse = { id, audio: out };
    (self as unknown as Worker).postMessage(msg, [out.buffer]);
  } catch (err) {
    const msg: NeuralEnhancerResponse = { id, error: err instanceof Error ? err.message : String(err) };
    (self as unknown as Worker).postMessage(msg);
  }
};
