/**
 * DJPipeline — Orchestrator for background rendering + analysis
 *
 * Manages a priority queue of render + analysis tasks using dedicated
 * Web Workers for both rendering (UADE/libopenmpt) and analysis (essentia.js).
 * Never blocks the audio thread or UI.
 *
 * Pipeline per task:
 *   1. Render tracker file → stereo PCM (DJRenderWorker)
 *   2. Encode PCM → WAV for storage
 *   3. Cache WAV + basic waveform peaks (DJAudioCache)
 *   4. Analyze PCM → BPM, beats, key, frequency peaks (DJAnalysisWorker)
 *   5. Persist analysis results (DJAudioCache.updateCacheAnalysis)
 *   6. Update deck state in store (useDJStore)
 *
 * @module DJPipeline
 */

import { getCachedAudio, cacheAudio, updateCacheAnalysis, hashFile, setCacheChannelScopes, renderCacheKey, sidRenderOverrides } from './DJAudioCache';
import { resolveRenderPlayer } from './djRenderEngine';
import type { SidForcedPlayback } from '@/lib/sid/SIDHeaderParser';
import type { CachedAudio } from './DJAudioCache';
import { lookupServerAnalysis, storeServerAnalysis, type ServerAnalysis } from '@/lib/analysisCache';
import { useDJStore, type DeckState } from '@/stores/useDJStore';
import { notify } from '@/stores/useNotificationStore';
import type { DeckId } from './DeckEngine';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { getDJEngineIfActive, type DJEngine } from './DJEngine';
import { autoMatchOnLoad, pitchedBpm } from './DJAutoSync';
import type { ExtendedAnalysis } from './autodj/types';
import { buildDJTrackAnalysis, DJ_AUDIO_ANALYSIS_VERSION, playlistMetaFromSummary, summarizeTrack } from './autodj/trackAnalysis';
import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';
import { EXTENDED_ANALYSIS_VERSION } from './autodj/activityTimelines';
import { DemucsEngine } from '@engine/demucs/DemucsEngine';
import { attachChannelScopes, type ChannelScopeTrack } from './channelScopeTrack';
import { isDevilboxSong, renderDeckSong, renderTimeoutMs } from './DJSongRender';
import { GrowingDeckAudio, deckCanPlay, holdAtRenderEdge, sourceHearsLaterWrites } from './growingDeckAudio';
import { DeckLoadSuperseded } from './DeckAudioPlayer';
import { songRowTimeline } from './songRowTimeline';
import type { StemResult } from '@engine/demucs/types';

// ── Auto-gain ────────────────────────────────────────────────────────────────

/**
 * A deck plays a song at the level the same song has in the tracker view
 * (owner decision 2026-10-11, "match tracker level"). The tracker applies no
 * per-song loudness normalisation: the sample and synth bus gains are manual
 * (0 dB by default), the optional bus auto-gain only balances the sample bus
 * against the synth bus, and the master volume defaults to 0 dB. So the
 * matching trim is 0 dB for every track, measured or not - the deck plays the
 * rendered song as rendered, and the deck limiter only catches overs.
 *
 * The old policy pushed every track to -6 dB RMS (+8 dB for a typical module
 * at -14 dB RMS), which put a crest-12 dB track's peaks ~6 dB over the deck
 * limiter: continuous limiting, a pumping kick, the DJ view sounding
 * processed next to the tracker view. Before that, an unmeasured track got
 * +9 dB. The arguments stay so every caller keeps one policy function.
 */
export function computeAutoTrim(_rmsDb: number, _peakDb: number): number {
  return 0;
}

// ── Types ────────────────────────────────────────────────────────────────────

/** What the render worker returns: the stereo mix and, where the engine has a per-channel tap, each channel's signal. */
interface RenderOutput {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  duration: number;
  channelScopes?: ChannelScopeTrack;
  /** A SID render's player call rate (sidPlayerClock.ts). */
  playerCallHz?: number;
  onDeck?: DeckHoldsRender;
}

/** A render whose song started on a deck before it ended: that deck holds all of it in `buffer`. */
export interface DeckHoldsRender {
  deckId: DeckId;
  buffer: AudioBuffer;
  /** The deck's fileName at the start: another one means the deck moved on. */
  fileName: string | null;
}

/** The rate a DEViLBOX song is rendered at. */
const SONG_RENDER_RATE = 48000;

/** A scope re-render must be this close in length to the cached WAV for its track to line up with it. */
const SCOPE_RERENDER_DURATION_TOLERANCE_SEC = 0.5;

const deckFileNameOf = (deckId: DeckId): string | null => useDJStore.getState().decks[deckId].fileName;

/** A background render (scope re-render, playlist analysis, precache) was cut short so a load could start; it is re-queued, not failed. */
class BackgroundRenderPreempted extends Error {
  constructor() { super('Background render preempted'); }
}

export type TaskPriority = 'high' | 'normal' | 'low';

export interface PipelineTask {
  id: string;
  fileBuffer: ArrayBuffer;
  filename: string;
  deckId?: DeckId;         // If associated with a specific deck
  /** The deck's fileName when the load was asked for: another one later means the deck moved on. */
  deckFileName?: string | null;
  /** Other decks that wait for this render, with their fileName when they asked. */
  alsoFor?: Map<DeckId, string | null | undefined>;
  /** Background work asked for this render before a deck did. */
  alsoForBackground?: boolean;
  priority: TaskPriority;
  subsong?: number;
  /** If true, skip render and go straight to analysis (audio already cached) */
  analysisOnly?: boolean;
  /** Pre-existing PCM data (skip render, just analyze + optionally cache) */
  pcmLeft?: Float32Array;
  pcmRight?: Float32Array;
  sampleRate?: number;
  /** The player call rate the cached render recorded (a SID), carried to its analysis. */
  playerCallHz?: number;
  /** Pre-existing WAV data (skip render, just load + analyze) */
  wavData?: ArrayBuffer;
  duration?: number;
  /** Max render duration in seconds (default: 600). Use shorter for analysis-only batch. */
  maxRenderSeconds?: number;
  /**
   * Optional companion files forwarded to the render worker for multi-file
   * formats like TFMX (mdat.<song> needs smpl.<song>). Without these, UADE
   * fails with "uade_request_amiga_file: file not found" and returns -1.
   */
  companions?: Array<{ filename: string; buffer: ArrayBuffer }>;
  /**
   * Render only to read the per-channel scope track and store it on the
   * existing cache entry (old-shape entries rendered before scope tracks).
   * No WAV is encoded, no analysis runs, the cached audio and analysis are
   * untouched, and nothing is applied to a deck: the caller attaches the
   * track. `expectedDuration` is the cached WAV's length; a render of a
   * different length cannot line up with it and is discarded.
   */
  scopesOnly?: { expectedDuration: number };
  /**
   * A SID: the chip model / clock SID Settings force on this render ({} = the header's), taken when
   * the task is queued - the render, its cache entry and its analysis all carry the same one.
   */
  sid?: SidForcedPlayback;
  /**
   * The nuade player that renders this file (the engine choice resolved on the main thread, once, when the task is
   * queued: nuadeRouting.nuadePlayerFor); null = not nuade. The worker never resolves a choice itself.
   */
  nuadePlayerId?: string | null;
  /**
   * The server's answer for this file when the caller already asked (null = it had none, or did not answer in time):
   * the task then does not ask again. undefined = not asked; the task asks once.
   */
  serverAnalysis?: ServerAnalysis | null;
}

interface QueueEntry {
  task: PipelineTask;
  resolve: (result: PipelineResult) => void;
  reject: (error: Error) => void;
}

export interface PipelineResult {
  onDeck?: DeckHoldsRender;
  wavData: ArrayBuffer;
  duration: number;
  sampleRate: number;
  waveformPeaks: Float32Array;
  stems?: StemResult;
  /** scopesOnly tasks: the scope track rendered (and stored on the cache entry); wavData is empty then. */
  channelScopes?: ChannelScopeTrack;
  /** Why `analysis` is null: the audio is usable, the analysis failed. */
  analysisError?: string;
  analysis: {
    bpm: number;
    bpmConfidence: number;
    beats: number[];
    downbeats: number[];
    timeSignature: number;
    musicalKey: string;
    keyConfidence: number;
    frequencyPeaks: number[][];
    rmsDb: number;
    peakDb: number;
    genre: {
      primary: string;
      subgenre: string;
      confidence: number;
      mood: string;
      energy: number;
      danceability: number;
    };
    /** Auto DJ extended analysis (activity timelines, loudness set, spectral, chroma); null for legacy entries. */
    extended?: ExtendedAnalysis | null;
    /** A SID's player call rate from its render (sidPlayerClock.ts): its beat grid is whole calls per beat. */
    playerCallHz?: number;
  } | null;
}

