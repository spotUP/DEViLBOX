/**
 * Gig bug 2026-11-28 (UADE playlist: FC, Fred, SidMon 2, Hippel, TFMX):
 * "the test playlist kept playing the same two songs over and over" and
 * "Mix Now doesn't mix in the next song in the playlist".
 * Invariant: each playlist track plays once per pass (no repeat before every
 * track has played), and Mix Now loads and mixes the next unplayed track.
 * Drives the real Auto DJ selection (session controller + set planner +
 * computeNextIndex) through the real preload -> trigger -> complete path.
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const holder = vi.hoisted(() => ({
  engine: null as unknown,
  pipeline: null as unknown,
  loads: [] as string[],
  /** While set, every pre-render waits on it (a slow UADE render). */
  gate: null as Promise<void> | null,
}));

vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => holder.engine,
  getDJEngineIfActive: () => holder.engine,
}));
vi.mock('../DJQuantizedFX', () => {
  const record = () => () => () => {};
  return {
    beatMatchedTransition: record(), cutTransition: record(), filterBuildTransition: record(), bassSwapTransition: record(), echoOutTransition: record(),
    skipTransition: () => () => {},
    getQuantizeMode: () => 'off', setQuantizeMode: () => {},
    filterSweep: () => () => {}, filterReset: () => () => {}, echoOut: () => () => {}, instantEQKill: () => {}, quantizedEQKill: () => () => {}, cancelAllAutomation: () => {},
  };
});
vi.mock('../DJTrackLoader', async (orig) => {
  const actual = await orig<typeof import('../DJTrackLoader')>();
  const onDeck = (fileName: string, deck: string) => {
    holder.loads.push(`${fileName}@${deck}`);
    useDJStore.getState().setDeckState(deck as 'A' | 'B', { fileName, trackName: fileName, detectedBPM: 125, effectiveBPM: 125, durationMs: 120_000 });
    return true;
  };
  return {
    ...actual,
    preRenderTrack: async (track: { fileName: string; trackName: string }) => { if (holder.gate) await holder.gate; return { wavData: new ArrayBuffer(8), filename: track.fileName, trackName: track.trackName, bpm: 125, duration: 120 }; },
    loadPreRenderedTrackToDeck: async (_d: unknown, track: { fileName: string }, deck: string) => onDeck(track.fileName, deck),
    loadPlaylistTrackToDeck: async (track: { fileName: string }, deck: string) => onDeck(track.fileName, deck),
  };
});
vi.mock('../DJPipeline', async (orig) => {
  const actual = await orig<typeof import('../DJPipeline')>();
  return { ...actual, getDJPipeline: () => holder.pipeline };
});
vi.mock('../DJPerSongFx', () => ({ applyPerSongMasterFx: () => {} }));

import { useDJStore } from '@/stores/useDJStore';
import { useDJPlaylistStore, type PlaylistTrack } from '@/stores/useDJPlaylistStore';
import { skipAutoDJ } from '../DJActions';
import { getAutoDJ } from '../DJAutoDJ';
import { setSessionController, DJSessionController } from '../autodj/sessionController';

type Internals = {
  activeDeck: 'A' | 'B'; idleDeck: 'A' | 'B'; preloadedDeck: 'A' | 'B' | null;
  preRenderedTrack: unknown; plan: unknown; transitionSweepStarted: boolean;
  transitionCancel: (() => void) | null; execution: unknown; preloading: boolean; incomingAnalysis: unknown;
  stopPolling(): void; preloadNextTrack(): Promise<void>; triggerTransition(bars: number, isSkip?: boolean): Promise<void>; completeTransition(): void;
};

// The owner's gig playlist shape: one song per UADE format, real files.
const FILES: Array<[string, string, number]> = [
  ['future-composer-1.4/anthrox.fc', 'FC', 125],
  ['fredmon/bomb jack.fred', 'Fred', 125],
  ['sidmon-2/bruno_time.sid2', 'SidMon2', 90],
  ['hippel/warp (ingame 2).hip', 'Hippel', 150],
  ['tfmx/mdat.hbtitle', 'TFMX', 125],
];

