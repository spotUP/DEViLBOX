/**
 * DJEngine - Top-level orchestrator for DJ mode
 *
 * Creates 2 DeckEngines + DJMixerEngine and wires them together.
 * This is the main entry point for all DJ audio operations.
 */

import * as Tone from 'tone';
import { DeckEngine, type DeckId } from './DeckEngine';
import { fireScratchEffect } from './scratch/scratchActionMap';
import { DJMixerEngine, type CrossfaderCurve } from './DJMixerEngine';
import { DJCueEngine, type CueMode } from './DJCueEngine';
import { useDJStore } from '@/stores/useDJStore';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { AudioFileInfo } from './DeckAudioPlayer';
import type { DJSetRecorder } from './recording/DJSetRecorder';
import type { TrackSource } from './recording/DJSetEvent';
import { DJMicEngine } from './DJMicEngine';
import type { ChannelScopeTrack } from './channelScopeTrack';
import { setDJEngineHolder } from './DJPhase';

// Instrument ID offsets to avoid collisions with the tracker view (IDs 1-999)
// and between decks. Each deck gets a 10000-wide namespace.
const DECK_ID_OFFSETS: Record<DeckId, number> = { A: 10000, B: 20000, C: 30000 };

export class DJEngine {
  readonly deckA: DeckEngine;
  readonly deckB: DeckEngine;
  readonly deckC: DeckEngine;
  readonly mixer: DJMixerEngine;
  readonly cueEngine: DJCueEngine;

  private disposed = false;
  private _visibilityHandler: (() => void) | null = null;

  /** Active set recorder (null when not recording) */
  recorder: DJSetRecorder | null = null;

  /** Track source for the next loadToDeck/loadAudioToDeck call (set by UI before load) */
  private _pendingTrackSource: TrackSource | null = null;

  /** Microphone engine (lazy-init on first toggleMic) */
  mic: DJMicEngine | null = null;

  /** Set the track source for the next load operation (called by UI/browser before loading) */
  setTrackSource(source: TrackSource): void {
    this._pendingTrackSource = source;
  }

  /** Toggle microphone on/off. Lazy-initializes on first call. */
  async toggleMic(): Promise<boolean> {
    if (!this.mic) {
      if (!DJMicEngine.isSupported()) return false;
      this.mic = new DJMicEngine(this.mixer.samplerInput);
    }
    if (this.mic.isActive) {
      this.mic.stop();
      return false;
    } else {
      await this.mic.start();
      return true;
    }
  }

  private _unsubCrossfader: (() => void) | null = null;
  private _unsubCueMode: (() => void) | null = null;

  constructor() {
    // Create cue engine for headphone monitoring
    this.cueEngine = new DJCueEngine();

    // Create mixer first (provides the input nodes for decks)
    this.mixer = new DJMixerEngine();

    // Wire cue engine to mixer
    this.mixer.setCueEngine(this.cueEngine);
    // Speakers wait for the headphone path so cue and master stay in time.
    this.cueEngine.setMasterDelaySink((sec) => this.mixer.setCueSyncDelay(sec));

    // Tap master output into cue engine for cue mix (PFL ↔ master blend)
    this.mixer.getMasterGain().connect(this.cueEngine.getMasterTap());

    // The store's crossfader is the one source: the mixer follows it, so a
    // caller that writes only the store (sync, Auto DJ, FX pads) can never
    // leave the audible mix somewhere other than where the fader shows.
    const store = useDJStore.getState();
    this.mixer.setCurve(store.crossfaderCurve);
    this.mixer.setCrossfader(store.crossfaderPosition);
    this._unsubCrossfader = useDJStore.subscribe(
      (s) => [s.crossfaderPosition, s.crossfaderCurve] as const,
      ([position, curve]) => {
        if (curve !== this.mixer.getCurve()) this.mixer.setCurve(curve);
        if (position !== this.mixer.getCrossfader()) this.mixer.setCrossfader(position);
      },
      { equalityFn: (x, y) => x[0] === y[0] && x[1] === y[1] },
    );

    // Create decks connected to mixer inputs
    this.deckA = new DeckEngine({ id: 'A', outputNode: this.mixer.inputA });
    this.deckB = new DeckEngine({ id: 'B', outputNode: this.mixer.inputB });
    this.deckC = new DeckEngine({ id: 'C', outputNode: this.mixer.inputC });
    // Scratch gestures with crossfader windows (section 20) cut on the mixer
    // crossfader, never on the channel fader.
    for (const deck of [this.deckA, this.deckB]) {
      deck.setScratchCrossfaderSink((position) => this.mixer.setCrossfader(position));
    }
    // The tracker `Xnn` scratch effect fires the DJ FX registry (section 81).
    for (const deck of [this.deckA, this.deckB, this.deckC]) {
      deck.setScratchEffectSink((param, id) => fireScratchEffect(param, id));
    }

    // Initialize cue engine (async, but non-blocking)
    void this.cueEngine.init().catch(err => {
      console.warn('[DJEngine] Cue engine init failed:', err);
    });
    if (store.cueMode === 'split-stereo') this.applyCueMode(store.cueMode);
    this._unsubCueMode = useDJStore.subscribe((s) => s.cueMode, (mode) => this.applyCueMode(mode));

    // Tab visibility handler — resume AudioContext when user returns to tab
    // (audio worklets keep running in background, but AudioContext may suspend)
    this._visibilityHandler = () => {
      if (document.hidden) {
        console.log('[DJ] tab backgrounded');
      } else {
        if (Tone.getContext().state === 'suspended') {
          Tone.start().catch(() => {});
        }
        console.log('[DJ] tab restored, AudioContext:', Tone.getContext().state);
      }
    };
    document.addEventListener('visibilitychange', this._visibilityHandler);
  }

