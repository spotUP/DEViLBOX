/**
 * The glide hand is the demo's (scratch.py :336 since demo f312d566b, "a glide gesture played at 2.2x the
 * ratio it declared"): 0 -> 0.425 dist at half way -> dist, so the mean rate is the declared glide. One
 * builder serves the gesture model (gestureHand) and the demo render (renderDemoGesture).
 */
import { describe, it, expect } from 'vitest';
import { glideHand, gestureHand } from '../scratchPhysics';
import { TT_RATE } from '@/engine/turntable/turntableSim';

describe('glide hand', () => {
  it('is the demo ramp 0 -> 0.425 -> 1.0 of the declared distance', () => {
    expect(glideHand(1000, 0.7)).toEqual([[0, 0, 0.7], [0.5, 425, 0.7], [1, 1000, 0.7]]);
  });

  it('carries the record glide x duration in total (mean rate = the declared glide)', () => {
    const hand = gestureHand({ glide: { ratio: 1.0, grip: 0.7 } }, 0.5);
    expect(hand[hand.length - 1]![1]).toBeCloseTo(1.0 * 0.5 * TT_RATE, 9);
    expect(hand[1]![1]).toBeCloseTo(0.425 * 0.5 * TT_RATE, 9);
  });

  it('integrates a speed profile at its knots', () => {
    expect(glideHand(100, 0.5, [[0, 1], [1, 1]])).toEqual([[0, 0, 0.5], [1, 100, 0.5]]);
  });
});