function playlist(): PlaylistTrack[] {
  return FILES.map(([file, format, bpm], i) => ({ id: `t${i}`, fileName: `/data/songs/${file}`, trackName: file.split('/').pop()!, format, bpm, duration: 120, addedAt: i }));
}

function fakeDeck(id: string) {
  let playing = id === 'A';
  return {
    id, playbackMode: 'audio' as const,
    play: async () => { playing = true; }, stop: () => { playing = false; }, isPlaying: () => playing,
    setPitch: () => {}, setKeyLock: () => {}, setEQ: () => {}, setEQKill: () => {}, setFilterPosition: () => {}, getFilterPosition: () => 0,
    setFilterResonance: () => {}, setVolume: () => {}, getVolume: () => 1, setEchoSend: () => {}, setEchoParams: () => {}, setReverbSend: () => {},
    setAudioLoop: () => {}, clearAudioLoop: () => {}, loadSong: async () => {}, clearLoadedSong: () => {}, getLoadedSong: () => null,
    loadAudioFile: async () => ({ duration: 120, sampleRate: 22050, numberOfChannels: 1, waveformPeaks: new Float32Array(4) }),
    audioPlayer: { seek: () => {}, getPosition: () => 100, getDuration: () => 120, stop: () => {} },
    replayer: { getElapsedMs: () => 100_000 },
  };
}

/** The playlist index on air, read from the deck (not from the store's pointer). */
function onAir(dj: Internals): number {
  const file = useDJStore.getState().decks[dj.activeDeck].fileName;
  return playlist().findIndex((t) => t.fileName === file);
}

