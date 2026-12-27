/**
 * The VFX played sharp by context rate / chip rate (48000 / 31250 = 1.54, more than seven semitones): VFXSynth counted
 * pitch in chip frames while the renderer made one chip frame per context sample. This drives the shipped
 * public/mame/MAMEChips.wasm through VFXSynth: a sine of 8 words (16 ROM bytes) played at A7, 3520 words a second, must
 * come out at 440 Hz at a context rate of 48000 and of 44100. The old source gave 676 Hz and 621 Hz by the arithmetic
 * above; measured on it with another wave: 2035.7 Hz and 1870.3 Hz, the ratio of the two context rates.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const context = vi.hoisted(() => ({ sampleRate: 48000 }));
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    currentTime: 0,
    get sampleRate() { return context.sampleRate; },
    createGain: () => ({ connect() {}, disconnect() {}, gain: { value: 1 } }),
  }),
  noteToMidi: (n: number) => n,
  timeToSeconds: (t: number) => t,
}));
vi.mock('@engine/mame/MAMEROMLoader', () => ({
  loadVFXROMs: async () => {
    // two ROM bytes are one word, so this sine is 8 words long
    const wave = new Int8Array(0x4000);
    for (let i = 0; i < wave.length; i++) wave[i] = Math.round(100 * Math.sin((2 * Math.PI * i) / 16));
    return [new Uint8Array(wave.buffer)];
  },
  loadVFXFirmware: async () => null,
}));
import { MAMEEngine } from '@/engine/MAMEEngine';
import { VFXSynth } from '../VFXSynth';

let engine: MAMEEngine;

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(process.cwd(), 'public', url.replace(/^.*mame\//, 'mame/')))));
  engine = MAMEEngine.getInstance();
  await engine.init();
  vi.spyOn(engine, 'attachRenderer').mockImplementation(() => null);
});
afterAll(() => vi.unstubAllGlobals());

function frequency(x: Float32Array, rate: number): number {
  const ups: number[] = [];
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) ups.push(i - x[i] / (x[i] - x[i - 1]));
  return ((ups.length - 1) * rate) / (ups[ups.length - 1] - ups[0]);
}

describe('VFX pitch', () => {
  it.each([48000, 44100])('A7 moves 3520 words a second at a context rate of %i', async (rate) => {
    context.sampleRate = rate;
    const synth = new VFXSynth();
    await synth.init();
    synth.triggerAttack(105, undefined, 1);
    (synth as unknown as { tick(seconds: number): void }).tick(0.01);
    const heard = frequency(engine.render(synth.getHandle(), rate / 2).left.slice(200), rate);
    synth.dispose();
    expect(heard).toBeGreaterThan(440 * 0.99);
    expect(heard).toBeLessThan(440 * 1.01);
  });
});
