/**
 * Regression: the envelope generator of an InStereo! 1.0 synth instrument. The original player swaps the wave buffer by
 * writing AUDxLC only (0x34e, called at 0xc0e): Paula takes it when the current pass ends. The player swapped inside
 * the pass, started no note of an instrument with the generator on, and dropped the position fraction at every wrap.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderTicks, risingEdges, FPT, SR } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { emscriptenTransform } from '@/components/instruments/curves/__tests__/wasmRig';

const LEVEL = 100;
const STILL = 1, MOVING = 2; // instruments: generator off, generator on

/** fantasi8.is with only the given rows [note, instrument] on channel 1; the generator flips 8, then 24 bytes of a flat wave. */
async function play(rows: [number, number][], length: number, generator = [8, 24], steps = 64): Promise<Float32Array> {
  const data = new Uint8Array(readFileSync('public/data/songs/instereo!/fantasi8.is'));
  const view = new DataView(data.buffer, data.byteOffset);
  const [positions, trackRows] = [view.getUint16(8), view.getUint16(10)];
  const [samples, waves, instruments, subSongs, generators, adsrs] = data.subarray(16, 22);
  const tables = 204 + samples * 32;
  const inst = tables + generators * 128 + adsrs * 256;
  const arpeggios = inst + instruments * 28;
  const wave = arpeggios + 256 + subSongs * 14 + 14;
  const position = wave + waves * 256;
  const track = position + positions * 16;
  for (let i = 0; i < 128; i++) data[tables + i] = generator[i % generator.length];
  for (const n of [STILL, MOVING]) {
    const at = inst + (n - 1) * 28;
    data.fill(0, at, at + 28);
    data[at + 1] = 1; // synth, wave 0
    view.setUint16(at + 2, length);
    data[at + 6] = 64;
    data[at + 20] = 0xff; // no vibrato
    data[at + 22] = 1;
    if (n === MOVING) { data[at + 24] = 2; view.setUint16(at + 26, steps); } else data[at + 23] = length / 2;
  }
  data.fill(0, arpeggios, arpeggios + 256);
  data.fill(256 - LEVEL, wave, wave + 256);
  for (let i = 0; i < positions * 4; i++) { view.setUint16(position + i * 4, 64); view.setUint16(position + i * 4 + 2, 0); }
  view.setUint16(position, 0);
  data.fill(0, track, track + (trackRows + 64) * 4);
  rows.forEach((r, i) => data.set(r, track + i * 4));
  loadSharedWorkletScripts();
  const { proc, send } = await startWorklet('instereo1', 'InStereo1', emscriptenTransform);
  await send({ type: 'loadModule', moduleData: data.buffer });
  await send({ type: 'play' });
  return renderTicks(proc, 44).subarray(10 * FPT); // the notes are on the rows of the first 9 ticks
}

describe('InStereo! 1.0 envelope generator', () => {
  it('a new buffer starts when the current pass ends, never inside it', async () => {
    const pcm = await play([[49, STILL], [49, MOVING]], 32);
    const starts = Array.from(pcm.keys()).filter((i) => i > 0 && pcm[i] > 0 && pcm[i - 1] <= 0);
    const passes = starts.slice(1).map((end, i) => pcm.subarray(starts[i], end));
    expect(passes.length).toBeGreaterThan(20);
    const lengths = passes.map((p) => p.length);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1);
    // each pass is 8 or 24 of the 32 bytes high, nothing between
    const high = passes.map((p) => 32 * p.filter((v) => v > 0).length / p.length);
    expect(high.filter((h) => Math.abs(h - 8) > 0.5 && Math.abs(h - 24) > 0.5)).toEqual([]);
    expect(new Set(high.map(Math.round)).size).toBe(2);
  });

  it('a note of an instrument with the generator on sounds on a silent channel', async () => {
    expect(Math.max(...await play([[49, MOVING]], 32))).toBeGreaterThan(0.1);
  });

  it('the step at the table length is played too (0xc58 wraps only past it)', async () => {
    const pcm = await play([[49, MOVING]], 32, [8, 8, 24, 16], 2);
    const starts = Array.from(pcm.keys()).filter((i) => i > 0 && pcm[i] > 0 && pcm[i - 1] <= 0);
    const high = starts.slice(1).map((end, i) => Math.round(32 * pcm.subarray(starts[i], end).filter((v) => v > 0).length / (end - starts[i])));
    expect(new Set(high)).toEqual(new Set([8, 24]));
  });

  // [note, period of that note]
  it.each([[73, 214], [84, 113]])('a 16-byte wave: note %i plays at the pitch of period %i', async (note, period) => {
    const pcm = await play([[note, STILL]], 16);
    const heard = risingEdges(pcm) / (pcm.length / SR), right = 3546895 / (period * 16);
    console.log(`PITCH is1 period ${period}: ${heard.toFixed(2)} Hz, right ${right.toFixed(2)}, ${(1200 * Math.log2(heard / right)).toFixed(1)} cents`);
    expect(Math.abs(heard / right - 1)).toBeLessThan(0.002);
  });
});
