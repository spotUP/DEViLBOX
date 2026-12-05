/**
 * Part-aware onsets on a real song: rumors riddim.mod channel 1 carries the
 * snare and the skank chops. A skank throw must wait for a chop and hold only
 * as long as the chop owns the channel.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { CORPUS, loadCorpusSong } from '@/bridge/analysis/__tests__/classifierCorpus';

const live = vi.hoisted(() => ({
  tracker: { patterns: [] as unknown[], patternOrder: [] as number[], currentPatternIndex: 0, currentPositionIndex: 0 },
  instruments: [] as unknown[],
  row: 0,
  mixer: { channels: [] as { muted: boolean; soloed: boolean }[], isSoloing: false },
}));
vi.mock('@/stores/useMixerStore', () => ({ useMixerStore: { getState: () => live.mixer } }));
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

// A lane that repeats another lane's line some rows later is the composer's echo:
// a throw belongs on the source, the echo lane only stands in while the source is muted or resting.
describe('part channels leave the echo lane to its source', () => {
  async function play(name: string, position: number, muted: number[] = []) {
    const song = await loadCorpusSong(CORPUS.find((p) => p.includes(name))!);
    const order = song.songPositions ?? [];
    live.tracker = { patterns: song.patterns, patternOrder: order, currentPatternIndex: order[position], currentPositionIndex: position };
    live.instruments = song.instruments;
    live.mixer = { channels: Array.from({ length: 32 }, (_, ch) => ({ muted: muted.includes(ch), soloed: false })), isSoloing: false };
    return (await import('../dubGrid')).partChannelsNow;
  }

  it('airwolf: a lead throw aims at 8 and 3, not their echoes 9 and 4', async () => {
    const partChannelsNow = await play('airwolf', 2); // was [3, 4, 8, 9]
    expect(partChannelsNow('lead')).toEqual([3, 8]);
  });

  it('airwolf: with channel 8 muted its echo 9 stands in', async () => {
    const partChannelsNow = await play('airwolf', 2, [8]);
    expect(partChannelsNow('lead')).toEqual([3, 9]);
  });

  // Channel 10 plays a few skank notes of its own (instruments 40, 44) between the echoes (41, 43) of channel 9.
  it('dirty walk: a skank throw aims at channel 9, and on channel 10 only at its own notes', async () => {
    const partChannelsNow = await play('dirty walk', 32); // was [9, 8, 7, 10, 6, 12, 1]
    expect(partChannelsNow('skank')[0]).toBe(9);
    const { nextPartOnset } = await import('../dubGrid');
    for (live.row = 0; live.row < 64; live.row += 4) {
      const on10 = nextPartOnset('skank', BPM, 10);
      if (on10) expect([40, 44]).toContain(on10.instrument);
    }
  });

  it('dirty walk: with channel 9 muted the echoes on 10 stand in', async () => {
    const partChannelsNow = await play('dirty walk', 32, [9]);
    expect(partChannelsNow('skank')).not.toContain(9);
    expect(partChannelsNow('skank')).toContain(10);
  });

  it('dirty walk: where channel 9 plays no skank, channel 10 keeps its notes', async () => {
    const partChannelsNow = await play('dirty walk', 0); // was [5, 10]
    expect(partChannelsNow('skank')).toContain(10);
  });
});
