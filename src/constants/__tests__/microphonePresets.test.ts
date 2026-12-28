// @vitest-environment node
/**
 * The microphone presets on a real voice (owner, 2026-12-24: "maybe we could make some fx preset to remove such
 * things"): a clip of the female vocal pack with hum, DC and noise added, through the real effects offline.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FX_PRESETS } from '../fxPresets';
import { SAMPLE_FX_PRESETS } from '../sampleFxPresets';
import { renderChain, SR, type Fx } from '@/test/audio/masterChainRig';

const PAUSE = 1.5 * SR;
const FRAME = SR / 100;
const chain = (name: string): Fx[] => FX_PRESETS.find((p) => p.name === name)!.effects as Fx[];
const db = (power: number): number => 10 * Math.log10(power + 1e-20);
const power = (x: Float32Array, from: number, to: number): number => {
  let s = 0; for (let i = from; i < to; i++) s += x[i] * x[i];
  return s / (to - from);
};
/** Level of one frequency over whole seconds, dBFS. */
function lineDb(x: Float32Array, hz: number, from: number, length: number): number {
  let re = 0, im = 0;
  for (let i = 0; i < length; i++) { const t = 2 * Math.PI * hz * i / SR; re += x[from + i] * Math.cos(t); im += x[from + i] * Math.sin(t); }
  return db(2 * (re * re + im * im) / length ** 2);
}

/** A 16-bit mono pack clip at the rig's rate. */
function clip(pack: string, name: string): Float32Array {
  const b = readFileSync(join(process.cwd(), 'public/data/samples/packs', pack, `${name}.wav`));
  const rate = b.readUInt32LE(24);
  const at = b.indexOf('data') + 8;
  const n = Math.floor(Math.min(b.readUInt32LE(at - 4), b.length - at) / 2);
  const x = new Float32Array(Math.floor((n - 1) * SR / rate));
  for (let i = 0; i < x.length; i++) {
    const p = i * rate / SR, k = Math.floor(p);
    x[i] = (b.readInt16LE(at + 2 * k) * (1 - p + k) + b.readInt16LE(at + 2 * Math.min(k + 1, n - 1)) * (p - k)) / 32768;
  }
  return x;
}

/** Pause, clip, pause. */
function spoken(voice: Float32Array): Float32Array {
  const x = new Float32Array(Math.ceil((voice.length + 2 * PAUSE) / SR) * SR);
  x.set(voice, PAUSE);
  return x;
}
const HUM = [0.03, 0.015, 0.01, 0.006, 0.004];
function dirty(x: Float32Array, mainsHz: number, noiseDb: number): Float32Array {
  let seed = 4242;
  const noise = 10 ** (noiseDb / 20) * Math.sqrt(3);
  return x.map((v, i) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    let y = v + 0.02 + noise * (seed / 2147483648 - 1);
    if (mainsHz) HUM.forEach((a, h) => { y += a * Math.sin(2 * Math.PI * mainsHz * (h + 1) * i / SR + h); });
    return y;
  });
}

const VOICES: [string, string][] = [
  ['chicago-house-vocals-female', 'House'],
  ['chicago-house-vocals-female', "Who's Ready"],
  ['chicago-house-vocals-female', 'Hands Up Let It Down'],
  ['chicago-house-vocals-female', "You Can't Fight That Kind Of Joy Let The Whole Room Know"],
  ['chicago-house-vocals-male', 'Bring That Heat Right Here'],
];
const report = (line: string): void => { if (process.env.MIC_DUMP) console.log(line); };

describe('microphone presets', () => {
  it('the drum pads offer the same chains', () => {
    for (const name of ['Clean Microphone', 'Remove Mains Hum 50 Hz', 'Remove Mains Hum 60 Hz']) {
      const pad = SAMPLE_FX_PRESETS.find((p) => p.name === name)!;
      expect(pad.effects.map(({ type, parameters }) => ({ type, parameters }))).toEqual(chain(name).map(({ type, parameters }) => ({ type, parameters })));
      expect(new Set(pad.effects.map((e) => e.id)).size).toBe(pad.effects.length);
    }
  });

  for (const mainsHz of [50, 60]) {
    it(`Remove Mains Hum ${mainsHz} Hz takes every hum line down 20 dB and leaves the voice level`, async () => {
      const fx = chain(`Remove Mains Hum ${mainsHz} Hz`);
      for (const [pack, name] of VOICES) {
        const clean = spoken(clip(pack, name));
        const input = dirty(clean, mainsHz, -65);
        const [out] = await renderChain(fx, input);
        const [voice] = await renderChain(fx, clean);
        const end = clean.length - PAUSE;
        const level = db(power(voice, PAUSE, end)) - db(power(clean, PAUSE, end));
        const drops = HUM.map((_, h) => lineDb(input, mainsHz * (h + 1), SR / 2, SR) - lineDb(out, mainsHz * (h + 1), SR / 2, SR));
        let dc = 0; for (let i = SR / 2; i < 1.5 * SR; i++) dc += out[i] / SR;
        report(`${mainsHz} ${name}: hum down ${drops.map((d) => d.toFixed(0)).join('/')} dB, voice ${level.toFixed(2)} dB, DC ${db(dc * dc).toFixed(0)} dBFS`);
        for (const d of drops) expect(d, name).toBeGreaterThan(20);
        expect(Math.abs(level), name).toBeLessThan(1);
        expect(db(dc * dc), name).toBeLessThan(-80);
      }
    }, 120_000);
  }

  it('Clean Microphone quiets the pauses and keeps the word starts, the tails and the voice level', async () => {
    const fx = chain('Clean Microphone');
    for (const [pack, name] of VOICES) {
      const clean = spoken(clip(pack, name));
      const input = dirty(clean, 0, -65);
      const [out] = await renderChain(fx, input);
      const [ungated] = await renderChain(fx.filter((e) => e.type !== 'NoiseGate'), input);
      const end = clean.length - PAUSE;
      // From 1 s: the DC step at the very start of the test signal opens the gate once.
      const pause = db(power(ungated, SR, 1.4 * SR)) - db(power(out, SR, 1.4 * SR));
      const level = db(power(out, PAUSE, end)) - db(power(clean, PAUSE, end));
      // Frames of the voice itself above -50 dBFS, from its first to its last: what the gate took off each.
      let worst = 0, at = 0, tail = 0;
      for (let i = PAUSE; i + FRAME <= end; i += FRAME) {
        const voiceDb = db(power(clean, i, i + FRAME));
        if (voiceDb < -60) continue;
        const lost = db(power(ungated, i, i + FRAME)) - db(power(out, i, i + FRAME));
        tail = Math.max(tail, lost);
        if (voiceDb < -50) continue;
        if (lost > worst) { worst = lost; at = i - PAUSE; }
      }
      report(`${name}: pause down ${pause.toFixed(1)} dB, voice ${level.toFixed(2)} dB, worst frame -${worst.toFixed(2)} dB at ${(at / SR).toFixed(2)} s, down to -60 dBFS -${tail.toFixed(2)} dB`);
      expect(pause, name).toBeGreaterThan(18);
      expect(Math.abs(level), name).toBeLessThan(1);
      expect(worst, name).toBeLessThan(1);
      expect(tail, name).toBeLessThan(3);
    }
  }, 120_000);
});
