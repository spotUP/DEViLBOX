/**
 * "i heard a way too distorted dist" (owner, 2026-12-27): ten programs played up to 14 dB over the song, and three
 * were hardly heard. Both were tuned on music far louder than a song: a distortion with its own ceiling is louder
 * against a quiet song. So here the music is at the level of a real one (world class dub.mod plays at -22 dB).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { renderPads, padSlot, RATE } from './padRig';
import { drumsAndChord, strength } from './padStrength';
import { rmsDb } from '@/test/audio/masterChainRig';
import { DEFAULT_PAD_SPACE } from '@/stores/useXyPadStore';

const LOUD = ['warpsFolder', 'warpsVocoder', 'vocoder', 'jet', 'overdrive', 'bandPass', 'squeeze', 'grainCrusher', 'tapeDirt', 'bitCrusher'];
const WEAK = ['sweepLowPass', 'delayReverb', 'chorus'];
// Lies over the song, so it always adds to it. Trimmed 2 dB (owner, 2026-12-29); its strongest corner was +4.6 dB.
const OVER: Record<string, number> = { plateReverb: 3.5 };
const GRID = [0, 0.5, 1].flatMap((x) => [0, 0.5, 1].map((y) => [x, y] as const));
const HELD = [[0.5, 0.5], [0.85, 0.85]] as const;
const TOUCH = 1, FROM = 1.5, END = 7;
const s = (seconds: number): number => Math.round(seconds * RATE);
const plain = drumsAndChord(END);
const gain = 10 ** ((-22 - rmsDb(plain)) / 20);
const music = plain.map((v) => v * gain) as Float32Array;
const jobs = [...[...LOUD, ...Object.keys(OVER)].flatMap((id) => GRID.map(([x, y]) => ({ id, x, y }))), ...WEAK.flatMap((id) => HELD.map(([x, y]) => ({ id, x, y })))];
let out: Float32Array[];

beforeAll(async () => {
  const played = await renderPads(jobs.map(({ id, x, y }) => ({ slots: [padSlot(id)], x, y, space: DEFAULT_PAD_SPACE })), music, TOUCH);
  expect(played.errors).toEqual([]);
  out = played.out;
}, 600_000);

const over = (test: (o: Float32Array) => number, id: string): string[] =>
  jobs.flatMap((job, i) => (job.id === id ? [`${job.x},${job.y} ${test(out[i]).toFixed(1)}`] : []));

describe('at the level of a song', () => {
  it.each(LOUD)('%s stays near the level of the song over the whole pad', (id) => {
    const spots = over((o) => rmsDb(o, s(FROM), s(END)) - rmsDb(music, s(FROM), s(END)), id);
    console.log(`LEVEL ${id}: ${spots.join(' | ')}`);
    for (const spot of spots) expect(Number(spot.split(' ')[1]), spot).toBeLessThanOrEqual(3);
  });
  it.each(Object.entries(OVER))('%s adds at most %s dB to the song', (id, most) => {
    const spots = over((o) => rmsDb(o, s(FROM), s(END)) - rmsDb(music, s(FROM), s(END)), id);
    console.log(`LEVEL ${id}: ${spots.join(' | ')}`);
    for (const spot of spots) expect(Number(spot.split(' ')[1]), spot).toBeLessThanOrEqual(most);
  });
  it.each(WEAK)('%s changes the sound of the song clearly', (id) => {
    // One chorus alone measures 2.5 and 2.2, the old sweep 3.7 and 2.2, the old delay into reverb 2.7 and 2.2.
    const spots = over((o) => strength(music, o, FROM, END).shape, id);
    console.log(`CHANGE ${id}: ${spots.join(' | ')}`);
    for (const spot of spots) expect(Number(spot.split(' ')[1]), spot).toBeGreaterThanOrEqual(2.8);
  });
});
