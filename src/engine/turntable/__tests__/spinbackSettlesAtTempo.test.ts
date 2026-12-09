/**
 * A spinback springs back to the tempo and ends.
 *
 * 2026-12-09 (row SCRATCH-BACKSPIN-0.6X): after a backspin the rate plateaued at
 * 0.936 for good. The spinback's doubled record drag stayed on while the motor
 * pulled the record back, and it balanced the slipmat pull 6.4% below tempo:
 * outside the 5% completion window, so the spinback never ended.
 */
import { describe, it, expect } from 'vitest';
import { TurntablePhysics } from '../TurntablePhysics';

const DT = 1 / 60;

describe('spinback recovery', () => {
  it('goes reverse, then returns to 1.0 and completes', () => {
    const p = new TurntablePhysics();
    for (let i = 0; i < 60; i++) p.tick(DT);
    let done = false;
    p.triggerSpinback(() => { done = true; });
    let minRate = Infinity;
    for (let i = 0; i < 90; i++) minRate = Math.min(minRate, p.tick(DT)); // 1.5 s
    expect(minRate).toBeLessThan(-0.05);
    expect(done).toBe(true);
    expect(p.spinbackActive).toBe(false);
    expect(Math.abs(p.tick(DT) - 1)).toBeLessThan(0.01);
  });
});