/**
 * The analysis a fully analysed cache entry stands for, in the shape the
 * pipeline returns for a fresh analysis. Null when the entry was never
 * analysed (no beat grid or no BPM). One mapping for the cache-hit return of
 * loadOrEnqueue and for Auto DJ's pre-rendered load.
 */
/**
 * The cached loudness. Entries written before the analysis update stored
 * rmsDb/peakDb have none of their own; their extended analysis carries the
 * same measurement (mean-square RMS and peak of the mono render), so that is
 * read instead of reporting the track as unmeasured.
 */
export function cachedLoudness(cached: CachedAudio): { rmsDb: number; peakDb: number } {
  return {
    rmsDb: cached.rmsDb ?? cached.extended?.loudness.integratedDb ?? -100,
    peakDb: cached.peakDb ?? cached.extended?.loudness.peakDb ?? -100,
  };
}

export function analysisFromCachedAudio(cached: CachedAudio): PipelineResult['analysis'] {
  if (!cached.beatGrid || !cached.bpm) return null;
  const { rmsDb, peakDb } = cachedLoudness(cached);
  return {
    bpm: cached.bpm,
    bpmConfidence: cached.bpmConfidence ?? 0,
    beats: cached.beatGrid.beats ?? [],
    downbeats: cached.beatGrid.downbeats ?? [],
    timeSignature: cached.beatGrid.timeSignature ?? 4,
    musicalKey: cached.musicalKey ?? 'Unknown',
    keyConfidence: cached.keyConfidence ?? 0,
    frequencyPeaks: cached.frequencyPeaks ?? [],
    rmsDb,
    peakDb,
    genre: {
      primary: cached.genrePrimary ?? 'Unknown',
      subgenre: cached.genreSubgenre ?? 'Unknown',
      confidence: cached.genreConfidence ?? 0,
      mood: cached.mood ?? 'Unknown',
      energy: cached.energy ?? 0.5,
      danceability: cached.danceability ?? 0.5,
    },
    extended: cached.extended ?? null,
    playerCallHz: cached.playerCallHz ?? undefined,
  };
}

/** A cache entry is fully analysed when it has the beat grid AND the current extended analysis. */
export function isCacheFullyAnalyzed(cached: CachedAudio): boolean {
  return !!cached.beatGrid && !!cached.bpm && (cached.analysisVersion ?? 1) >= DJ_AUDIO_ANALYSIS_VERSION && !!cached.extended;
}

// ── Server analysis (shared across browsers, keyed by the file's SHA-256) ────

/** The server row carries a usable base analysis (tempo and a beat grid). */
export function isServerAnalysisUsable(s: ServerAnalysis | null | undefined): s is ServerAnalysis {
  return !!s && s.bpm > 0 && s.beats.length > 0;
}

/**
 * The server row also carries the current Auto DJ extended analysis: nothing is left to compute.
 * A row without it, or with an older one, is a partial hit: only the extended analysis is.
 */
export function isServerAnalysisFull(s: ServerAnalysis | null | undefined): s is ServerAnalysis & { extended: ExtendedAnalysis } {
  return isServerAnalysisUsable(s) && !!s.extended && s.extended.version >= EXTENDED_ANALYSIS_VERSION;
}

/** The server keys on the file alone: a forced chip model or clock is another render, so it neither reads nor writes the server's analysis. */
export function sharesServerAnalysis(sid: SidForcedPlayback | undefined): boolean {
  return !sid?.chipModel && !sid?.clock;
}

/** A server row in the shape the pipeline returns for a fresh analysis. */
export function analysisFromServer(s: ServerAnalysis): NonNullable<PipelineResult['analysis']> {
  return {
    bpm: s.bpm,
    bpmConfidence: s.bpmConfidence,
    beats: s.beats,
    downbeats: s.downbeats,
    timeSignature: s.timeSignature,
    musicalKey: s.musicalKey,
    keyConfidence: s.keyConfidence,
    frequencyPeaks: s.frequencyPeaks,
    rmsDb: s.rmsDb,
    peakDb: s.peakDb,
    genre: {
      primary: s.genrePrimary,
      subgenre: s.genreSubgenre,
      confidence: s.genreConfidence,
      mood: s.mood,
      energy: s.energy,
      danceability: s.danceability,
    },
    extended: isServerAnalysisFull(s) ? s.extended : null,
  };
}

/** What a finished analysis writes to its local cache entry: one mapping for a fresh, a server and a partial analysis. */
export function analysisCacheFields(analysis: NonNullable<PipelineResult['analysis']>): Parameters<typeof updateCacheAnalysis>[1] {
  return {
    beatGrid: {
      beats: analysis.beats,
      downbeats: analysis.downbeats,
      bpm: analysis.bpm,
      timeSignature: analysis.timeSignature,
    },
    bpm: analysis.bpm,
    bpmConfidence: analysis.bpmConfidence,
    musicalKey: analysis.musicalKey,
    keyConfidence: analysis.keyConfidence,
    frequencyPeaks: analysis.frequencyPeaks,
    // The loudness the trim is computed from: without it every later
    // cache hit read -100 dB and got the unanalysed trim.
    rmsDb: analysis.rmsDb,
    peakDb: analysis.peakDb,
    analysisVersion: analysis.extended ? DJ_AUDIO_ANALYSIS_VERSION : 1,
    extended: analysis.extended ?? undefined,
    genrePrimary: analysis.genre.primary,
    genreSubgenre: analysis.genre.subgenre,
    genreConfidence: analysis.genre.confidence,
    mood: analysis.genre.mood,
    energy: analysis.genre.energy,
    danceability: analysis.genre.danceability,
  };
}

// ── WAV Encoder ──────────────────────────────────────────────────────────────

/**
 * Encode stereo Float32 PCM → stereo 16-bit WAV ArrayBuffer.
 * Stereo output preserves spatial information for hard-panned tracker content
 * and is required for accurate Demucs stem separation.
 */
function encodePCMToWAV(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): ArrayBuffer {
  const numChannels = 2; // Stereo — preserves spatial info for stem separation
  const bitsPerSample = 16;
  const numSamples = left.length;
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const bufferSize = 44 + dataSize;
  const buffer = new ArrayBuffer(bufferSize);
  const view = new DataView(buffer);

  // RIFF header
  writeString(view, 0, 'RIFF');
  view.setUint32(4, bufferSize - 8, true);
  writeString(view, 8, 'WAVE');

  // fmt chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);              // chunk size
  view.setUint16(20, 1, true);               // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);

  // data chunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // Interleaved stereo: L0 R0 L1 R1 ...
  const hasRight = right !== left && right.length === left.length;
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const sL = Math.max(-1, Math.min(1, left[i]));
    view.setInt16(offset, sL < 0 ? sL * 0x8000 : sL * 0x7FFF, true);
    offset += 2;
    const sR = hasRight ? Math.max(-1, Math.min(1, right[i])) : sL;
    view.setInt16(offset, sR < 0 ? sR * 0x8000 : sR * 0x7FFF, true);
    offset += 2;
  }

  return buffer;
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Compute waveform overview peaks from stereo PCM.
 */
function computeWaveformFromPCM(
  left: Float32Array,
  right: Float32Array,
  numBins: number,
): Float32Array {
  const peaks = new Float32Array(numBins);
  const samplesPerBin = Math.floor(left.length / numBins);
  if (samplesPerBin < 1) return peaks;

  for (let bin = 0; bin < numBins; bin++) {
    const start = bin * samplesPerBin;
    const end = Math.min(start + samplesPerBin, left.length);
    let maxAmp = 0;
    for (let i = start; i < end; i++) {
      const sample = (Math.abs(left[i]) + Math.abs(right[i])) * 0.5;
      if (sample > maxAmp) maxAmp = sample;
    }
    peaks[bin] = maxAmp;
  }
  return peaks;
}

// ── Singleton Pipeline ───────────────────────────────────────────────────────

let instance: DJPipeline | null = null;

export function getDJPipeline(): DJPipeline {
  if (!instance) {
    instance = new DJPipeline();
  }
  return instance;
}