  // ==========================================================================
  // DECK ACCESS
  // ==========================================================================

  getDeck(id: DeckId): DeckEngine {
    switch (id) {
      case 'A': return this.deckA;
      case 'B': return this.deckB;
      case 'C': return this.deckC;
    }
  }

  // ==========================================================================
  // LOAD
  // ==========================================================================

  async loadToDeck(id: DeckId, song: TrackerSong, filename: string, bpm: number): Promise<void> {
    // Remap instrument IDs to a deck-specific range so they don't collide
    // with the main tracker view or the other deck's instruments.
    const offset = DECK_ID_OFFSETS[id];
    this.remapInstrumentIds(song, offset);

    const deck = this.getDeck(id);
    await deck.loadSong(song);

    // Record track load event
    if (this.recorder?.isRecording) {
      const source = this._pendingTrackSource ?? { type: 'local' as const, fileName: filename };
      this.recorder.recordTrackLoad(id, source, filename, song.name || filename, bpm);
      this._pendingTrackSource = null;
    }

    // Update store state
    useDJStore.getState().setDeckState(id, {
      fileName: filename,
      trackName: song.name || filename,
      detectedBPM: bpm,
      effectiveBPM: bpm,
      playbackMode: 'tracker',
      durationMs: 0,
      waveformPeaks: null,
      totalPositions: song.songLength,
      songPos: 0,
      pattPos: 0,
      elapsedMs: 0,
    });
  }

  /**
   * Shift all instrument IDs in a song by a fixed offset.
   * Mutates the song in-place (instruments array, pattern cells, channel instrumentId).
   */
  private remapInstrumentIds(song: TrackerSong, offset: number): void {
    // Remap instrument config IDs
    for (const inst of song.instruments) {
      inst.id = inst.id + offset;
    }

    // Remap ALL pattern cell instrument references by adding the offset directly.
    // This handles instruments that exist in pattern data but not in song.instruments
    // (e.g. empty MOD instrument slots 25-31 that have no samples).
    for (const pattern of song.patterns) {
      for (const channel of pattern.channels) {
        if (channel.instrumentId && channel.instrumentId > 0) {
          channel.instrumentId = channel.instrumentId + offset;
        }
        for (const cell of channel.rows) {
          if (cell.instrument && cell.instrument > 0) {
            cell.instrument = cell.instrument + offset;
          }
        }
      }
    }
  }

