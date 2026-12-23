/**
 * DJFileBrowser - File browser for loading tracker modules to DJ decks.
 *
 * Parses module files (MOD, XM, IT, S3M, Furnace) into TrackerSong objects
 * and loads them to the selected deck. Each entry shows BPM and duration.
 */

import React, { useState, useCallback, useRef } from 'react';
import { Upload, Music, X, Loader2, ListPlus } from 'lucide-react';
import { useDJStore } from '@/stores/useDJStore';
import { getDJEngine } from '@/engine/dj/DJEngine';
import { estimateSongDuration } from '@/engine/dj/DJBeatDetector';
import { cacheSourceFile } from '@/engine/dj/DJAudioCache';
import { isUADECached } from '@/engine/dj/DJUADEPrerender';
import { loadFileToDeck, parseDeckFile } from '@/engine/dj/DJTrackLoader';
import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';
import { SortHeaderCell } from '@components/common/SortHeaderCell';
import { sortEntries, formatFileSize, type SortState } from '@/lib/file/sortEntries';
import type { TrackerSong } from '@/engine/TrackerReplayer';

interface LoadedFile {
  name: string;
  song?: TrackerSong;
  bpm: number;
  duration: number; // seconds
  format: string;
  rawBuffer?: ArrayBuffer; // Raw file buffer for pipeline rendering
  isUADE?: boolean;
  isCached?: boolean; // Whether module is pre-rendered in cache
  size: number; // bytes
}

type DJFileSortKey = 'name' | 'format' | 'bpm' | 'size';

interface DJFileBrowserProps {
  onClose?: () => void;
}

