/**
 * Dub moves aim at an instrument PART, not at a channel (PART-DETECT phase 3).
 *
 * rumors riddim.mod channel 1 is a shared lane: snare, a chord stab
 * (instrument 6) and the skank chops (instrument 9). At row 7.5 the channel's
 * next note is instrument 6, 60 ms away; the next chop is 540 ms away. A
 * skank throw that reads the channel opens on instrument 6. It has to wait
 * for the chop and let go before the lane's next note.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { loadCorpusSong } from '@/bridge/analysis/__tests__/classifierCorpus';
import type { DubMoveContext } from '../moves/_types';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';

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

const BPM = 125; // row = 120 ms at speed 6, beat = 480 ms
const ROW = 120;

/** Records when the send opened and closed, in fake-timer ms from the fire. */
function fakeBus() {
  const t0 = Date.now();
  const log = { opens: [] as number[], closes: [] as number[], rates: [] as number[] };
  const bus = {
    getEchoRateMs: () => 500,
    setEchoRate: (ms: number) => { log.rates.push(ms); },
    beginRateOverride: () => () => {},
    openChannelTap: () => { log.opens.push(Date.now() - t0); return () => { log.closes.push(Date.now() - t0); }; },
    modulateFeedback: () => {},
  } as unknown as DubMoveContext['bus'];
  return { bus, log };
}
const ctx = (bus: DubMoveContext['bus'], part?: DubMoveContext['part']): DubMoveContext =>
  ({ bus, channelId: 1, params: {}, bpm: BPM, source: 'live', ...(part ? { part } : {}) });

describe('part-aimed throws (rumors riddim, pattern 0, channel 1)', () => {
  beforeAll(async () => {
    const song = await loadCorpusSong('src/__tests__/fixtures/classifier-corpus/rumors-riddim.mod');
    const order = song.songPositions ?? [];
    live.tracker = { patterns: song.patterns, patternOrder: order, currentPatternIndex: 0, currentPositionIndex: order.indexOf(0) };
    live.instruments = song.instruments;
  });
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('the skank throw opens on the chop, not on the instrument that plays first', async () => {
    const { skankEchoThrow } = await import('../moves/skankEchoThrow');
    const { nextPartOnset } = await import('../dubGrid');
    live.row = 7.5;
    const chop = nextPartOnset('skank', BPM, 1, 4)!;
    expect(chop.onsetMs).toBeCloseTo(4.5 * ROW, 3); // 540 ms; instrument 6 is 60 ms away
    const { bus, log } = fakeBus();
    skankEchoThrow.execute(ctx(bus, 'skank'));
    vi.advanceTimersByTime(520);
    expect(log.opens).toEqual([]);                  // instrument 6 came and went unsent
    vi.advanceTimersByTime(15);
    expect(log.opens).toEqual([530]);               // 10 ms pre-roll ahead of the chop
    vi.advanceTimersByTime(5000);
    // Closed when the capture ends or the chop stops owning the lane, whichever is first.
    const hold = Math.min(0.5 * 480, Math.max(30, chop.lengthMs - 10));
    expect(log.closes[0]).toBeCloseTo(540 + hold, 0);
    expect(log.rates).toEqual([360, 500]);          // dotted eighth borrowed, then given back
  });

  it('lets go before the snare one row later', async () => {
    const { skankEchoThrow } = await import('../moves/skankEchoThrow');
    live.row = 6; // chop on row 7 owns the lane for one row; row 8 is another instrument
    const { bus, log } = fakeBus();
    skankEchoThrow.execute(ctx(bus)); // pad press, no part: the skank throw still means the skank
    vi.advanceTimersByTime(5000);
    expect(log.opens).toEqual([ROW - 10]);
    expect(log.closes).toEqual([ROW + (ROW - 10)]); // 230 ms: 10 ms before row 8
  });

  it('a throw with no part keeps the channel reading; a chord throw takes instrument 6', async () => {
    const { echoThrow } = await import('../moves/echoThrow');
    live.row = 7.5;
    for (const part of [undefined, 'chord'] as const) {
      const { bus, log } = fakeBus();
      echoThrow.execute(ctx(bus, part));
      vi.advanceTimersByTime(60);
      expect(log.opens, String(part)).toEqual([50]);
    }
  });

  it('skips the throw when the part is on the channel but has no note coming', async () => {
    const { skankEchoThrow } = await import('../moves/skankEchoThrow');
    const { nextPartOnset, partChannelsNow } = await import('../dubGrid');
    const rows = (live.tracker.patterns[0] as { channels: Array<{ rows: unknown[] }> }).channels[1].rows.length;
    live.row = rows - 0.5; // past the last chop of the position
    expect(partChannelsNow('skank')).toContain(1);
    expect(nextPartOnset('skank', BPM, 1, 4)).toBeNull();
    const { bus, log } = fakeBus();
    expect(skankEchoThrow.execute(ctx(bus, 'skank'))).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(log.opens).toEqual([]);
    expect(log.rates).toEqual([]); // echo rate never borrowed
  });

  it('Auto Dub finds the skank when no channel is labelled skank', async () => {
    const { chooseMove, gateBlacklist, tickParts } = await import('../AutoDub');
    const { getPersona } = await import('../AutoDubPersonas');
    live.row = 0;
    // The one-role-per-channel reading before the skank label: no 'skank' anywhere.
    const roles: ChannelRole[] = ['percussion', 'percussion', 'bass', 'percussion'];
    let seed = 1;
    const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0x100000000);
    const pick = (parts: ReturnType<typeof tickParts> | undefined) => {
      const hit = new Set<number>();
      for (let bar = 0; bar < 64; bar++) {
        const choice = chooseMove({
          bar, barPos: 0, isNewBar: true, intensity: 1,
          persona: getPersona('tubby'), blacklist: gateBlacklist(['skankEchoThrow']),
          movesFiredThisBar: 0, wetFiredThisBar: 0, nextWetAllowedMs: -Infinity,
          moveLastFiredBar: new Map(), channelCount: 4, roles, transientChannels: [],
          currentPattern: live.tracker.patterns[0] as never, currentRow: 0, channelNames: [],
          densityByRole: new Map(), phraseIntensityMult: 1.2, lastGlobalFireBar: -99,
          eqSnapshot: null, inRiddimSection: false, rollArmed: true, surpriseAllowed: false,
          ...(parts ? { parts } : {}),
        }, rng);
        if (choice?.part === 'skank' || (!parts && choice)) hit.add(choice.channelId!);
        if (parts && choice?.part === 'skank') expect(choice.moveId).toBe('skankEchoThrow');
      }
      return [...hit].sort();
    };
    expect(pick(tickParts(BPM))).toEqual([1]);       // the lane the chops are on
    // No part reading and only drum/bass lanes: a drum lane is never thrown as a skank.
    expect(pick(undefined)).toEqual([]);
  });
});
