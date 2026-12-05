/**
 * Part-aware onsets on a real song: rumors riddim.mod channel 1 carries the
 * snare and the skank chops. A skank throw must wait for a chop and hold only
 * as long as the chop owns the channel.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { loadCorpusSong } from '@/bridge/analysis/__tests__/classifierCorpus';

const live = vi.hoisted(() => ({
  tracker: { patterns: [] as unknown[], patternOrder: [] as number[], currentPatternIndex: 0, currentPositionIndex: 0 },
  instruments: [] as unknown[],
  row: 0,
}));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useTrackerStore', () => ({ useTrackerStore: { getState: () => live.tracker } }));
vi.mock('@/stores/useInstrumentStore', () => ({ useInstrumentStore: { getState: () => ({ instruments: live.instruments }) } }));
vi.mock('@/stores/useTransportStore', () => ({ useTransportStore: { getState: () => ({ currentRow: live.row, speed: 6 }) } }));
vi.mock('@/stores/useWasmPositionStore', () => ({ useWasmPositionStore: { getState: () => ({ active: false }) } }));
vi.mock('@/engine/TrackerReplayer', () => ({ getTrackerReplayer: () => null }));

const BPM = 125; // row = 120 ms at speed 6

describe('part onsets (rumors riddim, pattern 0)', () => {
  beforeAll(async () => {
    const song = await loadCorpusSong('src/__tests__/fixtures/classifier-corpus/rumors-riddim.mod');
    const order = song.songPositions ?? [];
    live.tracker = { patterns: song.patterns, patternOrder: order, currentPatternIndex: 0, currentPositionIndex: order.indexOf(0) };
    live.instruments = song.instruments;
  });

  it('finds the skank on the drum-and-skank channel', async () => {
    const { partChannelsNow } = await import('../dubGrid');
    expect(partChannelsNow('skank')).toEqual([1]);
    expect(partChannelsNow('chord')).toContain(1);
  });

  it('aims a skank throw at the chop and stops it before the snare', async () => {
    const { nextPartOnset, msToNextChannelOnset } = await import('../dubGrid');
    live.row = 7.5; // chop on row 7 is behind; snare (6) on row 8, next chop on row 12
    // The channel reading catches the snare...
    expect(msToNextChannelOnset(1, BPM)).toBeCloseTo(0.5 * 120, 3);
    // ...the part reading skips it.
    const chop = nextPartOnset('skank', BPM, 1);
    expect(chop).toMatchObject({ channel: 1, instrument: 9 });
    expect(chop!.onsetMs).toBeCloseTo(4.5 * 120, 3);
    live.row = 6;
    const short = nextPartOnset('skank', BPM, 1);
    expect(short!.onsetMs).toBeCloseTo(120, 3);
    expect(short!.lengthMs).toBeCloseTo(120, 3); // row 7 chop: one row, then the snare
    expect(nextPartOnset('chord', BPM, 1)).toMatchObject({ instrument: 6 });
  });

  it('follows the pattern when the position index is not driven', async () => {
    const { partChannelsNow } = await import('../dubGrid');
    live.tracker = { ...live.tracker, currentPositionIndex: 0 }; // order[0] is pattern 3
    expect(partChannelsNow('skank')).toEqual([1]);
  });
});