  /**
   * Load an audio file (MP3, WAV, FLAC, etc.) to a deck.
   * Switches the deck to audio playback mode.
   */
  async loadAudioToDeck(id: DeckId, buffer: ArrayBuffer, filename: string, trackName?: string, bpm?: number, song?: TrackerSong, precomputedPeaks?: Float32Array): Promise<AudioFileInfo> {
    console.log(`[DJEngine] loadAudioToDeck: ${filename}, buffer size: ${buffer.byteLength} bytes`);
    const deck = this.getDeck(id);

    // If we have a TrackerSong, load it into the replayer for visual data (pattern display)
    // but use audio mode for actual playback
    if (song) {
      const offset = DECK_ID_OFFSETS[id];
      this.remapInstrumentIds(song, offset);
      await deck.loadSong(song);
    } else {
      // A track without a song must not leave the previous one behind for
      // Auto DJ's pattern-aware decisions.
      deck.clearLoadedSong();
    }

    const info = await deck.loadAudioFile(buffer, filename, precomputedPeaks);
    console.log(`[DJEngine] loadAudioFile returned: duration=${info.duration.toFixed(2)}s, sampleRate=${info.sampleRate}, channels=${info.numberOfChannels}`);
    this.afterAudioLoaded(id, info, { fileName: filename, trackName, bpm, fileBytes: buffer }, song);
    // A WAV read from a cache entry rendered before scope tracks gets its track re-rendered
    // in the background (low priority) and attached here, without reloading the audio.
    void loadChannelScopeRerender()
      .then((m) => m.requestChannelScopeRerender(buffer))
      .catch((err) => console.warn(`[DJEngine] Channel scope re-render of ${filename} failed:`, err));
    return info;
  }

  /**
   * Load a buffer another deck already decoded to a deck - a double of the
   * track it plays (plan 2026-10-11-dj-juggling, P4.2): no decode, no render,
   * the same store update as a file load. Without a song the deck keeps no
   * previous one for pattern-aware decisions.
   */
  async loadDecodedAudioToDeck(
    id: DeckId, audioBuffer: AudioBuffer,
    meta: { fileName: string; trackName?: string; bpm?: number; peaks?: Float32Array; fileBytes: ArrayBuffer | null; channelScopes?: ChannelScopeTrack; sourceWav?: ArrayBuffer | null },
    song?: TrackerSong,
  ): Promise<AudioFileInfo> {
    const deck = this.getDeck(id);
    if (song) {
      this.remapInstrumentIds(song, DECK_ID_OFFSETS[id]);
      await deck.loadSong(song);
    } else {
      deck.clearLoadedSong();
    }
    const info = await deck.loadDecodedAudio(audioBuffer, meta.fileBytes, meta.peaks, meta.channelScopes, meta.sourceWav);
    this.afterAudioLoaded(id, info, meta, song);
    return info;
  }

  /**
   * The end of a load whose song started while it rendered (growingDeckAudio.ts): the deck keeps its audio and plays
   * on. Null when the deck holds other audio by now.
   */
  completeDeckAudio(id: DeckId, audioBuffer: AudioBuffer, wav: ArrayBuffer, meta: { fileName: string; trackName?: string; peaks: Float32Array }): AudioFileInfo | null {
    const info = this.getDeck(id).completeAudio(audioBuffer, wav, meta.peaks);
    if (info) useDJStore.getState().setDeckState(id, { fileName: meta.fileName, trackName: meta.trackName || meta.fileName, waveformPeaks: meta.peaks });
    return info;
  }

  /** The tail of every audio load to a deck: the recorder, the deck's store state, cached stems. */
  private afterAudioLoaded(
    id: DeckId, info: AudioFileInfo,
    meta: { fileName: string; trackName?: string; bpm?: number; fileBytes: ArrayBuffer | null },
    song?: TrackerSong,
  ): void {
    const { fileName: filename, trackName, bpm } = meta;
    const deck = this.getDeck(id);

    // Record track load event
    if (this.recorder?.isRecording) {
      const source = this._pendingTrackSource ?? { type: 'local' as const, fileName: filename };
      this.recorder.recordTrackLoad(id, source, filename, trackName || filename, bpm || 125);
      this._pendingTrackSource = null;
    }

    // Update store state
    useDJStore.getState().setDeckState(id, {
      fileName: filename,
      trackName: trackName || filename,
      detectedBPM: bpm || 125,
      effectiveBPM: bpm || 125,
      playbackMode: 'audio',
      durationMs: info.duration * 1000,
      waveformPeaks: info.waveformPeaks,
      audioPosition: 0,
      elapsedMs: 0,
      ...(song ? { totalPositions: song.songLength, songPos: 0, pattPos: 0 } : {}),
    });

    // Auto-load cached stems if available (fire-and-forget)
    if (meta.fileBytes) void this.tryAutoLoadStems(id, deck, meta.fileBytes).catch(() => {});
  }

