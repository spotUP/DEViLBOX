/**
 * The playlist analyser writes the module's own tempo (dj-juggling plan
 * P1.7b): a local module at speed 3 / tempo 125 (a beat every 8 rows) is
 * analysed from a whole-song render (AUTODJ-FIRST-RENDER: the analyser never
 * caps its render) whose audio reading is 140.95; the playlist row gets 125, the
 * same number the deck and the DJTrackAnalysis read. Fake pipeline and
 * audio cache, the song from the DJ song cache.
 */
import { describe, it, expect, vi } from 'vitest';

const holder = vi.hoisted(() => ({ analysis: null as unknown, duration: 90, caps: [] as Array<number | undefined> }));

vi.mock('../DJAudioCache', async (orig) => ({
  ...(await orig<typeof import('../DJAudioCache')>()),
  getCachedAudioByFilename: async () => ({ sourceData: new ArrayBuffer(16), audioData: new ArrayBuffer(16) }),
  cacheSourceFile: async () => {},
}));
vi.mock('../DJPipeline', async (orig) => ({
  ...(await orig<typeof import('../DJPipeline')>()),
  getDJPipeline: () => ({ loadOrEnqueue: async (_b: ArrayBuffer, _n: string, _d?: unknown, _p?: unknown, _c?: unknown, maxRenderSeconds?: number) => {
    holder.caps.push(maxRenderSeconds);
    return { wavData: new ArrayBuffer(8), duration: holder.duration, sampleRate: 44100, waveformPeaks: new Float32Array(4), analysis: holder.analysis };
  } }),
}));

import type { TrackerSong } from '@/engine/TrackerReplayer';
import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';
import { analyzePlaylist } from '../DJPlaylistAnalyzer';
import { cacheSong } from '../DJSongCache';
import { corpusPipelineAnalysis, corpusTrack, corpusTrackerSong } from '../autodj/testing/corpus';
import { timeOrderPositions } from '../autodj/trackerMixAnalysis';

describe('the playlist analyser writes the module tempo', () => {
  it('a speed 3 module analysed from its whole-song render gets the module 125, not the audio 140.95, and the full length', async () => {
    const base = corpusTrackerSong();
    // Four times the corpus order: 123 s at speed 3, longer than the old 90 s preview cap.
    const song = { ...base, initialSpeed: 3, songPositions: [...base.songPositions, ...base.songPositions, ...base.songPositions, ...base.songPositions], songLength: base.songLength * 4 } as TrackerSong;
    cacheSong('speed3.mod', song);
    const walk = timeOrderPositions(song);
    holder.duration = walk.positions[walk.positions.length - 1].end;
    expect(holder.duration).toBeGreaterThan(90);
    holder.caps = [];
    holder.analysis = corpusPipelineAnalysis(corpusTrack('tracker'), { bpm: 140.95 });
    const pl = useDJPlaylistStore.getState();
    const id = `analyse-${Date.now()}`;
    pl.importPlaylists([{ id, name: 'analyse', createdAt: Date.now(), updatedAt: Date.now(), tracks: [
      { id: 'mod', fileName: 'speed3.mod', trackName: 'speed3', format: 'MOD', bpm: 0, duration: 0, addedAt: 0 },
    ] }]);
    const r = await analyzePlaylist(id);
    expect(r.analyzed).toBe(1);
    const track = useDJPlaylistStore.getState().playlists.find((p) => p.id === id)!.tracks[0];
    expect(track.bpm).toBeCloseTo(125, 2);
    expect(track.djSummary?.bpm).toBeCloseTo(125, 2);
    // The analysis render is the whole song: no cap asked, so the cache entry serves the first deck load.
    expect(holder.caps).toEqual([undefined]);
    expect(track.duration).toBeCloseTo(holder.duration, 1);
  }, 30_000);

  it('the playlist key and energy come from the same analysis as the tempo, with the key confidence beside them (owner plan sections 2, 31)', async () => {
    // Essentia's own energy reading (genre.energy) disagrees with the DJ analysis' perceived intensity.
    holder.analysis = corpusPipelineAnalysis(corpusTrack('steady'), { genre: { primary: 'Electronic', subgenre: 'Techno', confidence: 0.6, mood: 'Energetic', energy: 0.02, danceability: 0.7 } });
    const pl = useDJPlaylistStore.getState();
    const id = `analyse-key-${Date.now()}`;
    pl.importPlaylists([{ id, name: 'analyse key', createdAt: Date.now(), updatedAt: Date.now(), tracks: [
      { id: 'wav', fileName: 'steady.wav', trackName: 'steady', format: 'WAV', bpm: 0, duration: 0, addedAt: 0 },
    ] }]);
    const r = await analyzePlaylist(id);
    expect(r.analyzed).toBe(1);
    const track = useDJPlaylistStore.getState().playlists.find((p) => p.id === id)!.tracks[0];
    expect(track.djSummary).toBeDefined();
    expect(track.energy).toBeCloseTo(track.djSummary!.energy.perceivedIntensity, 9);
    expect(track.energy).not.toBeCloseTo(0.02, 2);
    expect(track.musicalKey).toBe(track.djSummary!.key);
    expect(track.djSummary!.keyConfidence).toBeGreaterThan(0);
  }, 30_000);
});
