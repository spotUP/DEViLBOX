/**
 * measure_av_sync math (avSyncProbe.ts) and its live recorder hooks: ChannelMeterFeed.reportAt feeds note starts,
 * DisplayStateRing.queue feeds rows, and avSyncStats reports offset (positive = display ahead) and drift.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { avSyncStats, startAvSyncRecording, stopAvSyncRecording, type AvNote, type AvRow } from '../avSyncProbe';
import { ChannelMeterFeed } from '../tone/channelMeterFeed';
import { DisplayStateRing } from '../PlaybackCoordinator';

const rowsEvery = (sec: number, n: number, from = 0): AvRow[] => Array.from({ length: n }, (_, i) => ({ at: from + i * sec, row: i % 64, position: Math.floor(i / 64) }));

describe('avSyncStats', () => {
  afterEach(() => { stopAvSyncRecording(); });

  it('a note heard 20 ms after its row shows is +20 ms (display ahead), per channel and overall', () => {
    const rows = rowsEvery(0.12, 100);
    const notes: AvNote[] = rows.slice(0, 99).map((r, i) => ({ ch: i % 4, at: r.at + 0.02 }));
    const s = avSyncStats(notes, rows);
    expect(s.overall?.medianMs).toBeCloseTo(20, 1);
    expect(s.perChannel[3].medianMs).toBeCloseTo(20, 1);
    expect(s.driftMsPerMin).toBeCloseTo(0, 1);
  });

  it('a note heard before its row is negative, and the row shown lag moves rows later', () => {
    const rows = rowsEvery(0.1, 50);
    const notes: AvNote[] = rows.slice(1).map((r) => ({ ch: 0, at: r.at - 0.01 }));
    expect(avSyncStats(notes, rows).overall?.medianMs).toBeCloseTo(-10, 1);
    expect(avSyncStats(notes, rows, 0.015).overall?.medianMs).toBeCloseTo(-25, 1);
  });

  it('a display clock that runs slow shows as drift in ms per minute', () => {
    const rows = rowsEvery(0.1, 600);                                        // 60 s of rows
    const notes: AvNote[] = rows.map((r) => ({ ch: 0, at: r.at * 1.0005 })); // audio 0.05 % slower: +30 ms per minute
    expect(avSyncStats(notes, rows).driftMsPerMin).toBeCloseTo(30, 0);
  });

  it('the live recorder takes note starts from the meter feed and rows from the display ring', () => {
    startAvSyncRecording();
    const feed = new ChannelMeterFeed();
    const ring = new DisplayStateRing();
    feed.reportAt([0.5, 0], [0, 0], 1.0, 0);   // first report: baseline counts, no note
    ring.queue(1.0, 0, 0, 0, 0);
    feed.reportAt([0.5, 0.5], [1, 1], 1.03, 0); // both channels start a note, heard at 1.03
    ring.queue(1.12, 1, 0, 0, 0);
    feed.reportAt([0.5, 0.5], [1, 1], 1.15, 0); // no new note
    const { notes, rows } = stopAvSyncRecording();
    feed.clearHeld();
    expect(notes).toEqual([{ ch: 0, at: 1.03 }, { ch: 1, at: 1.03 }]);
    expect(rows.length).toBe(2);
    expect(avSyncStats(notes, rows).overall?.medianMs).toBeCloseTo(30, 1);
  });
});
