/**
 * Drum Traker plays every sound at the Sound Blaster rate 11111 Hz (DB.EXE time constant 166, read at
 * 09b9:0351; thoughts/shared/research/2026-12-12-dtl-facts.md). A drum hit of bass beat.dtl, built into
 * the module libopenmpt plays (createModuleForSong, the app's play path) and rendered, matches its own
 * PCM resampled at 11111 Hz: the measured playback rate is 11111 Hz within 1%.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseDtlFile } from '@/lib/import/formats/DtlParser';
import { EMPTY_CELL } from '@/types/tracker';

const ROOT = resolve(__dirname, '../../../../..');
const DIR = join(ROOT, 'public/data/songs/ad-lib/Drum Traker/Larry Tipton');
const SR = 48000;

beforeAll(() => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const m = /dtl\/(Dtl\.(?:js|wasm))$/.exec(String(url));
    return m ? new Response(readFileSync(join(ROOT, 'public/dtl', m[1])), { status: 200 }) : realFetch(url, init);
  });
  const wasmBinary = readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.wasm'));
  (0, eval)(readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.js'), 'utf8') + '\n;globalThis.__osl = createOpenMPTSoundlib;');
  const real = (globalThis as unknown as { __osl: (o: object) => Promise<unknown> }).__osl;
  (globalThis as unknown as Record<string, unknown>).createOpenMPTSoundlib = (o: object) => real({ ...o, wasmBinary });
  vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
    queueMicrotask(() => (node as HTMLScriptElement).onload?.(new Event('load')));
    return node;
  });
});

interface Mpt {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _openmpt_module_create_from_memory2(...a: number[]): number;
  _openmpt_module_read_float_stereo(h: number, sr: number, n: number, l: number, r: number): number;
  _openmpt_module_destroy(h: number): void;
}

async function render(data: ArrayBuffer, seconds: number): Promise<Float32Array> {
  // @ts-expect-error -- untyped Emscripten worklet build
  const factory = (await import('../../../../../public/chiptune3/libopenmpt.worklet.js')).default as () => Promise<Mpt>;
  const m = await factory();
  const bytes = new Uint8Array(data);
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const h = m._openmpt_module_create_from_memory2(ptr, bytes.length, 0, 0, 0, 0, 0, 0, 0);
  const L = m._malloc(4 * 4096), R = m._malloc(4 * 4096);
  const out = new Float32Array(SR * seconds);
  for (let n = 0; n < out.length;) {
    const k = m._openmpt_module_read_float_stereo(h, SR, 4096, L, R);
    if (!k) break;
    out.set(new Float32Array(m.HEAPU8.buffer, L, k).subarray(0, out.length - n), n);
    n += k;
  }
  m._openmpt_module_destroy(h);
  return out;
}

describe('Drum Traker plays at the Drum Blaster rate', () => {
  it('a bass beat.dtl drum hit plays at 11111 Hz within 1%', async () => {
    const name = 'bass beat.dtl';
    const song = (await parseDtlFile(new Uint8Array(readFileSync(join(DIR, name))), name, new Uint8Array(readFileSync(join(DIR, 'db.lib')))))!;
    // One hit: the song's own grid note (49) of track 3 (DRUMROK1) on row 0, nothing else, and the pattern
    // long enough that the sound ends before the song does.
    const src = song.patterns[0];
    const ch = 3, note = src.channels[ch].rows[4].note;
    expect(note).toBe(49);
    // Frames of the WAV the parser built (16-bit mono, data size at byte 40).
    const wav = new DataView(song.instruments[ch].sample!.audioBuffer as ArrayBuffer);
    const dataFrames = wav.getUint32(40, true) / 2;
    for (const c of src.channels) c.rows = c.rows.map(() => ({ ...EMPTY_CELL }));
    src.channels[ch].rows[0] = { ...EMPTY_CELL, note, instrument: ch + 1 };
    for (const c of src.channels) c.muted = false;
    song.patterns = [src];
    song.songPositions = [0];
    song.songLength = 1;

    const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
    const data = await bridge.createModuleForSong(song, () => false);
    expect(data).toBeTruthy();
    const out = await render(data!, 1);
    // The hit is cut at its step end mid-wave, so libopenmpt rings it out over ~2000 more frames: hit
    // length is not the rate. Measure the rate as the resampling of the sample's own PCM (16-bit, data
    // at byte 44) that best matches the render (normalised cross-correlation, coarse then fine).
    const pcm = new Int16Array(wav.buffer.slice(44, 44 + dataFrames * 2));
    const N = Math.floor(dataFrames * SR / 11111) - 300;
    const corr = (rate: number) => {
      let num = 0, ss = 0, rr = 0;
      for (let t = 0; t < N; t++) {
        const pos = t * rate / SR, i = Math.floor(pos), f = pos - i;
        const x = i + 1 < dataFrames ? pcm[i] * (1 - f) + pcm[i + 1] * f : 0;
        num += x * out[t]; ss += x * x; rr += out[t] * out[t];
      }
      return num / Math.sqrt(ss * rr);
    };
    const best = (from: number, to: number, step: number) => {
      let b = from;
      for (let r = from; r <= to; r += step) if (corr(r) > corr(b)) b = r;
      return b;
    };
    const coarse = best(4000, 20000, 50);
    const rate = best(coarse - 50, coarse + 50, 1);
    expect(corr(rate)).toBeGreaterThan(0.9);
    expect(Math.abs(rate / 11111 - 1)).toBeLessThan(0.01);
  }, 60000);
});
