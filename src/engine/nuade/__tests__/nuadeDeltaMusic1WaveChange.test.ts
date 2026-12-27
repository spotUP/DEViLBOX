/**
 * Regression: nuade is the default engine of Delta Music 1. Its port restarted the wave at every step of the sound
 * table (delay 0: a 50 Hz buzz under every key). The original writes AUDxLC with no DMACON write, so Paula takes the
 * new wave when the current pass ends.
 */
import { describe, it, expect } from 'vitest';
import { renderTicks, FPT } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { dm1OneNoteSong } from '@/engine/deltamusic1/__tests__/dm1OneNoteSong';

async function passFrames(table: number[], levels: Record<number, number>): Promise<number[]> {
  loadSharedWorkletScripts();
  const { proc, send, posted } = await startWorklet('nuade', 'Nuade');
  const bytes = dm1OneNoteSong(25, table, levels);
  await send({ type: 'loadModule', bytes, playerId: 'deltamusic1', fileName: 'crusaders1.dm', subsong: undefined, companions: [] });
  expect(posted.find((m) => m.type === 'error')).toBeUndefined();
  await send({ type: 'play' });
  const pcm = renderTicks(proc, 40).subarray(3 * FPT);
  const starts = Array.from(pcm.keys()).filter((i) => i > 0 && pcm[i] > 0 && pcm[i - 1] <= 0);
  return starts.slice(1).map((end, i) => end - starts[i]);
}

describe('Delta Music 1 on nuade', () => {
  it('a table step every tick keeps every pass of the wave whole', async () => {
    const steady = await passFrames([0xfe, 0, 0xff, 1], { 0: 100 });
    expect(steady.length).toBeGreaterThan(20);
    for (const heard of [await passFrames([0x80, 0, 0xff, 1], { 0: 100 }), await passFrames([0x80, 0, 1, 0xff, 1], { 0: 40, 1: 100 })]) {
      expect(Math.max(...heard) - Math.min(...heard)).toBeLessThanOrEqual(2);
      expect(Math.abs(heard.length - steady.length)).toBeLessThanOrEqual(1);
    }
  });
});
