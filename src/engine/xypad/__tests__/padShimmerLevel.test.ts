/**
 * The pad's Shimmer reverb buried the music at the left edge: at Shimmer 0 the effect alone was 8 dB over a held
 * chord with drums, and 13 dB over it at Decay 95 (row XY-PAD-SHIMMER-LOUD, 2026-12-27).
 */
import { it, expect } from 'vitest';
import { renderPads, padSlot, RATE } from './padRig';
import { drumsAndChord } from './padStrength';
import { rmsDb } from '@/test/audio/masterChainRig';

// Three at most: the Shimmer module's memory holds three to a context, a fourth plays the dry music.
const SPOTS = [[0, 0], [0, 1], [0.5, 0.5]] as const;

it('shimmer reverb lies over the music without burying it, and is clearly heard', async () => {
  const s = (seconds: number): number => Math.round(seconds * RATE);
  // Quiet, so that no limiter works: what comes out is the level the program sends.
  const music = drumsAndChord(7).map((v) => v * 0.1) as Float32Array;
  const { out, errors } = await renderPads(SPOTS.map(([x, y]) => ({ slots: [padSlot('shimmerReverb')], x, y })), music, 1);
  expect(errors).toEqual([]);
  const [plain, long, middle] = out.map((a) => rmsDb(a.map((v, i) => v - music[i]) as Float32Array, s(2), s(7)) - rmsDb(music, s(2), s(7)));
  expect(plain, 'Shimmer 0, short').toBeLessThan(5);
  expect(plain, 'Shimmer 0, short').toBeGreaterThan(0);
  expect(long, 'Shimmer 0, Decay 95').toBeLessThan(10);
  expect(middle, 'middle').toBeGreaterThan(-3);
}, 120_000);
