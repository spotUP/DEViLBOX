/**
 * Neural sample enhancement: HiFi-GAN-BWE bandwidth extension to 48 kHz, run in
 * src/workers/neural-enhancer.worker.ts. The DSP band replication below stays as the fallback when the
 * model or the worker fails.
 *
 * The earlier "resurrect" model was dropped: after dequantize8Bit it changed the signal by only -37 to -44 dB
 * and moved a clean reference further away, not closer (2026-12-12 measurement,
 * thoughts/shared/research/2026-12-12-sample-bwe-denoise-models.md).
 */

import { bufferToDataUrl } from './SampleProcessing';
import type { ProcessedResult } from './SampleProcessing';
import { BWE_RATE, REGROWN_BOOST_DB } from '@/lib/audio/bandwidthExtension';
import type { NeuralEnhancerRequest, NeuralEnhancerResponse } from '@/workers/neural-enhancer.worker';

export interface NeuralEnhancementOptions {
  modelType: 'resurrect' | 'denoise';
  strength: number;
  /** Forward loop in frames of the input buffer: the regrown band then runs continuously over the seam. */
  loop?: { start: number; end: number };
  /** Model chunks done of total, from the worker as each chunk finishes. */
  onProgress?: (done: number, total: number) => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, {
  resolve: (a: Float32Array<ArrayBuffer>) => void;
  reject: (e: Error) => void;
  onProgress?: (done: number, total: number) => void;
}>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('../../workers/neural-enhancer.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<NeuralEnhancerResponse>) => {
    const job = pending.get(e.data.id);
    if (!job) return;
    if ('done' in e.data) { job.onProgress?.(e.data.done, e.data.total); return; }
    pending.delete(e.data.id);
    if ('error' in e.data) job.reject(new Error(e.data.error));
    else job.resolve(e.data.audio);
  };
  worker.onerror = (e) => {
    const err = new Error(`Neural enhancer worker error: ${e.message}`);
    for (const job of pending.values()) job.reject(err);
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function extendInWorker(
  audio: Float32Array, sampleRate: number, loop: { start: number; end: number } | undefined, gain: number,
  onProgress?: (done: number, total: number) => void,
): Promise<Float32Array<ArrayBuffer>> {
  const id = nextId++;
  const req: NeuralEnhancerRequest = { id, audio, sampleRate, loop, gain };
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage(req, [audio.buffer]);
  });
}

/**
 * Enhance `inputBuffer`, which must be at the sample's native rate (not resampled by an AudioContext):
 * the model regrows the band above that rate's Nyquist, boosted by strength * REGROWN_BOOST_DB. Output is
 * 48 kHz, same duration.
 */
export async function runNeuralEnhancement(
  inputBuffer: AudioBuffer,
  options: NeuralEnhancementOptions
): Promise<ProcessedResult> {
  try {
    const out = await extendInWorker(new Float32Array(inputBuffer.getChannelData(0)), inputBuffer.sampleRate, options.loop,
      10 ** ((options.strength * REGROWN_BOOST_DB) / 20), options.onProgress);
    const outputBuffer = new AudioBuffer({ length: out.length, numberOfChannels: 1, sampleRate: BWE_RATE });
    outputBuffer.copyToChannel(out, 0);
    return { buffer: outputBuffer, dataUrl: await bufferToDataUrl(outputBuffer) };
  } catch (err) {
    console.warn('[NeuralEnhancer] Bandwidth extension failed, using DSP band replication:', err);
    const renderedBuffer = await fallbackDSPUpsample(inputBuffer, options);
    return { buffer: renderedBuffer, dataUrl: await bufferToDataUrl(renderedBuffer) };
  }
}

/**
 * Advanced DSP Fallback
 */
async function fallbackDSPUpsample(
  buffer: AudioBuffer,
  options: NeuralEnhancementOptions
): Promise<AudioBuffer> {
  const targetSampleRate = 44100;
  const targetLength = Math.ceil(buffer.duration * targetSampleRate);
  
  const ctx = new OfflineAudioContext(1, targetLength, targetSampleRate);
  
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  
  // Multi-band Harmonic Generator
  // Band 1: 4k - 8k
  const hp1 = ctx.createBiquadFilter();
  hp1.type = 'highpass';
  hp1.frequency.value = 4000;
  const ws1 = ctx.createWaveShaper();
  ws1.curve = createHarmonicCurve(0.4);
  
  // Band 2: 8k - 16k
  const hp2 = ctx.createBiquadFilter();
  hp2.type = 'highpass';
  hp2.frequency.value = 8000;
  const ws2 = ctx.createWaveShaper();
  ws2.curve = createHarmonicCurve(0.7);
  
  const mix1 = ctx.createGain();
  mix1.gain.value = 0.12 * options.strength;
  const mix2 = ctx.createGain();
  mix2.gain.value = 0.08 * options.strength;
  
  const dry = ctx.createGain();
  dry.gain.value = 1.0;
  
  source.connect(dry);
  dry.connect(ctx.destination);
  
  source.connect(hp1);
  hp1.connect(ws1);
  ws1.connect(mix1);
  mix1.connect(ctx.destination);
  
  source.connect(hp2);
  hp2.connect(ws2);
  ws2.connect(mix2);
  mix2.connect(ctx.destination);
  
  source.start(0);
  return await ctx.startRendering();
}

function createHarmonicCurve(amount: number): Float32Array<ArrayBuffer> {
  const size = 4096;
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i * 2) / size - 1;
    curve[i] = x + (Math.pow(x, 3) - x) * amount;
  }
  return curve;
}
