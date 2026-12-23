/**
 * "The dbx songs fail to analyze in the playlist" (owner, 2026-12-23): the real analyser on the real pipeline, with the
 * hidden render page and the analysis worker stood in for.
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import 'fake-indexeddb/auto';
import { beforeEach, describe, it, expect, vi } from 'vitest';

const holder = vi.hoisted(() => ({ render: vi.fn(), engine: null as unknown, analysis: null as unknown }));

vi.mock('@/engine/dj/DJEngine', () => ({ getDJEngine: () => holder.engine, getDJEngineIfActive: () => holder.engine }));
// The deck's UADE engine needs an audio device; a .dbx never uses it.
vi.mock('@engine/uade/UADEEngine', () => ({ UADEEngine: { getDeckInstance: () => null } }));
vi.mock('../DJSongRender', async (orig) => ({ ...(await orig<typeof import('../DJSongRender')>()), renderDeckSong: holder.render }));
// Chrome's answer; there is no real audio context here to ask.
vi.mock('../growingDeckAudio', async (orig) => ({ ...(await orig<typeof import('../growingDeckAudio')>()), sourceHearsLaterWrites: async () => true }));

/** No render worker answers: a .dbx that reached it would hang the test. The analysis answers what the test says. */
class StandInWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  postMessage(msg: { type: string; id?: string }) {
    if (msg.type.startsWith('analyze')) setTimeout(() => this.onmessage?.({ data: holder.analysis
      ? { type: 'analysisComplete', id: msg.id, result: holder.analysis }
      : { type: 'analysisError', id: msg.id, error: 'Essentia ran out of memory' } }), 0);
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

vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));

import { compressProject } from '@/lib/projectCompression';
import { useDJStore } from '@/stores/useDJStore';
import { useDJPlaylistStore, type PlaylistTrack } from '@/stores/useDJPlaylistStore';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { cacheSourceFile } from '../DJAudioCache';
import { getDJPipeline } from '../DJPipeline';
import { analyzePlaylist } from '../DJPlaylistAnalyzer';
import { corpusPipelineAnalysis, corpusTrack } from '../autodj/testing/corpus';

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

async function playlistOf(name: string, bytes: ArrayBuffer): Promise<{ id: string; row: () => PlaylistTrack }> {
  await cacheSourceFile(bytes, name);
  const id = `dbx-${name}`;
  useDJPlaylistStore.getState().importPlaylists([{ id, name: id, createdAt: 0, updatedAt: 0, tracks: [
    { id: 't', fileName: name, trackName: name, format: 'DBX', bpm: 0, duration: 0, addedAt: 0 },
  ] }]);
  return { id, row: () => useDJPlaylistStore.getState().playlists.find((p) => p.id === id)!.tracks[0] };
}
const warnings = () => useNotificationStore.getState().notifications.filter((n) => n.type === 'warning').map((n) => n.message);

describe('a .dbx song in a DJ playlist', () => {
  beforeEach(() => {
    holder.render.mockReset();
    holder.analysis = corpusPipelineAnalysis(corpusTrack('steady'));
    useDJStore.getState().setDeckState('A', { fileName: null });
    useNotificationStore.setState({ notifications: [] });
  });

  it('is analysed with the tempo of the song', async () => {
    holder.render.mockImplementation(async (_b: ArrayBuffer, _n: string, seconds: number) => pcm(seconds));
    const { id, row } = await playlistOf('plain.dbx', dbx('Plain', 125));
    expect(await analyzePlaylist(id)).toMatchObject({ analyzed: 1, failed: 0 });
    expect(row().bpm).toBeCloseTo(125, 1);
    expect(row().analysisSkipped).toBe(false);
  }, 30_000);

  it('is still analysed when the deck that renders it gets another track', async () => {
    let finish = (): void => {};
    holder.render.mockImplementation((_b: ArrayBuffer, _n: string, seconds: number, o: { signal: AbortSignal }) => new Promise((resolve, reject) => {
      finish = () => resolve(pcm(seconds));
      o.signal.addEventListener('abort', () => reject(o.signal.reason));
    }));
    const bytes = dbx('Shared', 132);
    const { id, row } = await playlistOf('shared.dbx', bytes);
    useDJStore.getState().setDeckState('A', { fileName: 'shared.dbx' });
    const deckLoad = getDJPipeline().loadOrEnqueue(bytes, 'shared.dbx', 'A', 'high');
    deckLoad.catch(() => {});
    await vi.waitFor(() => expect(holder.render).toHaveBeenCalledTimes(1));
    const joined = vi.spyOn(console, 'log');
    const run = analyzePlaylist(id);
    await vi.waitFor(() => expect(joined.mock.calls.some(([m]) => String(m).includes('In-flight dedup hit for shared.dbx'))).toBe(true));
    joined.mockRestore();
    useDJStore.getState().setDeckState('A', { fileName: 'other.mod' });
    await new Promise((r) => setTimeout(r, 50));
    finish();
    expect(await run).toMatchObject({ analyzed: 1, failed: 0 });
    expect(holder.render).toHaveBeenCalledTimes(1);
    expect(row().bpm).toBeCloseTo(132, 1);
  }, 30_000);

  it('that fails says why, on screen, in a run the user started', async () => {
    holder.render.mockImplementation(async (_b: ArrayBuffer, _n: string, seconds: number) => pcm(seconds));
    holder.analysis = null;
    const { id } = await playlistOf('fails.dbx', dbx('Fails', 127));
    const result = await analyzePlaylist(id, () => {});
    expect(result.failures[0].reason).toBe('Essentia ran out of memory');
    expect(warnings()).toEqual(['1 of 1 tracks could not be analyzed. fails.dbx: Essentia ran out of memory']);
  }, 30_000);

  it('that failed before .dbx songs could be rendered is tried again, once; other failures and all data stay', () => {
    const { migrate } = useDJPlaylistStore.persist.getOptions();
    const row = (fileName: string) => ({ id: fileName, fileName, trackName: fileName, format: 'X', bpm: 0, duration: 0, addedAt: 0, analysisSkipped: true });
    const stored = (): unknown => ({ playlists: [{ id: 'p', name: 'p', createdAt: 0, updatedAt: 0, tracks: [row('old.dbx'), row('broken.mod')] }], activePlaylistId: 'p' });
    const skipped = (state: unknown) => (state as { playlists: Array<{ tracks: PlaylistTrack[] }> }).playlists[0].tracks.map((t) => [t.fileName, t.analysisSkipped]);
    expect(skipped(migrate!(stored(), 4))).toEqual([['old.dbx', false], ['broken.mod', true]]);
    expect(skipped(migrate!(stored(), 5))).toEqual([['old.dbx', true], ['broken.mod', true]]);
  });
});
