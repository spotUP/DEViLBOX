/**
 * The grid ran one output latency behind the sound (measure_av_sync: -28 ms on FC BSI, MOD, Fred Gray): every ring
 * writer stamps the HEARD time (render time + output latency) and the pattern editor then read the ring at
 * currentTime minus the latency again. The row must show at the context time its note is heard, which is the time
 * ChannelMeterFeed reports that note at.
 */
import { describe, it, expect } from 'vitest';
import { PlaybackCoordinator } from '../PlaybackCoordinator';
import { displayRingTime } from '../audioLatency';
import { ChannelMeterFeed } from '../tone/channelMeterFeed';
import { avSyncStats, startAvSyncRecording, stopAvSyncRecording } from '../avSyncProbe';

const L = 0.028;

function coordinatorWithCtx(ctx: { currentTime: number; outputLatency: number }): PlaybackCoordinator {
  const c = new PlaybackCoordinator();
  c.context = { ...c.context, songPositions: [0, 1], audioContext: ctx as unknown as AudioContext };
  c.stateRing.playing = true;
  return c;
}

describe('grid row shows when its note is heard', () => {
  it('an engine row rendered at audioTime shows on the grid at audioTime + output latency, not later', () => {
    const ctx = { currentTime: 10, outputLatency: L };
    const c = coordinatorWithCtx(ctx);
    c.dispatchEnginePosition(0, 0, 10.0);
    c.dispatchEnginePosition(1, 0, 10.1);
    ctx.currentTime = 10.1 + L - 0.001;
    expect(c.getStateAtTime(displayRingTime(ctx), true)?.row).toBe(0);
    ctx.currentTime = 10.1 + L;
    expect(c.getStateAtTime(displayRingTime(ctx), true)?.row).toBe(1);
  });

  it('an engine without a render time is shown one output latency after its report, as heard', () => {
    const ctx = { currentTime: 20, outputLatency: L };
    const c = coordinatorWithCtx(ctx);
    c.dispatchEnginePosition(0, 0);
    ctx.currentTime = 20 + L - 0.001;
    expect(c.getStateAtTime(displayRingTime(ctx), true)).toBeNull();
    ctx.currentTime = 20 + L;
    expect(c.getStateAtTime(displayRingTime(ctx), true)?.row).toBe(0);
  });

  it('measure_av_sync reads 0 ms for a note and its row rendered at the same audio time', () => {
    const ctx = { currentTime: 5, outputLatency: L };
    const c = coordinatorWithCtx(ctx);
    const feed = new ChannelMeterFeed();
    startAvSyncRecording();
    for (let i = 0; i < 20; i++) {
      const audioTime = 5 + i * 0.1;
      c.dispatchEnginePosition(i, 0, audioTime);
      feed.reportAt([0.5], [i + 1], audioTime + L, ctx.currentTime); // as channelMeterFeed / LibopenmptEngine stamp
    }
    const { notes, rows } = stopAvSyncRecording();
    const lag = ctx.currentTime - displayRingTime(ctx); // what engineHandlers.measureAvSync passes
    expect(avSyncStats(notes, rows, lag).overall?.medianMs).toBeCloseTo(0, 1);
  });
});
