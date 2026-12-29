/**
 * The pedals must sound like the plugins they replace. The references are renders of the original Faust plugins
 * (tools/pedal-references.mjs); QuadraFuzz has no code to run apart from Web Audio nodes, so its reference is those nodes.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as webAudio from 'node-web-audio-api';
import { readFileSync } from 'node:fs';
import { loadWasmEffect } from './wasmEffectHarness';
import { PEDALS, PEDAL_TYPES, type PedalType } from '../pedals';
import references from './fixtures/pedalReferences.json';

const FRAMES = 2048;
const RATE = 48000;

/** Same signal as in tools/pedal-references.mjs. */
function signal(seed: number, frames = FRAMES): Float32Array {
  let s = seed;
  const noise = (): number => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x3fffffff - 1; };
  return Float32Array.from({ length: frames }, (_, i) => 0.15 * noise() + 0.3 * Math.sin((2 * Math.PI * 110 * i) / RATE));
}

let wasm: Awaited<ReturnType<typeof loadWasmEffect>>;
beforeAll(async () => { wasm = await loadWasmEffect('pedals', 'Pedals'); });

function play(type: PedalType, values: Record<string, number>, left: Float32Array, right: Float32Array): Float32Array[] {
  const { m, heap } = wasm;
  const h = m._pedals_create(PEDALS[type].kind, RATE);
  expect(h).toBeGreaterThanOrEqual(0);
  PEDALS[type].params.forEach((p, i) => m._pedals_set(h, i, values[p.key] ?? p.def));
  const at = [0, 1, 2, 3].map(() => m._malloc(512));
  const out = [new Float32Array(left.length), new Float32Array(left.length)];
  for (let o = 0; o < left.length; o += 128) {
    heap().set(left.subarray(o, o + 128), at[0] / 4);
    heap().set(right.subarray(o, o + 128), at[1] / 4);
    m._pedals_process(h, at[0], at[1], at[2], at[3], 128);
    out[0].set(heap().subarray(at[2] / 4, at[2] / 4 + 128), o);
    out[1].set(heap().subarray(at[3] / 4, at[3] / 4 + 128), o);
  }
  at.forEach((p) => m._free(p));
  m._pedals_destroy(h);
  return out;
}

/** The difference between two sounds against the first one, in dB. */
function differenceDb(reference: Float32Array, ours: Float32Array): number {
  let wanted = 0;
  let wrong = 0;
  reference.forEach((v, i) => { wanted += v * v; wrong += (v - ours[i]) ** 2; });
  return 10 * Math.log10(wrong / wanted + 1e-20);
}

/**
 * TS-9: the original reads its clipping table in steps. Its source asks for interpolation ("Interpolate value from
 * table"), but the tubes.lib it was compiled with dropped the fraction; today's tubes.lib has that mended. Ours
 * interpolates, which leaves this difference and no other.
 */
const LIMIT_DB: Partial<Record<PedalType, number>> = { TS9Overdrive: -45 };

describe('pedals ported from plugins', () => {
  it.each(references.map((r) => [r.type as PedalType, JSON.stringify(r.ours), r] as const))('%s %s sounds as the plugin did', (type, _values, reference) => {
    const left = signal(1);
    const right = reference.channels.length > 1 ? signal(2) : left;
    const ours = play(type, reference.ours as Record<string, number>, left, right);
    reference.channels.forEach((channel, c) => {
      const bytes = Buffer.from(channel, 'base64');
      const wanted = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      expect(differenceDb(wanted, ours[c])).toBeLessThan(LIMIT_DB[type] ?? -90);
    });
  });

  it('QuadraFuzz sounds as the original\'s filters and curves', async () => {
    const context = new webAudio.OfflineAudioContext(1, FRAMES, RATE);
    const buffer = new webAudio.AudioBuffer({ length: FRAMES, sampleRate: RATE, numberOfChannels: 1 });
    buffer.copyToChannel(signal(1) as Float32Array<ArrayBuffer>, 0);
    const source = new webAudio.AudioBufferSourceNode(context, { buffer });
    const bands: Array<[BiquadFilterType, number, number]> = [['lowpass', 147, 60], ['bandpass', 587, 80], ['bandpass', 2490, 50], ['highpass', 4980, 50]];
    for (const [type, frequency, percent] of bands) {
      const k = percent * 1.5;
      // quadrafuzz/src/Node.js, getDistortionCurve
      const curve = Float32Array.from({ length: RATE }, (_, i) => { const x = (i * 2) / RATE - 1; return ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x)); });
      source.connect(new webAudio.BiquadFilterNode(context, { type, frequency, Q: 0.7071 })).connect(new webAudio.WaveShaperNode(context, { curve })).connect(context.destination);
    }
    source.start();
    const wanted = (await context.startRendering()).getChannelData(0);
    expect(differenceDb(wanted, play('QuadraFuzz', {}, signal(1), signal(1))[0])).toBeLessThan(-50);
  });

  it('treats the two sides apart, so a stereo mix stays stereo', () => {
    for (const type of PEDAL_TYPES) {
      const [left, right] = play(type, {}, signal(1), new Float32Array(FRAMES));
      expect(Math.max(...left.map(Math.abs)), type).toBeGreaterThan(0.001);
      expect(Math.max(...right.map(Math.abs)), type).toBeLessThan(1e-6);
    }
  });

  it('every knob changes the sound over its whole range and stays finite', () => {
    const input = signal(1, 24000 - (24000 % 128));
    const other = signal(2, input.length);
    for (const type of PEDAL_TYPES) {
      for (const p of PEDALS[type].params) {
        const [low, high] = [p.min, p.max].map((v) => play(type, { [p.key]: v }, input, other));
        const difference = Math.max(differenceDb(low[0], high[0]), differenceDb(low[1], high[1]));
        // -40: with Color off the phaser takes a tenth of its Feedback, as the original does.
        expect(difference, `${type}.${p.key}`).toBeGreaterThan(-40);
        expect([...high[0], ...low[0]].every(Number.isFinite), `${type}.${p.key}`).toBe(true);
      }
    }
  });

  it('has the ranges and defaults of the C++ table', () => {
    const table = readFileSync('pedals-wasm/PedalsWASM.cpp', 'utf8').match(/PARAMS\[KINDS\]\[MAX_PARAMS\] = \{([\s\S]*?)\n\};/)![1];
    const rows = table.trim().split('\n').map((row) => [...row.replace(/\/\/.*/, '').matchAll(/\{(-?[\d.]+)f?, (-?[\d.]+)f?, (-?[\d.]+)f?\}/g)].map((m) => m.slice(1, 4).map(Number)));
    for (const type of PEDAL_TYPES) expect(PEDALS[type].params.map((p) => [p.def, p.min, p.max]), type).toEqual(rows[PEDALS[type].kind]);
  });
});
