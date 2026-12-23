/**
 * DJPlaylistAnalyzer — Batch analysis of playlist tracks for Auto DJ metadata
 *
 * Downloads each Modland/HVSC track, renders through DJPipeline to get BPM/key/energy,
 * updates the playlist store with the analysis results, then evicts the cached WAV
 * to avoid filling the drive.
 *
 * Used by Auto DJ to ensure smart sort has the metadata it needs.
 */

import { useDJPlaylistStore, type PlaylistTrack, type DJPlaylist } from '@/stores/useDJPlaylistStore';
import { lookupServerAnalysis } from '@/lib/analysisCache';
import { notify } from '@/stores/useNotificationStore';
import { cacheSourceFile, getCachedAudioByFilename, hashFile, sidRenderOverrides } from './DJAudioCache';
import { analysisFromServer, getDJPipeline, isServerAnalysisFull, sharesServerAnalysis, type PipelineResult } from './DJPipeline';
import { summaryFromPipeline, moduleTempo, playlistMetaFromSummary, DJ_ANALYSIS_VERSION } from './autodj/trackAnalysis';
import { songFromCachedSource } from './DJTrackLoader';
import { getCachedSong } from './DJSongCache';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { DJTrackSummary } from './autodj/types';
import { isAudioFile } from '@/lib/audioFileUtils';

// ── Concurrency guard ────────────────────────────────────────────────────────
// Clicking "Analyze" twice on the same playlist used to spawn two loops that
// both wrote to the store with stale indices and doubled the Modland traffic.
// Module-level set so the guard survives React re-renders.
const inflightAnalyses = new Set<string>();

/**
 * The tracker song of a playlist track, for its tempo (one tempo per track:
 * the module's own timing, as on the deck). None for audio files and SIDs.
 */
async function songForAnalysis(track: PlaylistTrack, bytes: ArrayBuffer | null | undefined, name: string): Promise<TrackerSong | null> {
  if (isAudioFile(name) || track.fileName.startsWith('hvsc:') || name.toLowerCase().endsWith('.sid')) return null;
  return getCachedSong(track.fileName) ?? (await songFromCachedSource(track.fileName, bytes ?? undefined)) ?? null;
}

/**
 * The server's finished analysis of this file, so that nothing has to be rendered. Only when its length is the
 * module's own: that proves it covers the whole song, and the tempo is then the module's, as after a render.
 */
async function analysisWithoutRender(track: PlaylistTrack, bytes: ArrayBuffer, name: string): Promise<Pick<PipelineResult, 'duration' | 'analysis' | 'analysisError'> | null> {
  if (!sharesServerAnalysis(sidRenderOverrides(bytes))) return null;
  const song = await songForAnalysis(track, bytes, name);
  if (!song) return null;
  const served = await lookupServerAnalysis(await hashFile(bytes));
  if (!isServerAnalysisFull(served) || !moduleTempo(song, served.duration)) return null;
  return { duration: served.duration, analysis: analysisFromServer(served) };
}

/** The pause each site gets between two downloads; the work on the previous song counts towards it. */
const DOWNLOAD_PAUSE_MS = { modland: 4000, hvsc: 500 };
const lastDownloadEnd = { modland: -Infinity, hvsc: -Infinity };

async function politePause(site: keyof typeof DOWNLOAD_PAUSE_MS, signal?: AbortSignal): Promise<void> {
  const left = lastDownloadEnd[site] + DOWNLOAD_PAUSE_MS[site] - Date.now();
  if (left > 0) await abortableDelay(left, signal);
}

/** Whether analyzePlaylist is currently running for the given playlist id. */
export function isAnalysisInflight(playlistId: string): boolean {
  return inflightAnalyses.has(playlistId);
}

/**
 * Sleep that rejects immediately on AbortSignal instead of waiting out the
 * timer. All analyzer delays (4 s Modland throttle, 1 s search throttle,
 * 2 s retry pause, 60 s rate-limit backoff) route through this so hitting
 * "cancel" doesn't make the user sit through a full throttle window.
 */
