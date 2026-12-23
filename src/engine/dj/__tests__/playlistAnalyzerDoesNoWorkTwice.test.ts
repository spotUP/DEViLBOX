/**
 * The playlist analyser does no work twice: a module the server already analysed whole is not rendered again, with the
 * same row as after a render, and the pause between two Modland downloads runs while the previous song is worked on.
 * Fake pipeline, audio cache, download and fetch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({
  analysis: null as unknown, duration: 0, renders: [] as string[], cachedSource: true, renderMs: 0, events: [] as Array<[string, number]>,
}));

vi.mock('../DJAudioCache', async (orig) => ({
  ...(await orig<typeof import('../DJAudioCache')>()),
  getCachedAudioByFilename: async () => (holder.cachedSource ? { sourceData: new ArrayBuffer(16), audioData: new ArrayBuffer(0) } : null),
  cacheSourceFile: async () => {},
}));
vi.mock('../DJPipeline', async (orig) => ({
  ...(await orig<typeof import('../DJPipeline')>()),
  getDJPipeline: () => ({ loadOrEnqueue: async (_b: ArrayBuffer, name: string) => {
    holder.renders.push(name);
    if (holder.renderMs) await new Promise((r) => setTimeout(r, holder.renderMs));
    return { wavData: new ArrayBuffer(8), duration: holder.duration, sampleRate: 44100, waveformPeaks: new Float32Array(4), analysis: holder.analysis };
  } }),
}));
vi.mock('@/lib/modlandApi', async (orig) => ({
  ...(await orig<typeof import('@/lib/modlandApi')>()),
  downloadModlandFile: async (path: string) => { holder.events.push([path, Date.now()]); return new ArrayBuffer(16); },
}));
vi.mock('@/lib/song/acquireSource', async (orig) => ({
  ...(await orig<typeof import('@/lib/song/acquireSource')>()),
  acquireModlandCompanions: async () => new Map(),
  companionList: () => undefined,
}));

import { useDJPlaylistStore, type PlaylistTrack } from '@/stores/useDJPlaylistStore';
import type { ServerAnalysis } from '@/lib/analysisCache';
import { analyzePlaylist } from '../DJPlaylistAnalyzer';
import { cacheSong } from '../DJSongCache';
import type { PipelineResult } from '../DJPipeline';
import { corpusPipelineAnalysis, corpusTrack, corpusTrackerSong } from '../autodj/testing/corpus';
import { timeOrderPositions } from '../autodj/trackerMixAnalysis';
import { computeExtendedAnalysis } from '../autodj/activityTimelines';

const song = corpusTrackerSong();
const walk = timeOrderPositions(song).positions;
const SONG_SECONDS = walk[walk.length - 1].end;

/** The row a browser uploads after its own analysis of the whole song. */
function serverRow(a: NonNullable<PipelineResult['analysis']>, duration: number): ServerAnalysis {
  return {
    hash: 'h', bpm: a.bpm, bpmConfidence: a.bpmConfidence, timeSignature: a.timeSignature, musicalKey: a.musicalKey, keyConfidence: a.keyConfidence,
    rmsDb: a.rmsDb, peakDb: a.peakDb, genrePrimary: a.genre.primary, genreSubgenre: a.genre.subgenre, genreConfidence: a.genre.confidence,
    mood: a.genre.mood, energy: a.genre.energy, danceability: a.genre.danceability, duration, beats: a.beats, downbeats: a.downbeats,
    waveformPeaks: [], frequencyPeaks: a.frequencyPeaks, analysisVersion: 1, extended: a.extended ?? null,
  };
}

async function analyse(...fileNames: string[]): Promise<PlaylistTrack[]> {
  const id = `once-${Math.random().toString(36).slice(2)}`;
  useDJPlaylistStore.getState().importPlaylists([{ id, name: id, createdAt: 0, updatedAt: 0, tracks: fileNames.map((fileName, i) => (
    { id: `t${i}`, fileName, trackName: fileName, format: 'MOD', bpm: 0, duration: 0, addedAt: 0 })) }]);
  expect(await analyzePlaylist(id)).toMatchObject({ analyzed: fileNames.length, failed: 0 });
  return useDJPlaylistStore.getState().playlists.find((p) => p.id === id)!.tracks;
}

let onServer: ServerAnalysis | null = null;
let requests: string[] = [];
beforeEach(() => {
  const track = corpusTrack('tracker');
  holder.analysis = corpusPipelineAnalysis(track, { extended: computeExtendedAnalysis(track.pcm, track.sampleRate, { beats: track.beats }) });
  Object.assign(holder, { duration: SONG_SECONDS, renders: [], cachedSource: true, renderMs: 0, events: [] });
  onServer = null;
  requests = [];
  for (const name of ['song.xm', 'modland:Protracker/x/song.mod', 'modland:Fasttracker 2/x/song.xm']) cacheSong(name, song);
  vi.stubGlobal('fetch', async (url: string) => (requests.push(String(url)), String(url).includes('/analysis/lookup/')
    ? new Response(JSON.stringify(onServer ? { found: true, analysis: onServer } : { found: false }))
    : new Response(JSON.stringify({ bpm: 77, musicalKey: 'F#m', energy: 0.99, duration: SONG_SECONDS }))));
});
afterEach(() => vi.unstubAllGlobals());

const RESULTS = ['bpm', 'musicalKey', 'energy', 'duration', 'rmsDb', 'peakDb', 'djSummary'] as const;

describe('the pause between Modland downloads', () => {
  it('is four seconds, and the previous song is rendered within it', async () => {
    Object.assign(holder, { cachedSource: false, renderMs: 1500 });
    const started = Date.now();
    await analyse('modland:Protracker/x/song.mod', 'modland:Fasttracker 2/x/song.xm');
    const [first, second] = holder.events.map(([, at]) => at);
    expect(first - started, 'the first download waited for nothing').toBeLessThan(2000);
    expect(second - first).toBeGreaterThanOrEqual(3990);
    expect(second - first, 'the pause started only after the render').toBeLessThan(5300);
  }, 60_000);
});

describe('a song the server already analysed', () => {
  it.each(['song.xm', 'modland:Protracker/x/song.mod', 'modland:Fasttracker 2/x/song.xm'])('%s is not rendered again and gets the same row', async (fileName) => {
    const [rendered] = await analyse(fileName);
    expect(holder.renders).toHaveLength(1);
    onServer = serverRow(holder.analysis as NonNullable<PipelineResult['analysis']>, SONG_SECONDS);
    const [served] = await analyse(fileName);
    expect(holder.renders, 'rendered although the server had the analysis').toHaveLength(1);
    expect(served.djSummary).toBeDefined();
    for (const field of RESULTS) expect(served[field], field).toEqual(rendered[field]);
    expect(requests.filter((url) => url.includes('/render/')), 'a second render, on the server').toEqual([]);
  }, 60_000);

  it('is rendered when the server analysis covers only part of the song', async () => {
    onServer = serverRow(holder.analysis as NonNullable<PipelineResult['analysis']>, SONG_SECONDS / 2);
    await analyse('song.xm');
    expect(holder.renders).toEqual(['song.xm']);
  }, 60_000);
});
