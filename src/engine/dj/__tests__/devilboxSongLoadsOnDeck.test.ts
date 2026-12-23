/**
 * A DEViLBOX song (.dbx) on a DJ deck: the shared deck parse reads it, the pipeline renders it in the hidden page
 * (stood in for here) once, caches it, ends the page when a load outranks it, and says why it refuses.
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import 'fake-indexeddb/auto';
import { beforeEach, describe, it, expect, vi } from 'vitest';

const holder = vi.hoisted(() => ({ render: vi.fn(), engine: null as unknown }));

vi.mock('@/engine/dj/DJEngine', () => ({ getDJEngine: () => holder.engine, getDJEngineIfActive: () => holder.engine }));
// The deck's UADE engine needs an audio device; a .dbx never uses it.
vi.mock('@engine/uade/UADEEngine', () => ({ UADEEngine: { getDeckInstance: () => null } }));
vi.mock('../DJSongRender', async (orig) => ({ ...(await orig<typeof import('../DJSongRender')>()), renderDeckSong: holder.render }));
// Chrome's answer; there is no real audio context here to ask.
vi.mock('../growingDeckAudio', async (orig) => ({ ...(await orig<typeof import('../growingDeckAudio')>()), sourceHearsLaterWrites: async () => true }));

/** No render worker answers: a .dbx that reached it would hang the test. Analysis is not under test. */
class StandInWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  postMessage(msg: { type: string; id?: string }) {
    if (msg.type.startsWith('analyze')) setTimeout(() => this.onmessage?.({ data: { type: 'analysisError', id: msg.id, error: 'not under test' } }), 0);
  }
  terminate() {}
}
vi.stubGlobal('Worker', StandInWorker);
/** Decodes cached audio for the second load's analysis. */
vi.stubGlobal('OfflineAudioContext', class {
  // 16-bit stereo after a 44-byte header: as long as the WAV really is.
  decodeAudioData = async (wav: ArrayBuffer) => {
    const length = (wav.byteLength - 44) / 4;
    return { numberOfChannels: 2, sampleRate: 48000, length, getChannelData: () => new Float32Array(length) };
  };
});

vi.stubGlobal('AudioBuffer', class {
  readonly length: number; readonly sampleRate: number; private data: Float32Array[];
  constructor(o: { length: number; sampleRate: number }) {
    this.length = o.length; this.sampleRate = o.sampleRate;
    this.data = [new Float32Array(o.length), new Float32Array(o.length)];
  }
  get duration() { return this.length / this.sampleRate; }
  getChannelData(c: number) { return this.data[c]; }
  copyToChannel(from: Float32Array, c: number, at = 0) { this.data[c].set(from.subarray(0, this.length - at), at); }
});

import { compressProject } from '@/lib/projectCompression';
import { isUADEFormat } from '@/lib/import/uadeExtensions';
import { openDeckTrack } from '@/lib/song/openSong';
import { useDJStore } from '@/stores/useDJStore';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { DJPipeline } from '../DJPipeline';
import { DeckLoadSuperseded } from '../DeckAudioPlayer';
import { GrowingDeckAudio, holdAtRenderEdge, untilDeckCanPlay } from '../growingDeckAudio';
import { getCachedAudio } from '../DJAudioCache';
import { moduleBeatGrid } from '../autodj/moduleBeatGrid';
import { renderTimeoutMs } from '../DJSongRender';
import { songRowTimeline } from '../songRowTimeline';

const RATE = 48000;

/** Four bars of quarter-note kicks at `bpm`, speed 6. */
function dbx(name: string, bpm: number): ArrayBuffer {
  const rows = Array.from({ length: 64 }, (_, i) => ({ note: i % 4 === 0 ? 49 : 0, instrument: i % 4 === 0 ? 1 : 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }));
  return compressProject(JSON.stringify({
    metadata: { name, author: 'Someone' }, bpm, speed: 6, patternOrder: [0, 0],
    patterns: [{ id: 'p', name: 'p', length: 64, channels: [{ id: 'c', name: 'Kick', rows, muted: false, solo: false, collapsed: false, volume: 80, pan: 0, instrumentId: null, color: null }] }],
    instruments: [{ id: 1, name: 'Kick', type: 'synth', synthType: 'MembraneSynth', effects: [], volume: -6, pan: 0 }],
  }));
}