describe('Auto DJ plays every playlist track once per pass', () => {
  beforeEach(async () => {
    holder.loads.length = 0;
    holder.gate = null;
    const { DJEngine } = await vi.importActual<typeof import('../DJEngine')>('../DJEngine');
    const { DJPipeline } = await vi.importActual<typeof import('../DJPipeline')>('../DJPipeline');
    holder.pipeline = Object.create(DJPipeline.prototype);
    const decks: Record<string, ReturnType<typeof fakeDeck>> = { A: fakeDeck('A'), B: fakeDeck('B') };
    holder.engine = Object.assign(Object.create(DJEngine.prototype), {
      getDeck: (id: string) => decks[id], remapInstrumentIds: () => {}, tryAutoLoadStems: async () => {}, recorder: null, _pendingTrackSource: null,
      mixer: { setCrossfader: () => {} }, setCrossfader: () => {},
    });
    const pl = useDJPlaylistStore.getState();
    const id = `once-per-pass-${Date.now()}`;
    pl.importPlaylists([{ id, name: 'uade gig', createdAt: Date.now(), updatedAt: Date.now(), tracks: playlist() }]);
    pl.setActivePlaylist(id);
    const s = useDJStore.getState();
    s.setAutoDJConfig({ shuffle: false, style: 'Club', transitionBars: 8 });
    s.setDeckState('A', { fileName: playlist()[0].fileName, isPlaying: true, detectedBPM: 125, effectiveBPM: 125, durationMs: 120_000, audioPosition: 100 });
    s.setDeckState('B', { fileName: null, isPlaying: false, trackAnalysis: null });
    s.setAutoDJEnabled(true);
    s.setAutoDJStatus('playing');
    const controller = new DJSessionController();
    setSessionController(controller);
    controller.startSession(playlist().map((track, index) => ({ index, id: track.id, name: track.trackName, artist: null, track })), 0);
    controller.onTrackStarted(0, null, { bpm: 125, key: null, energy: 0.5 });
    const dj = getAutoDJ() as unknown as Internals;
    dj.transitionCancel = null; dj.execution = null; dj.preloading = false; dj.incomingAnalysis = null; dj.transitionSweepStarted = false;
    dj.activeDeck = 'A'; dj.idleDeck = 'B'; dj.preloadedDeck = null; dj.preRenderedTrack = null; dj.plan = null;
    s.setAutoDJTrackIndices(0, (dj as unknown as { computeNextIndex(f: number, n: number): number }).computeNextIndex(0, 5));
  });
  afterEach(() => { (getAutoDJ() as unknown as Internals).stopPolling(); useDJStore.getState().setAutoDJEnabled(false); setSessionController(null); vi.restoreAllMocks(); });

  /** One automatic transition: preload (completeTransition starts the next one itself), trigger, sweep done, complete. */
  async function autoTransition(dj: Internals): Promise<void> {
    if (useDJStore.getState().autoDJStatus === 'playing') await dj.preloadNextTrack();
    await vi.waitFor(() => expect(useDJStore.getState().autoDJStatus).toBe('transition-pending'), { timeout: 3000 });
    await dj.triggerTransition(8);
    getDJEngineDeck(dj.idleDeck).play();
    getDJEngineDeck(dj.activeDeck).stop();
    dj.completeTransition();
  }
  function getDJEngineDeck(id: 'A' | 'B') {
    return (holder.engine as { getDeck(id: string): ReturnType<typeof fakeDeck> }).getDeck(id);
  }

  it('six automatic transitions over five tracks: no repeat before the wrap, deck and pointer agree', async () => {
    const dj = getAutoDJ() as unknown as Internals;
    const aired = [onAir(dj)];
    for (let i = 0; i < 6; i++) {
      await autoTransition(dj);
      aired.push(onAir(dj));
      expect(useDJStore.getState().autoDJCurrentTrackIndex).toBe(aired[aired.length - 1]);
    }
    // First pass: all five tracks, each once.
    expect(new Set(aired.slice(0, 5)).size).toBe(5);
    // Second pass starts without replaying the last track on air.
    expect(aired[5]).not.toBe(aired[4]);
    expect(aired[6]).not.toBe(aired[5]);
  }, 60_000);

  it('Mix Now brings in the next unplayed track, every press', async () => {
    const dj = getAutoDJ() as unknown as Internals;
    const aired = [onAir(dj)];
    for (let i = 0; i < 4; i++) {
      await skipAutoDJ();
      await vi.waitFor(() => expect(dj.transitionCancel).not.toBeNull(), { timeout: 3000 }); // incoming deck loaded, crossfade running
      getDJEngineDeck(dj.activeDeck).stop();
      dj.completeTransition();
      aired.push(onAir(dj));
      // Every other press finds the next track already pre-rendered (completeTransition starts the preload).
      if (i % 2 === 0) await vi.waitFor(() => expect(useDJStore.getState().autoDJStatus).toBe('transition-pending'), { timeout: 3000 });
    }
    expect(new Set(aired).size).toBe(5);
  }, 60_000);

  it('Mix Now during a slow pre-render: the late render never queues the track on air', async () => {
    const dj = getAutoDJ() as unknown as Internals;
    let release = () => {};
    holder.gate = new Promise<void>((r) => { release = r; });
    const aired = [onAir(dj)];
    const slow = dj.preloadNextTrack(); // renders the queued track, slowly
    await vi.waitFor(() => expect(useDJStore.getState().autoDJStatus).toBe('preloading'));
    await skipAutoDJ(); // nothing pre-rendered yet: Mix Now loads the queued track straight to the deck
    await vi.waitFor(() => expect(dj.transitionCancel).not.toBeNull(), { timeout: 3000 }); // incoming deck loaded, crossfade running
    getDJEngineDeck(dj.activeDeck).stop();
    dj.completeTransition(); // swaps decks and starts the next preload (also gated)
    aired.push(onAir(dj));
    holder.gate = null;
    release();
    await slow;
    await vi.waitFor(() => expect(useDJStore.getState().autoDJStatus).toBe('transition-pending'), { timeout: 3000 });
    expect(useDJStore.getState().autoDJNextTrackIndex).not.toBe(onAir(dj));
    for (let i = 0; i < 3; i++) { await autoTransition(dj); aired.push(onAir(dj)); }
    expect(new Set(aired).size).toBe(5);
  }, 60_000);
});
