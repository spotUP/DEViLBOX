/**
 * "The upper right corner of the pad often distorts audio in a broken way" (owner, 2026-12-26), heard with
 * reverbs, delays and filters. The reverbs passed the music by 6 to 15 dB there and kept the pad's limiter
 * bending every wave; on release the returning music plus the tail passed full scale and the output clipped.
 * Measured in thoughts/spot/xypad-corner-distortion-2026-12-26.md.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { renderPads, padSlot, RATE, type Lane } from './padRig';
import { drumLoop, rmsDb } from '@/test/audio/masterChainRig';
import { getPadProgram, padReadout, padValues, type PadSlot } from '@/lib/xypad/padPrograms';
import { DEFAULT_PAD_SETS, DEFAULT_PAD_SPACE } from '@/stores/useXyPadStore';

const s = (seconds: number): number => Math.round(seconds * RATE);
const peak = (a: Float32Array, from: number, to: number): number => { let top = 0; for (let i = s(from); i < s(to); i++) top = Math.max(top, Math.abs(a[i])); return top; };
const scaled = (a: Float32Array, to: number): Float32Array => { const by = to / peak(a, 0, a.length / RATE); return a.map((v) => v * by) as Float32Array; };

const TOUCH = 1.5, LET_GO = 9.5, END = 11.6;
const music = scaled(drumLoop(END), 0.95);
// 20 dB down neither limiter works, so what comes out is the level the program sends them.
const quiet = scaled(music, 0.095);
const cloudWash = DEFAULT_PAD_SETS.find((set) => set.name === 'Cloud wash')!;
const PROGRAMS = ['springReverb', 'plateReverb', 'hallReverb', 'shimmerReverb', 'bankDelay', 'beatDelay', 'brokenEcho', 'delayReverb', 'reverseDelay', 'randomHighPass', 'jaggedHighPass'];
const entries: [string, PadSlot[]][] = [...PROGRAMS.map((id): [string, PadSlot[]] => [id, [padSlot(id)]]), ['Cloud wash', cloudWash.slots]];
const lanes: Record<string, Lane> = Object.fromEntries(entries.map(([name, slots]) => [name, { slots, x: 1, y: 1, space: DEFAULT_PAD_SPACE }]));
const names = Object.keys(lanes);
let loudOut: Float32Array[], quietOut: Float32Array[];

beforeAll(async () => {
  const a = await renderPads(Object.values(lanes), music, TOUCH, LET_GO);
  const b = await renderPads(Object.values(lanes), quiet, TOUCH, LET_GO);
  expect([...a.errors, ...b.errors]).toEqual([]);
  loudOut = a.out; quietOut = b.out;
}, 600_000);

describe.each(names.map((name, i) => [name, i] as const))('%s in the upper right corner', (_, i) => {
  it('does not pass full scale when it is let go over loud music', () => {
    expect(peak(loudOut[i], LET_GO, LET_GO + 2)).toBeLessThanOrEqual(1);
  });
  it('stays at most 3 dB over the music, however long it is held', () => {
    expect(rmsDb(quietOut[i], s(7.5), s(LET_GO)) - rmsDb(quiet, s(7.5), s(LET_GO))).toBeLessThan(3);
  });
  it('is still clearly heard', () => {
    const effect = quietOut[i].map((v, n) => v - quiet[n]) as Float32Array;
    expect(rmsDb(effect, s(7.5), s(LET_GO)) - rmsDb(quiet, s(7.5), s(LET_GO))).toBeGreaterThan(-10);
  });
});

it('an untouched pad is the music sample for sample, also where the music itself passes full scale', async () => {
  const hot = scaled(drumLoop(2), 1.3);
  const { out, errors } = await renderPads([lanes.springReverb], hot, 1.9);
  expect(errors).toEqual([]);
  let different = 0;
  for (let i = 0; i < s(1.8); i++) if (out[0][i] !== hot[i]) different++;
  expect(different).toBe(0);
}, 120_000);

it('the X axis takes its lift, and the readout shows the hand and not the loudness', () => {
  const spring = getPadProgram('springReverb')!;
  expect(padValues(spring, 'normal', 1, 1).level).toBeCloseTo(10 ** (spring.x.lift! / 20), 6);
  expect(padValues(spring, 'normal', 0, 1).level).toBe(1);
  expect(padValues(spring, 'flipX', 0, 1).level).toBeCloseTo(10 ** (spring.x.lift! / 20), 6);
  expect(padReadout(padSlot('springReverb'), 1, 1)).toContain('Mix 1.00');
});

it.each(['flangerDelay', 'phaserDelay'])('%s repeats every dotted eighth and is as loud as the music', async (id) => {
  const beep = new Float32Array(s(3));
  for (let i = 0; i < 480; i++) beep[s(1) + i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / RATE);
  const at = { slots: [padSlot(id)], x: 0.5, y: 0.5 };
  const { out: [echo], errors } = await renderPads([at], beep, 0.5);
  const { out: [played], errors: more } = await renderPads([at], music.subarray(0, s(5)), 0.5);
  expect([...errors, ...more]).toEqual([]);
  const level = (from: number): number => rmsDb(echo, s(1 + from), s(1.03 + from)) - rmsDb(echo, s(1), s(1.03));
  // 120 beats a minute: 375 ms.
  expect(level(0.375)).toBeGreaterThan(-15);
  expect(level(0.3)).toBeLessThan(level(0.375) - 10);
  expect(Math.abs(rmsDb(played, s(1), s(5)) - rmsDb(music, s(1), s(5)))).toBeLessThan(2.5);
}, 120_000);