const pcm = (seconds: number) => ({ left: new Float32Array(seconds * RATE).fill(0.1), right: new Float32Array(seconds * RATE).fill(0.1), sampleRate: RATE, duration: seconds });

describe('a DEViLBOX song on a DJ deck', () => {
  beforeEach(() => { holder.render.mockReset(); holder.engine = null; useDJStore.getState().setDeckState('A', { fileName: null }); useDJStore.getState().setDeckState('B', { fileName: null }); useNotificationStore.setState({ notifications: [] }); });

  it('opens through the shared deck loader with its own tempo, name and grid', async () => {
    const { song } = await openDeckTrack({ kind: 'file', file: new File([dbx('My Song', 140)], 'my.dbx') });
    expect(song).toMatchObject({ name: 'My Song', author: 'Someone', initialBPM: 140, initialSpeed: 6, songPositions: [0, 0], numChannels: 1, renderOnly: true });
    expect(song.patterns[0].channels[0].rows[0].note).toBe(49);
    const seconds = songRowTimeline(song).endMs / 1000;
    expect(seconds).toBeCloseTo(128 * 6 * 2.5 / 140, 1);
    expect(moduleBeatGrid(song, seconds)?.bpm).toBeCloseTo(140, 5);
    // The deck entries test for this first: it must fall through to the loader above.
    expect(isUADEFormat('my.dbx')).toBe(false);
  });

  it('refuses a file that is no song, by name', async () => {
    await expect(openDeckTrack({ kind: 'file', file: new File(['rubbish'], 'broken.dbx') })).rejects.toThrow('broken.dbx is not a DEViLBOX song');
  });

  it('renders once for the length of the song; the second load comes from the cache', async () => {
    const pipeline = new DJPipeline();
    const bytes = dbx('Once', 125);
    holder.render.mockImplementation(async (_b: ArrayBuffer, _n: string, seconds: number) => pcm(Math.round(seconds)));
    const first = await pipeline.loadOrEnqueue(bytes, 'once.dbx', 'A', 'high');
    expect(holder.render).toHaveBeenCalledTimes(1);
    expect(holder.render.mock.calls[0][2]).toBeCloseTo(128 * 0.12, 1);
    expect((await getCachedAudio(bytes))?.audioData.byteLength).toBe(first.wavData.byteLength);
    const second = await pipeline.loadOrEnqueue(bytes, 'once.dbx', 'B', 'high');
    expect(second.wavData.byteLength).toBe(first.wavData.byteLength);
    expect(holder.render).toHaveBeenCalledTimes(1);
    pipeline.dispose();
  });

  it('says once why a song cannot be rendered', async () => {
    const pipeline = new DJPipeline();
    holder.render.mockRejectedValue(new Error('The synth "Nonesuch" is missing'));
    await expect(pipeline.loadOrEnqueue(dbx('Missing', 126), 'missing.dbx', 'A', 'high')).rejects.toThrow('Nonesuch');
    expect(useNotificationStore.getState().notifications.map((n) => n.message)).toEqual(['Could not render missing.dbx: The synth "Nonesuch" is missing']);
    pipeline.dispose();
  });

  it('a background render ends for a deck load, then runs again', async () => {
    const pipeline = new DJPipeline();
    const order: string[] = [];
    holder.render.mockImplementation((_b: ArrayBuffer, name: string, _s: number, o: { signal: AbortSignal }) => new Promise((resolve, reject) => {
      order.push(name);
      if (order.length > 1) { resolve(pcm(2)); return; }
      o.signal.addEventListener('abort', () => { order.push('aborted'); reject(o.signal.reason); });
    }));
    const background = pipeline.loadOrEnqueue(dbx('Later', 127), 'later.dbx', undefined, 'low');
    await vi.waitFor(() => expect(order).toEqual(['later.dbx']));
    await pipeline.loadOrEnqueue(dbx('Now', 128), 'now.dbx', 'A', 'high');
    await background;
    expect(order).toEqual(['later.dbx', 'aborted', 'now.dbx', 'later.dbx']);
    pipeline.dispose();
  });

  type RenderOptions = { signal: AbortSignal; onChunk?: (at: number, left: Float32Array, right: Float32Array) => void };
  /** Renders that end only when the test says so, or when they are aborted. */
  function heldRenders() {
    const renders: Array<RenderOptions & { name: string; done: (seconds: number) => void; fail: (err: Error) => void }> = [];
    holder.render.mockImplementation((_b: ArrayBuffer, name: string, _s: number, o: RenderOptions) => new Promise((resolve, reject) => {
      renders.push({ ...o, name, done: (seconds) => resolve(pcm(seconds)), fail: reject });
      o.signal.addEventListener('abort', () => reject(o.signal.reason));
    }));
    return renders;
  }
  const loadOn = (pipeline: DJPipeline, deck: 'A' | 'B', bytes: ArrayBuffer, name: string) => {
    useDJStore.getState().setDeckState(deck, { fileName: name });
    const load = pipeline.loadOrEnqueue(bytes, name, deck, 'high');
    load.catch(() => {});
    return load;
  };

  it('a deck gets its song while the song still renders, and the whole song in the same buffer', async () => {
    const pipeline = new DJPipeline();
    const renders = heldRenders();
    let held = null as AudioBuffer | null;
    const deck = { audioPlayer: { getAudioBuffer: () => held, getPosition: () => 0 }, isPlaying: () => false, pause: vi.fn(), play: vi.fn(), getLoadedSong: () => null };
    const loadDecodedAudioToDeck = vi.fn(async (_id: string, buffer: AudioBuffer) => { held = buffer; useDJStore.getState().setDeckState('A', { playbackMode: 'audio' }); });
    holder.engine = { getDeck: () => deck, loadDecodedAudioToDeck };
    const load = loadOn(pipeline, 'A', dbx('Early', 130), 'early.dbx');
    // What Mix Now and Auto DJ wait for: the deck can play, not the end of the render.
    let mixCanStart = false;
    void untilDeckCanPlay('A', 'early.dbx', load).then(() => { mixCanStart = true; });
    await vi.waitFor(() => expect(renders).toHaveLength(1));
    const second = pcm(1);
    for (let i = 0; i < 4; i++) renders[0].onChunk?.(i * RATE, second.left, second.right);
    expect(loadDecodedAudioToDeck).not.toHaveBeenCalled();
    renders[0].onChunk?.(4 * RATE, second.left, second.right);
    expect(loadDecodedAudioToDeck).toHaveBeenCalledTimes(1);
    expect(held!.getChannelData(0)[RATE]).toBeCloseTo(0.1);
    expect(held!.getChannelData(0)[5 * RATE]).toBe(0);
    await vi.waitFor(() => expect(mixCanStart).toBe(true));
    renders[0].done(14);
    expect((await load).onDeck).toMatchObject({ deckId: 'A', fileName: 'early.dbx' });
    expect((await load).onDeck?.buffer).toBe(held);
    expect(held!.getChannelData(0)[13 * RATE]).toBeCloseTo(0.1);
    pipeline.dispose();
  });

  it('another track on the deck ends the render, without an error on screen', async () => {
    const pipeline = new DJPipeline();
    const renders = heldRenders();
    const first = loadOn(pipeline, 'A', dbx('Old', 131), 'old.dbx');
    await vi.waitFor(() => expect(renders).toHaveLength(1));
    const second = loadOn(pipeline, 'A', dbx('New', 132), 'new.dbx');
    await expect(first).rejects.toBeInstanceOf(DeckLoadSuperseded);
    expect(renders[0].signal.aborted).toBe(true);
    await vi.waitFor(() => expect(renders.map((r) => r.name)).toEqual(['old.dbx', 'new.dbx']));
    // A track that needs no render (an audio file, a cached song) only names the deck.
    useDJStore.getState().setDeckState('A', { fileName: 'plain.mp3' });
    await expect(second).rejects.toBeInstanceOf(DeckLoadSuperseded);
    expect(renders[1].signal.aborted).toBe(true);
    expect(useNotificationStore.getState().notifications).toEqual([]);
    pipeline.dispose();
  });

  it('a render another deck waits for goes on when its first deck moves on', async () => {
    const pipeline = new DJPipeline();
    const renders = heldRenders();
    const bytes = dbx('Shared', 133);
    const a = loadOn(pipeline, 'A', bytes, 'shared.dbx');
    await vi.waitFor(() => expect(renders).toHaveLength(1));
    const joined = vi.spyOn(pipeline as unknown as { joinSongRender: () => void }, 'joinSongRender');
    const b = loadOn(pipeline, 'B', bytes, 'shared.dbx');
    await vi.waitFor(() => expect(joined).toHaveBeenCalled());
    useDJStore.getState().setDeckState('A', { fileName: 'plain.mp3' });
    expect(renders[0].signal.aborted).toBe(false);
    renders[0].done(14);
    await expect(a).rejects.toBeInstanceOf(DeckLoadSuperseded);
    expect((await b).duration).toBe(14);
    expect(renders).toHaveLength(1);
    pipeline.dispose();
  });

  it('background work gets its render when the deck that joined it moves on', async () => {
    const pipeline = new DJPipeline();
    const renders = heldRenders();
    const bytes = dbx('Listed', 134);
    const background = pipeline.loadOrEnqueue(bytes, 'listed.dbx', undefined, 'low');
    await vi.waitFor(() => expect(renders).toHaveLength(1));
    const joined = vi.spyOn(pipeline as unknown as { joinSongRender: () => void }, 'joinSongRender');
    const a = loadOn(pipeline, 'A', bytes, 'listed.dbx');
    await vi.waitFor(() => expect(joined).toHaveBeenCalled());
    useDJStore.getState().setDeckState('A', { fileName: 'plain.mp3' });
    expect(renders[0].signal.aborted).toBe(false);
    renders[0].done(14);
    await expect(a).rejects.toBeInstanceOf(DeckLoadSuperseded);
    expect((await background).duration).toBe(14);
    pipeline.dispose();
  });

  it('a deck that reaches the end of the rendered part waits, goes on, and stops there after a failure', async () => {
    vi.useFakeTimers();
    try {
      const audio = new GrowingDeckAudio(60, RATE);
      const render = (from: number, to: number) => { const p = pcm(to - from); audio.write(from * RATE, p.left, p.right); };
      let position = 0, running = true, playing = true;
      const deck = {
        audioPlayer: { getAudioBuffer: () => audio.buffer, getPosition: () => position },
        isPlaying: () => running, pause: () => { running = false; }, play: async () => { running = true; },
      };
      holdAtRenderEdge(deck, audio, { isPlaying: () => playing, stopped: () => { playing = false; } });
      render(0, 5); position = 3; vi.advanceTimersByTime(200);
      expect(running).toBe(true);
      position = 4.5; vi.advanceTimersByTime(200);
      expect([running, playing]).toEqual([false, true]);
      render(5, 8); vi.advanceTimersByTime(200);
      expect(running).toBe(false);
      render(8, 10); vi.advanceTimersByTime(200);
      expect(running).toBe(true);
      // The user's own pause is not undone.
      position = 9.5; vi.advanceTimersByTime(200);
      playing = false; vi.advanceTimersByTime(200);
      render(10, 20); vi.advanceTimersByTime(200);
      expect(running).toBe(false);
      playing = true; running = true;
      audio.state = 'failed'; position = 15; vi.advanceTimersByTime(200);
      expect(running).toBe(true);
      position = 19.5; vi.advanceTimersByTime(200);
      expect([running, playing]).toEqual([false, false]);
    } finally { vi.useRealTimers(); }
  });

  it('waits longer for a .dbx than for any other track', () => {
    expect(renderTimeoutMs('a.dbx', 30000)).toBeGreaterThan(600_000);
    expect(renderTimeoutMs('a.mod', 30000)).toBe(30000);
  });
});