function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface AnalysisProgress {
  current: number;     // tracks processed so far (success + fail)
  total: number;
  analyzed: number;    // successful analyses
  failed: number;      // failed analyses
  trackName: string;
  status: 'analyzing' | 'done' | 'skipped' | 'error';
}

export interface AnalysisFailure {
  trackName: string;
  fileName: string;
  reason: string;
}

export interface AnalysisResult {
  analyzed: number;
  failed: number;
  total: number;
  failures: AnalysisFailure[];
}

/** Candidate from Modland search when a 404 track needs manual resolution */
export interface ModlandFixCandidate {
  filename: string;
  full_path: string;
  format: string;
  author: string;
}

/** Callback for when the analyzer finds multiple Modland matches for a 404 track.
 *  Return the selected candidate's full_path, or null to skip. */
export type OnFixNeeded = (
  trackName: string,
  originalPath: string,
  candidates: ModlandFixCandidate[],
) => Promise<string | null>;

/**
 * Check if a track has a remote source that allows server-side analysis.
 */
export function trackHasRemoteSource(track: PlaylistTrack): boolean {
  return track.fileName.startsWith('modland:') || track.fileName.startsWith('hvsc:');
}

/**
 * Check if a track is a local file (added via file picker).
 * Local tracks are stored either as plain filenames (e.g. "axelf.mod" from panel)
 * or with "local:" prefix (e.g. "local:axelf.mod" from modal).
 */
export function trackIsLocal(track: PlaylistTrack): boolean {
  return !track.fileName.startsWith('modland:') &&
         !track.fileName.startsWith('hvsc:');
}

/**
 * Check if a playlist track is missing metadata AND can be analyzed.
 * Remote tracks (modland:/hvsc:) are downloaded and rendered.
 * Local tracks (plain filename) use cached sourceData in IndexedDB.
 *
 * Only BPM is required — it's the primary field that gates Auto DJ
 * sync. Key/energy are nice-to-have (smart sort, transition-type
 * selection) but missing them shouldn't force a re-download, otherwise
 * a server that can't extract key for a given format would cause
 * infinite re-analysis loops on every button click.
 */
export function trackNeedsAnalysis(track: PlaylistTrack): boolean {
  if (track.analysisSkipped) return false;
  // A key read before analyses recorded its confidence (store migration v3): analysed again once, any write clears it.
  if (track.keyConfidenceStale) return trackHasRemoteSource(track) || trackIsLocal(track);
  if (track.bpm) return false;  // skip if bpm is truthy (non-zero, non-undefined)
  return trackHasRemoteSource(track) || trackIsLocal(track);
}

/**
 * Filter for the normal (non-forced) click path. Same as trackNeedsAnalysis —
 * respects analysisSkipped so tracks that fail persistently (e.g. a 422 from
 * the server's SID renderer for a specific file) don't get retried on every
 * Analyze click, burning Modland's 4s/track throttle.
 *
 * To explicitly retry skipped tracks: use the "Re-analyze all" option
 * (force=true in analyzePlaylist), which bypasses both BPM and skipped
 * checks for every remote track.
 */
function trackShouldAnalyzeOnClick(track: PlaylistTrack): boolean {
  return trackNeedsAnalysis(track);
}

/**
 * A track analysed before the current DJ_ANALYSIS_VERSION (a tempo from an
 * older analysis: 'suggestive vibes' kept the audio detector's 184.57 after
 * the module tempo was fixed). Not a missing analysis - the row is usable and
 * the Analyze actions and the Auto DJ warning ignore it - it is analysed again
 * once, in the background (reanalyzeOutdatedTracks).
 */
export function trackAnalysisOutdated(track: PlaylistTrack): boolean {
  if (track.analysisSkipped || !track.bpm) return false;
  if ((track.analysisVersion ?? 0) >= DJ_ANALYSIS_VERSION) return false;
  return trackHasRemoteSource(track) || trackIsLocal(track);
}

let outdatedPassRunning = false;
/** The pass ran to its end this session (a row it could not write is tried again next session, not on every view mount). */
let outdatedPassDone = false;

