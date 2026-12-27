/**
 * The raw WAV export of a UADE song is the whole song at its own speed.
 *
 * The worklet read the sample rate from a wasm memory word (Emscripten's stack cookie, 1668509029) and took
 * uade_wasm_render's "still playing" 1 for a frame count, so the file held 1 frame of every 4096 (2026-12-27).
 * Runs exportAudio({ raw: true }) with the real worklet and wasm behind UADEEngine, against the wasm rendered directly.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));

import { startWorklet, songBuffer, stereoOutputs, type WorkletMsg } from '@/engine/__tests__/workletHarness';
import { uadeTransform } from '@/engine/uade/uadeGlue';
import { UADEEngine } from '@/engine/uade/UADEEngine';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { exportAudio } from '../audioExportService';
import { loadUADEModule } from '../../../../tools/uade-audit/uadeRenderCore';

const SR = 48000; // the rate workletHarness starts a worklet at
const CHUNK = 4096;
const SONG = 'public/data/songs/delta-music-2/anthrox_intro.dm2'; // ends by itself after 5.7 s
const NAME = 'anthrox_intro.dm2';

/** The song from the wasm alone: left and right as 16-bit samples, up to and with the buffer it ends in. */
async function directRender(): Promise<Int16Array> {
  const mod = await loadUADEModule(false, () => {});
  expect(mod._uade_wasm_init(SR)).toBe(0);
  const data = new Uint8Array(songBuffer(SONG));
  const ptr = mod._malloc(data.length);
  mod.HEAPU8.set(data, ptr);
  const hint = mod._malloc(64);
  mod.stringToUTF8(NAME, hint, 64);
  expect(mod._uade_wasm_load(ptr, data.length, hint)).toBe(0);
  mod._uade_wasm_set_subsong(0);
  mod._uade_wasm_set_looping(0);
  const l = mod._malloc(CHUNK * 4);
  const r = mod._malloc(CHUNK * 4);
  const out: number[] = [];
  for (let playing = 1; playing > 0 && out.length < 60 * SR * 2;) {
    playing = mod._uade_wasm_render(l, r, CHUNK);
    const L = new Float32Array(mod.HEAPU8.buffer, l, CHUNK);
    const R = new Float32Array(mod.HEAPU8.buffer, r, CHUNK);
    for (let i = 0; i < CHUNK; i++) out.push(L[i] * 0x7fff, R[i] * 0x7fff);
  }
  return Int16Array.from(out);
}

afterEach(() => { vi.restoreAllMocks(); useInstrumentStore.setState({ instruments: [] }); });

describe('raw WAV export of a UADE song', () => {
  it('holds every sample at the rate it was rendered at, and the song still plays afterwards', async () => {
    const { proc, send, posted } = await startWorklet('uade', 'UADE', uadeTransform);
    vi.spyOn(UADEEngine, 'getInstance').mockReturnValue({
      ready: async () => {},
      load: (buffer: ArrayBuffer, filenameHint: string, skipScan: boolean) =>
        send({ type: 'load', buffer, filenameHint, skipScan, subsong: 0, companions: [] }),
      renderFull: async (subsong: number) => {
        await send({ type: 'renderFull', subsong });
        const done = posted.find((m) => m.type === 'renderComplete' || m.type === 'renderError') as WorkletMsg & { audioBuffer?: ArrayBuffer };
        if (!done.audioBuffer) throw new Error(done.message);
        return done.audioBuffer;
      },
    } as unknown as UADEEngine);
    useInstrumentStore.setState({
      instruments: [{ id: 1, name: NAME, synthType: 'UADESynth', uade: { fileData: songBuffer(SONG), filename: NAME, currentSubsong: 0 } }] as never,
    });

    const result = await exportAudio({ raw: true });
    expect(result.method).toBe('uade-raw');
    const wav = new DataView(await result.blob!.arrayBuffer());
    const expected = await directRender();

    expect(wav.getUint32(24, true), 'sample rate in the header').toBe(SR);
    expect(wav.getUint32(40, true) / 4, 'frames in the file').toBe(expected.length / 2);
    const samples = new Int16Array(wav.buffer, 44, expected.length);
    expect(samples.findIndex((s, i) => s !== expected[i]), 'first sample that differs').toBe(-1);
    expect(samples.some((s) => Math.abs(s) > 1000), 'the song is audible').toBe(true);
    expect(result.durationSec).toBeCloseTo(expected.length / 2 / SR, 2);

    await send({ type: 'play' });
    let peak = 0;
    for (let i = 0; i < 400; i++) {
      const out = stereoOutputs(5);
      proc.process([], out);
      for (const s of out[0][0]) peak = Math.max(peak, Math.abs(s));
    }
    expect(peak, 'play after the export').toBeGreaterThan(0.01);
  }, 120_000);
});
