/**
 * "It rings out too quick, almost instantly" (owner, 2026-12-26): the pad's tape echo after the hand lets go.
 * On its own because the tape echo's worklet module loads only in the first audio context of a process.
 */
import { it, expect } from 'vitest';
import { renderPads, padSlot, RATE } from './padRig';
import { drumLoop, rmsDb } from '@/test/audio/masterChainRig';

const LET_GO = 3;
const s = (seconds: number): number => Math.round(seconds * RATE);

// Three at most: a fourth tape echo finds the module's fixed 16 MB full and plays its plain delay instead.
it('tape echo rings out after the hand lets go, and ends', async () => {
  const spots = [[0.5, 0.5, 1.5], [1, 0.5, 0.8], [0, 1, 3]] as const;
  const music = new Float32Array(s(LET_GO + 7));
  music.set(drumLoop(LET_GO)); // silence from the moment of letting go: what is left is the echo
  const { out, errors } = await renderPads(spots.map(([x, y]) => ({ slots: [padSlot('tapeEcho')], x, y })), music, 0.5, LET_GO);
  expect(errors).toEqual([]);
  const loud = rmsDb(music, s(1), s(LET_GO));
  for (const [i, [x, y, seconds]] of spots.entries()) {
    let rings = 0;
    for (let t = 0; t < 7; t += 0.05) if (rmsDb(out[i], s(LET_GO + t), s(LET_GO + t + 0.05)) > loud - 40) rings = t + 0.05;
    expect(rings, `${x},${y} seconds until 40 dB down`).toBeGreaterThan(seconds);
    expect(rmsDb(out[i], s(LET_GO + 0.1), s(LET_GO + 1.1)), `${x},${y} against the music`).toBeLessThan(loud);
    expect(rmsDb(out[i], s(LET_GO + 6.1), s(LET_GO + 6.9)), `${x},${y} closed`).toBeLessThan(-100);
  }
}, 120_000);