  /**
   * If stems for this file are already cached in IndexedDB,
   * auto-load them onto the deck (no progress bar, instant).
   */
  private async tryAutoLoadStems(deckId: DeckId, deck: DeckEngine, fileBuffer: ArrayBuffer): Promise<void> {
    const { hashFile } = await import('@/engine/dj/DJAudioCache');
    const { DemucsEngine } = await import('@/engine/demucs/DemucsEngine');
    const hash = await hashFile(fileBuffer);
    const demucs = DemucsEngine.getInstance();
    const hasCached = await demucs.hasCachedStems(hash);
    if (!hasCached) return;

    const stems = await demucs.loadCachedStems(hash);
    if (!stems) return;

    const audioBuffer = deck.audioPlayer.getAudioBuffer();
    const sampleRate = audioBuffer?.sampleRate ?? 44100;
    await deck.loadStems(stems, sampleRate);
    // Compute per-stem waveform peaks for visualization
    const stemPeaks = deck.stemPlayer.computeStemPeaks();
    useDJStore.getState().setDeckState(deckId, { stemWaveformPeaks: stemPeaks });
    console.log(`[DJEngine] Auto-loaded cached stems for deck ${deckId}`);
  }

  // ==========================================================================
  // CROSSFADER SHORTCUTS
  // ==========================================================================

  setCrossfader(position: number): void {
    this.mixer.setCrossfader(position);
  }

  setCrossfaderCurve(curve: CrossfaderCurve): void {
    this.mixer.setCurve(curve);
  }

  // ==========================================================================
  // KILL ALL — Emergency stop
  // ==========================================================================

  killAll(): void {
    this.deckA.stop();
    this.deckB.stop();
    this.deckC.stop();
    useDJStore.getState().setCrossfader(0.5);
  }

  // ==========================================================================
  // CLEANUP
  // ==========================================================================

  /** Split output on: main left, cue right on one output. Off: the chosen headphone device plays the cue again. */
  private applyCueMode(mode: CueMode): void {
    const split = mode === 'split-stereo';
    this.cueEngine.setSplitStereo(split, this.mixer.getOutputNode());
    if (!split) void this.cueEngine.setCueDevice(useDJStore.getState().cueDeviceId);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this._unsubCrossfader?.();
    this._unsubCrossfader = null;
    this._unsubCueMode?.();
    this._unsubCueMode = null;

    if (this._visibilityHandler) {
      document.removeEventListener('visibilitychange', this._visibilityHandler);
      this._visibilityHandler = null;
    }
    this.deckA.dispose();
    this.deckB.dispose();
    this.deckC.dispose();
    this.mixer.dispose();
    this.cueEngine.dispose();
  }
}

// ============================================================================
// SINGLETON (separate from TrackerReplayer singleton)
// ============================================================================

let channelScopeRerenderModule: Promise<typeof import('./DJChannelScopeRerender')> | null = null;

/**
 * The background scope re-render module (DJChannelScopeRerender), imported
 * ONCE: every deck load and the DJ view share that one import. A second
 * import() issued while the first is still evaluating the module is not safe:
 * Vite's module runner (vitest) treats the module as part of an import cycle
 * and hands it the half-evaluated module - "Cannot access 'renders' before
 * initialization" on the second deck of two quick loads (CI run 38186067547).
 * A failed import is forgotten so the next load retries it.
 */
export function loadChannelScopeRerender(): Promise<typeof import('./DJChannelScopeRerender')> {
  channelScopeRerenderModule ??= import('./DJChannelScopeRerender').catch((err: unknown) => {
    channelScopeRerenderModule = null;
    throw err;
  });
  return channelScopeRerenderModule;
}

let djEngineInstance: DJEngine | null = null;

export function getDJEngine(): DJEngine {
  if (!djEngineInstance) {
    djEngineInstance = new DJEngine();
    setDJEngineHolder(djEngineInstance);
  }
  return djEngineInstance;
}

/** Returns the existing DJEngine instance or null (does NOT create one). */
export function getDJEngineIfActive(): DJEngine | null {
  return djEngineInstance;
}

export function disposeDJEngine(): void {
  if (djEngineInstance) {
    djEngineInstance.dispose();
    djEngineInstance = null;
    setDJEngineHolder(null);
  }
}
