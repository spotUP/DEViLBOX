/**
 * SunTronic native engine: the pattern editor follows the music.
 *
 * SunTronicSongEngine posted no position, so NativeEngineRouting wired nothing and
 * the grid scrolled on the tracker scheduler while the audio free-ran. The engine now
 * reports the grid row (SunPlayhead: voice 0's decoded rows, read at the samples the
 * worklet has consumed) through onPositionUpdate, which NativeEngineRouting hands to
 * reportEnginePosition.
 *
 * Driven through the real engine (loadTune, its pump, the worklet's 'consumed'
 * feedback) with the audio context and worklet node faked: at each pump tick
 * time the reported row is the row the replayer's own walk puts the music on (its player
 * steps on the PAL vblank clock), advancing one row at a time; a shift-by-one fails.
 *
 * Fails on revert: without the report, no position arrives.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readdirSync } from 'node:fs';
import { walkSunTronic } from '../SunTronicWalk';
import { parseSunTronicV13Score } from '@/lib/import/formats/SunTronicV13';

interface Posted { type: string; voices?: Float32Array[] }
const posted: Posted[] = [];
let nodePort: { onmessage: ((e: { data: unknown }) => void) | null } | null = null;

vi.mock('@/utils/audio-context', () => {
  const ctx = {
    createGain: () => ({ connect() {}, disconnect() {}, gain: { value: 1 } }),
    audioWorklet: { addModule: async () => {} },
    sampleRate: 44100,
  };
  return { getDevilboxAudioContext: () => ctx };
});
vi.mock('@engine/tone/ChannelRoutedEffects', () => ({ getChannelRoutedEffectsManager: () => null }));

class FakeNode {
  port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: Posted) => void };
  constructor() {
    this.port = {
      onmessage: null,
      postMessage: (m: Posted) => {
        posted.push(m);
        if (m.type === 'init') queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } }));
      },
    };
    nodePort = this.port;
  }
  connect() {}
  disconnect() {}
}

const CORPUS = join(process.cwd(), 'public/data/songs/suntronic');
const SAMPLE_RATE = 44100;

/** Song row the position starts on. */
const firstRowOf = (song: { songPositions: number[]; patterns: Array<{ length: number }> }, pos: number): number =>
  song.songPositions.slice(0, pos).reduce((n, p) => n + song.patterns[p].length, 0);

