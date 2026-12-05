/**
 * DUB-THROW-ONSET-SYNC + DUB-AUTODUB-BAR-TIMING.
 *
 * echoThrow / dubStab / channelThrow opened their send at fire time, so an
 * AutoDub fire (250 ms tick, or the bar line) caught silence or a note's tail.
 * They now wait for the channel's next onset like skankEchoThrow. And AutoDub's
 * bar-line rules fired on the first tick inside the bar, up to 250 ms late; the
 * tick before the line now decides and the fire is deferred onto the line.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const onset = vi.hoisted(() => ({ ms: null as number | null }));
vi.mock('../dubGrid', async (orig) => ({
  ...(await orig<typeof import('../dubGrid')>()),
  msToNextChannelOnset: () => onset.ms,
}));

import { echoThrow } from '../moves/echoThrow';
import { dubStab } from '../moves/dubStab';
import { channelThrow } from '../moves/channelThrow';
import { autoDubBarLineLeadMs } from '../AutoDub';
import type { DubMove, DubMoveContext } from '../moves/_types';

let opens: number[];
let closes: number[];

function fakeBus() {
  return {
    openChannelTap: () => { opens.push(Date.now()); return () => { closes.push(Date.now()); }; },
    modulateFeedback: () => {},
  } as unknown as DubMoveContext['bus'];
}
const ctx = (extra: Partial<DubMoveContext> = {}) =>
  ({ bus: fakeBus(), channelId: 1, params: {}, bpm: 120, source: 'live', ...extra }) as DubMoveContext;

beforeEach(() => { vi.useFakeTimers({ now: 0 }); onset.ms = null; opens = []; closes = []; });
afterEach(() => { vi.useRealTimers(); });

describe.each<[string, DubMove, number]>([
  ['echoThrow', echoThrow, 250],      // 0.5 beat at 120 BPM
  ['dubStab', dubStab, 125],          // 0.25 beat
  ['channelThrow', channelThrow, 2000], // 4 beats
])('%s opens on the channel onset', (_name, move, holdMs) => {
  it('waits for the onset, opens 10 ms ahead, closes hold after the onset', () => {
    onset.ms = 300;
    move.execute(ctx());
    expect(opens).toEqual([]);
    vi.advanceTimersByTime(290);
    expect(opens).toEqual([290]);
    vi.advanceTimersByTime(300 + holdMs);
    expect(closes[0]).toBe(300 + holdMs);
  });

  it('opens at once when no onset is coming, or on the DJ deck path', () => {
    move.execute(ctx());
    onset.ms = 300;
    move.execute(ctx({ deckId: 'A' as DubMoveContext['deckId'] }));
    expect(opens).toEqual([0, 0]);
  });

  it('a dispose during the wait never opens the send', () => {
    onset.ms = 300;
    move.execute(ctx())!.dispose();
    vi.advanceTimersByTime(5000);
    expect(opens).toEqual([]);
  });
});

describe('AutoDub bar-line look-ahead', () => {
  // 120 BPM, speed 6: 4 rows per beat, 16 rows per bar, 125 ms per row.
  it('leads the tick that falls just before the bar line', () => {
    expect(autoDubBarLineLeadMs({ barPos: 15 / 16, isRowAligned: true }, 120, 15)).toBe(125);
  });
  it('does not lead when the line is more than a tick away', () => {
    expect(autoDubBarLineLeadMs({ barPos: 13 / 16, isRowAligned: true }, 120, 13)).toBe(0);
  });
  it('does not lead in the front half of the bar or off the row clock', () => {
    expect(autoDubBarLineLeadMs({ barPos: 0.1, isRowAligned: true }, 120, 15)).toBe(0);
    expect(autoDubBarLineLeadMs({ barPos: 15 / 16, isRowAligned: false }, 120, 15)).toBe(0);
  });
});
