/**
 * Two throws at once: the echo feedback stays at the larger boost until that
 * throw ends.
 *
 * modulateFeedback restored the knob value when ITS timer ran out, whatever
 * else was running. A short Echo Throw (0.15, half a beat) fired inside a long
 * Channel Throw (0.30, four beats) cut the long throw's swell to the knob
 * value at the short throw's end.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { loadDubBus, makeDubBusRig, releaseDubBusRigClock } from '@/test/audio/dubBusRig';

beforeAll(async () => { await loadDubBus(); }, 120_000);
afterAll(() => releaseDubBusRigClock());

describe('overlapping feedback boosts', () => {
  it('holds the larger boost until its own end, then returns to the knob', async () => {
    const rig = await makeDubBusRig(1);
    rig.bus.setSettings({ enabled: true, echoIntensity: 0.5 });
    const echo = (rig.bus as unknown as { echo: { setIntensity: (v: number) => void } }).echo;
    const set = vi.spyOn(echo, 'setIntensity');
    const last = () => set.mock.calls[set.mock.calls.length - 1][0];

    rig.bus.modulateFeedback(0.3, 2000);
    rig.bus.modulateFeedback(0.15, 500);
    expect(last()).toBeCloseTo(0.8, 5);
    vi.advanceTimersByTime(600); // the short throw has ended
    console.log(`[feedback-overlap] after the short throw ended: ${last()}`);
    expect(last()).toBeCloseTo(0.8, 5);
    vi.advanceTimersByTime(1500); // the long throw has ended
    expect(last()).toBeCloseTo(0.5, 5);
  }, 120_000);
});
