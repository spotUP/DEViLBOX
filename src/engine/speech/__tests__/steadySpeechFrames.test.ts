/**
 * The second Speak & Spell word trial holds pitch and mouth shape the way the chip's own
 * words do (tools/tms5220-audit/lpcSteady.ts). These are the faults of the first trial that
 * it must not bring back: hiss written as voice, a pitch counted at twice its period,
 * a new mouth shape every frame, and a lone noise frame inside a vowel.
 */
import { describe, expect, it } from 'vitest';
import { loadChipTables, type EncoderSettings, type RawFrame } from '../../../../tools/tms5220-audit/lpcEncoder';
import { STEADY, limitToCeiling, steadyFrames } from '../../../../tools/tms5220-audit/lpcSteady';

const tables = loadChipTables();
const settings: EncoderSettings = { preEmphasis: 0, chirpOrder: 8, windowLen: 300, centerOffset: 275, voicedThreshold: 0.5, gainVoiced: 1, gainUnvoiced: 1 };
/** A K value in the middle of table entry `index`, moved by `off` table steps. */
const kAt = (j: number, index: number, off = 0): number => {
  const t = tables.k[j];
  const to = Math.min(t.length - 1, Math.max(0, index + Math.sign(off)));
  return (t[index] + (t[to] - t[index]) * Math.abs(off)) / 512;
};
const VOWEL = [4, 20, 8, 9, 6, 7, 8, 3, 2, 3];
const HISS = [24, 20, 10, 9, 8, 8, 8, 4, 4, 4];
function frame(shape: number[], lag: number, periodicity: number, level = 40, jitter = 0): RawFrame {
  const k = shape.map((q, j) => kAt(j, q, jitter));
  return { voiced: { k, residual: level }, unvoiced: { k, residual: level }, lag, periodicity };
}
const steady = (raw: RawFrame[]) => steadyFrames(raw, settings, tables, 1, STEADY);

describe('steady frames for new Speak & Spell words', () => {
  it('writes hiss as noise even when it measures as periodic', () => {
    const raw = [...Array.from({ length: 4 }, (_, i) => frame(HISS, 60 + 20 * (i % 2), 0.6)), ...Array.from({ length: 6 }, () => frame(VOWEL, 70, 0.95))];
    const out = steady(raw);
    expect(out.map(f => f.unvoiced)).toEqual([true, true, true, true, false, false, false, false, false, false]);
    expect(out.slice(0, 4).every(f => f.pitch === 0)).toBe(true);
  });

  it('puts a period counted twice back on the line of its neighbours, and holds the pitch index', () => {
    const lags = [70, 70, 71, 141, 70, 71, 142, 70, 70, 70];
    const out = steady(lags.map(lag => frame(VOWEL, lag, 0.95)));
    expect(new Set(out.map(f => f.pitch)).size).toBe(1);
    expect(tables.pitch[out[0].pitch]).toBe(70);
  });

  it('repeats one mouth shape over frames that only differ by measuring error', () => {
    const out = steady(Array.from({ length: 8 }, (_, i) => frame(VOWEL, 70, 0.95, 40, i % 2 ? 0.3 : -0.3)));
    for (const f of out) expect(f.k).toEqual(VOWEL);
  });

  it('writes a new mouth shape when the shape really moves', () => {
    const other = VOWEL.map((q, j) => (j < 2 ? q + 8 : q));
    const out = steady([...Array.from({ length: 4 }, () => frame(VOWEL, 70, 0.95)), ...Array.from({ length: 4 }, () => frame(other, 70, 0.95))]);
    expect(out[0].k).toEqual(VOWEL);
    expect(out[7].k).toEqual(other);
  });

  it('keeps a vowel voiced through one frame that measured as not periodic', () => {
    const raw = Array.from({ length: 7 }, (_, i) => frame(VOWEL, 70, i === 3 ? 0.2 : 0.95));
    expect(steady(raw).every(f => !f.unvoiced && f.pitch > 0)).toBe(true);
  });

  it('turns down only the frames the chip cuts, until none is cut', async () => {
    const frames = steady(Array.from({ length: 6 }, (_, i) => frame(VOWEL, 70, 0.95, i === 2 ? 900 : 40)));
    const loud = frames[2].energy;
    // A stand-in for the chip: it cuts every frame above energy 10.
    const { frames: out, stepsDown } = await limitToCeiling(frames, async f => f.flatMap((x, i) => (x.energy > 10 ? [i] : [])));
    expect(loud).toBeGreaterThan(10);
    expect(out[2].energy).toBe(10);
    expect(stepsDown).toBe(loud - 10);
    expect(out.filter((_, i) => i !== 2).map(f => f.energy)).toEqual(frames.filter((_, i) => i !== 2).map(f => f.energy));
  });
});
