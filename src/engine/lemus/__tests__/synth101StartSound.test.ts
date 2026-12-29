/**
 * Songs with the Synth-101 plugin play on the Lemus SH-101 (ownPlugins.ts). The plugin's start sound, worked out from its
 * source (https://github.com/webaudiomodules/wam-examples at 2179e50cf7bb, packages/synth101/src/Node.ts and index.tsx), must
 * come out of the module: its partials while the note fades, its octave, its loudness, whatever the velocity.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { InstrumentConfig } from '@typedefs/instrument';
import { instrumentOffsetDb } from '@/engine/factories/volumeNormalization';
import { ownInstrument } from '@/lib/persistence/migrations/ownPlugins';

const RATE = 48000, BLOCK = 128, WINDOW = 4096;
const TIMES = [0.03, 0.1, 0.25, 0.5, 0.9];
const HARMONICS = [1, 2, 3, 4, 5, 6, 8, 10, 12];
const NOTES = [36, 48, 60, 72];
/** Quieter than this in the plugin: not compared */
const FLOOR_DB = -50;

/** One of the plugin's three lowpass filters: Q of 0.05 * 8 = 0.4 dB */
function lowpass(hz: number, cutoff: number): number {
  const w0 = (2 * Math.PI * cutoff) / RATE, w = (2 * Math.PI * hz) / RATE;
  const alpha = Math.sin(w0) / (2 * 10 ** (0.4 / 20)), b1 = 1 - Math.cos(w0);
  const size = (a: number, b: number, c: number) => Math.hypot(a + b * Math.cos(w) + c * Math.cos(2 * w), b * Math.sin(w) + c * Math.sin(2 * w));
  return size(b1 / 2, b1, b1 / 2) / size(1 + alpha, -2 * Math.cos(w0), 1 - alpha);
}

/** The plugin: a saw an octave down, 810 Hz opened by 360 cents, both fading with a time constant of 0.4 s */
function pluginPartials(note: number, time: number): number[] {
  const envelope = Math.exp(-(time + WINDOW / 2 / RATE - 0.0015) / 0.4);
  const cutoff = (10 + 19990 * 0.2 ** 2) * 2 ** ((2400 * 0.15 * envelope) / 1200);
  const base = 220 * 2 ** ((note - 69) / 12);
  return HARMONICS.map((h) => 20 * Math.log10((2 / (Math.PI * h)) * lowpass(base * h, cutoff) ** 3 * envelope));
}

function partials(x: Float32Array, note: number, time: number): number[] {
  const start = Math.round(time * RATE), base = 220 * 2 ** ((note - 69) / 12);
  return HARMONICS.map((h) => {
    let re = 0, im = 0;
    for (let i = 0; i < WINDOW; i++) {
      const v = (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW)) * x[start + i], phase = (2 * Math.PI * base * h * i) / RATE;
      re += v * Math.cos(phase);
      im += v * Math.sin(phase);
    }
    return 20 * Math.log10((Math.hypot(re, im) * 4) / WINDOW + 1e-9);
  });
}

interface Machine {
  _lemus_create(rate: number, seed: number): number;
  _lemus_set_param(i: number, v: number): void;
  _lemus_note_on(note: number, velocity: number): void;
  _lemus_note_off(note: number): void;
  _lemus_process(input: number, l: number, r: number, n: number): void;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
}
const folder = resolve(__dirname, '../../../../public/lemus');
const factory = new Function(`${readFileSync(resolve(folder, 'sh101.js'), 'utf8')}\nreturn createLemus;`)() as (o: object) => Promise<Machine>;
const wasmBinary = readFileSync(resolve(folder, 'sh101.wasm'));

const old = { id: 3, name: 'Bass', type: 'synth', synthType: 'WAMSynth101', volume: -20, pan: 0, effects: [] } as unknown as InstrumentConfig;
const own = ownInstrument(old);

async function play(note: number, seconds: number, velocity = 100, off = Infinity): Promise<Float32Array> {
  const m = await factory({ wasmBinary });
  m._lemus_create(RATE, 1);
  const l = m._malloc(BLOCK * 4), r = m._malloc(BLOCK * 4);
  own.lemus!.params.forEach((v, i) => m._lemus_set_param(i, v));
  for (let i = 0; i < 40; i++) m._lemus_process(0, l, r, BLOCK);
  m._lemus_note_on(note, velocity);
  const out = new Float32Array(Math.ceil((seconds * RATE) / BLOCK) * BLOCK);
  const end = Math.round((off * RATE) / BLOCK) * BLOCK;
  for (let i = 0; i < out.length; i += BLOCK) {
    if (i === end) m._lemus_note_off(note);
    m._lemus_process(0, l, r, BLOCK);
    out.set(m.HEAPF32.subarray(l >> 2, (l >> 2) + BLOCK), i);
  }
  return out;
}
const rmsDb = (x: Float32Array, from: number, to: number) => {
  const part = x.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return 10 * Math.log10(part.reduce((s, v) => s + v * v, 0) / part.length + 1e-12);
};

describe('the Synth-101 start sound on the SH-101', () => {
  it('has the partials of the plugin at every point of the fade, at the same loudness', async () => {
    // What the instrument's output adds: the module itself is measured
    const gain = own.volume! + instrumentOffsetDb('LemusSH101') - old.volume!;
    const differences: number[] = [];
    for (const note of NOTES) {
      const x = await play(note, 1.1);
      for (const time of TIMES) {
        const ours = partials(x, note, time);
        pluginPartials(note, time).forEach((db, i) => { if (db > FLOOR_DB) differences.push(ours[i] + gain - db); });
      }
    }
    const mean = differences.reduce((a, b) => a + b, 0) / differences.length;
    const spread = Math.sqrt(differences.reduce((s, d) => s + (d - mean) ** 2, 0) / differences.length);
    console.info(`[MEASURED] ${differences.length} partials: mean ${mean.toFixed(2)} dB, spread ${spread.toFixed(2)} dB, largest ${Math.max(...differences.map(Math.abs)).toFixed(1)} dB`);
    expect(differences.length).toBeGreaterThan(120);
    expect(Math.abs(mean)).toBeLessThan(0.7);
    expect(spread).toBeLessThan(2.5);
  }, 60_000);

  it('takes no notice of the velocity and stops with the key, as the plugin did', async () => {
    const [soft, loud] = [await play(48, 0.3, 30), await play(48, 0.3, 127)];
    expect(rmsDb(soft, 0.05, 0.3)).toBeCloseTo(rmsDb(loud, 0.05, 0.3), 1);
    const x = await play(48, 0.6, 100, 0.3);
    expect(rmsDb(x, 0.35, 0.4)).toBeLessThan(rmsDb(x, 0.25, 0.3) - 20);
  }, 60_000);
});
