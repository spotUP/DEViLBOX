/**
 * The loop-wear tape echo as a dub-bus engine (`tapeDelay`), and the personas
 * that use it.
 *
 * Owner, 2026-12-02: "the tape echos works. we have a lot of delays we need to
 * teach the dub personas to use the ones fit for reggae dub perfectly".
 * Plan: thoughts/shared/plans/2026-12-02_dub-persona-delays.md
 *
 * The real worklet (public/tapedelay/TapeDelay.worklet.js) runs here block by
 * block with the exact parameters the adapter sends it.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ECHO_ENGINE_TRIM_DB, TAPE_DELAY_WEAR_TRIM_DB, tapeDelayWetGain, tapeDelayParams, tapeDelayWear, tapeDelayFeedback } from '../DubEchoEngine';
import { DUB_CHARACTER_PRESETS } from '../../../types/dub';
import { AUTO_DUB_PERSONAS } from '../AutoDubPersonas';
import { delayTimeThrow } from '../moves/delayTimeThrow';
import type { DubMoveContext } from '../moves/_types';

const ROOT = resolve(__dirname, '../../../..');
const SR = 44100;
const BLOCK = 128;

type Proc = {
  port: { onmessage: ((e: { data: unknown }) => void) | null };
  process(i: Float32Array[][], o: Float32Array[][]): boolean;
};
let Processor: new () => Proc;

beforeAll(() => {
  const src = readFileSync(resolve(ROOT, 'public/tapedelay/TapeDelay.worklet.js'), 'utf8');
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_n: string, cls: new () => Proc) => { Processor = cls; },
    sampleRate: SR,
    currentTime: 0,
  };
  new Function(...Object.keys(scope), src)(...Object.values(scope));
});

/** Deterministic pink noise (Paul Kellet's economy filter) at the given RMS, like the live pink-noise measure. */
function noise(n: number, rmsLevel: number): Float32Array {
  const out = new Float32Array(n);
  let s = 12345, b0 = 0, b1 = 0, b2 = 0, sq = 0;
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    const w = (s / 4294967296) * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.0990460;
    b1 = 0.96300 * b1 + w * 0.2965164;
    b2 = 0.57000 * b2 + w * 1.0526913;
    out[i] = b0 + b1 + b2 + w * 0.1848;
    sq += out[i] * out[i];
  }
  const k = rmsLevel / Math.sqrt(sq / Math.max(1, n));
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/** The worklet with the adapter's parameters over `input`, left output. */
function render(params: Record<string, number>, input: Float32Array, seconds: number): Float32Array {
  const p = new Processor();
  for (const [param, value] of Object.entries(params)) p.port.onmessage!({ data: { param, value } });
  const total = Math.ceil(seconds * SR / BLOCK) * BLOCK;
  const out = new Float32Array(total);
  const x = new Float32Array(BLOCK), oL = new Float32Array(BLOCK), oR = new Float32Array(BLOCK);
  for (let pos = 0; pos < total; pos += BLOCK) {
    for (let i = 0; i < BLOCK; i++) x[i] = input[pos + i] ?? 0;
    p.process([[x, x]], [[oL, oR]]);
    out.set(oL, pos);
  }
  return out;
}

const db = (v: number): number => 20 * Math.log10(Math.max(v, 1e-12));
const rms = (y: Float32Array, from: number, to: number): number => {
  let s = 0;
  for (let i = from; i < to; i++) s += y[i] * y[i];
  return Math.sqrt(s / Math.max(1, to - from));
};
const peak = (y: Float32Array, from: number, to: number): number => {
  let m = 0;
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(y[i]));
  return m;
};

