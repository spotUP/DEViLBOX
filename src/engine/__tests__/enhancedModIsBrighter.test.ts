/**
 * Enhance All Samples must make a MOD brighter than it already plays: the original goes through the A1200
 * Paula resampler, whose stair-step images put real energy above 8 kHz. The model alone regrew less than
 * that, so the enhanced song (48 kHz samples, sinc resampling) sounded duller (2026-12-12). The regrown band
 * is boosted at the default strength (REGROWN_BOOST_DB); this renders both through real libopenmpt and
 * compares the share of energy above 8 kHz. Real model, real soundlib WASM, real store, real song.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { extendBandwidth, BWE_RATE, REGROWN_BOOST_DB } from '@/lib/audio/bandwidthExtension';

const hotReload = vi.hoisted(() => vi.fn());
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({
  LibopenmptEngine: { hasInstance: () => true, getInstance: () => ({ hotReload, updateBuffer: vi.fn() }) },
}));

const ROOT = resolve(__dirname, '../../..');
const RATE = 44100;
// public/models is deployed separately; the pre-commit snapshot may not hold it.
const MODEL = resolve(ROOT, 'public/models/enhancement/hifi-gan-bwe-05.onnx');

/** Left channel, `seconds` long, with the worklet's A1200 resampler setting (setAmigaResampler). */
async function render(buf: ArrayBuffer, seconds: number): Promise<Float32Array> {
  const workletPath: string = '../../../public/chiptune3/libopenmpt.worklet.js';
  const factory = (await import(/* @vite-ignore */ workletPath)).default as () => Promise<Record<string, any>>;
  const m = await factory();
  const bytes = new Uint8Array(buf);
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const handle = m._openmpt_module_create_from_memory2(ptr, bytes.length, 0, 0, 0, 0, 0, 0, 0);
  expect(handle, 'module loads').not.toBe(0);
  const str = (s: string) => { const p = m._malloc(s.length + 1); m.HEAPU8.set([...Buffer.from(s), 0], p); return p; };
  m._openmpt_module_ctl_set(handle, str('render.resampler.emulate_amiga'), str('1'));
  m._openmpt_module_ctl_set(handle, str('render.resampler.emulate_amiga_type'), str('a1200'));
  const out = new Float32Array(RATE * seconds);
  const L = m._malloc(4 * 4096), R = m._malloc(4 * 4096);
  for (let count = 0; count < out.length;) {
    const n = Math.min(4096, out.length - count);
    const got = m._openmpt_module_read_float_stereo(handle, RATE, n, L, R) as number;
    if (!got) break;
    out.set(new Float32Array(m.HEAPU8.buffer, L, got), count);
    count += got;
  }
  return out;
}

/** dB share of energy above 8 kHz (4th-order Butterworth highpass) in `x`. */
function hfShareDb(x: Float32Array): number {
  const hp = Float32Array.from(x);
  for (const q of [0.5412, 1.3066]) {
    const w = (2 * Math.PI * 8000) / RATE, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
    const b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < hp.length; i++) {
      const v = hp[i], o = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = o; hp[i] = o;
    }
  }
  let e = 0, h = 0;
  for (let i = 0; i < x.length; i++) { e += x[i] ** 2; h += hp[i] ** 2; }
  return 10 * Math.log10(h / e);
}

describe('Enhance All Samples on a MOD', () => {
  beforeAll(() => {
    const wasmBinary = readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.wasm'));
    (0, eval)(readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.js'), 'utf8') + '\n;globalThis.__osl = createOpenMPTSoundlib;');
    const real = (globalThis as unknown as { __osl: (o: object) => Promise<unknown> }).__osl;
    (globalThis as unknown as Record<string, unknown>).createOpenMPTSoundlib = (o: object) => real({ ...o, wasmBinary });
    vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
      queueMicrotask(() => (node as HTMLScriptElement).onload?.(new Event('load')));
      return node;
    });
  });

  it.skipIf(!existsSync(MODEL))('renders brighter above 8 kHz than the original through the A1200 resampler, without clipping', async () => {
    const ortPath: string = resolve(ROOT, 'node_modules/onnxruntime-web/dist/ort.wasm.min.mjs');
    const ort = (await import(/* @vite-ignore */ ortPath)) as typeof import('onnxruntime-web/wasm');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = resolve(ROOT, 'node_modules/onnxruntime-web/dist') + '/';
    const session = await ort.InferenceSession.create(
      new Uint8Array(readFileSync(MODEL)), { executionProviders: ['wasm'] });

    const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
    const { createWavFile, arrayBufferToBase64 } = await import('@lib/import/InstrumentConverter');
    const { decodeWavBytes } = await import('@/bridge/analysis/SampleSpectrum');
    const file = readFileSync(resolve(ROOT, 'public/data/songs/mod/a sleep so deep.mod'));
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const song = await parseWithOpenMPT(bytes, 'a sleep so deep.mod');
    useInstrumentStore.setState({ instruments: song.instruments });
    const before = hfShareDb(await render(bytes, 8));

    const gain = 10 ** (REGROWN_BOOST_DB / 20); // default strength 1, as enhanceAllSamples passes it
    let edits = 0;
    for (const inst of useInstrumentStore.getState().instruments) {
      const s = inst.sample;
      const src = s?.audioBuffer && s.audioBuffer.byteLength > 0
        ? new Uint8Array(s.audioBuffer)
        : s?.url ? new Uint8Array(await (await fetch(s.url)).arrayBuffer()) : null;
      const wav = src ? decodeWavBytes(src) : null;
      if (!s || !wav || wav.pcm.length < 4) continue;
      const y = await extendBandwidth(ort, session, Float32Array.from(wav.pcm), wav.sampleRate, undefined, gain);
      let peak = 0;
      for (const v of y) peak = Math.max(peak, Math.abs(v));
      expect(peak, `${inst.name} peak`).toBeLessThanOrEqual(1);
      const pcm = Int16Array.from(y, (v) => Math.round(v * 32767));
      const url = `data:audio/wav;base64,${arrayBufferToBase64(createWavFile(pcm, BWE_RATE))}`;
      useInstrumentStore.getState().updateInstrument(inst.id, { sample: { ...s, url, audioBuffer: undefined } });
      edits++;
    }
    expect(edits).toBeGreaterThan(5);

    const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
    await bridge.flush();
    await vi.waitFor(() => expect(hotReload).toHaveBeenCalled(), { timeout: 20000 });
    const after = hfShareDb(await render(hotReload.mock.calls.at(-1)![0] as ArrayBuffer, 8));
    console.log(`>8 kHz share: original A1200 ${before.toFixed(1)} dB, enhanced ${after.toFixed(1)} dB`);
    expect(after).toBeGreaterThan(before + 1);
  }, 300000);
});
