/**
 * Enhance All Samples on a MOD writes every sample back as a 48 kHz WAV data URL, back to back
 * (persistSampleBuffer: url only, audioBuffer cleared, sampleRate and loop kept). The libopenmpt song
 * player must still get a module that loads and plays. Real soundlib WASM, real store, real song.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useInstrumentStore } from '@stores/useInstrumentStore';

const hotReload = vi.hoisted(() => vi.fn());
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({
  LibopenmptEngine: { hasInstance: () => true, getInstance: () => ({ hotReload, updateBuffer: vi.fn() }) },
}));

const ROOT = resolve(__dirname, '../../..');

async function renderLevel(buf: ArrayBuffer, seconds: number): Promise<number> {
  const workletPath: string = '../../../public/chiptune3/libopenmpt.worklet.js';
  const factory = (await import(/* @vite-ignore */ workletPath)).default as () => Promise<Record<string, any>>;
  const m = await factory();
  const bytes = new Uint8Array(buf);
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const handle = m._openmpt_module_create_from_memory2(ptr, bytes.length, 0, 0, 0, 0, 0, 0, 0);
  expect(handle, 'module loads').not.toBe(0);
  const rate = 44100;
  const L = m._malloc(4 * 4096);
  const R = m._malloc(4 * 4096);
  let sum = 0, count = 0;
  while (count < rate * seconds) {
    const n = m._openmpt_module_read_float_stereo(handle, rate, 4096, L, R) as number;
    if (!n) break;
    const f = new Float32Array(m.HEAPU8.buffer, L, n);
    for (let i = 0; i < n; i++) sum += Math.abs(f[i]);
    count += n;
  }
  return count ? sum / count : 0;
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

  it('every sample rewritten as a 48 kHz url back to back: the module still loads and plays', async () => {
    const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
    const { createWavFile, arrayBufferToBase64 } = await import('@lib/import/InstrumentConverter');
    const { decodeWavBytes } = await import('@/bridge/analysis/SampleSpectrum');
    const file = readFileSync(resolve(ROOT, 'public/data/songs/mod/a sleep so deep.mod'));
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const song = await parseWithOpenMPT(bytes, 'a sleep so deep.mod');
    useInstrumentStore.setState({ instruments: song.instruments });
    const plain = await renderLevel(bytes, 4);
    expect(plain).toBeGreaterThan(0.005);

    const edits: { id: number; sample: NonNullable<(typeof song.instruments)[number]['sample']> }[] = [];
    for (const inst of useInstrumentStore.getState().instruments) {
      const s = inst.sample;
      if (!s) continue;
      const src = s.audioBuffer && s.audioBuffer.byteLength > 0
        ? new Uint8Array(s.audioBuffer)
        : s.url ? new Uint8Array(await (await fetch(s.url)).arrayBuffer()) : null;
      const wav = src ? decodeWavBytes(src) : null;
      if (!wav || wav.pcm.length === 0) continue;
      // what the enhancer stores: the same sound at 48 kHz (linear upsample is enough here)
      const rate = 48000;
      const frames = Math.round((wav.pcm.length * rate) / wav.sampleRate);
      const pcm = new Int16Array(frames);
      for (let i = 0; i < frames; i++) pcm[i] = Math.round(wav.pcm[Math.min(wav.pcm.length - 1, Math.floor((i * wav.sampleRate) / rate))] * 32767);
      const url = `data:audio/wav;base64,${arrayBufferToBase64(createWavFile(pcm, rate))}`;
      edits.push({ id: inst.id, sample: { ...s, url, audioBuffer: undefined } });
    }
    expect(edits.length).toBeGreaterThan(5);
    for (const e of edits) useInstrumentStore.getState().updateInstrument(e.id, { sample: e.sample });

    const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
    await bridge.flush();
    await vi.waitFor(() => expect(hotReload).toHaveBeenCalled(), { timeout: 20000 });
    const sent = hotReload.mock.calls.at(-1)![0] as ArrayBuffer;
    const edited = await renderLevel(sent, 4);
    expect(edited / plain).toBeGreaterThan(0.5);
    expect(edited / plain).toBeLessThan(2);
  }, 120000);
});