describe('tapeDelay dub echo engine', () => {
  it('its trim brings the wet path to unity (same measure as echoEngineLevelMatch: noise, intensity 0.3, out over in)', () => {
    const seconds = 6;
    const input = noise(seconds * SR, 0.1);
    const out = render(tapeDelayParams(300, 0.3, 5), input, seconds);
    const from = 3 * SR, to = seconds * SR; // steady state, past the repeats' build-up
    const measured = db(rms(out, from, to) / rms(input, from, to));
    console.log(`[tapeDelay level] measured ${measured.toFixed(2)} dB, trim ${ECHO_ENGINE_TRIM_DB.tapeDelay} dB`);
    expect(Math.abs(measured + ECHO_ENGINE_TRIM_DB.tapeDelay)).toBeLessThan(0.5);
  });

  it('a burst comes back as repeats at the bus rate, each quieter than the one before', () => {
    const delaySec = 0.3, burstSec = 0.03;
    const input = noise(Math.round(burstSec * SR), 0.25);
    for (const mode of [1, 2, 4, 5]) {
      const out = render(tapeDelayParams(delaySec * 1000, 0.6, mode), input, 2.2);
      const rows: number[] = [];
      for (let n = 1; n <= 6; n++) {
        const at = Math.round(n * delaySec * SR);
        rows.push(db(peak(out, at - 400, at + Math.round(burstSec * SR) + 1200)));
      }
      // Before the first repeat the wet path is silent: no dry leak.
      expect(db(peak(out, 0, Math.round(0.25 * SR))), `mode ${mode} dry leak`).toBeLessThan(-60);
      console.log(`[tapeDelay decay] ${tapeDelayWear(mode).name}: ${rows.map((v) => v.toFixed(1)).join(' / ')} dB`);
      expect(rows[0], `mode ${mode} first repeat`).toBeGreaterThan(db(0.25) - 12);
      for (let n = 1; n < rows.length; n++) expect(rows[n], `mode ${mode} repeat ${n + 1}`).toBeLessThan(rows[n - 1]);
    }
  });

  it('each wear has its own trim, so the first repeat comes back at the same level on every wear', () => {
    const delaySec = 0.3, burstSec = 0.03;
    const input = noise(Math.round(burstSec * SR), 0.25);
    const at = Math.round(delaySec * SR);
    const first = (mode: number): { peak: number; rms: number } => {
      const out = render(tapeDelayParams(delaySec * 1000, 0.6, mode), input, 0.5);
      const from = at - 400, to = at + Math.round(burstSec * SR) + 1200;
      return { peak: db(peak(out, from, to)), rms: db(rms(out, from, to)) };
    };
    const ref = first(5);
    expect(TAPE_DELAY_WEAR_TRIM_DB).toHaveLength(6);
    expect(TAPE_DELAY_WEAR_TRIM_DB[4], 'Dub Echo is the reference wear').toBe(0);
    expect(db(tapeDelayWetGain(5))).toBeCloseTo(ECHO_ENGINE_TRIM_DB.tapeDelay, 5);
    expect(db(tapeDelayWetGain(4))).toBeCloseTo(ECHO_ENGINE_TRIM_DB.tapeDelay + TAPE_DELAY_WEAR_TRIM_DB[3], 5);
    for (let mode = 1; mode <= 6; mode++) {
      const m = first(mode);
      const trim = TAPE_DELAY_WEAR_TRIM_DB[mode - 1];
      console.log(`[tapeDelay wear trim] ${tapeDelayWear(mode).name}: first repeat rms ${m.rms.toFixed(1)} peak ${m.peak.toFixed(1)} dB untrimmed, trim ${trim} dB -> rms ${(m.rms + trim).toFixed(1)} peak ${(m.peak + trim).toFixed(1)} dB`);
      expect(Math.abs(m.rms + trim - ref.rms), `${tapeDelayWear(mode).name} first repeat vs Dub Echo`).toBeLessThan(1);
    }
  });

  it('bus intensity maps to worklet feedback, clamped to the loop limit', () => {
    expect(tapeDelayFeedback(0.3)).toBeCloseTo(0.3);
    expect(tapeDelayFeedback(1.2)).toBe(0.95);
    expect(tapeDelayFeedback(-1)).toBe(0);
    expect(tapeDelayWear(0).name).toBe(tapeDelayWear(1).name);
    expect(tapeDelayWear(99).name).toBe(tapeDelayWear(6).name);
  });
});

describe('dub personas pick their delay', () => {
  const cases = [
    { id: 'scientist', engine: 'tapeDelay', wear: 'Dub Echo' },
    { id: 'perry', engine: 'tapeDelay', wear: 'Damaged Tape' },
    { id: 'jammy', engine: 'tapeDelay', wear: 'Warm Tape' },
    { id: 'madProfessor', engine: 'tapeDelay', wear: 'Clean Digital' },
    { id: 'tubby', engine: 're201', wear: null },
  ] as const;
  for (const c of cases) {
    it(`${c.id} uses ${c.engine}${c.wear ? ` (${c.wear})` : ''}`, () => {
      const o = DUB_CHARACTER_PRESETS[c.id].overrides;
      expect(o.echoEngine).toBe(c.engine);
      if (c.wear) expect(tapeDelayWear(o.echoMode ?? 0).name).toBe(c.wear);
    });
  }
});

describe('delayTimeThrow per persona', () => {
  const cases = [
    { id: 'perry', args: [30, 400, 300, 900] },
    { id: 'scientist', args: [700, 250, 400, 500] },
    { id: 'madProfessor', args: [120, 40, 150, 60] },
    { id: 'tubby', args: [60, 120, 200, 300] },
    { id: 'jammy', args: [60, 120, 200, 300] },
  ] as const;
  for (const c of cases) {
    it(`${c.id} throws the echo time to ${c.args[0]} ms`, () => {
      const throwEchoTime = vi.fn();
      const params = { ...(AUTO_DUB_PERSONAS[c.id].paramOverrides?.delayTimeThrow ?? {}) };
      delayTimeThrow.execute({ bus: { throwEchoTime }, params } as unknown as DubMoveContext);
      expect(throwEchoTime).toHaveBeenCalledWith(...c.args);
    });
  }
});
