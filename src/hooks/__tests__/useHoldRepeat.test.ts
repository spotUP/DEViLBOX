import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHoldRepeater, holdStyleForFormat, HOLD_TIMINGS, type HoldStep, type HoldTiming } from '../useHoldRepeat';

describe('createHoldRepeater', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const make = (timing: HoldTiming) => {
    const step = vi.fn<HoldStep>();
    return { step, r: createHoldRepeater({ current: step }, { current: timing }) };
  };

  it('steps once on press, waits the delay, then repeats until release', () => {
    const { step, r } = make(HOLD_TIMINGS.modern);
    r.start(1, false);
    expect(step).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(399);
    expect(step).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(step).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(80 * 3);
    expect(step).toHaveBeenCalledTimes(5);
    r.stop();
    vi.advanceTimersByTime(5000);
    expect(step).toHaveBeenCalledTimes(5);
    expect(step).toHaveBeenLastCalledWith(1, false);
  });

  it('accelerates after being held long enough (modern)', () => {
    const { step, r } = make(HOLD_TIMINGS.modern);
    r.start(-1, false);
    vi.advanceTimersByTime(2000);
    const slowOnly = 1 + 1 + Math.floor(1600 / 80);
    expect(step.mock.calls.length).toBeGreaterThan(slowOnly);
    r.stop();
  });

  it('right button passes big=true in ProTracker style', () => {
    const { step, r } = make(HOLD_TIMINGS.pt2);
    r.start(1, true);
    expect(step).toHaveBeenLastCalledWith(1, true);
    vi.advanceTimersByTime(HOLD_TIMINGS.pt2.delayMs);
    expect(step).toHaveBeenCalledTimes(2);
    r.stop();
  });

  it('right button repeats twice as fast with the normal step in FastTracker II style', () => {
    const { step, r } = make(HOLD_TIMINGS.ft2);
    r.start(1, true);
    expect(step).toHaveBeenLastCalledWith(1, false);
    vi.advanceTimersByTime(HOLD_TIMINGS.ft2.delayMs + HOLD_TIMINGS.ft2.intervalMs);
    // delay, then two half-interval repeats
    expect(step).toHaveBeenCalledTimes(4);
    r.stop();
  });

  it('a fresh press restarts the timer instead of stacking', () => {
    const { step, r } = make(HOLD_TIMINGS.modern);
    r.start(1, false);
    r.start(1, false);
    vi.advanceTimersByTime(400);
    expect(step).toHaveBeenCalledTimes(3);
    r.stop();
  });
});

describe('one click is one step', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each(['pt2', 'ft2', 'modern'] as const)('a 200 ms click steps once in %s style', (style) => {
    const step = vi.fn<HoldStep>();
    const r = createHoldRepeater({ current: step }, { current: HOLD_TIMINGS[style] });
    r.start(1, false);
    vi.advanceTimersByTime(200);
    r.stop();
    vi.advanceTimersByTime(1000);
    expect(step).toHaveBeenCalledTimes(1);
  });
});

describe('holdStyleForFormat', () => {
  it('maps MOD to ProTracker, XM to FastTracker II, the rest to modern', () => {
    expect(holdStyleForFormat('MOD')).toBe('pt2');
    expect(holdStyleForFormat('XM')).toBe('ft2');
    expect(holdStyleForFormat('S3M')).toBe('modern');
    expect(holdStyleForFormat(null)).toBe('modern');
  });
});