/**
 * Analyse again, in the background, every playlist row whose analysis is
 * older than DJ_ANALYSIS_VERSION: playlist by playlist through analyzePlaylist
 * (one track at a time, LOW priority on the one DJPipeline queue, a
 * playlist an Analyze click is already running is left to it). Each row is
 * written at the current version, so a row is analysed once; a row the
 * analysis fails is marked skipped, as on any run. One pass at a time and
 * one completed pass per session; an aborted pass runs again on the next
 * call. Returns the rows analysed.
 */
export async function reanalyzeOutdatedTracks(opts?: { signal?: AbortSignal }): Promise<number> {
  if (outdatedPassRunning || outdatedPassDone) return 0;
  outdatedPassRunning = true;
  let analyzed = 0;
  try {
    for (const { id } of useDJPlaylistStore.getState().playlists) {
      if (opts?.signal?.aborted) break;
      const playlist = useDJPlaylistStore.getState().playlists.find((p) => p.id === id);
      const trackIds = playlist?.tracks.filter(trackAnalysisOutdated).map((t) => t.id) ?? [];
      if (trackIds.length === 0 || isAnalysisInflight(id)) continue;
      const result = await analyzePlaylist(id, undefined, undefined, { trackIds, signal: opts?.signal });
      analyzed += result.analyzed;
    }
    if (!opts?.signal?.aborted) outdatedPassDone = true;
  } finally {
    outdatedPassRunning = false;
  }
  return analyzed;
}

/**
 * Check if any track in a playlist needs analysis.
 */
export function playlistNeedsAnalysis(playlist: DJPlaylist): boolean {
  return playlist.tracks.some(trackNeedsAnalysis);
}

/**
 * Count of tracks currently marked as failed (analysisSkipped=true with
 * a remote source). Drives the "Retry failed" menu visibility/label.
 */
export function playlistFailedAnalysisCount(playlist: DJPlaylist): number {
  return playlist.tracks.filter(t => (trackHasRemoteSource(t) || trackIsLocal(t)) && t.analysisSkipped).length;
}

/**
 * Batch-analyze all tracks in a playlist that are missing BPM/key/energy.
 *
 * - Downloads Modland tracks one at a time
 * - Renders + analyzes via DJPipeline
 * - Updates playlist store with BPM, musicalKey, energy, duration
 * - Evicts cached WAV after extracting metadata to save disk space
 *
 * @param playlistId - The playlist to analyze
 * @param onProgress - Optional callback for UI progress updates
 * @param onFixNeeded - Optional callback when a 404 track has multiple Modland candidates
 * @param opts.force - Bypass the needs-analysis filter (re-analyze everything)
 * @param opts.signal - AbortSignal to cancel an in-progress run mid-track
 * @returns Analysis result with counts and failure report
 */
