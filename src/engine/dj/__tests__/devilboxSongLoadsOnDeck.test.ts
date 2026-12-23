/**
 * A DEViLBOX song (.dbx) on a DJ deck: the shared deck parse reads it, the pipeline renders it in the hidden page
 * (stood in for here) once, caches it, ends the page when a load outranks it, and says why it refuses.
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import 'fake-indexeddb/auto';
import { beforeEach, describe, it, expect, vi } from 'vitest';

const holder = vi.hoisted(() => ({ render: vi.fn() }));

vi.mock('@/engine/dj/DJEngine', () => ({ getDJEngine: () => null, getDJEngineIfActive: () => null }));
// The deck's UADE engine needs an audio device; a .dbx never uses it.
vi.mock('@engine/uade/UADEEngine', () => ({ UADEEngine: { getDeckInstance: () => null } }));
vi.mock('../DJSongRender', async (orig) => ({ ...(await orig<typeof import('../DJSongRender')>()), renderDeckSong: holder.render }));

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

import { compressProject } from '@/lib/projectCompression';
import { isUADEFormat } from '@/lib/import/uadeExtensions';
import { openDeckTrack } from '@/lib/song/openSong';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { DJPipeline } from '../DJPipeline';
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
  beforeEach(() => { holder.render.mockReset(); useNotificationStore.setState({ notifications: [] }); });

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

  it('waits longer for a .dbx than for any other track', () => {
    expect(renderTimeoutMs('a.dbx', 30000)).toBeGreaterThan(600_000);
    expect(renderTimeoutMs('a.mod', 30000)).toBe(30000);
  });
});
