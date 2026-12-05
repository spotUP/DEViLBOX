/**
 * The bus's echo rate is the time to the first repeat you hear, on every head
 * mode.
 *
 * Owner, 2026-12-05: "i have never really heard a proper tape delay targeting
 * skanks like in a real dub song". The rate (the Rate knob, the tempo-sync
 * division, the rate a skank throw sets) was handed to the engines as HEAD 1's
 * time, and heads 2 and 3 sit at 2x and 3x it. The default bus runs the Space
 * Echo on mode 4 (heads 2 + 3, head 1 silent), so a 300 ms rate - or a synced
 * dotted eighth - gave its first repeat at twice that. The first test measures
 * that head law on the engine itself; the rest measure the bus adapters.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { loadWasmEffect } from '@engine/effects/__tests__/wasmEffectHarness';
import { DEFAULT_DUB_BUS } from '@/types/dub';
// DubEchoEngine is imported inside the tests: a static import loads Tone before the real Web Audio is installed.

const SR = 48000;
const BURST_SEC = 0.04;

function burst(): Float32Array {
  const n = Math.round(BURST_SEC * SR);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.3 * Math.sin(2 * Math.PI * 800 * i / SR) * Math.min(1, i / 96, (n - 1 - i) / 96);
  return x;
}

/** Start times (ms) of the repeats: 5 ms RMS frames rising through a quarter of the loudest frame. */
function repeatOnsetsMs(y: Float32Array): number[] {
  const frame = Math.round(0.005 * SR);
  const env: number[] = [];
  for (let i = Math.round(BURST_SEC * SR) + frame; i + frame <= y.length; i += frame) {
    let s = 0;
    for (let k = 0; k < frame; k++) s += y[i + k] * y[i + k];
    env.push(Math.sqrt(s / frame));
  }
  const gate = Math.max(...env) * 0.25;
  const out: number[] = [];
  for (let f = 1; f < env.length; f++) {
    if (env[f] >= gate && env[f - 1] < gate) out.push(Math.round((BURST_SEC + (f + 1) * 0.005) * 1000));
  }
  return out;
}

/** `engineOnly`: the Space Echo itself with `rateMs` as its own rate, not through the bus adapter. */
async function spaceEchoOnsets(mode: number, rateMs: number, engineOnly = false): Promise<number[]> {
  const Tone = await import('tone');
  const { SpaceEchoAdapter } = await import('../DubEchoEngine');
  const { SpaceEchoEffect } = await import('@engine/effects/SpaceEchoEffect');
  const ctx = new OfflineAudioContext(1, Math.round(2.5 * SR), SR);
  Tone.setContext(ctx);
  const echo = engineOnly
    ? new SpaceEchoEffect({ mode, rate: rateMs, intensity: 0.3, wet: 1 })
    : new SpaceEchoAdapter({ ...DEFAULT_DUB_BUS, echoWet: 1, echoMode: mode, echoRateMs: rateMs, echoIntensity: 0.3 });
  const x = burst();
  const buf = ctx.createBuffer(1, x.length, SR);
  buf.getChannelData(0).set(x);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  Tone.connect(src, echo.input);
  src.start(0.3); // after the mode's 100 ms head-gain ramp
  Tone.connect(echo.output, ctx.destination);
  const y = (await ctx.startRendering()).getChannelData(0);
  return repeatOnsetsMs(y.subarray(Math.round(0.3 * SR)));
}

async function re201Onsets(delayMode: number, headOneMs: number): Promise<number[]> {
  const { m, heap } = await loadWasmEffect('re201', 'RE201');
  const h = m._re201_create(SR);
  const params: Record<string, number> = {
    delay_mode: delayMode, repeat_rate: (700 - headOneMs) / 650, intensity: 0.1, echo_volume: 0.9,
    reverb_volume: 0, bass: 0.7, treble: 0.3, input_level: 1,
  };
  for (const [k, v] of Object.entries(params)) m[`_re201_set_${k}`](h, v);
  const block = 128, bytes = block * 4;
  const iL = m._malloc(bytes), iR = m._malloc(bytes), oL = m._malloc(bytes), oR = m._malloc(bytes);
  const warm = 3 * SR, total = warm + Math.round(2.5 * SR / block) * block;
  const y = new Float32Array(total - warm);
  const input = burst();
  const x = new Float32Array(block);
  for (let pos = 0; pos < total; pos += block) {
    x.fill(0);
    if (pos >= warm) for (let i = 0; i < block; i++) x[i] = input[pos - warm + i] ?? 0;
    heap().set(x, iL >> 2); heap().set(x, iR >> 2);
    m._re201_process(h, iL, iR, oL, oR, block);
    if (pos >= warm) y.set(heap().subarray(oL >> 2, (oL >> 2) + block), pos - warm);
  }
  m._re201_destroy(h);
  return repeatOnsetsMs(y);
}

describe('the echo rate is the first repeat', () => {
  beforeAll(() => { installRealWebAudio(); });

  it('the engine alone, mode 4 (heads 2 + 3) at its own rate 300 ms: first repeat at 600 ms', async () => {
    const onsets = await spaceEchoOnsets(4, 300, true);
    console.log(`[echo-rate] Space Echo engine alone, mode 4 @300 ms: repeats start at ${onsets.slice(0, 5).join(', ')} ms`);
    expect(Math.abs(onsets[0] - 600)).toBeLessThanOrEqual(20);
  }, 60000);

  for (const mode of [1, 2, 3, 4]) {
    it(`Space Echo mode ${mode}: 300 ms rate, first repeat at 300 ms`, async () => {
      const onsets = await spaceEchoOnsets(mode, 300);
      console.log(`[echo-rate] Space Echo mode ${mode} @300 ms: repeats start at ${onsets.slice(0, 5).join(', ')} ms`);
      expect(Math.abs(onsets[0] - 300)).toBeLessThanOrEqual(20);
    }, 60000);
  }

  for (const delayMode of [1, 2, 3, 6, 9]) {
    it(`RE-201 delay mode ${delayMode}: 300 ms rate, first repeat at 300 ms`, async () => {
      const { re201HeadOneMs } = await import('../DubEchoEngine');
      const onsets = await re201Onsets(delayMode, re201HeadOneMs(300, delayMode));
      console.log(`[echo-rate] RE-201 mode ${delayMode} @300 ms: repeats start at ${onsets.slice(0, 5).join(', ')} ms`);
      expect(Math.abs(onsets[0] - 300)).toBeLessThanOrEqual(20);
    }, 60000);
  }
});
