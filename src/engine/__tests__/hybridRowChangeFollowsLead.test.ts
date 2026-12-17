/**
 * The pattern editor shows a hybrid song's row when its audio leaves the engine, not one lookahead early.
 *
 * The bug: a hybrid song (libopenmpt sequences, synth instruments take some notes) is stamped HYBRID_LOOKAHEAD_SEC
 * ahead, so the coordinator learns of each row 0.15 s before the row is heard. dispatchEnginePosition called
 * onRowChange at once; usePatternPlayback writes that row into useWasmPositionStore, which the pattern editor
 * follows first, so the grid ran about one row (lead + output latency) ahead of the 303/909 while the meters,
 * stamped with the row's time, stayed in step. Plain engine songs (no lead) still get the row at once.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { HYBRID_LOOKAHEAD_SEC } from '../audioLatency';
import { PlaybackCoordinator } from '../PlaybackCoordinator';

function coordinator(currentTime: number) {
  const c = new PlaybackCoordinator();
  c.stateRing.playing = true;
  c.context.songPositions = [0];
  c.context.audioContext = { currentTime, outputLatency: 0.02 } as unknown as AudioContext;
  const rows: number[] = [];
  c.onRowChange = (row) => { rows.push(row); };
  return { c, rows };
}

afterEach(() => { vi.useRealTimers(); });

describe('row listeners follow the engine lead', () => {
  it('hybrid row stamped one lead ahead reaches onRowChange after the lead, not before', () => {
    vi.useFakeTimers();
    const now = 10;
    const { c, rows } = coordinator(now);
    c.dispatchEnginePosition(4, 0, now + HYBRID_LOOKAHEAD_SEC, false);
    expect(rows, 'not shown while the row is still inside the lookahead').toEqual([]);
    vi.advanceTimersByTime(HYBRID_LOOKAHEAD_SEC * 1000 - 10);
    expect(rows).toEqual([]);
    vi.advanceTimersByTime(20);
    expect(rows).toEqual([4]);
  });

  it('a row held for the lead is dropped when playback stops first', () => {
    vi.useFakeTimers();
    const { c, rows } = coordinator(10);
    c.dispatchEnginePosition(4, 0, 10 + HYBRID_LOOKAHEAD_SEC, false);
    c.stateRing.playing = false;
    vi.advanceTimersByTime(1000);
    expect(rows).toEqual([]);
  });

  it('a plain engine song (no lead: stamp at or behind now) reaches onRowChange at once', () => {
    const { c, rows } = coordinator(10);
    c.dispatchEnginePosition(4, 0, 9.99, false);
    c.dispatchEnginePosition(5, 0, undefined, false);
    expect(rows).toEqual([4, 5]);
  });
});
