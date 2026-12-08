/**
 * A stop mutes an engine's output for a flush window and must open it again even when the audio timeline does not
 * (Chrome kept gain 0 for an output nothing pulled through the window: JamCracker key silent after a song load).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { muteOutputForStop } from '@/engine/replayer/NativeEngineRouting';

/** A gain whose timeline never runs: only the last immediate write sticks, as the stuck Chrome case behaved. */
function stuckGain() {
  const ctx = { currentTime: 10 };
  const writes: Array<[number, number]> = [];
  const gain = {
    value: 1,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn((v: number, t: number) => {
      writes.push([v, t]);
      if (t <= ctx.currentTime) gain.value = v;
    }),
  };
  return { node: { context: ctx, gain } as unknown as GainNode, ctx, gain };
}

afterEach(() => { vi.useRealTimers(); });

describe('muteOutputForStop', () => {
  it('opens the output from the main thread after the flush window', () => {
    vi.useFakeTimers();
    const { node, ctx, gain } = stuckGain();
    muteOutputForStop(node);
    expect(gain.value).toBe(0);
    ctx.currentTime = 30;
    vi.advanceTimersByTime(100);
    expect(gain.value).toBe(1);
  });

  it('an older stop does not reopen a newer flush early', () => {
    vi.useFakeTimers();
    const { node, ctx, gain } = stuckGain();
    muteOutputForStop(node);
    vi.advanceTimersByTime(60);
    ctx.currentTime = 10.06;
    muteOutputForStop(node);
    vi.advanceTimersByTime(40);
    expect(gain.value).toBe(0);
    vi.advanceTimersByTime(60);
    expect(gain.value).toBe(1);
  });
});