export function disposeDJPipeline(): void {
  if (instance) {
    instance.dispose();
    instance = null;
  }
}

// ── Pipeline Class ───────────────────────────────────────────────────────────

export class DJPipeline {
  private renderWorker: Worker | null = null;
  private analysisWorker: Worker | null = null;

  /** When true, stem separation runs after analysis (opt-in) */
  private stemSeparationEnabled = false;

  private queue: QueueEntry[] = [];
  private processing = false;
  private currentTaskId: string | null = null;
  /** What the running task is, for preemption: a scope re-render, another LOW-priority task, or a load (null). */
  private currentBackground: 'scopes' | 'low' | null = null;
  private currentDeckId: DeckId | null = null;
  /** Ends the .dbx render in flight (its hidden page goes with it). */
  private songRender: AbortController | null = null;
  private disposed = false;

  // Pending render/analysis callbacks keyed by task id
  private renderCallbacks = new Map<string, {
    resolve: (data: RenderOutput) => void;
    reject: (err: Error) => void;
  }>();

  private analysisCallbacks = new Map<string, {
    resolve: (result: PipelineResult['analysis']) => void;
    reject: (err: Error) => void;
  }>();

  private extendedCallbacks = new Map<string, {
    resolve: (result: ExtendedAnalysis) => void;
    reject: (err: Error) => void;
  }>();

  // In-flight render dedup: hash → promise (prevents re-rendering the same file concurrently)
  private inflight = new Map<string, { task: PipelineTask; promise: Promise<PipelineResult> }>();

  constructor() {
    this.initWorkers();
  }

  // ── Worker Lifecycle ─────────────────────────────────────────────────────

  private initWorkers(): void {
    this.spawnRenderWorker();
    this.spawnAnalysisWorker();
  }

