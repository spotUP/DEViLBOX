/**
 * Regression: a short wave played flat. The mixer dropped the fraction of the position at every loop wrap, on average
 * half a step per pass, so a 32-byte wave at period 113 lost about 1 % (17 cents).
 */
import { describe, it, expect } from 'vitest';
import { renderTicks, risingEdges, FPT, SR } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { deltamusic1Transform } from '@/engine/deltamusic1/DeltaMusic1Engine';
import { dm1OneNoteSong } from './dm1OneNoteSong';

describe('Delta Music 1 short wave', () => {
  // [note, period of that note]
  it.each([[60, 214], [71, 113]])('note %i plays at the pitch of period %i', async (note, period) => {
    loadSharedWorkletScripts();
    const { proc, send } = await startWorklet('deltamusic1', 'DeltaMusic1', deltamusic1Transform);
    await send({ type: 'loadModule', moduleData: dm1OneNoteSong(note, [0xfe, 0, 0xff, 1], { 0: 100 }) });
    await send({ type: 'play' });
    const pcm = renderTicks(proc, 60).subarray(4 * FPT);
    const heard = risingEdges(pcm) / (pcm.length / SR), right = 3546895 / (period * 32);
    console.log(`PITCH dm1 period ${period}: ${heard.toFixed(2)} Hz, right ${right.toFixed(2)}, ${(1200 * Math.log2(heard / right)).toFixed(1)} cents`);
    expect(Math.abs(heard / right - 1)).toBeLessThan(0.002);
  });
});