beforeAll(() => { vi.stubGlobal('AudioWorkletNode', FakeNode); vi.useFakeTimers(); });
afterAll(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('SunTronic native engine reports the row the music is on', () => {
  it('tsm-first: the reported row is the walk row the music is on, one row at a time', async () => {
    const bytes = new Uint8Array(readFileSync(join(CORPUS, 'tsm-first.src')));
    const { SunTronicSongEngine } = await import('../SunTronicSongEngine');
    const { parseSunTronicFile } = await import('@/lib/import/formats/SunTronicParser');
    const song = parseSunTronicFile(bytes.slice().buffer as ArrayBuffer, 'tsm-first.src');
    const grid = song.patterns.flatMap((p) => p.channels[0].rows);

    const engine = SunTronicSongEngine.getInstance();
    await engine.ready();
    const reports: Array<{ consumed: number; flat: number }> = [];
    let consumed = 0;
    engine.onPositionUpdate((u) => reports.push({ consumed, flat: firstRowOf(song, u.songPos) + u.row }));
    const instr = join(CORPUS, 'instr');
    const companions = readdirSync(instr).map((n) => ({ name: n, data: new Uint8Array(readFileSync(join(instr, n))) }));
    await engine.loadTune(bytes, companions);

    // The worklet consumes 40 ms per pump tick, never more than was queued.
    const queued = () => posted.filter((m) => m.type === 'chunk').length * 2048;
    for (let t = 0; t < 400; t++) {
      consumed = Math.min(queued(), consumed + Math.round(SAMPLE_RATE * 0.04));
      nodePort!.onmessage?.({ data: { type: 'consumed', samples: consumed } });
      vi.advanceTimersByTime(40);
    }
    engine.stop();

    expect(reports.length, 'positions were reported').toBeGreaterThan(20);
    // The oracle: the walk's own player steps. Step S is decoded at the S-th PAL vblank
    // latch, sample ceil((S - 1) * 25600 / 29) of the render (one latch per 882.76 samples),
    // so the music is on walk row i from there until the next row's latch.
    const walk = walkSunTronic(parseSunTronicV13Score(bytes)).voices[0];
    const startOf = walk.map((g) => Math.ceil(((g.step - 1) * 25600) / 29));
    const expectedAt = (sample: number): number => {
      let k = -1;
      for (let i = 0; i < startOf.length && startOf[i] <= sample; i++) k = i;
      return k;
    };
    const wrong = reports.filter((r) => r.flat !== expectedAt(r.consumed));
    expect(wrong.slice(0, 5)).toEqual([]);
    // The playhead moved through many rows, none skipped, and the grid has notes on them.
    const flats = reports.map((r) => r.flat);
    expect(Math.max(...flats)).toBeGreaterThan(30);
    expect(flats.every((f, n) => n === 0 || f === flats[n - 1] + 1)).toBe(true);
    expect(flats.filter((f) => grid[f]?.note > 0).length).toBeGreaterThan(5);
  }, 60_000);

  it('tsm-first: a seek before play starts the stream and the playhead at that frame', async () => {
    const bytes = new Uint8Array(readFileSync(join(CORPUS, 'tsm-first.src')));
    const { SunTronicSongEngine } = await import('../SunTronicSongEngine');
    const { SunTronicNativeRenderer } = await import('../SunTronicNativeRender');
    const { parseSunTronicFile } = await import('@/lib/import/formats/SunTronicParser');
    const { gridStartFrame } = await import('@/engine/replayer/gridStartFrame');
    const song = parseSunTronicFile(bytes.slice().buffer as ArrayBuffer, 'tsm-first.src');
    const frame = gridStartFrame(song, 3, 0, SAMPLE_RATE) ?? 0;
    expect(frame).toBeGreaterThan(0);

    const engine = SunTronicSongEngine.getInstance();
    await engine.ready();
    const instr = join(CORPUS, 'instr');
    const companions = readdirSync(instr).map((n) => ({ name: n, data: new Uint8Array(readFileSync(join(instr, n))) }));
    const reports: number[] = [];
    engine.onPositionUpdate((u) => reports.push(firstRowOf(song, u.songPos) + u.row));
    // NativeEngineRouting order: loadTune (starts at the top), startAt -> seekFrames, play.
    await engine.loadTune(bytes, companions);
    posted.length = 0;
    engine.seekFrames(frame);
    engine.play();
    nodePort!.onmessage?.({ data: { type: 'consumed', samples: 0 } });
    vi.advanceTimersByTime(40);
    engine.stop();

    // Straight render advanced by `frame` samples: the first chunk after the seek is that render's next chunk.
    const score = parseSunTronicV13Score(bytes);
    const byName = new Map(companions.map((c) => [c.name.toLowerCase(), new Int8Array(c.data.buffer)]));
    const straight = new SunTronicNativeRenderer(score, score.instrumentNames.map((n) => byName.get((n.split('/').pop() ?? n).toLowerCase()) ?? null));
    straight.renderInto(new Float32Array(frame), new Float32Array(frame));
    const want = new Float32Array(2048);
    straight.renderInto(want, new Float32Array(2048));
    const first = posted.find((m) => m.type === 'chunk') as unknown as { left: Float32Array };
    expect(Array.from(first.left)).toEqual(Array.from(want));
    expect(want.some((v) => v !== 0)).toBe(true);

    // The playhead reports the walk row the seek landed on, not row 0.
    const walk = walkSunTronic(score).voices[0];
    const startOf = walk.map((g) => Math.ceil(((g.step - 1) * 25600) / 29));
    const k = startOf.filter((s0) => s0 <= frame).length - 1;
    expect(reports[reports.length - 1]).toBe(k);
    expect(k).toBeGreaterThan(0);
  }, 60_000);
});
