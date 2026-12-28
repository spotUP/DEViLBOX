/**
 * "I hear no drums but see drums listed": when the main thread is busy, a song row reaches the synths after its time.
 * A drum started in the past has already decayed (an 808 snare 50 ms late was silent), so a late note must start now.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Tone from 'tone';
import { ToneEngine } from '../ToneEngine';

const NOW = 10;

/** The time ToneEngine starts a note the song asked for at `time`. */
function startTime(time: number, lastTriggerTime = 0): number {
  const { getSafeTime } = ToneEngine.prototype as unknown as { getSafeTime(this: object, time: number): number };
  return getSafeTime.call({ isContextActuallyRunning: () => true, lastTriggerTime }, time);
}

describe('a late song note is still heard', () => {
  beforeEach(() => {
    vi.spyOn(Tone.getContext(), 'immediate').mockReturnValue(NOW);
    vi.spyOn(Tone.getContext(), 'now').mockReturnValue(NOW + 0.1);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('starts a note that arrives 50 ms or 400 ms late at the current audio time', () => {
    expect(startTime(NOW - 0.05)).toBe(NOW);
    expect(startTime(NOW - 0.4)).toBe(NOW);
  });

  it('keeps the time of a note that arrives ahead', () => {
    expect(startTime(NOW + 0.15)).toBe(NOW + 0.15);
    expect(startTime(NOW + 0.02)).toBe(NOW + 0.02);
  });

  it('keeps start times strictly rising when several rows arrive late together', () => {
    expect(startTime(NOW - 0.3, NOW)).toBeGreaterThan(NOW);
  });
});