  /**
   * (Re)spawn the render worker. Called at init and after a worker crash so
   * the pipeline can recover without an app restart — otherwise a single
   * worker error would leave every subsequent task hanging on a dead Worker.
   */
  private spawnRenderWorker(): void {
    try { this.renderWorker?.terminate(); } catch { /* already terminated */ }
    const worker = new Worker(
      new URL('@/workers/dj-render.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onmessage = (e) => this.handleRenderMessage(e);
    worker.onerror = (e) => {
      console.error('[DJPipeline] Render worker error:', e);
      for (const [, cb] of this.renderCallbacks) {
        cb.reject(new Error('Render worker crashed: ' + e.message));
      }
      this.renderCallbacks.clear();
      // Respawn so the next enqueue doesn't hang on a dead worker.
      this.spawnRenderWorker();
    };
    worker.postMessage({ type: 'init' });
    this.renderWorker = worker;
  }

  private spawnAnalysisWorker(): void {
    try { this.analysisWorker?.terminate(); } catch { /* already terminated */ }
    const worker = new Worker(
      new URL('@/workers/dj-analysis.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onmessage = (e) => this.handleAnalysisMessage(e);
    worker.onerror = (e) => {
      console.error('[DJPipeline] Analysis worker error:', e);
      for (const [, cb] of this.analysisCallbacks) {
        cb.reject(new Error('Analysis worker crashed: ' + e.message));
      }
      this.analysisCallbacks.clear();
      for (const [, cb] of this.extendedCallbacks) {
        cb.reject(new Error('Analysis worker crashed: ' + e.message));
      }
      this.extendedCallbacks.clear();
      this.spawnAnalysisWorker();
    };
    worker.postMessage({ type: 'init' });
    this.analysisWorker = worker;
  }

  private handleRenderMessage(e: MessageEvent): void {
    const msg = e.data;
    switch (msg.type) {
      case 'ready':
        console.log('[DJPipeline] Render worker ready');
        break;

      case 'renderProgress': {
        const { id, progress } = msg;
        if (id === this.currentTaskId) {
          this.updateDeckAnalysisState(id, 'rendering', this.currentDeckId);
        }
        // Scale render progress to 0-50% of total pipeline
        this.emitTaskProgress(id, progress * 0.5);
        break;
      }

      case 'renderComplete': {
        const { id, left, right, sampleRate, duration, channelScopes, playerCallHz } = msg;
        const cb = this.renderCallbacks.get(id);
        if (cb) {
          this.renderCallbacks.delete(id);
          cb.resolve({ left, right, sampleRate, duration, channelScopes, playerCallHz });
        }
        break;
      }

      case 'renderError': {
        const { id, error } = msg;
        const cb = this.renderCallbacks.get(id);
        if (cb) {
          this.renderCallbacks.delete(id);
          cb.reject(new Error(error));
        }
        break;
      }
    }
  }

  private handleAnalysisMessage(e: MessageEvent): void {
    const msg = e.data;
    switch (msg.type) {
      case 'ready':
        console.log('[DJPipeline] Analysis worker ready');
        break;

      case 'analysisProgress': {
        const { id, progress } = msg;
        // Scale analysis progress to 50-100% of total pipeline
        this.emitTaskProgress(id, 50 + progress * 0.5);
        break;
      }

      case 'analysisComplete': {
        const { id, result } = msg;
        const cb = this.analysisCallbacks.get(id);
        if (cb) {
          this.analysisCallbacks.delete(id);
          cb.resolve(result);
        }
        break;
      }

      case 'extendedComplete': {
        const cb = this.extendedCallbacks.get(msg.id);
        if (cb) {
          this.extendedCallbacks.delete(msg.id);
          cb.resolve(msg.extended);
        }
        break;
      }

      case 'extendedError': {
        const cb = this.extendedCallbacks.get(msg.id);
        if (cb) {
          this.extendedCallbacks.delete(msg.id);
          cb.reject(new Error(msg.error));
        }
        break;
      }

      case 'analysisError': {
        const { id, error } = msg;
        const cb = this.analysisCallbacks.get(id);
        if (cb) {
          this.analysisCallbacks.delete(id);
          cb.reject(new Error(error));
        }
        break;
      }
    }
  }

  // ── Public API ───────────────────────────────────────────────────────────

  /**
   * Enqueue a file for render + analysis.
   * Returns a promise that resolves when the full pipeline completes.
   */
  async enqueue(task: PipelineTask): Promise<PipelineResult> {
    task.sid ??= sidRenderOverrides(task.fileBuffer);
    if (task.nuadePlayerId === undefined) task.nuadePlayerId = await resolveRenderPlayer(await hashFile(task.fileBuffer), task.filename, task.fileBuffer);
    return new Promise((resolve, reject) => {
      const entry: QueueEntry = { task, resolve, reject };

      // Insert by priority
      const priorityOrder: Record<TaskPriority, number> = { high: 0, normal: 1, low: 2 };
      const insertIdx = this.queue.findIndex(
        (q) => priorityOrder[q.task.priority] > priorityOrder[task.priority],
      );

      if (insertIdx === -1) {
        this.queue.push(entry);
      } else {
        this.queue.splice(insertIdx, 0, entry);
      }

      // Update store with queue size
      this.updateStoreQueue();

      // If deck is specified, mark it as pending
      if (task.deckId) {
        useDJStore.getState().setDeckState(task.deckId, {
          analysisState: 'pending',
        });
      }

      // A load never waits behind a background render (scope re-render, playlist
      // analysis, precache): cut the running one short (it goes back to the end of the queue).
      this.preemptBackgroundRender(task);

      // Kick the processor
      void this.processNext();
    });
  }

  /**
   * Convenience: enqueue render + analysis for a tracker file.
   */
  async renderAndAnalyze(
    fileBuffer: ArrayBuffer,
    filename: string,
    deckId?: DeckId,
    priority: TaskPriority = 'normal',
    companions?: Array<{ filename: string; buffer: ArrayBuffer }>,
    maxRenderSeconds?: number,
  ): Promise<PipelineResult> {
    return this.enqueue({ id: this.renderTaskId(filename), fileBuffer, filename, deckId, deckFileName: deckId && deckFileNameOf(deckId), priority, companions, maxRenderSeconds });
  }

  private renderTaskId(filename: string): string {
    return `${filename}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  }

  /**
   * Re-render an old-shape cache entry's source at LOW priority for its scope
   * track only (see PipelineTask.scopesOnly). Resolves with the track stored
   * on the entry, or undefined when the render had no per-channel tap or did
   * not match the cached audio's length.
   */
  async renderChannelScopes(
    source: ArrayBuffer,
    filename: string,
    expectedDuration: number,
    companions?: Array<{ filename: string; buffer: ArrayBuffer }>,
    /** The SID Settings the cached audio was rendered with (DJAudioCache.sidOverridesOfKey of its key). */
    sid?: SidForcedPlayback,
    /** The nuade player the cached audio was rendered with (djRenderEngine.nuadePlayerOfKey of its key), null = another engine. */
    nuadePlayerId?: string | null,
  ): Promise<ChannelScopeTrack | undefined> {
    const id = `scopes-${filename}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const result = await this.enqueue({
      id, fileBuffer: source, filename, priority: 'low', companions, scopesOnly: { expectedDuration }, sid, nuadePlayerId,
    });
    return result.channelScopes;
  }

  /**
   * Convenience: analyze already-rendered PCM (e.g., from an existing cache entry that
   * was rendered before analysis was implemented).
   */
  async analyzeOnly(
    fileBuffer: ArrayBuffer,
    filename: string,
    pcmLeft: Float32Array,
    pcmRight: Float32Array,
    sampleRate: number,
    deckId?: DeckId,
    priority: TaskPriority = 'normal',
    playerCallHz?: number,
    serverAnalysis?: ServerAnalysis | null,
  ): Promise<PipelineResult> {
    const id = `analyze-${filename}-${Date.now()}`;
    return this.enqueue({
      id,
      fileBuffer,
      filename,
      deckId,
      priority,
      analysisOnly: true,
      pcmLeft,
      pcmRight,
      sampleRate,
      playerCallHz,
      serverAnalysis,
    });
  }

  /**
   * Enable or disable automatic stem separation in the pipeline.
   * When enabled, tracks are separated into stems (drums, bass, other, vocals)
   * after analysis completes. Results are cached in IndexedDB.
   */
  setStemSeparation(enabled: boolean): void {
    this.stemSeparationEnabled = enabled;
    console.log(`[DJPipeline] Stem separation ${enabled ? 'enabled' : 'disabled'}`);
  }

  get isStemSeparationEnabled(): boolean {
    return this.stemSeparationEnabled;
  }

  /**
   * Check cache and return if fully analyzed; otherwise enqueue.
   * Designed to be the primary entry point for file loading.
   */
  async loadOrEnqueue(
    fileBuffer: ArrayBuffer,
    filename: string,
    deckId?: DeckId,
    priority: TaskPriority = 'high',
    companions?: Array<{ filename: string; buffer: ArrayBuffer }>,
    maxRenderSeconds?: number,
  ): Promise<PipelineResult> {
    // Read before the first await: a later load may name the deck meanwhile.
    const deckFileName = deckId && deckFileNameOf(deckId);
    // A .dbx renders for minutes: its result must not land on a deck that moved on.
    const stillWanted = (result: PipelineResult): PipelineResult => {
      if (deckId && isDevilboxSong(filename) && deckFileNameOf(deckId) !== deckFileName) throw new DeckLoadSuperseded(filename);
      return result;
    };
    // Check cache. A preview render (capped) serves only a preview request;
    // a deck load gets the whole song, rendered now if the cache has a preview.
    const preview = maxRenderSeconds !== undefined;
    // The engine this file renders on under the current settings: part of its cache key, so a switch re-renders.
    await resolveRenderPlayer(await hashFile(fileBuffer), filename, fileBuffer);
    const cached = await getCachedAudio(fileBuffer, { allowPreview: preview });
    if (cached && isCacheFullyAnalyzed(cached) && cached.audioData.byteLength > 0) {
      // Fully cached + analyzed — return immediately
      console.log(`[DJPipeline] Full cache hit for ${filename}`);

      // The deck's analysis, tempo and grid in one write - the same call every
      // load ends with (never the cached grid alone: its BPM is the audio
      // reading, the deck's tempo is the track analysis', DECK-BPM-TWO-VALUES).
      const cachedAnalysis = analysisFromCachedAudio(cached);
      if (deckId) this.applyAnalysisToDeck(deckId, cachedAnalysis);

      return {
        wavData: cached.audioData,
        duration: cached.duration,
        sampleRate: cached.sampleRate,
        waveformPeaks: new Float32Array(cached.waveformPeaks),
        analysis: cachedAnalysis,
      };
    }

    // The server's answer, asked once per load and passed down: a task never asks again.
    let serverAnalysis: ServerAnalysis | null | undefined;
    if (cached && !isCacheFullyAnalyzed(cached)) {
      // Audio cached but not (fully) analysed - never analysed, or analysed before the
      // Auto DJ extended analysis existed. The server may hold the analysis another
      // browser made: a full row is adopted as it is; a base-only row leaves just the
      // extended analysis to compute (executeTask). A source-only entry (a stub, or a
      // preview a deck may not play) holds no audio to analyse: it renders below.
      const hash = await hashFile(fileBuffer);
      serverAnalysis = cached.audioData.byteLength === 0 || !sharesServerAnalysis(sidRenderOverrides(fileBuffer)) ? undefined : await lookupServerAnalysis(hash);

      if (isServerAnalysisFull(serverAnalysis)) {
        console.log(`[DJPipeline] Server analysis cache hit for ${filename}`);
        const analysis = analysisFromServer(serverAnalysis);
        await updateCacheAnalysis(fileBuffer, analysisCacheFields(analysis));
        if (deckId) this.applyAnalysisToDeck(deckId, analysis);
        return {
          wavData: cached.audioData,
          duration: cached.duration,
          sampleRate: cached.sampleRate,
          waveformPeaks: new Float32Array(cached.waveformPeaks),
          analysis,
        };
      }

      // No full server analysis — analyse here (a base-only server row leaves just the extended analysis).
      // cacheSourceFile stores a stub entry with audioData.byteLength === 0
      // (only sourceData is populated). Attempting decodeAudioData on the
      // stub throws EncodingError; skip straight to re-render in that case.
      console.log(`[DJPipeline] Cached but unanalyzed: ${filename}`);
      if (cached.audioData.byteLength > 0) {
        try {
          const audioCtx = new OfflineAudioContext(2, 1, 44100);
          const decoded = await audioCtx.decodeAudioData(cached.audioData.slice(0));
          const left = decoded.getChannelData(0);
          const right = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : left;
          return this.analyzeOnly(fileBuffer, filename, left, right, decoded.sampleRate, deckId, priority, cached.playerCallHz ?? undefined, serverAnalysis);
        } catch (err) {
          console.warn(`[DJPipeline] Failed to decode cached audio for analysis, re-rendering: ${filename}`, err);
          // Fall through to full render
        }
      }
    }

    // No local audio cache at all — check server for analysis before full render
    // (analysis will be applied after render completes)
    // One render per source and SID Settings: a forced chip model / clock is another render.
    const hash = await renderCacheKey(fileBuffer);
    // A preview request may ride a whole-song render in flight; a whole-song request never rides a preview.
    const existing = this.inflight.get(hash) ?? (preview ? this.inflight.get(`${hash}:preview`) : undefined);
    if (existing) {
      console.log(`[DJPipeline] In-flight dedup hit for ${filename} — waiting for existing render`);
      if (deckId && isDevilboxSong(filename)) this.joinSongRender(existing.task, deckId, deckFileName);
      // Background work on a deck's render still wants it when the deck moves on (dropSongRenderIfDeckMovedOn).
      else if (!deckId && existing.task.deckId) existing.task.alsoForBackground = true;
      const result = stillWanted(await existing.promise);
      /* executeTask only applies deck state to the *first* requester's deckId;
       * a second deck riding on the same render would otherwise never receive
       * beatGrid / analysisState = 'ready' and show a blank waveform. */
      if (deckId) this.applyResultToDeck(deckId, result);
      return result;
    }

    // Full render + analysis needed
    const task: PipelineTask = { id: this.renderTaskId(filename), fileBuffer, filename, deckId, deckFileName, priority, companions, maxRenderSeconds };
    const promise = this.enqueue(task);
    const inflightKey = preview ? `${hash}:preview` : hash;
    this.inflight.set(inflightKey, { task, promise });
    // Both outcomes clear the entry, and this side branch settles either way: a .finally() here
    // re-threw a failed render as a second, never-handled rejection (the unhandledrejection on a
    // timed-out 3SID render). The caller handles the failure on `promise` itself.
    const forget = (): void => { this.inflight.delete(inflightKey); };
    promise.then(forget, forget);
    return promise.then(stillWanted);
  }

  /**
   * Abort the running background render when the arriving task outranks it: a
   * scope re-render yields to any other task, a LOW-priority render (playlist
   * analysis, precache) to a normal or high one (deck loads, Auto DJ). The render
   * worker is respawned (a render cannot be interrupted any other way) and the
   * task's render promise rejects with BackgroundRenderPreempted, which processNext
   * turns into a re-queue. The analysis step after a render is not interrupted.
   */
  private preemptBackgroundRender(arriving: PipelineTask): void {
    if (!this.processing || !this.currentTaskId) return;
    const outranks = this.currentBackground === 'scopes' ? !arriving.scopesOnly
      : this.currentBackground === 'low' && arriving.priority !== 'low';
    if (!outranks) return;
    const cb = this.renderCallbacks.get(this.currentTaskId);
    if (!cb) return;
    this.renderCallbacks.delete(this.currentTaskId);
    cb.reject(new BackgroundRenderPreempted());
    this.spawnRenderWorker();
  }

  /**
   * A deck asks for a .dbx that already renders. Background work's render becomes the deck's: first in line, with the
   * deck's progress, and heard while it renders. Another deck's render is only shared.
   */
  private joinSongRender(task: PipelineTask, deckId: DeckId, deckFileName: string | null | undefined): void {
    if (task.deckId) {
      if (task.deckId !== deckId) (task.alsoFor ??= new Map()).set(deckId, deckFileName);
      return;
    }
    Object.assign(task, { deckId, deckFileName, priority: 'high', alsoForBackground: true } satisfies Partial<PipelineTask>);
    if (this.currentTaskId === task.id) {
      this.currentBackground = null;
      this.currentDeckId = deckId;
      this.startProgressTicker(deckId);
      return;
    }
    const at = this.queue.findIndex((e) => e.task === task);
    if (at > 0) this.queue.unshift(...this.queue.splice(at, 1));
    this.preemptBackgroundRender(task);
  }

  /**
   * The deck of a running .dbx render was given another track: the render goes to another deck that waits for it, or
   * back to the background work that asked for it, or ends.
   */
  private dropSongRenderIfDeckMovedOn(task: PipelineTask): void {
    const movedOn = (deckId: DeckId, fileName: string | null | undefined): boolean =>
      deckFileNameOf(deckId) !== fileName || this.queue.some((e) => e.task.deckId === deckId);
    const { deckId } = task;
    if (!deckId || !movedOn(deckId, task.deckFileName)) return;
    const next = [...task.alsoFor ?? []].find(([id, fileName]) => !movedOn(id, fileName));
    if (next) {
      task.alsoFor?.delete(next[0]);
      Object.assign(task, { deckId: next[0], deckFileName: next[1] } satisfies Partial<PipelineTask>);
      this.currentDeckId = next[0];
      this.startProgressTicker(next[0]);
    } else if (task.alsoForBackground) {
      Object.assign(task, { deckId: undefined, priority: 'low', alsoForBackground: false } satisfies Partial<PipelineTask>);
      this.currentBackground = 'low';
      this.currentDeckId = null;
      this.stopProgressTicker();
      if (this.queue.length > 0) this.preemptBackgroundRender(this.queue[0].task);
    } else {
      this.renderCallbacks.get(task.id)?.reject(new DeckLoadSuperseded(task.filename));
    }
  }

  /** Number of queued tasks (not counting current). */
  get queueSize(): number {
    return this.queue.length;
  }

  /** Whether the pipeline is actively processing. */
  get isActive(): boolean {
    return this.processing;
  }

  /**
   * Apply a finished PipelineResult's analysis to a deck's store state.
   * Called from executeTask for the primary task deck AND from loadOrEnqueue
   * when an in-flight dedup caller attaches a second deck to the same render.
   */
  private applyResultToDeck(deckId: DeckId, result: PipelineResult): void {
    this.applyAnalysisToDeck(deckId, result.analysis);
  }

  /**
   * Put an analysis on a deck: beat grid, key, energy, genre, trim. Public so
   * a track loaded from a finished analysis (Auto DJ's pre-rendered load)
   * lands on the deck it is loaded to, not on no deck.
   */
  applyAnalysisToDeck(deckId: DeckId, analysis: PipelineResult['analysis']): void {
    if (!analysis) {
      useDJStore.getState().setDeckState(deckId, { analysisState: 'ready', trackAnalysis: null });
      return;
    }
    const autoTrimDb = computeAutoTrim(analysis.rmsDb, analysis.peakDb);
    const deckState = useDJStore.getState().decks[deckId];
    const trimGain = deckState.autoGainEnabled ? autoTrimDb : 0;
    // The unified DJTrackAnalysis (plan section 3): the canonical input to
    // every Auto DJ decision, built once per load from the pipeline analysis,
    // the extended worker data and the loaded module (tracker structure).
    let trackAnalysis: DeckState['trackAnalysis'] = null;
    try {
      let song: TrackerSong | null = null;
      try { song = getDJEngineIfActive()?.getDeck(deckId).getLoadedSong() ?? null; } catch { song = null; }
      trackAnalysis = buildDJTrackAnalysis({
        id: deckState.fileName ?? deckId,
        durationSec: deckState.durationMs > 0 ? deckState.durationMs / 1000 : 0,
        analysis,
        extended: analysis.extended ?? null,
        song,
      });
    } catch (err) {
      console.warn(`[DJPipeline] DJTrackAnalysis failed for deck ${deckId}:`, err);
    }
    // One tempo per track: the deck grid and BPM are the analysis' (the
    // module's own timing for a tracker song whose walk matches the render),
    // replacing the interim detectBPM / header value the load wrote.
    const bpm = trackAnalysis?.bpm ?? analysis.bpm;
    useDJStore.getState().setDeckState(deckId, {
      analysisState: 'ready',
      trackAnalysis,
      beatGrid: trackAnalysis
        ? {
            beats: trackAnalysis.beatGrid.beats.map((b) => b.time),
            downbeats: trackAnalysis.downbeats.bars.map((b) => b.start),
            bpm,
            timeSignature: trackAnalysis.meter.beatsPerBar,
          }
        : {
            beats: analysis.beats,
            downbeats: analysis.downbeats,
            bpm: analysis.bpm,
            timeSignature: analysis.timeSignature,
          },
      detectedBPM: bpm,
      effectiveBPM: pitchedBpm(bpm, deckState.pitchOffset),
      musicalKey: analysis.musicalKey,
      keyConfidence: analysis.keyConfidence,
      frequencyPeaks: analysis.frequencyPeaks.map(b => new Float32Array(b)),
      rmsDb: analysis.rmsDb,
      peakDb: analysis.peakDb,
      trimGain,
      genrePrimary: analysis.genre.primary,
      genreSubgenre: analysis.genre.subgenre,
      genreConfidence: analysis.genre.confidence,
      mood: analysis.genre.mood,
      energy: analysis.genre.energy,
      danceability: analysis.genre.danceability,
    });
    // One tempo per track on every load path (manual, UADE, Auto DJ's first track): the playlist row
    // takes the deck's numbers, so the set planner never reads a stale add-time BPM (DJ-K: 94 vs 140.95).
    if (trackAnalysis && deckState.fileName) {
      const pl = useDJPlaylistStore.getState();
      const tracks = pl.playlists.find((p) => p.id === pl.activePlaylistId)?.tracks ?? [];
      const summary = summarizeTrack(trackAnalysis);
      const updates = tracks.flatMap((t, index) => t.fileName === deckState.fileName ? [{ index, meta: { ...playlistMetaFromSummary(summary), djSummary: summary } }] : []);
      if (pl.activePlaylistId && updates.length) pl.batchUpdateTrackMeta(pl.activePlaylistId, updates);
    }
    autoMatchOnLoad(deckId);
  }

  /** Cancel all pending tasks (does not cancel in-progress task). */
  cancelAll(): void {
    for (const entry of this.queue) {
      entry.reject(new Error('Pipeline cancelled'));
    }
    this.queue = [];
    this.updateStoreQueue();
  }

  /** Cancel tasks for a specific deck. */
  cancelForDeck(deckId: DeckId): void {
    const removed = this.queue.filter(e => e.task.deckId === deckId);
    this.queue = this.queue.filter(e => e.task.deckId !== deckId);
    for (const entry of removed) {
      entry.reject(new Error(`Cancelled: deck ${deckId} reloaded`));
    }
    this.updateStoreQueue();
  }

  dispose(): void {
    this.stopProgressTicker();
    this.cancelAll();
    this.disposed = true;
    this.songRender?.abort(new Error('Pipeline disposed'));
    this.renderWorker?.terminate();
    this.analysisWorker?.terminate();
    this.renderWorker = null;
    this.analysisWorker = null;
  }

  // ── Internal Processing Loop ─────────────────────────────────────────────

  private async processNext(): Promise<void> {
    if (this.processing || this.queue.length === 0) return;

    this.processing = true;
    const entry = this.queue.shift()!;
    const { task, resolve, reject } = entry;
    this.currentTaskId = task.id;
    this.currentBackground = task.scopesOnly ? 'scopes' : task.priority === 'low' ? 'low' : null;
    this.currentDeckId = task.deckId ?? null;

    // Start progress interpolation ticker
    if (this.currentDeckId) {
      this.startProgressTicker(this.currentDeckId);
    }

    this.updateStoreQueue();

    try {
      /* 180s — generous enough for long UADE / SC68 tracks that can take
       * 60-120s to render fully. Previously 60s would time-out mid-render
       * and strand pending worker callbacks in their maps (leak). */
      const TASK_TIMEOUT_MS = renderTimeoutMs(task.filename, 180_000);
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<never>((_, rej) => {
        timeoutHandle = setTimeout(() => {
          // Reject any still-pending worker callbacks for this task so they
          // drain from the maps instead of leaking forever.
          const rcb = this.renderCallbacks.get(task.id);
          if (rcb) { this.renderCallbacks.delete(task.id); rcb.reject(new Error('Task timeout')); }
          const acb = this.analysisCallbacks.get(task.id);
          if (acb) { this.analysisCallbacks.delete(task.id); acb.reject(new Error('Task timeout')); }
          rej(new Error(`Task timeout after ${TASK_TIMEOUT_MS / 1000}s: ${task.filename}`));
        }, TASK_TIMEOUT_MS);
      });
      try {
        const result = await Promise.race([this.executeTask(task), timeoutPromise]);
        resolve(result);
      } finally {
        if (timeoutHandle !== null) clearTimeout(timeoutHandle);
      }
    } catch (err) {
      if (err instanceof BackgroundRenderPreempted) {
        console.log(`[DJPipeline] Background render of ${task.filename} preempted by a load; re-queued`);
        this.queue.push(entry);
        this.updateStoreQueue();
      } else if (err instanceof DeckLoadSuperseded) {
        console.log(`[DJPipeline] Render of ${task.filename} stopped: the deck was given another track`);
        reject(err);
      } else {
        console.error(`[DJPipeline] Task failed: ${task.filename}`, err);
        this.reportDeckTaskFailure(task, err);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    } finally {
      this.currentBackground = null;
      this.stopProgressTicker();
      this.processing = false;
      this.currentTaskId = null;
      this.currentDeckId = null;

      // Continue processing queue
      if (this.queue.length > 0) {
        void this.processNext();
      } else {
        // Queue drained
        useDJStore.getState().setPipelineState(0, null);
      }
    }
  }

  /**
   * A failed render or analysis for a deck, said once, here: the deck leaves its
   * 'rendering' state (its view falls back to the oscilloscope / the parsed song)
   * and the user is told. Background tasks (no deck) only log.
   */
  private reportDeckTaskFailure(task: PipelineTask, err: unknown): void {
    if (!task.deckId || this.disposed) return;
    useDJStore.getState().setDeckState(task.deckId, { analysisState: 'none' });
    notify.error(`Could not render ${task.filename}: ${err instanceof Error ? err.message : String(err)}`);
  }

  private async executeTask(task: PipelineTask): Promise<PipelineResult> {
    const startTime = performance.now();

    let left: Float32Array;
    let right: Float32Array;
    let sampleRate: number;
    let duration: number;
    let wavData: ArrayBuffer;
    let waveformPeaks: Float32Array;
    let onDeck: DeckHoldsRender | undefined;

    if (task.scopesOnly) return this.executeScopesOnly(task, task.scopesOnly.expectedDuration);
    // A SID's player call rate: from this render, or the one the cached render recorded.
    let playerCallHz = task.playerCallHz;

    if (task.analysisOnly && task.pcmLeft) {
      // Skip render — PCM already provided
      left = task.pcmLeft;
      right = task.pcmRight ?? task.pcmLeft;
      sampleRate = task.sampleRate ?? 44100;
      duration = left.length / sampleRate;

      // We still need WAV + waveform for the result
      wavData = encodePCMToWAV(left, right, sampleRate);
      waveformPeaks = computeWaveformFromPCM(left, right, 800);
    } else if (task.wavData) {
      // WAV provided, decode to PCM for analysis
      wavData = task.wavData;
      const audioCtx = new OfflineAudioContext(2, 1, 44100);
      const decoded = await audioCtx.decodeAudioData(wavData.slice(0));
      left = decoded.getChannelData(0);
      right = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : left;
      sampleRate = decoded.sampleRate;
      duration = decoded.duration;
      waveformPeaks = computeWaveformFromPCM(left, right, 800);
    } else {
      // Full render
      this.updateDeckAnalysisState(task.id, 'rendering', task.deckId);

      const renderResult = await this.doRender(task);
      left = renderResult.left;
      right = renderResult.right;
      sampleRate = renderResult.sampleRate;
      duration = renderResult.duration;
      playerCallHz = renderResult.playerCallHz;
      onDeck = renderResult.onDeck;

      // Encode to WAV
      this.emitTaskProgress(task.id, 48);
      wavData = encodePCMToWAV(left, right, sampleRate);
      waveformPeaks = computeWaveformFromPCM(left, right, 800);

      // Debug: Check WAV output
      console.log(`[DJPipeline] WAV encoded: ${wavData.byteLength} bytes, duration: ${duration.toFixed(2)}s, PCM frames: ${left.length}`);

      // The per-channel scope track travels with the WAV it was rendered with.
      attachChannelScopes(wavData, renderResult.channelScopes);

      // Cache the audio immediately (before analysis)
      this.emitTaskProgress(task.id, 49);
      await cacheAudio(
        task.fileBuffer,
        task.filename,
        wavData,
        duration,
        waveformPeaks,
        sampleRate,
        2, // stereo
        renderResult.channelScopes,
        // A render that ran into its cap is a preview, not the song (isPreviewRender).
        task.maxRenderSeconds !== undefined && duration >= task.maxRenderSeconds - 0.5 ? task.maxRenderSeconds : null,
        playerCallHz,
        task.sid,
      );

      console.log(
        `[DJPipeline] Rendered ${task.filename} in ${Math.round(performance.now() - startTime)}ms ` +
        `(${Math.round(duration)}s audio, ${Math.round(wavData.byteLength / 1024)}KB)`,
      );

      // Brief breather between heavy render and heavy analysis to prevent UI/audio jank
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    // ── Analysis phase ───────────────────────────────────────────────────
    this.updateDeckAnalysisState(task.id, 'analyzing', task.deckId);

    let analysis: PipelineResult['analysis'] = null;
    let analysisError: string | undefined;
    try {
      const taskHash = await hashFile(task.fileBuffer);
      const shared = sharesServerAnalysis(task.sid);
      // Asked once per task (a caller that asked passes its answer down). A server slower than
      // the lookup timeout reads as a miss: one local analysis, uploaded when it finishes.
      const server = !shared ? null : task.serverAnalysis !== undefined ? task.serverAnalysis : await lookupServerAnalysis(taskHash);
      let uploadNeeded = true;
      if (isServerAnalysisFull(server)) {
        // Another browser analysed this file with the current extended analysis: nothing to compute.
        console.log(`[DJPipeline] Server analysis cache hit for ${task.filename}`);
        analysis = analysisFromServer(server);
        uploadNeeded = false;
      } else if (isServerAnalysisUsable(server)) {
        // Base analysis on the server, no (or an older) extended one: compute only that, on the server's beats.
        console.log(`[DJPipeline] Server analysis is partial for ${task.filename}: computing the extended analysis only`);
        analysis = { ...analysisFromServer(server), extended: await this.doExtendedAnalysis(task.id, left, right, sampleRate, server.beats) };
      } else {
        analysis = await this.doAnalysis(task.id, left, right, sampleRate);
      }
      if (analysis && playerCallHz) analysis.playerCallHz = playerCallHz;

      // Persist analysis results in cache
      if (analysis) {
        const cacheFields = analysisCacheFields(analysis);
        await updateCacheAnalysis(task.fileBuffer, cacheFields, task.sid);

        // Store to server cache (fire-and-forget) for other users - the header's playback only.
        if (shared && uploadNeeded) storeServerAnalysis({
          hash: taskHash,
          bpm: analysis.bpm,
          bpmConfidence: analysis.bpmConfidence,
          timeSignature: analysis.timeSignature,
          musicalKey: analysis.musicalKey,
          keyConfidence: analysis.keyConfidence,
          rmsDb: analysis.rmsDb,
          peakDb: analysis.peakDb,
          genrePrimary: analysis.genre.primary,
          genreSubgenre: analysis.genre.subgenre,
          genreConfidence: analysis.genre.confidence,
          mood: analysis.genre.mood,
          energy: analysis.genre.energy,
          danceability: analysis.genre.danceability,
          duration,
          beats: analysis.beats,
          downbeats: analysis.downbeats,
          waveformPeaks: waveformPeaks ? Array.from(waveformPeaks) : [],
          frequencyPeaks: analysis.frequencyPeaks,
          // The server gate is extended.version (isServerAnalysisFull); this column just records the truth.
          analysisVersion: cacheFields.analysisVersion ?? 1,
          extended: analysis.extended ?? null,
        });
      }
    } catch (err) {
      console.warn(`[DJPipeline] Analysis failed for ${task.filename}:`, err);
      analysisError = err instanceof Error ? err.message : String(err);
      // Analysis failure is non-fatal — the audio is still usable
    }

    // ── Stem separation phase (opt-in, non-blocking) ────────────────────
    let stems: StemResult | undefined;
    if (this.stemSeparationEnabled) {
      try {
        const fileHash = await hashFile(task.fileBuffer);
        const demucs = DemucsEngine.getInstance();

        // Check cache first
        const cached = await demucs.loadCachedStems(fileHash);
        if (cached) {
          stems = cached;
          console.log(`[DJPipeline] Loaded cached stems for ${task.filename}`);
        } else {
          this.updateDeckAnalysisState(task.id, 'separating', task.deckId);
          await demucs.ensureModel('4s', (p, msg) => {
            this.emitTaskProgress(task.id, 80 + p * 5);
            console.log(`[DJPipeline] Demucs model: ${msg}`);
          });

          stems = await demucs.separate(left, right, sampleRate, (p) => {
            this.emitTaskProgress(task.id, 85 + p * 15);
          });

          // Cache stems for next time
          await demucs.cacheStemResult(fileHash, stems, sampleRate);
          console.log(`[DJPipeline] Stems separated for ${task.filename}`);
        }
      } catch (err) {
        console.warn(`[DJPipeline] Stem separation failed for ${task.filename}:`, err);
        // Non-fatal — deck works without stems
      }
    }

    // ── Update deck state ────────────────────────────────────────────────
    if (task.deckId) {
      const currentState = useDJStore.getState().decks[task.deckId];
      if (!currentState) {
        console.warn(`[DJPipeline] Deck ${task.deckId} no longer exists, skipping state update`);
      } else if (currentState.fileName === task.filename) {
        this.applyResultToDeck(task.deckId, { wavData, duration, sampleRate, waveformPeaks, analysis });

        // Hot-swap from Tracker engine to Audio engine if applicable.
        if (currentState.playbackMode === 'tracker') {
          const djEngine = getDJEngineIfActive();
          if (djEngine) {
            void djEngine.getDeck(task.deckId).hotSwapToAudio(wavData, task.filename).catch(err => {
              console.warn(`[DJPipeline] Hot-swap failed for ${task.filename}:`, err);
            });
          }
        }

        // Load separated stems into the deck engine (non-blocking).
        if (stems && Object.keys(stems).length > 0) {
          const djEngine = getDJEngineIfActive();
          if (djEngine) {
            void djEngine.getDeck(task.deckId).loadStems(stems, sampleRate).catch(err => {
              console.warn(`[DJPipeline] Stem loading failed for ${task.filename}:`, err);
            });
          }
        }
      } else {
        console.log(`[DJPipeline] Skipping stale state update: ${task.filename} no longer on deck ${task.deckId}`);
      }
    }

    const totalTime = Math.round(performance.now() - startTime);
    console.log(
      `[DJPipeline] Pipeline complete for ${task.filename} in ${totalTime}ms ` +
      `(BPM: ${analysis?.bpm?.toFixed(1) ?? '?'}, Key: ${analysis?.musicalKey ?? '?'})`,
    );

    return { wavData, duration, sampleRate, waveformPeaks, stems, analysis, analysisError, onDeck };
  }

  /**
   * A scopesOnly task: render, keep only the scope track, store it on the
   * existing cache entry beside its untouched audio and analysis. The render
   * is a full one (never maxRenderSeconds): it must cover the cached WAV.
   * A failed render still marks the entry scope-rendered so a source that
   * cannot render is not retried on every load.
   */
  private async executeScopesOnly(task: PipelineTask, expectedDuration: number): Promise<PipelineResult> {
    const hash = await renderCacheKey(task.fileBuffer, task.sid, task.nuadePlayerId);
    let track: ChannelScopeTrack | undefined;
    try {
      const out = await this.doRender(task);
      const aligned = Math.abs(out.duration - expectedDuration) <= SCOPE_RERENDER_DURATION_TOLERANCE_SEC;
      if (aligned && out.channelScopes && out.channelScopes.channels.length > 0) track = out.channelScopes;
      else console.log(`[DJPipeline] Scope re-render of ${task.filename} unused (${aligned ? 'no per-channel tap' : `length ${out.duration.toFixed(1)}s != cached ${expectedDuration.toFixed(1)}s`})`);
    } catch (err) {
      // A preempted render is retried later: the entry is not marked scope-rendered.
      if (err instanceof BackgroundRenderPreempted) throw err;
      await setCacheChannelScopes(hash, undefined);
      throw err;
    }
    await setCacheChannelScopes(hash, track);
    return {
      wavData: new ArrayBuffer(0), duration: expectedDuration, sampleRate: 0,
      waveformPeaks: new Float32Array(0), analysis: null, channelScopes: track,
    };
  }

  // ── Worker Communication ─────────────────────────────────────────────────

  /** A DEViLBOX song: rendered by the tracker's own engine in a hidden page, not by the render worker. */
  private doSongRender(task: PipelineTask): Promise<RenderOutput> {
    return new Promise((resolve, reject) => {
      const abort = this.songRender = new AbortController();
      // Preemption and the task timeout reject through this map: the page ends with them.
      this.renderCallbacks.set(task.id, { resolve, reject: (err) => { abort.abort(err); reject(err); } });
      const unwatch = useDJStore.subscribe(() => this.dropSongRenderIfDeckMovedOn(task));
      this.dropSongRenderIfDeckMovedOn(task);
      void (async () => {
        const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
        const song = await parseModuleToSong(new File([task.fileBuffer], task.filename));
        const seconds = Math.min(songRowTimeline(song).endMs / 1000, task.maxRenderSeconds ?? Infinity);
        if (!(seconds > 0)) throw new Error('The song is empty');
        const early = await this.startWhileRendering(task, song, seconds, abort.signal);
        const rendered = renderDeckSong(task.fileBuffer, task.filename, seconds, {
          sampleRate: SONG_RENDER_RATE,
          signal: abort.signal,
          onChunk: early?.write,
          onProgress: (progress) => {
            this.updateDeckAnalysisState(task.id, 'rendering', this.currentDeckId);
            this.emitTaskProgress(task.id, progress * 50);
          },
        });
        rendered.catch(() => early?.fail());
        const whole = await rendered;
        return { ...whole, onDeck: await early?.finish(whole.left, whole.right) };
      })().then(resolve, reject).finally(() => {
        unwatch();
        this.renderCallbacks.delete(task.id);
        if (this.songRender === abort) this.songRender = null;
      });
    });
  }

  /**
   * Puts a deck's song on the deck while it renders: `write` takes the audio as it comes, the deck gets it once
   * there is enough to play. A deck may join later (joinSongRender). Null when a deck must wait for the whole render.
   */
  private async startWhileRendering(task: PipelineTask, song: TrackerSong, seconds: number, signal: AbortSignal) {
    if (task.maxRenderSeconds !== undefined || !getDJEngineIfActive() || !(await sourceHearsLaterWrites())) return null;
    const audio = new GrowingDeckAudio(seconds, SONG_RENDER_RATE);
    let start: Promise<DeckHoldsRender | undefined> | null = null;

    const startOnDeck = async (engine: DJEngine, deckId: DeckId, fileName: string): Promise<DeckHoldsRender | undefined> => {
      const { trackName, detectedBPM } = useDJStore.getState().decks[deckId];
      try {
        await engine.loadDecodedAudioToDeck(deckId, audio.buffer, {
          fileName, trackName: trackName || undefined, bpm: detectedBPM, peaks: audio.peaks.slice(), fileBytes: null,
        }, song);
      } catch (err) {
        // The whole render still loads the usual way.
        console.warn(`[DJPipeline] ${task.filename} could not start while it renders:`, err);
        return undefined;
      }
      holdAtRenderEdge(engine.getDeck(deckId), audio, {
        isPlaying: () => useDJStore.getState().decks[deckId].isPlaying,
        stopped: () => useDJStore.getState().setDeckPlaying(deckId, false),
      });
      deckCanPlay(deckId, fileName);
      return { deckId, buffer: audio.buffer, fileName };
    };

    return {
      write: (at: number, left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>): void => {
        audio.write(at, left, right);
        const engine = getDJEngineIfActive();
        const { deckId, deckFileName } = task;
        if (signal.aborted || !engine || !deckId || !deckFileName || deckFileNameOf(deckId) !== deckFileName) return;
        if (!start) {
          if (audio.canStart) start = startOnDeck(engine, deckId, deckFileName);
        } else if (engine.getDeck(deckId).audioPlayer.getAudioBuffer() === audio.buffer) {
          useDJStore.getState().setDeckState(deckId, { waveformPeaks: audio.peaks.slice() });
        }
      },
      finish: async (left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>): Promise<DeckHoldsRender | undefined> => {
        audio.finish(left, right);
        return (await start) ?? undefined;
      },
      fail: () => { audio.state = 'failed'; },
    };
  }

  private doRender(task: PipelineTask): Promise<RenderOutput> {
    if (isDevilboxSong(task.filename)) return this.doSongRender(task);
    return new Promise((resolve, reject) => {
      if (!this.renderWorker) {
        reject(new Error('Render worker not initialized'));
        return;
      }

      this.renderCallbacks.set(task.id, { resolve, reject });

      const buffer = task.fileBuffer.slice(0); // Clone to transfer
      const transferables: ArrayBuffer[] = [buffer];
      // Clone companion buffers too — the originals may still be referenced
      // by caller (playlist cache, auto-DJ pre-render) so we can't donate them.
      const companions = task.companions?.map((cf) => {
        const cloned = cf.buffer.slice(0);
        transferables.push(cloned);
        return { filename: cf.filename, buffer: cloned };
      });
      try {
        this.renderWorker.postMessage(
          {
            type: 'render',
            id: task.id,
            fileBuffer: buffer,
            filename: task.filename,
            subsong: task.subsong,
            companions,
            maxSeconds: task.maxRenderSeconds,
            sid: task.sid,
            ...(task.nuadePlayerId ? { engine: 'nuade' as const, playerId: task.nuadePlayerId } : {}),
          },
          transferables,
        );
      } catch (err) {
        this.renderCallbacks.delete(task.id);
        reject(new Error(`Render worker postMessage failed: ${err}`));
      }
    });
  }

  /** The extended analysis alone (the server already has the rest): one worker pass over the mono mix, on the given beats. */
  private doExtendedAnalysis(
    id: string,
    left: Float32Array,
    right: Float32Array,
    sampleRate: number,
    beats: number[],
  ): Promise<ExtendedAnalysis> {
    return new Promise((resolve, reject) => {
      if (!this.analysisWorker) {
        reject(new Error('Analysis worker not initialized'));
        return;
      }
      this.extendedCallbacks.set(id, { resolve, reject });
      try {
        const leftCopy = new Float32Array(left);
        const rightCopy = new Float32Array(right);
        this.analysisWorker.postMessage(
          { type: 'analyzeExtended', id, pcmLeft: leftCopy, pcmRight: rightCopy, sampleRate, beats },
          [leftCopy.buffer, rightCopy.buffer],
        );
      } catch (err) {
        this.extendedCallbacks.delete(id);
        reject(new Error(`Analysis worker postMessage failed: ${err}`));
      }
    });
  }

  private doAnalysis(
    id: string,
    left: Float32Array,
    right: Float32Array,
    sampleRate: number,
  ): Promise<PipelineResult['analysis']> {
    return new Promise((resolve, reject) => {
      if (!this.analysisWorker) {
        reject(new Error('Analysis worker not initialized'));
        return;
      }

      this.analysisCallbacks.set(id, { resolve, reject });

      try {
        // Clone arrays for transfer — guard against detached buffers
        const leftCopy = new Float32Array(left);
        const rightCopy = new Float32Array(right);

        this.analysisWorker.postMessage(
          { type: 'analyze', id, pcmLeft: leftCopy, pcmRight: rightCopy, sampleRate, numBins: 800 },
          [leftCopy.buffer, rightCopy.buffer],
        );
      } catch (err) {
        this.analysisCallbacks.delete(id);
        reject(new Error(`Analysis worker postMessage failed: ${err}`));
      }
    });
  }

  // ── State Updates ────────────────────────────────────────────────────────

  private updateStoreQueue(): void {
    const store = useDJStore.getState();
    store.setPipelineState(
      this.queue.length + (this.processing ? 1 : 0),
      this.currentTaskId ? `Processing: ${this.currentTaskId}` : null,
    );
  }

  private updateDeckAnalysisState(
    _taskId: string,
    state: 'rendering' | 'analyzing' | 'separating',
    deckId?: DeckId | null,
  ): void {
    // Use the provided deckId directly (task has already been shifted from queue)
    const target = deckId ?? this.findDeckForTask(_taskId);
    if (target) {
      useDJStore.getState().setDeckState(target, {
        analysisState: state,
      });
    }
  }

  private findDeckForTask(taskId: string): DeckId | null {
    // Check queue entries
    for (const entry of this.queue) {
      if (entry.task.id === taskId && entry.task.deckId) {
        return entry.task.deckId;
      }
    }
    return null;
  }

  // ── Progress interpolation ────────────────────────────────────────────────
  // Workers report progress in large jumps (e.g. 55% → 70% with nothing in between
  // during a multi-second WASM call). A ticker gradually advances the displayed
  // progress toward the last reported target so the bar never appears frozen.

  private progressTarget = 0;
  private progressDisplayed = 0;
  private progressTickTimer: ReturnType<typeof setInterval> | null = null;
  private progressDeckId: DeckId | null = null;

  private startProgressTicker(deckId: DeckId): void {
    this.stopProgressTicker();
    this.progressTarget = 0;
    this.progressDisplayed = 0;
    this.progressDeckId = deckId;
    this.progressTickTimer = setInterval(() => {
      if (this.progressDisplayed >= this.progressTarget) return;
      // Ease toward target: close 30% of the remaining gap each tick (200ms)
      // This means we approach but never quite reach the target until a real update bumps it
      const gap = this.progressTarget - this.progressDisplayed;
      const step = Math.max(0.5, gap * 0.3);
      this.progressDisplayed = Math.min(this.progressTarget, this.progressDisplayed + step);
      if (this.progressDeckId) {
        useDJStore.getState().setDeckAnalysisProgress(this.progressDeckId, Math.round(this.progressDisplayed));
      }
    }, 200);
  }

  private stopProgressTicker(): void {
    if (this.progressTickTimer) {
      clearInterval(this.progressTickTimer);
      this.progressTickTimer = null;
    }
  }

  private emitTaskProgress(taskId: string, progress: number): void {
    const deckId = (taskId === this.currentTaskId && this.currentDeckId) 
      ? this.currentDeckId 
      : this.findDeckForTask(taskId);

    if (deckId) {
      this.progressTarget = progress;
      this.progressDeckId = deckId;
      // If displayed is behind target, the ticker will animate toward it.
      // If this is a big jump forward, snap displayed to at least the last shown value
      // (the ticker handles the rest).
      // For the final 100%, snap immediately.
      if (progress >= 100) {
        this.progressDisplayed = 100;
        this.stopProgressTicker();
        useDJStore.getState().setDeckAnalysisProgress(deckId, 100);
      } else if (this.progressDisplayed < progress) {
        // Immediately show at least 60% of the jump so the bar isn't completely stale
        const jump = progress - this.progressDisplayed;
        this.progressDisplayed += jump * 0.6;
        useDJStore.getState().setDeckAnalysisProgress(deckId, Math.round(this.progressDisplayed));
      }
    }
  }
}
