/**
 * useTrackerAnalysis - Orchestrates audio capture and analysis for tracker
 *
 * This hook:
 * 1. Watches transport state to detect playback start/stop
 * 2. Starts audio capture when playback begins
 * 3. Sends captured audio to analysis worker when ready
 * 4. Manages cache lookups and updates (IndexedDB + in-memory)
 * 5. Handles song changes (cancels pending analysis)
 */

import { useEffect, useMemo, useRef, useCallback } from 'react';
import { useProjectStore } from '@/stores/useProjectStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { heldModuleBytes } from '@/engine/formatFileDataFields';
import { useTransportStore } from '@/stores/useTransportStore';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import {
  useTrackerAnalysisStore,
  type FullAnalysisResult,
} from '@/stores/useTrackerAnalysisStore';
import {
  startCapture,
  stopCapture,
  finishCaptureEarly,
  isCurrentlyCapturing,
  getCurrentFileHash,
  type CapturedAudio,
} from '@/engine/TrackerAudioCapture';
import {
  analyzeAudio,
  extractGenreResult,
} from '@/engine/TrackerAnalysisPipeline';
import {
  cacheAnalysis,
  getCachedAnalysis,
  loadAllCachedAnalyses,
} from '@/engine/TrackerAnalysisCache';
import { lookupModuleGenre } from '@/lib/moduleGenre';

// ── Hash Helper ──────────────────────────────────────────────────────────────

/**
 * Compute a simple hash for content identification.
 * Uses FNV-1a for speed (not cryptographic).
 */
function computeContentHash(data: Uint8Array | ArrayBuffer): string {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  let hash = 2166136261; // FNV offset basis
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = (hash * 16777619) >>> 0; // FNV prime, keep as 32-bit
  }
  return hash.toString(16).padStart(8, '0');
}

// ── Server Genre ─────────────────────────────────────────────────────────────

/**
 * Ask the server for the file's ModArchive genre; a tag replaces the audio
 * model's genre in the store. Needs the module's file name (the server searches
 * ModArchive by it); a reply for a song no longer loaded is dropped.
 */
