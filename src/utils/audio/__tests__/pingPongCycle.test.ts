/**
 * Owner report 2026-12-12: "ping pong loops starts too late it should start
 * the first time the second loop point is reached not the second time".
 * The sample editor preview plays the attack up to the loop end, then loops a
 * prebuilt ping-pong cycle; the cycle began on the forward leg, so playback
 * jumped back to the loop start and only reversed on the second pass.
 */
import { describe, it, expect } from 'vitest';
import { buildPingPongCycle } from '../sampleLoopView';

describe('buildPingPongCycle', () => {
  it('reverses at the first loop-end crossing', () => {
    // Ramp sample: value == frame index, loop [2, 6) -> frames 2..5.
    const src = Float32Array.from({ length: 8 }, (_, i) => i);
    const start = 2;
    const end = 6;
    const cycle = buildPingPongCycle(src, start, end);
    // Rendered preview: one-shot attack 0..end-1, then the cycle twice.
    const rendered = [...src.subarray(0, end), ...cycle, ...cycle];
    expect(rendered).toEqual([0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5]);
    // Direction after the first time the loop end (frame 5) is reached is down.
    const firstEnd = rendered.indexOf(end - 1);
    expect(rendered[firstEnd + 1]).toBeLessThan(rendered[firstEnd]);
  });

  it('is empty for a loop shorter than two frames', () => {
    expect(buildPingPongCycle(new Float32Array(4), 1, 2).length).toBe(0);
  });
});