export async function analyzePlaylist(
  playlistId: string,
  onProgress?: (progress: AnalysisProgress) => void,
  onFixNeeded?: OnFixNeeded,
  opts?: { force?: boolean; retryFailed?: boolean; trackIds?: string[]; signal?: AbortSignal },
): Promise<AnalysisResult> {
  // ── Concurrency guard ──────────────────────────────────────────────────
  // Second caller for the same playlist gets an empty result. Running two
  // loops at once used to produce stale-index writes + doubled Modland
  // traffic (each loop hit every track's 4 s throttle independently).
  if (inflightAnalyses.has(playlistId)) {
    console.warn(`[PlaylistAnalyzer] Already analyzing ${playlistId} — ignoring duplicate call`);
    return { analyzed: 0, failed: 0, total: 0, failures: [] };
  }

  const initialPlaylist = useDJPlaylistStore.getState().playlists.find(p => p.id === playlistId);
  if (!initialPlaylist) return { analyzed: 0, failed: 0, total: 0, failures: [] };

  // Capture track *ids* (not indices) so playlist edits during analysis don't
  // cause metadata writes to land on the wrong row. Indices are resolved
  // freshly against the live store on every read/write below.
  //
  // Four filter modes in priority order:
  //   trackIds     — specific tracks by id (context-menu "Analyze this
  //                  track" — bypasses every other filter, always runs
  //                  against the named tracks if they have a remote source)
  //   force        — every remote track, regardless of state (expensive,
  //                  used by "Re-analyze all")
  //   retryFailed  — only tracks currently flagged analysisSkipped (used by
  //                  the "Retry failed analyses" menu item; much cheaper
  //                  than force when only a few tracks need another try)
  //   default      — bpm===0 && !analysisSkipped (new scan only)
  const trackIdSet = opts?.trackIds?.length ? new Set(opts.trackIds) : null;
  const filter = (track: PlaylistTrack): boolean => {
    const analyzable = trackHasRemoteSource(track) || trackIsLocal(track);
    if (trackIdSet) return analyzable && trackIdSet.has(track.id);
    if (opts?.force) return analyzable;
    if (opts?.retryFailed) return analyzable && !!track.analysisSkipped;
    return trackShouldAnalyzeOnClick(track);
  };
  const tracksToAnalyze = initialPlaylist.tracks
    .filter(filter)
    .map((track) => ({ trackId: track.id, snapshotName: track.trackName }));

  if (tracksToAnalyze.length === 0) return { analyzed: 0, failed: 0, total: 0, failures: [] } as AnalysisResult;

  /** Re-resolve a track by id against the CURRENT store state. Returns null
   *  if the user deleted the row (or deleted the playlist) since we started. */
  const resolveCurrent = (trackId: string): { index: number; track: PlaylistTrack } | null => {
    const pl = useDJPlaylistStore.getState().playlists.find(p => p.id === playlistId);
    if (!pl) return null;
    const idx = pl.tracks.findIndex(t => t.id === trackId);
    if (idx < 0) return null;
    return { index: idx, track: pl.tracks[idx] };
  };

  inflightAnalyses.add(playlistId);
  try {
    const total = tracksToAnalyze.length;
    let analyzed = 0;
    let failed = 0;
    const failures: AnalysisFailure[] = [];
    let consecutiveNetworkFailures = 0;
    const MAX_CONSECUTIVE_NETWORK_FAILURES = 5;

    // Batch store writes to avoid re-render storms. Each updateTrackMeta
    // triggers Immer set() → new playlists ref → full modal re-render.
    // Queue writes and flush at most every 500ms in one transaction.
    let pendingMetaUpdates: Array<{ index: number; meta: Record<string, unknown> }> = [];
    let metaFlushTimer: ReturnType<typeof setTimeout> | null = null;
    const flushMetaUpdates = () => {
      if (metaFlushTimer) { clearTimeout(metaFlushTimer); metaFlushTimer = null; }
      if (pendingMetaUpdates.length === 0) return;
      const batch = pendingMetaUpdates;
      pendingMetaUpdates = [];
      useDJPlaylistStore.getState().batchUpdateTrackMeta(playlistId, batch as never);
    };
    const queueMetaUpdate = (index: number, meta: Record<string, unknown>) => {
      // A write of the tempo is an analysis at the current version (trackAnalysisOutdated).
      pendingMetaUpdates.push({ index, meta: { ...meta, keyConfidenceStale: false, ...('bpm' in meta ? { analysisVersion: DJ_ANALYSIS_VERSION } : {}) } });
      if (!metaFlushTimer) {
        metaFlushTimer = setTimeout(flushMetaUpdates, 500);
      }
    };

    console.log(`[PlaylistAnalyzer] Analyzing ${total} tracks in "${initialPlaylist.name}"`);

    for (const { trackId, snapshotName } of tracksToAnalyze) {
      // Yield to let React render, GC run, and avoid Aw Snap OOM crashes.
      // Each pipeline render allocates large audio buffers — giving the
      // browser a breather between tracks prevents memory pressure buildup.
      await new Promise(r => setTimeout(r, 50));
      flushMetaUpdates(); // Flush any pending store writes before next track
      // Honor caller abort (modal closed, user hit cancel, etc.)
      if (opts?.signal?.aborted) {
        console.log('[PlaylistAnalyzer] Aborted by caller');
        break;
      }

      // Re-resolve the track each iteration — the user may have deleted,
      // reordered, or renamed while we were downloading the previous track.
      // If the whole playlist is gone, stop the run entirely.
      const current = resolveCurrent(trackId);
      if (!current) {
        const playlistStillExists = useDJPlaylistStore.getState().playlists.some(p => p.id === playlistId);
        if (!playlistStillExists) {
          console.log('[PlaylistAnalyzer] Playlist deleted mid-run — aborting');
          break;
        }
        // Just this track was removed: move on without counting it.
        continue;
      }
      const track = current.track;
      const processed = analyzed + failed;
      onProgress?.({ current: processed + 1, total, analyzed, failed, trackName: track.trackName, status: 'analyzing' });

      try {
        // ── Local plain-filename track ──────────────────────────────────────
        // Files added via the file picker are stored as plain filenames.
        // Their raw bytes are in IndexedDB (cached by cacheSourceFile).
        // Run them through the local pipeline to extract BPM/key/energy.
        if (trackIsLocal(track)) {
          // Strip `local:` prefix if present — cache stores by bare filename.
          const filename = track.fileName.startsWith('local:')
            ? track.fileName.slice('local:'.length)
            : track.fileName;
          const cached = await getCachedAudioByFilename(filename, { allowPreview: true }).catch(() => null);
          const sourceBuffer = cached?.sourceData;
          const audioBuffer = cached?.audioData;

          if (sourceBuffer && sourceBuffer.byteLength > 0) {
            // Have raw source — render + analyze through the pipeline
            const pipelineResult = (audioBuffer?.byteLength ? null : await analysisWithoutRender(track, sourceBuffer, filename))
              ?? await getDJPipeline().loadOrEnqueue(sourceBuffer, filename, undefined, 'low');
            if (!pipelineResult.analysis) {
              throw new Error(pipelineResult.analysisError ?? 'Local pipeline returned no analysis');
            }
            const song = await songForAnalysis(track, sourceBuffer, filename);
            const summary = summaryFromPipeline(pipelineResult, track.id, song);

            const curr = resolveCurrent(trackId);
            if (curr) {
              queueMetaUpdate(curr.index, {
                // The row's length is the summary's (trackLengthSec: the whole song the analyser rendered).
                ...(summary ? playlistMetaFromSummary(summary) : { bpm: pipelineResult.analysis.bpm, duration: pipelineResult.duration }),
                analysisSkipped: false,
                djSummary: summary ?? undefined,
              });
            }
          } else if (audioBuffer && audioBuffer.byteLength > 0 && cached) {
            // Have rendered audio but no source — can still analyze the WAV
            const pipelineResult = await getDJPipeline().loadOrEnqueue(audioBuffer, filename, undefined, 'low');
            if (!pipelineResult.analysis) {
              throw new Error(pipelineResult.analysisError ?? 'Local pipeline returned no analysis');
            }
            const song = await songForAnalysis(track, null, filename);
            const summary = summaryFromPipeline(pipelineResult, track.id, song);

            const curr = resolveCurrent(trackId);
            if (curr) {
              queueMetaUpdate(curr.index, {
                // The row's length is the summary's (trackLengthSec: the whole song the analyser rendered).
                ...(summary ? playlistMetaFromSummary(summary) : { bpm: pipelineResult.analysis.bpm, duration: pipelineResult.duration }),
                analysisSkipped: false,
                djSummary: summary ?? undefined,
              });
            }
          } else {
            // Neither source nor audio cached — mark skipped so we don't
            // retry every time. User needs to re-add the file to analyze.
            const curr2 = resolveCurrent(trackId);
            if (curr2) {
              queueMetaUpdate(curr2.index, { analysisSkipped: true });
            }
            throw new Error(`Local file "${filename}" not in cache — re-add it to the playlist to analyze`);
          }
          analyzed++;
          const done = analyzed + failed;
          onProgress?.({ current: done, total, analyzed, failed, trackName: track.trackName, status: 'done' });
          console.log(`[PlaylistAnalyzer] ${done}/${total} OK (local) — ${track.trackName}`);
          continue;
        }

        // ── Remote track (modland:/hvsc:) ──────────────────────────────────
        const isHVSC = track.fileName.startsWith('hvsc:');
        // `let` (not `const`) so the 404 auto-fix can rewrite them when it
        // redirects the download to a different Modland path.
        let remotePath = isHVSC
          ? track.fileName.slice('hvsc:'.length)
          : track.fileName.slice('modland:'.length);
        let filename = remotePath.split('/').pop() || 'download.mod';

        // Cache check before throttling — skip the 4s delay if bytes are local.
        const cached = await getCachedAudioByFilename(filename, { allowPreview: true }).catch(() => null);
        const cachedBuffer = cached?.sourceData && cached.sourceData.byteLength > 0
          ? cached.sourceData
          : null;

        const site = isHVSC ? 'hvsc' : 'modland';
        const downloadEnded = (): void => { lastDownloadEnd[site] = Date.now(); };
        if (!cachedBuffer) await politePause(site, opts?.signal);

        let buffer: ArrayBuffer;
        // Rendered audio at hand is analysed as it is; without any, the server's analysis can save the render.
        const servedAnalysis = async () => (cached?.audioData?.byteLength ? null : analysisWithoutRender(track, buffer, filename));
        if (cachedBuffer) {
          buffer = cachedBuffer;
        } else if (isHVSC) {
          const { downloadHVSCFile } = await import('@/lib/hvscApi');
          buffer = await downloadHVSCFile(remotePath).finally(downloadEnded);
        } else {
          // Download with retry on rate limit (429) and auto-fix on 404
          const { downloadModlandFile, searchModland } = await import('@/lib/modlandApi');
          let currentPath = remotePath;
          let retries = 0;
          while (true) {
            if (opts?.signal?.aborted) throw new Error('Aborted');
            try {
              buffer = await downloadModlandFile(currentPath).finally(downloadEnded);
              break;
            } catch (dlErr) {
              const msg = dlErr instanceof Error ? dlErr.message : String(dlErr);
              if (msg.includes('Rate limited') || msg.includes('429')) {
                retries++;
                if (retries > 8) throw dlErr;
                const wait = Math.min(60000, 5000 * Math.pow(2, retries - 1));
                console.log(`[PlaylistAnalyzer] Rate limited, waiting ${wait / 1000}s (retry ${retries}/8)...`);
                await abortableDelay(wait, opts?.signal);
                continue;
              }
              // On 404: search Modland for the filename and offer to auto-fix.
              if (msg.includes('404')) {
                console.log(`[PlaylistAnalyzer] 404 for ${filename} — searching Modland...`);
                try {
                  const nameNoExt = filename.replace(/\.[^.]+$/, '');
                  let candidates: ModlandFixCandidate[] = [];

                  for (const query of [filename, nameNoExt]) {
                    const results = await searchModland({ q: query, limit: 10 });
                    if (results.results.length > 0) {
                      candidates = results.results.map(r => ({
                        filename: r.filename,
                        full_path: r.full_path,
                        format: r.format,
                        author: r.author,
                      }));
                      break;
                    }
                    await abortableDelay(1000, opts?.signal); // throttle between searches
                  }

                  if (candidates.length > 0) {
                    let selectedPath: string | null = null;

                    if (candidates.length === 1) {
                      // Single match — safe to auto-fix.
                      selectedPath = candidates[0].full_path;
                      console.log(`[PlaylistAnalyzer] Auto-fix: ${selectedPath}`);
                    } else if (onFixNeeded) {
                      // Multiple matches — let the user pick.
                      selectedPath = await onFixNeeded(track.trackName, remotePath, candidates);
                    } else {
                      // Multiple matches but no UI to disambiguate. Do NOT
                      // silently pick candidates[0] — that used to permanently
                      // rewrite the playlist row to the wrong Modland path.
                      // Surface it as a normal 404 failure instead.
                      console.warn(`[PlaylistAnalyzer] ${candidates.length} Modland candidates for ${filename} — skipping (no onFixNeeded callback)`);
                    }

                    if (selectedPath) {
                      const newFileName = `modland:${selectedPath}`;
                      // Re-resolve before writing — row may have moved/been removed.
                      const curr = resolveCurrent(trackId);
                      if (curr) {
                        queueMetaUpdate(curr.index, { fileName: newFileName });
                      }
                      // Update the outer-scope remotePath + filename so
                      // downstream code (render file name,
                      // TFMX smpl dirPath, UADE companion probes) uses the
                      // NEW path. Without this, a 404 auto-fix redirect
                      // succeeded at download but poisoned every subsequent
                      // step with the stale original path.
                      currentPath = selectedPath;
                      remotePath = selectedPath;
                      filename = selectedPath.split('/').pop() || filename;
                      await abortableDelay(2000, opts?.signal);
                      continue; // retry download with new path
                    }
                  }
                } catch { /* search failed, fall through */ }
              }
              throw dlErr;
            }
          }
        }

        // Pre-fetch companion files (TFMX smpl, Startrekker .nt, etc.) BEFORE
        // any render call — the render worker needs them in virtual FS.
        let companions: Array<{ filename: string; buffer: ArrayBuffer }> | undefined;
        if (!isHVSC) {
          try {
            const { acquireModlandCompanions, companionList } = await import('@/lib/song/acquireSource');
            const uadeCompanions = companionList(await acquireModlandCompanions(remotePath, buffer).finally(downloadEnded));
            if (uadeCompanions) {
              companions = [...(companions ?? []), ...uadeCompanions];
              for (const c of uadeCompanions) {
                await cacheSourceFile(c.buffer, c.filename);
              }
            }
          } catch { /* non-fatal */ }
        }

        // The shared store is asked by file hash; a song it does not have is rendered once, here, and
        // DJPipeline stores that analysis for everybody.
        const served = await servedAnalysis();
        const pipelineResult = served ?? await getDJPipeline().loadOrEnqueue(buffer, filename, undefined, 'low', companions);
        if (!pipelineResult.analysis) {
          throw new Error(pipelineResult.analysisError ?? 'Local pipeline returned no analysis');
        }
        const song = await songForAnalysis(track, buffer, filename);
        const summary = summaryFromPipeline(pipelineResult, track.id, song);
        const summaryMeta: { bpm: number; musicalKey?: string; energy?: number; duration?: number } = summary ? playlistMetaFromSummary(summary) : { bpm: pipelineResult.analysis.bpm };
        const result: { bpm: number; musicalKey: string; energy: number | null; duration: number; rmsDb?: number; peakDb?: number; djSummary?: DJTrackSummary | null } = {
          bpm: summaryMeta.bpm,
          musicalKey: summaryMeta.musicalKey ?? '',
          energy: summaryMeta.energy ?? null,
          duration: summaryMeta.duration ?? pipelineResult.duration,
          rmsDb: pipelineResult.analysis.rmsDb,
          peakDb: pipelineResult.analysis.peakDb,
          djSummary: summary,
        };

        // Update the playlist track with analysis results — by id, so a
        // mid-run reorder doesn't land the write on the wrong row.
        const meta: Partial<Pick<PlaylistTrack, 'bpm' | 'musicalKey' | 'energy' | 'duration' | 'rmsDb' | 'peakDb' | 'djSummary'>> = {};
        if (result.bpm > 0) meta.bpm = result.bpm;
        if (result.djSummary) meta.djSummary = result.djSummary;
        if (result.musicalKey) meta.musicalKey = result.musicalKey;
        if (result.energy != null) meta.energy = result.energy;
        if (result.duration > 0) meta.duration = result.duration;
        // Loudness on the track lets DJTrackLoader / DJPlaylistModal apply auto-gain even when the IndexedDB
        // cache is cold (e.g. after a cache eviction or on a different device).
        if (result.rmsDb != null) meta.rmsDb = result.rmsDb;
        if (result.peakDb != null) meta.peakDb = result.peakDb;

        if (Object.keys(meta).length > 0) {
          const curr = resolveCurrent(trackId);
          if (curr) {
            queueMetaUpdate(curr.index, { ...meta, analysisSkipped: false });
            // The render that produced this analysis is a successful load.
            if (!served) useDJPlaylistStore.getState().recordTrackLoad(curr.track.fileName, { ok: true });
          }
        }

        // Cache the source bytes so first-play is instant.
        try {
          await cacheSourceFile(buffer, filename);
          // Companions already downloaded and cached before the render step above.
        } catch (cacheErr) {
          console.warn(`[PlaylistAnalyzer] Caching the source failed for ${filename} (analysis metadata still saved):`, cacheErr);
        }

        consecutiveNetworkFailures = 0; // Reset on success
        analyzed++;
        const done = analyzed + failed;
        onProgress?.({ current: done, total, analyzed, failed, trackName: track.trackName, status: 'done' });
        console.log(`[PlaylistAnalyzer] ${done}/${total} (${analyzed} ok, ${failed} fail) — ${track.trackName}: BPM=${result.bpm}, key=${result.musicalKey ?? '?'}, energy=${result.energy?.toFixed(2) ?? '?'}`);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);

        // Abort is not a failure — exit the loop quietly.
        if (reason === 'Aborted' || opts?.signal?.aborted) {
          console.log('[PlaylistAnalyzer] Aborted mid-track');
          break;
        }

        failed++;

        // Check for network failures (server down, fetch failed, offline)
        const isNetworkError = reason.includes('Failed to fetch') || reason.includes('NetworkError') || !navigator.onLine;
        if (isNetworkError) {
          consecutiveNetworkFailures++;
          if (consecutiveNetworkFailures >= MAX_CONSECUTIVE_NETWORK_FAILURES) {
            console.error(`[PlaylistAnalyzer] Server unreachable — aborting after ${consecutiveNetworkFailures} consecutive network failures`);
            onProgress?.({ current: analyzed + failed, total, analyzed, failed, trackName: 'Server unreachable', status: 'error' });
            break; // Abort the loop
          }
        } else {
          consecutiveNetworkFailures = 0; // Reset on non-network errors (404, parse errors, etc.)
        }

        // Use the live track name (falling back to the snapshot) so a
        // mid-run rename is reflected in the failure report and matches
        // what the "analyzing" progress just showed the user.
        failures.push({ trackName: track.trackName || snapshotName, fileName: track.fileName, reason });
        // Mark as skipped so it won't be re-scanned next time (id-resolved).
        const curr = resolveCurrent(trackId);
        if (curr) {
          queueMetaUpdate(curr.index, { analysisSkipped: true });
        }
        const done = analyzed + failed;
        onProgress?.({ current: done, total, analyzed, failed, trackName: track.trackName, status: 'error' });
        console.warn(`[PlaylistAnalyzer] ${done}/${total} FAIL — ${track.trackName}: ${reason}`);
      }
    }

    // Flush any remaining batched meta updates
    flushMetaUpdates();

    console.log(`[PlaylistAnalyzer] Complete — ${analyzed} analyzed, ${failed} failed out of ${total}`);
    if (failures.length > 0) {
      console.group('[PlaylistAnalyzer] Failure report:');
      for (const f of failures) {
        console.log(`  ${f.trackName}: ${f.reason}`);
      }
      console.groupEnd();
      // Only a run someone watches: the background pass reports no progress and stays quiet.
      if (onProgress) {
        const shown = failures.slice(0, 3).map((f) => `${f.trackName}: ${f.reason}`).join('; ');
        notify.warning(`${failed} of ${total} tracks could not be analyzed. ${shown}${failures.length > 3 ? '; ...' : ''}`, 15_000);
      }
    }
    return { analyzed, failed, total, failures };
  } finally {
    inflightAnalyses.delete(playlistId);
  }
}

/**
 * Analyze ALL playlists that have tracks missing metadata.
 * Processes playlists sequentially, tracks within each playlist sequentially.
 */
export async function analyzeAllPlaylists(
  onProgress?: (playlistName: string, progress: AnalysisProgress) => void,
  opts?: { signal?: AbortSignal },
): Promise<AnalysisResult> {
  const store = useDJPlaylistStore.getState();
  let totalAnalyzed = 0;
  let totalFailed = 0;
  let totalCount = 0;
  const allFailures: AnalysisFailure[] = [];

  for (const playlist of store.playlists) {
    if (opts?.signal?.aborted) break;
    if (!playlistNeedsAnalysis(playlist)) continue;

    const result = await analyzePlaylist(
      playlist.id,
      (p) => onProgress?.(playlist.name, p),
      undefined,
      { signal: opts?.signal },
    );
    totalAnalyzed += result.analyzed;
    totalFailed += result.failed;
    totalCount += result.total;
    allFailures.push(...result.failures);
  }

  return { analyzed: totalAnalyzed, failed: totalFailed, total: totalCount, failures: allFailures };
}