async function requestModuleGenre(
  fileHash: string,
  data: Uint8Array | ArrayBuffer,
  fileName: string,
  isCurrent: () => boolean,
): Promise<void> {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  const tag = await lookupModuleGenre(bytes, fileName);
  if (tag && isCurrent()) useTrackerAnalysisStore.getState().setModuleGenre(fileHash, tag);
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useTrackerAnalysis(): void {
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const songTitle = useProjectStore((s) => s.metadata.name);
  const editorMode = useFormatStore((s) => s.editorMode);
  
  // The loaded song's module bytes (every format's field, FILE_DATA_FIELDS) and the name it was opened under.
  const rawFileData = useFormatStore((s) => heldModuleBytes(s));
  const sourceFileName = useFormatStore((s) => s.sourceFileName);
  const loading = useSongLoadStore((s) => s.depth > 0);
  
  // Get reactive state from store
  const analysisState = useTrackerAnalysisStore((s) => s.analysisState);
  const getCached = useTrackerAnalysisStore((s) => s.getCached);
  
  const analysisInProgress = useRef(false);
  const lastFileHash = useRef<string | null>(null);
  
  // Compute hash - use file data if available, otherwise use editor mode + song title as key
  // Return null if we don't have enough info to identify the song
  // Memoised: hashing the whole module on every render cost about 10 ms per pattern change during playback.
  const fileHash = useMemo(() => rawFileData
    ? computeContentHash(rawFileData)
    : (songTitle && songTitle !== 'Untitled' ? `${editorMode}-${songTitle}` : null), [rawFileData, songTitle, editorMode]);
  
  // Handle capture completion
  const handleCaptureComplete = useCallback(async (audio: CapturedAudio) => {
    if (analysisInProgress.current) {
      console.log('[TrackerAnalysis] Analysis already in progress, skipping');
      return;
    }
    analysisInProgress.current = true;
    
    const currentHash = getCurrentFileHash();
    console.log(`[TrackerAnalysis] Capture complete for ${currentHash}, ${audio.left.length} samples, starting analysis...`);
    
    const store = useTrackerAnalysisStore.getState();
    try {
      store.startAnalysis();
      
      const result = await analyzeAudio(
        audio.left,
        audio.right,
        audio.sampleRate,
      );
      
      console.log('[TrackerAnalysis] Got result from worker:', result?.bpm, result?.genre?.primary);
      
      // Enrich with timestamp
      const fullResult: FullAnalysisResult = {
        bpm: result.bpm ?? 0,
        bpmConfidence: result.bpmConfidence ?? 0,
        musicalKey: result.musicalKey ?? '',
        keyConfidence: result.keyConfidence ?? 0,
        genre: extractGenreResult(result),
        rmsDb: result.rmsDb ?? -60,
        peakDb: result.peakDb ?? -60,
        analyzedAt: Date.now(),
        frequencyPeaks: result.frequencyPeaks ?? [],
      };
      
      // Only update if still the same file
      if (currentHash === store.currentFileHash) {
        store.setAnalysis(fullResult);
        
        // Persist to IndexedDB
        if (currentHash) {
          cacheAnalysis(currentHash, fullResult).catch(err => {
            console.warn('[TrackerAnalysis] Failed to persist to IndexedDB:', err);
          });
        }
        
        console.log(`[TrackerAnalysis] Analysis complete:`, fullResult.genre);
      }
    } catch (err) {
      console.error('[TrackerAnalysis] Analysis failed:', err);
      store.setError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      analysisInProgress.current = false;
    }
  }, []);
  
  // Effect: Load IndexedDB cache on mount
  useEffect(() => {
    loadAllCachedAnalyses().then(entries => {
      if (entries.length > 0) {
        useTrackerAnalysisStore.getState().loadCacheFromDB(entries);
        console.log(`[TrackerAnalysis] Loaded ${entries.length} cached analyses from IndexedDB`);
      }
    }).catch(err => {
      console.warn('[TrackerAnalysis] Failed to load IndexedDB cache:', err);
    });
  }, []);
  
  // Effect: ask the server for the genre of whatever was loaded, from any source (ModArchive, Modland, HVSC, a local
  // file): the server matches by file name, size and checksum. Waits for the name openSong sets after the load, so an
  // old song's name never goes out with new bytes.
  const genreAsked = useRef<string | null>(null);
  useEffect(() => {
    if (!fileHash || !rawFileData || !sourceFileName) return;
    const key = `${fileHash}:${sourceFileName}`;
    if (genreAsked.current === key) return;
    genreAsked.current = key;
    void requestModuleGenre(fileHash, rawFileData, sourceFileName, () => lastFileHash.current === fileHash);
  }, [fileHash, rawFileData, sourceFileName]);

  // Effect: Handle song changes
  useEffect(() => {
    const store = useTrackerAnalysisStore.getState();

    // unloadSong cleared the analysis; the hash still names the outgoing song until the new bytes land.
    // Forget it so the next song (even the same one reopened) is treated as new.
    if (loading) {
      stopCapture();
      analysisInProgress.current = false;
      lastFileHash.current = null;
      return;
    }

    if (!fileHash) {
      // No song loaded
      stopCapture();
      store.clearAnalysis();
      lastFileHash.current = null;
      return;
    }
    
    // Check if this is a new song
    if (fileHash !== lastFileHash.current) {
      console.log(`[TrackerAnalysis] New song: ${songTitle} (${fileHash})`);
      lastFileHash.current = fileHash;

      // Stop any existing capture
      stopCapture();
      analysisInProgress.current = false;
      
      // Check in-memory cache first (faster)
      const cached = getCached(fileHash);
      if (cached) {
        console.log(`[TrackerAnalysis] Using in-memory cached analysis for ${fileHash}`);
        store.startCapture(fileHash); // This will auto-use cache
        return;
      }
      
      // Check IndexedDB cache (async)
      getCachedAnalysis(fileHash).then(dbCached => {
        if (dbCached && fileHash === lastFileHash.current) {
          console.log(`[TrackerAnalysis] Using IndexedDB cached analysis for ${fileHash}`);
          store.setCached(fileHash, dbCached);
          store.startCapture(fileHash);
        }
      }).catch(err => {
        console.warn('[TrackerAnalysis] IndexedDB lookup failed:', err);
      });
      
      // Reset state for new capture
      store.clearAnalysis();
    }
  }, [fileHash, songTitle, editorMode, getCached, rawFileData, loading]);
  
  // Effect: Start/stop capture based on playback
  useEffect(() => {
    if (!fileHash) {
      if ((window as Window & { ANALYSIS_DEBUG?: boolean }).ANALYSIS_DEBUG) console.log('[TrackerAnalysis] No fileHash, skipping capture');
      return;
    }
    
    if ((window as Window & { ANALYSIS_DEBUG?: boolean }).ANALYSIS_DEBUG) console.log(`[TrackerAnalysis] Playback effect: isPlaying=${isPlaying}, state=${analysisState}, capturing=${isCurrentlyCapturing()}`);
    
    if (isPlaying) {
      // Start capture if not already capturing/analyzed
      if (analysisState === 'idle' && !isCurrentlyCapturing()) {
        console.log(`[TrackerAnalysis] Starting capture for ${fileHash}`);

        // Seek to ~25% into the song so we capture the main body, not the intro.
        // Done async before capture starts; waits 300ms for BPM/speed commands to settle.
        void (async () => {
          try {
            const { useTrackerStore } = await import('@/stores/useTrackerStore');
            const { patternOrder, currentPositionIndex } = useTrackerStore.getState();
            const targetPos = Math.floor(patternOrder.length * 0.25);
            const alreadyPastIntro = currentPositionIndex / Math.max(1, patternOrder.length) > 0.1;
            if (patternOrder.length > 4 && targetPos > 0 && !alreadyPastIntro) {
              const { getTrackerReplayer } = await import('@/engine/TrackerReplayer');
              const replayer = getTrackerReplayer();
              if (replayer) {
                replayer.seekTo(targetPos, 0);
                // Poll until the engine reports it has reached targetPos, then
                // wait one more tick for BPM/speed commands to settle.
                // Timeout after 500ms to avoid hanging on stalled engines.
                const deadline = Date.now() + 500;
                while (replayer.getCurrentPosition() !== targetPos && Date.now() < deadline) {
                  await new Promise(r => setTimeout(r, 16));
                }
                // One extra tick for speed/BPM Fxx to propagate
                await new Promise(r => setTimeout(r, 32));
              }
            }
          } catch { /* non-fatal — proceed from current position */ }
          // The seek wait above is async: the song may have changed (its capture
          // was stopped for the old one) or another run already started.
          if (lastFileHash.current !== fileHash || isCurrentlyCapturing()) return;
          startCapture(fileHash, handleCaptureComplete);
        })();
      }
    } else {
      // Playback stopped - finish early if we have enough data
      if (isCurrentlyCapturing()) {
        const audio = finishCaptureEarly();
        if (audio) {
          console.log(`[TrackerAnalysis] Playback stopped, analyzing ${audio.left.length} samples...`);
          handleCaptureComplete(audio);
        } else {
          console.log('[TrackerAnalysis] Playback stopped but not enough audio captured');
        }
      }
    }
  }, [isPlaying, fileHash, analysisState, handleCaptureComplete]);
  
  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCapture();
    };
  }, []);
}

// ── UI Selectors ─────────────────────────────────────────────────────────────

/**
 * Get current analysis display info for UI.
 */
export function useTrackerAnalysisDisplay() {
  const analysisState = useTrackerAnalysisStore((s) => s.analysisState);
  const captureProgress = useTrackerAnalysisStore((s) => s.captureProgress);
  const currentAnalysis = useTrackerAnalysisStore((s) => s.currentAnalysis);
  
  const isCapturing = analysisState === 'capturing';
  const isAnalyzing = analysisState === 'analyzing';
  const isReady = analysisState === 'ready' && currentAnalysis !== null;
  
  return {
    isCapturing,
    isAnalyzing,
    isReady,
    progress: isCapturing ? captureProgress : 100,
    genre: currentAnalysis?.genre ?? null,
    bpm: currentAnalysis?.bpm ?? null,
    musicalKey: currentAnalysis?.musicalKey ?? null,
  };
}
