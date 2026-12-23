/**
 * The pad's tape echo plays over the music. On its own because its worklet module loads only in the
 * first audio context of a process; the other programs are in padProgramsAreHeard.test.ts.
 */
import { it, expect } from 'vitest';
import { renderPads, padSlot, RATE } from './padRig';
import { drumLoop, rmsDb } from '@/test/audio/masterChainRig';

// Three: a fourth tape echo finds the module's fixed 16 MB full and plays its plain delay instead.
const SPOTS = [[0.5, 0.5], [0, 1], [1, 1]] as const;

it('tape echo keeps the music at full level, once, and plays on after it', async () => {
  const s = (seconds: number): number => Math.round(seconds * RATE);
  const hit = new Float32Array(RATE * 7);
  const drums = drumLoop(4);
  hit.set(drums, s(3));
  for (let i = 0, seed = 1; i < s(0.02); i++) { seed = (seed * 16807) % 2147483647; hit[s(1) + i] = (seed / 2147483647 - 0.5) * 0.4; }
  const { out, errors } = await renderPads(SPOTS.map(([x, y]) => ({ slots: [padSlot('tapeEcho')], x, y })), hit, 0.5);
  expect(errors).toEqual([]);
  const share = (a: Float32Array, from: number, to: number): number => {
    let ab = 0, bb = 0;
    for (let i = s(from); i < s(to); i++) { ab += a[i] * hit[i]; bb += hit[i] * hit[i]; }
    return ab / bb;
  };
  for (const [i, a] of out.entries()) {
    expect(share(a, 1, 1.02), `${SPOTS[i]}`).toBeCloseTo(1, 1);
    expect(rmsDb(a, s(1.03), s(2.9)), `${SPOTS[i]}`).toBeGreaterThan(-60);
    // The echo never howls so loud that the limiter pulls the drums down.
    expect(share(a, 3, 7), `${SPOTS[i]}`).toBeGreaterThan(0.85);
    expect(rmsDb(a, s(3), s(7)), `${SPOTS[i]}`).toBeLessThan(rmsDb(hit, s(3), s(7)) + 6);
  }
}, 120_000);
