/**
 * A pattern of a song that is recorded live (a module player, a scratch command) used to come out as the START of the
 * song for that pattern's length: the transport was rewound to position 0. It is the asked pattern now, from its first
 * row to the end of its last. The player here is a stand-in that sounds its position number and reports its rows; the
 * service, the transport orchestration and the cut are the real code.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RowStart } from '@engine/PlaybackCoordinator';
import type { RelayBatch } from '@/lib/audio/loudnessSession';

const RATE = 8000, BATCH = 128, ROW = 0.05, LIMITER = 0.006;
const fake = vi.hoisted(() => ({
  relay: null as ((b: RelayBatch) => void) | null, playing: false, starts: [] as number[], lose: 0,
  replayer: { onRowStart: null as ((r: RowStart) => void) | null, isPlaying: () => fake.playing },
}));
const node = { context: { sampleRate: RATE, currentTime: 0 }, connect: () => {}, disconnect: () => {} };
vi.mock('@engine/TrackerReplayer', () => ({ getTrackerReplayer: () => fake.replayer, peekTrackerReplayer: () => fake.replayer }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ exportTap: node, masterEffectsInput: node, exportTapFeed: null }) }));
vi.mock('@utils/audio-context', () => ({ getNativeAudioNode: (n: unknown) => n, getDevilboxAudioContext: () => ({}) }));
vi.mock('@engine/audio/endWorklet', () => ({ endWorklet: () => {} }));
vi.mock('@/lib/audio/loudnessSession', () => ({
  createFrameRelay: async (_ctx: unknown, onBatch: (b: RelayBatch) => void) => { fake.relay = onBatch; return { port: { onmessage: null } }; },
}));

let useTrackerStore: typeof import('@/stores/useTrackerStore')['useTrackerStore'];
let useTransportStore: typeof import('@/stores/useTransportStore')['useTransportStore'];
let useMixerStore: typeof import('@/stores/useMixerStore')['useMixerStore'];
let exportAudio: typeof import('../audioExportService')['exportAudio'];

/** Plays the order from the store's position to its end: position n sounds as the level 0.1 * (n + 1), behind the limiter's delay. */
async function play(): Promise<void> {
  const { patternOrder, patterns, currentPositionIndex } = useTrackerStore.getState();
  fake.starts.push(currentPositionIndex);
  fake.playing = true;
  useTransportStore.setState({ isPlaying: true });
  const spans: Array<{ from: number; level: number }> = [];
  let at = 0.1;
  for (let position = currentPositionIndex; position < patternOrder.length; position++) {
    spans.push({ from: at, level: 0.1 * (position + 1) });
    for (let row = 0; row < patterns[patternOrder[position]].length; row++, at += ROW) {
      fake.replayer.onRowStart?.({ position, row, audioTime: at, durationSec: ROW, onAudioClock: true });
    }
  }
  for (let frame = 0; frame < (at + 1) * RATE; frame += BATCH) {
    if (fake.lose > 0 && frame === BATCH * 20) { fake.lose--; continue; }
    const l = Float32Array.from({ length: BATCH }, (_, i) => spans.filter((s) => (frame + i) / RATE >= s.from + LIMITER - 1e-9).at(-1)?.level ?? 0);
    fake.relay!({ frame, l, r: l } as RelayBatch);
  }
  // The song ends by itself after its last row.
  setTimeout(() => useTransportStore.getState().stop(), 60);
}

class PlainAudioBuffer {
  readonly length: number; readonly numberOfChannels: number; readonly sampleRate: number; private readonly data: Float32Array[];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) {
    this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate;
    this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(c: number): Float32Array { return this.data[c]; }
}

/** The samples of the left side of a 16-bit WAV. */
async function wavSamples(blob: Blob): Promise<number[]> {
  const view = new DataView(await blob.arrayBuffer());
  let at = 12;
  while (view.getUint32(at) !== 0x64617461) at += 8 + view.getUint32(at + 4, true); // 'data'
  return Array.from({ length: view.getUint32(at + 4, true) / 4 }, (_, i) => view.getInt16(at + 8 + i * 4, true) / 0x7fff);
}

beforeAll(async () => {
  ({ useTrackerStore } = await import('@/stores/useTrackerStore'));
  ({ useTransportStore } = await import('@/stores/useTransportStore'));
  ({ useMixerStore } = await import('@/stores/useMixerStore'));
  ({ exportAudio } = await import('../audioExportService'));
}, 300000);

beforeEach(() => {
  vi.stubGlobal('AudioBuffer', PlainAudioBuffer);
  Object.assign(fake, { playing: false, starts: [], lose: 0 });
  const [first] = useTrackerStore.getState().patterns;
  const pattern = (id: string, length: number) => ({ ...first, id, length, channels: first.channels.map((c, i) => ({
    ...c, rows: c.rows.slice(0, length).map((row, r) => (i || r ? row : { ...row, effTyp: 0x21, eff: 0x11 })), // a scratch command: recorded live
  })) });
  useTrackerStore.setState({ patterns: [pattern('a', 8), pattern('b', 6), pattern('c', 4), pattern('unused', 4)], patternOrder: [0, 1, 2], currentPositionIndex: 0, currentPatternIndex: 0 });
  useTransportStore.setState({ play, isPlaying: false, stop: () => { fake.playing = false; useTransportStore.setState({ isPlaying: false }); } } as never);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('a live pattern export', () => {
  it.each([[1, 6, 0.2], [2, 4, 0.3]])('of pattern %i holds its %i rows and nothing else', async (patternIndex, rows, sound) => {
    useMixerStore.getState().setChannelMute(1, true);
    const result = await exportAudio({ scope: 'pattern', patternIndex });
    expect(result.method).toBe('live-capture');
    const samples = await wavSamples(result.blob!);
    expect(samples).toHaveLength(Math.round(rows * ROW * RATE));
    expect(samples.every((v) => Math.abs(v - sound) < 0.001)).toBe(true);
    expect(fake.starts).toEqual([patternIndex]);
    expect(useTrackerStore.getState().currentPositionIndex).toBe(0);
    expect(useMixerStore.getState().channels[1].muted).toBe(true);
    useMixerStore.getState().setChannelMute(1, false);
  }, 60000);

  it('is recorded once more when sound was lost, and refused when it is lost again', async () => {
    fake.lose = 1;
    expect((await exportAudio({ scope: 'pattern', patternIndex: 1 })).method).toBe('live-capture');
    expect(fake.starts).toEqual([1, 1]);
    fake.lose = 2;
    await expect(exportAudio({ scope: 'pattern', patternIndex: 1 })).rejects.toThrow(/lost .* No file was written/);
  }, 60000);

  it('of a pattern the song never plays says so', async () => {
    await expect(exportAudio({ scope: 'pattern', patternIndex: 3 })).rejects.toThrow(/not in the song order/);
    expect(fake.starts).toEqual([]);
  }, 60000);
});
