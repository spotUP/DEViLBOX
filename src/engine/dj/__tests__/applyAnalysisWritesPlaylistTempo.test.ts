/**
 * DJ-K: the playlist said 94 BPM and the deck 140.95 for the same track. The
 * playlist kept detectBPM's add-time reading; only Auto DJ's anticipate wrote
 * the deck's analysis back, so a manual or UADE load left the two apart.
 * applyAnalysisToDeck is the one deck tempo writer for every load path: it
 * now writes the same numbers to the playlist row of the loaded file.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const holder = vi.hoisted(() => ({ song: null as unknown }));
vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => null,
  getDJEngineIfActive: () => ({ getDeck: () => ({ getLoadedSong: () => holder.song }) }),
}));

import { useDJStore } from '@/stores/useDJStore';
import { useDJPlaylistStore, type PlaylistTrack } from '@/stores/useDJPlaylistStore';
import { DJPipeline } from '../DJPipeline';
import { corpusPipelineAnalysis, corpusTrack, corpusTrackerSong } from '../autodj/testing/corpus';
import { timeOrderPositions } from '../autodj/trackerMixAnalysis';

const row = (i: number) => useDJPlaylistStore.getState().playlists.find((p) => p.id === useDJPlaylistStore.getState().activePlaylistId)!.tracks[i];

function load(fileName: string, durationSec: number, song: TrackerSong | null) {
  holder.song = song;
  useDJStore.getState().setDeckState('A', { isPlaying: false, beatGrid: null });
  useDJStore.getState().setDeckState('B', { fileName, durationMs: durationSec * 1000, isPlaying: false, detectedBPM: 0, beatGrid: null, trackAnalysis: null });
  const pipeline = Object.create(DJPipeline.prototype) as DJPipeline;
  pipeline.applyAnalysisToDeck('B', corpusPipelineAnalysis(corpusTrack('tracker'), { bpm: 140.95 }));
}

describe('applyAnalysisToDeck: playlist and deck read the same BPM (DJ-K)', () => {
  beforeEach(() => {
    const id = `apply-tempo-${Date.now()}-${Math.random()}`;
    const tracks: PlaylistTrack[] = [
      { id: 'other', fileName: 'other.mod', trackName: 'other', format: 'MOD', bpm: 120, duration: 60, addedAt: 0 },
      // detectBPM's add-time reading on a walk the render does not follow.
      { id: 'uade', fileName: 'song.uade', trackName: 'song', format: 'UADE', bpm: 94, duration: 31, addedAt: 1 },
      { id: 'mod', fileName: 'speed3.mod', trackName: 'speed3', format: 'MOD', bpm: 94, duration: 31, addedAt: 2 },
    ];
    useDJPlaylistStore.getState().importPlaylists([{ id, name: 'apply tempo', createdAt: 0, updatedAt: 0, tracks }]);
    useDJPlaylistStore.getState().setActivePlaylist(id);
  });

  it('a UADE-played load with no module walk: playlist takes the deck audio BPM', () => {
    load('song.uade', 31, null);
    const deck = useDJStore.getState().decks.B;
    expect(deck.trackAnalysis?.tempoSource).toBe('audio');
    expect(deck.detectedBPM).toBe(140.95);
    expect(row(1).bpm).toBe(deck.detectedBPM);
    expect(row(1).djSummary?.bpm).toBe(deck.detectedBPM);
    expect(row(0).bpm).toBe(120);
  });

  it('a module whose walk matches the render: playlist and deck both read the module 125', () => {
    const song = { ...corpusTrackerSong(), initialSpeed: 3 } as TrackerSong;
    const { positions } = timeOrderPositions(song);
    load('speed3.mod', positions[positions.length - 1].end + 0.4, song);
    const deck = useDJStore.getState().decks.B;
    expect(deck.trackAnalysis?.tempoSource).toBe('module');
    expect(deck.detectedBPM).toBeCloseTo(125, 2);
    expect(row(2).bpm).toBe(deck.detectedBPM);
  });
});
