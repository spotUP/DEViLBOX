/**
 * Tempo sync sets an echo to the length of a note. Before 2026-12-27 it sent the RE-201 ms/1000 as its
 * Repeat rate, which the machine reads as 700 - rate * 650 ms, so a longer note gave a shorter echo; and it
 * sent the Ambient Delay milliseconds where its `time` is in seconds, so every note gave the 2 s maximum.
 * Reads the time of the first repeat from the rendered sound: the shipped RE-201 WASM, and the real node.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { bpmToMs, computeSyncedValue, SYNCABLE_EFFECT_PARAMS, type SyncDivision } from '@engine/bpmSync';
import { loadWasmEffect } from './wasmEffectHarness';

const SR = 48000, BLOCK = 128;

const synced = (effect: string, bpm: number, division: SyncDivision) =>
  computeSyncedValue(bpm, division, SYNCABLE_EFFECT_PARAMS[effect][0].unit);

const peakMs = (y: Float32Array): number => {
  let peak = 0;
  for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) > Math.abs(y[peak])) peak = i;
  return peak * 1000 / SR;
};

/** A click through the RE-201 on head 1 alone, after the tape has settled at its speed. */
async function re201HeardMs(repeatRate: number): Promise<number> {
  const { m, heap } = await loadWasmEffect('re201', 'RE201');
  const h = m._re201_create(SR);
  const params = { delay_mode: 1, repeat_rate: repeatRate, intensity: 0, echo_volume: 1, reverb_volume: 0, bass: 0.5, treble: 0.5, input_level: 1 };
  for (const [key, value] of Object.entries(params)) m[`_re201_set_${key}`](h, value);
  const [iL, iR, oL, oR] = [0, 0, 0, 0].map(() => m._malloc(BLOCK * 4));
  const warm = 1125 * BLOCK, total = warm + 375 * BLOCK; // 3 s, then 1 s
  const y = new Float32Array(total - warm);
  const x = new Float32Array(BLOCK);
  for (let pos = 0; pos < total; pos += BLOCK) {
    x.fill(0);
    if (pos === warm) x[0] = 0.5;
    heap().set(x, iL >> 2); heap().set(x, iR >> 2);
    m._re201_process(h, iL, iR, oL, oR, BLOCK);
    if (pos >= warm) y.set(heap().subarray(oL >> 2, (oL >> 2) + BLOCK), pos - warm);
  }
  m._re201_destroy(h);
  return peakMs(y);
}

async function ambientDelayHeardMs(bpm: number, division: SyncDivision): Promise<number> {
  const Tone = await import('tone');
  const { AmbientDelayEffect } = await import('../AmbientDelayEffect');
  const { applyBpmSyncedParam } = await import('@engine/tone/EffectParameterEngine');
  const ctx = new OfflineAudioContext(1, 3 * SR, SR);
  Tone.setContext(ctx);
  const echo = new AmbientDelayEffect({ time: 0.375, feedback: 0, taps: 1, modDepth: 0, diffusion: 0, stereoSpread: 0, wet: 1 });
  applyBpmSyncedParam(echo, 'AmbientDelay', 'time', synced('AmbientDelay', bpm, division));
  const click = ctx.createBuffer(1, 1, SR);
  click.getChannelData(0)[0] = 0.5;
  const src = ctx.createBufferSource();
  src.buffer = click;
  Tone.connect(src, echo.input);
  src.start(0.5); // after the 100 ms time ramp
  Tone.connect(echo.output, ctx.destination);
  return peakMs((await ctx.startRendering()).getChannelData(0).subarray(0.5 * SR));
}

describe('a synced echo is heard on the beat', () => {
  beforeAll(() => { installRealWebAudio(); });

  for (const bpm of [81, 120, 160]) {
    for (const division of ['1/16', '1/8', '1/4'] as const) {
      const wanted = bpmToMs(bpm, division);
      // 1/4 at 81 BPM is 741 ms, past the slowest tape: half of it.
      const reached = wanted > 700 ? wanted / 2 : wanted;
      it(`RE-201: ${division} at ${bpm} BPM is ${Math.round(reached)} ms`, async () => {
        const heard = await re201HeardMs(synced('RE201', bpm, division));
        console.log(`[sync] RE201 ${bpm} ${division} wanted ${wanted.toFixed(1)} heard ${heard.toFixed(1)}`);
        expect(Math.abs(heard - reached)).toBeLessThan(2);
      }, 60000);
      it(`Ambient Delay: ${division} at ${bpm} BPM is ${Math.round(wanted)} ms`, async () => {
        const heard = await ambientDelayHeardMs(bpm, division);
        console.log(`[sync] Ambient ${bpm} ${division} wanted ${wanted.toFixed(1)} heard ${heard.toFixed(1)}`);
        expect(Math.abs(heard - wanted)).toBeLessThan(2);
      }, 60000);
    }
  }

  it('RE-201: halves a note longer than 700 ms and doubles one shorter than 50 ms', async () => {
    expect(Math.abs(await re201HeardMs(synced('RE201', 120, '1/1')) - 500)).toBeLessThan(2);
    expect(Math.abs(await re201HeardMs(synced('RE201', 160, '1/32')) - 93.75)).toBeLessThan(2);
  }, 60000);
});