export const DJFileBrowser: React.FC<DJFileBrowserProps> = ({ onClose }) => {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortState<DJFileSortKey>>({ key: 'name', dir: 'asc' });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files;
    if (!selectedFiles) return;

    setLoading(true);
    setError(null);

    const newFiles: LoadedFile[] = [];

    for (const file of Array.from(selectedFiles)) {
      try {
        const buffer = await file.arrayBuffer();
        const fileExt = file.name.split('.').pop()?.toLowerCase() ?? '';
        const parsed = await parseDeckFile(file.name, buffer);
        if (!parsed.song) {
          // Regular audio file (MP3, WAV, etc.)
          newFiles.push({ name: file.name, bpm: 0, duration: 0, format: fileExt.toUpperCase(), rawBuffer: buffer, size: file.size });
        } else {
          // Tracker module; flag whether it is already pre-rendered in cache
          newFiles.push({
            name: file.name,
            song: parsed.song,
            bpm: parsed.bpm,
            duration: estimateSongDuration(parsed.song),
            format: fileExt.toUpperCase(),
            rawBuffer: buffer,
            isUADE: parsed.isUADE,
            isCached: await isUADECached(buffer),
            size: file.size,
          });
        }
      } catch (err) {
        console.error(`[DJFileBrowser] Failed to parse ${file.name}:`, err);
        setError(`Failed to load ${file.name}: ${err instanceof Error ? err.message : 'unknown error'}`);
      }
    }

    setFiles(prev => [...prev, ...newFiles]);
    setLoading(false);

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  /** Pick the deck that isn't currently playing (fallback: A) */
  const pickFreeDeck = useCallback((): 'A' | 'B' => {
    const decks = useDJStore.getState().decks;
    if (!decks.A.isPlaying) return 'A';
    if (!decks.B.isPlaying) return 'B';
    return 'A';
  }, []);

  const loadToDeck = useCallback(async (file: LoadedFile, deckId: 'A' | 'B' | 'C') => {
    const engine = getDJEngine();

    try {
      if (file.rawBuffer) {
        const { cached } = await loadFileToDeck(engine, deckId, {
          name: file.name, rawBuffer: file.rawBuffer, song: file.song, bpm: file.bpm, isUADE: file.isUADE,
        });
        if (file.isUADE) {
          setFiles(prev => prev.map(f =>
            f.name === file.name ? { ...f, isCached: cached } : f
          ));
        }
      } else {
        // This should not happen if rawBuffer is captured during selection
        console.warn(`[DJFileBrowser] No raw buffer for ${file.name}, cannot render for DJ mode`);
      }
    } catch (err) {
      console.error(`[DJFileBrowser] Failed to load ${file.name} to deck ${deckId}:`, err);
      setError(`Failed to load to deck: ${err instanceof Error ? err.message : 'unknown error'}`);
    }
  }, []);

  // By identity: the list on screen is sorted, so its index is not an index into `files`.
  const removeFile = useCallback((file: LoadedFile) => {
    setFiles(prev => prev.filter((f) => f !== file));
  }, []);

  const sortedFiles = sortEntries(files, sort, {
    name: (f) => f.name,
    format: (f) => f.format,
    bpm: (f) => (f.bpm > 0 ? f.bpm : undefined),
    size: (f) => f.size,
  }, { tieBreak: 'name' });

  const formatDuration = (seconds: number): string => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="bg-dark-bgSecondary border border-dark-border rounded-lg p-3 flex flex-col gap-2 max-h-[400px]">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="text-text-primary text-sm font-mono font-bold tracking-wider uppercase">
          File Browser
        </h3>
        <div className="flex items-center gap-2">
          <button data-ui="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-dark-bgTertiary border border-dark-borderLight
                       rounded text-text-secondary text-xs font-mono hover:bg-dark-bgHover hover:text-text-primary
                       transition-colors disabled:opacity-50"
          >
            {loading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
            {loading ? 'Loading...' : 'Add Files'}
          </button>
          {onClose && (
            <button onClick={onClose} className="text-text-muted hover:text-text-primary p-1">
              <X size={14} />
            </button>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="*/*"
          onChange={handleFileSelect}
          className="hidden"
        />
      </div>

      {/* Error display */}
      {error && (
        <div className="text-text-secondary text-[10px] font-mono px-2 py-1 bg-dark-bgTertiary/20 rounded border border-dark-borderLight/30">
          {error}
        </div>
      )}

      {/* Sortable column headers */}
      <div className="flex items-center gap-2 px-2">
        <div className="flex-1 min-w-0 flex items-center gap-3">
          <SortHeaderCell column="name" label="Name" sort={sort} onSort={setSort} />
          <SortHeaderCell column="format" label="Format" sort={sort} onSort={setSort} />
          <SortHeaderCell column="bpm" label="BPM" sort={sort} onSort={setSort} />
        </div>
        <SortHeaderCell column="size" label="Size" sort={sort} onSort={setSort} className="w-14 flex-shrink-0" align="right" />
      </div>

      {/* File list */}
      <div className="flex-1 overflow-y-auto scroll-list min-h-0">
        {sortedFiles.length === 0 && !loading ? (
          <div className="flex flex-col items-center justify-center py-8 text-text-muted">
            <Music size={24} className="mb-2 opacity-40" />
            <p className="text-xs font-mono">Drop modules here or click Add Files</p>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {sortedFiles.map((file, i) => (
              <div
                key={`${file.name}-${i}`}
                onDoubleClick={() => loadToDeck(file, pickFreeDeck())}
                className="flex items-center gap-2 px-2 py-1.5 bg-dark-bg rounded border border-dark-borderLight
                           hover:border-dark-border transition-colors group cursor-pointer"
              >
                {/* File info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <div className="text-text-primary text-xs font-mono truncate">{file.name}</div>
                    {file.isCached && (
                      <span data-ui="badge" className="text-[8px] font-mono px-1 py-0.5 bg-dark-bgTertiary/30 text-text-secondary rounded border border-dark-borderLight/30">
                        CACHED
                      </span>
                    )}
                  </div>
                  <div className="flex gap-3 text-[10px] text-text-muted font-mono">
                    <span>{file.format}</span>
                    {file.bpm > 0 && <span>{file.bpm} BPM</span>}
                    {file.duration > 0 && <span>{formatDuration(file.duration)}</span>}
                  </div>
                </div>

                {/* Add to playlist */}
                <button
                  onClick={async () => {
                    const playlistId = useDJPlaylistStore.getState().activePlaylistId;
                    if (!playlistId) return;
                    // The row holds only a name: without the file's bytes it can be neither analysed nor played later.
                    if (file.rawBuffer) await cacheSourceFile(file.rawBuffer, file.name);
                    useDJPlaylistStore.getState().addTrack(playlistId, {
                      fileName: file.name,
                      trackName: file.song?.name || file.name,
                      format: file.format,
                      bpm: file.bpm,
                      duration: file.duration,
                      addedAt: Date.now(),
                    });
                  }}
                  className="p-1 text-text-muted hover:text-text-primary transition-colors
                             opacity-0 group-hover:opacity-100"
                  title="Add to active playlist"
                >
                  <ListPlus size={12} />
                </button>

                {/* Load buttons */}
                <button data-ui="button"
                  onClick={() => loadToDeck(file, 'A')}
                  className="px-2 py-1 text-[10px] font-mono font-bold rounded
                             bg-dark-bgTertiary/30 text-text-secondary border border-dark-borderLight/50
                             hover:bg-dark-bgHover hover:text-text-primary transition-colors
                             opacity-0 group-hover:opacity-100"
                >
                  1
                </button>
                <button data-ui="button"
                  onClick={() => loadToDeck(file, 'B')}
                  className="px-2 py-1 text-[10px] font-mono font-bold rounded
                             bg-dark-bgTertiary/30 text-text-secondary border border-dark-borderLight/50
                             hover:bg-dark-bgHover hover:text-text-primary transition-colors
                             opacity-0 group-hover:opacity-100"
                >
                  2
                </button>
                {useDJStore.getState().thirdDeckActive && (
                  <button data-ui="button"
                    onClick={() => loadToDeck(file, 'C')}
                    className="px-2 py-1 text-[10px] font-mono font-bold rounded
                               bg-dark-bgTertiary/30 text-text-secondary border border-dark-borderLight/50
                               hover:bg-dark-bgHover hover:text-text-primary transition-colors
                               opacity-0 group-hover:opacity-100"
                  >
                    3
                  </button>
                )}
                <button
                  onClick={() => removeFile(file)}
                  className="p-0.5 text-text-muted hover:text-accent-error transition-colors
                             opacity-0 group-hover:opacity-100"
                >
                  <X size={10} />
                </button>
                <div className="w-14 flex-shrink-0 text-right text-[10px] font-mono text-text-muted">{formatFileSize(file.size)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
