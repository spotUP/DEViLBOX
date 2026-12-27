/**
 * "The generative synths in the pad, some of them are WAY louder than the Up Rough Ting loops" (owner, 2026-12-26).
 * The pad synths differed from each other by up to 16 LU and Pump noise got 15 dB louder from left to right; a pad of
 * Up Rough Ting left at -18 dBFS. Measured in thoughts/spot/levels-pad-synths-vs-ting-2026-12-26.md.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { renderPads, padSlot, RATE } from './padRig';
import { measureBufferLoudness } from '@/lib/audio/loudnessMeter';
import { PAD_PROGRAMS } from '@/lib/xypad/padPrograms';
import { DEFAULT_PAD_SPACE } from '@/stores/useXyPadStore';
import { getNormalizedVolume } from '@engine/factories/volumeNormalization';

const SPOTS = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]] as const;
const TARGET = -16, TOUCH = 0.5;
const ids = PAD_PROGRAMS.filter((p) => p.group === 'synth').map((p) => p.id);
const loud = new Map<string, { lufs: number[]; mean: number; peak: number }>();

beforeAll(async () => {
  const lanes = ids.flatMap((id) => SPOTS.map(([x, y]) => ({ slots: [padSlot(id)], x, y, space: DEFAULT_PAD_SPACE })));
  const { out, errors } = await renderPads(lanes, new Float32Array(RATE * (TOUCH + 4)), TOUCH);
  expect(errors).toEqual([]);
  for (const [i, id] of ids.entries()) {
    const sounds = out.slice(i * SPOTS.length, (i + 1) * SPOTS.length).map((a) => a.slice(RATE * TOUCH));
    const lufs = sounds.map((a) => measureBufferLoudness([a, a], RATE).integrated);
    const top = sounds.reduce((most, a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), most), 0);
    const row = { lufs, mean: lufs.reduce((a, v) => a + v, 0) / lufs.length, peak: 20 * Math.log10(top) };
    loud.set(id, row);
    console.log(`LEVEL ${id}: ${lufs.map((v) => v.toFixed(1)).join(' ')} | mean ${row.mean.toFixed(1)} LUFS, peak ${row.peak.toFixed(1)} dBFS`);
  }
}, 600_000);

describe('the pad synths against each other', () => {
  it.each(ids.filter((id) => id !== 'resonatorSynth'))('%s is within 2 LU of the common level', (id) => {
    expect(Math.abs(loud.get(id)!.mean - TARGET)).toBeLessThan(2);
    expect(loud.get(id)!.peak).toBeLessThan(-3);
  });
  it('the resonator, short strikes, is as loud as its peaks allow', () => {
    expect(loud.get('resonatorSynth')!.peak).toBeGreaterThan(-6);
    expect(loud.get('resonatorSynth')!.peak).toBeLessThan(-1);
  });
  it('Pump noise is as loud on the left as on the right', () => {
    const [, left, right] = loud.get('pumpNoise')!.lufs;
    expect(Math.abs(left - right)).toBeLessThan(4);
  });
});

it('one pad of Up Rough Ting, -6 dBFS in the core, leaves a new instrument at -8 dBFS', () => {
  expect(-6 + getNormalizedVolume('UpRoughTing', undefined)).toBe(-8);
});
