// @vitest-environment node
/**
 * libopenmpt scopes drew a voice at (L+R)/2 of a mix scaled by OpenMPT's per-format pre-amp, so an 8-channel MED
 * voice (pre-amp 32, 8-channel attenuation) peaked at 0.06 and a 4-channel MOD voice at 0.26. The scope now sums L+R
 * (linear pan keeps L+R = voice) and divides by the voice full scale from oscVoiceGain_.
 *
 * Real worklet + real libopenmpt wasm, driven through process() as the audio thread does.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Proc = {
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
};

const SR = 48000;
const sent: { cmd: string; channels?: Int16Array[] }[] = [];
let Ctor: (new (o: unknown) => Proc) | null = null;

async function scopePeaks(rel: string, secs: number): Promise<number[]> {
  const g = globalThis as Record<string, unknown>;
  if (!Ctor) {
    g.AudioWorkletProcessor = class { port = { postMessage: (m: unknown) => { sent.push(m as never); }, onmessage: null }; };
    g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as new (o: unknown) => Proc; };
    g.sampleRate = SR;
    g.currentTime = 0;
    const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
    await import(/* @vite-ignore */ workletPath);
  }
  sent.length = 0;
  const p = new Ctor!({});
  const file = readFileSync(join(process.cwd(), rel));
  const buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  for (let i = 0; i < 100; i++) {
    try { p.handleMessage_({ data: { cmd: 'play', val: buf } }); } catch { /* wasm not up yet */ }
    if ((p as unknown as { modulePtr: number }).modulePtr) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  p.handleMessage_({ data: { cmd: 'enableOsc' } });
  for (let q = 0; q < Math.floor((SR * secs) / 128); q++) {
    g.currentTime = (q * 128) / SR;
    p.process([], [[new Float32Array(128), new Float32Array(128)]], {});
  }
  const all = sent.filter((m) => m.cmd === 'oscData');
  const peaks = new Array<number>(all[all.length - 1]?.channels?.length ?? 0).fill(0);
  for (const m of all) m.channels!.forEach((c, i) => { for (const s of c) peaks[i] = Math.max(peaks[i], Math.abs(s) / 32768); });
  return peaks;
}

describe('libopenmpt scopes show a voice at its full height', () => {
  it('8-channel MED (med.sadman): voices 1-5 reach 0.25+ in 8 s (was 0.06; channel 6 enters later)', async () => {
    const peaks = await scopePeaks('public/data/songs/octamed-mmd0/med.sadman', 8);
    expect(peaks.length).toBe(8);
    for (const ch of [1, 2, 3, 4, 5]) expect(peaks[ch], `channel ${ch}`).toBeGreaterThan(0.25);
  }, 120000);

  it('4-channel MOD (world class dub.mod): voices reach 0.4+ (was 0.15..0.23) and stay below clipping', async () => {
    const peaks = await scopePeaks('public/data/songs/mod/world class dub.mod', 8);
    expect(peaks.length).toBe(4);
    for (const p of peaks) {
      expect(p).toBeGreaterThan(0.4);
      expect(p).toBeLessThan(1);
    }
  }, 120000);
});
