/**
 * FilePreviewPanel - Remote file browsing panels for the FileBrowser dialog.
 * OnlinePanel merges Modland + HVSC into a single unified search view.
 * Legacy ModlandPanel + HVSCPanel kept for backwards compatibility.
 */

import { readFileBrowserMemory, updateFileBrowserMemory } from './fileBrowserMemory';
import { acquireModlandCompanions } from '@/lib/song/acquireSource';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Folder, FileAudio, ArrowLeft, Globe, Search, Loader2, Download, AlertCircle, Play, Square } from 'lucide-react';
import { CustomSelect } from '@components/common/CustomSelect';
import { useIsCoarsePointer } from '@hooks/useBreakpoint';
import {
  searchModland,
  getModlandFormats,
  downloadModlandFile,
  getModlandStatus,
  type ModlandFile,
  type ModlandFormat,
  type ModlandStatus,
} from '@/lib/modlandApi';
import {
  searchModArchive,
  downloadModArchiveFile,
  modArchiveDisplayName,
  type ModArchiveFile,
} from '@/lib/modarchiveApi';
import {
  browseHVSC,
  downloadHVSCFile,
  searchHVSC,
  getFeaturedTunes,
  type HVSCEntry,
} from '@/lib/hvscApi';
import { useRatingsStore, ratingId } from '@/stores/useRatingsStore';
import { useAuthStore } from '@/stores/useAuthStore';
import { StarRating } from '@/components/shared/StarRating';
import { AuthModal } from '@/components/dialogs/AuthModal';

// ── Modland Panel ────────────────────────────────────────────────────────

interface ModlandPanelProps {
  isOpen: boolean;
  onLoadTrackerModule?: (buffer: ArrayBuffer, filename: string, companionFiles?: Map<string, ArrayBuffer>, sourceKey?: string) => Promise<void>;
  onClose: () => void;
}

import { DownloadProgressBorder, useDownloadProgress } from './downloadProgress';
import { Button } from '../ui/Button';
import { SortHeaderCell } from '@components/common/SortHeaderCell';
import { sortEntries, formatFileSize, type SortState } from '@/lib/file/sortEntries';
import type { OnlineSortKey } from './fileBrowserMemory';
const MODLAND_LIMIT = 50;

export const ModlandPanel: React.FC<ModlandPanelProps> = ({ isOpen, onLoadTrackerModule, onClose }) => {
  const [modlandQuery, setModlandQuery] = useState('');
  const [modlandFormat, setModlandFormat] = useState('');
  const [modlandResults, setModlandResults] = useState<ModlandFile[]>([]);
  const [modlandFormats, setModlandFormats] = useState<ModlandFormat[]>([]);
  const [modlandStatus, setModlandStatus] = useState<ModlandStatus | null>(null);
  const [modlandLoading, setModlandLoading] = useState(false);
  const [modlandError, setModlandError] = useState<string | null>(null);
  const [modlandOffset, setModlandOffset] = useState(0);
  const [modlandHasMore, setModlandHasMore] = useState(false);
  const [modlandDownloading, setModlandDownloading] = useState<Set<string>>(new Set());
  const modlandProgress = useDownloadProgress();
  const modlandRatings = useRatingsStore((s) => s.ratings);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const isLoggedIn = useAuthStore(s => !!s.token);
  const modlandSearchTimer = useRef<ReturnType<typeof setTimeout>>(null);
  const modlandSearchRef = useRef<HTMLInputElement>(null);

  // Fetch modland status + formats when tab activates
  useEffect(() => {
    if (!isOpen) return;
    getModlandStatus().then(setModlandStatus).catch((err) => console.warn('Modland status unavailable:', err));
    getModlandFormats().then(setModlandFormats).catch((err) => console.warn('Modland formats unavailable:', err));
    setTimeout(() => modlandSearchRef.current?.focus(), 100);
  }, [isOpen]);

  const doModlandSearch = useCallback(
    async (q: string, fmt: string, newOffset: number, append: boolean) => {
      if (!q && !fmt) {
        if (!append) setModlandResults([]);
        return;
      }
      setModlandLoading(true);
      setModlandError(null);
      try {
        const data = await searchModland({
          q: q || undefined,
          format: fmt || undefined,
          limit: MODLAND_LIMIT,
          offset: newOffset,
        });
        if (append) {
          setModlandResults((prev) => [...prev, ...data.results]);
        } else {
          setModlandResults(data.results);
        }
        setModlandHasMore(data.results.length === MODLAND_LIMIT);
        setModlandOffset(newOffset);

        // Fetch ratings
        const keys = data.results.map(r => r.full_path);
        if (keys.length > 0) {
          void useRatingsStore.getState().loadMany('modland', keys);
        }
      } catch (err) {
        setModlandError(err instanceof Error ? err.message : 'Search failed');
      } finally {
        setModlandLoading(false);
      }
    },
    [],
  );

  // Debounced search trigger
  useEffect(() => {
    if (modlandSearchTimer.current) clearTimeout(modlandSearchTimer.current);
    modlandSearchTimer.current = setTimeout(() => {
      doModlandSearch(modlandQuery, modlandFormat, 0, false);
    }, 300);
    return () => {
      if (modlandSearchTimer.current) clearTimeout(modlandSearchTimer.current);
    };
  }, [modlandQuery, modlandFormat, doModlandSearch]);

  const modlandLoadMore = useCallback(() => {
    doModlandSearch(modlandQuery, modlandFormat, modlandOffset + MODLAND_LIMIT, true);
  }, [modlandQuery, modlandFormat, modlandOffset, doModlandSearch]);

  const handleModlandLoad = useCallback(
    async (file: ModlandFile) => {
      if (!onLoadTrackerModule) return;
      setModlandDownloading((prev) => new Set(prev).add(file.full_path));
      setModlandError(null);
      try {
        // The primary file, then its resolver-named companions. They travel
        // WITH the load (onLoadTrackerModule -> loadFile -> prepareModuleImport),
        // never pre-written into the UADE filesystem: a bob4e.dum loaded that
        // way reached UADE without bob4.ins (2026-10-06).
        const buffer = await downloadModlandFile(file.full_path, modlandProgress.report(file.full_path));
        const companions = await acquireModlandCompanions(file.full_path, buffer);

        await onLoadTrackerModule(buffer, file.filename, companions, ratingId('modland', file.full_path));
        onClose();
      } catch (err) {
        setModlandError(err instanceof Error ? err.message : 'Failed to download');
      } finally {
        setModlandDownloading((prev) => {
          const next = new Set(prev);
          next.delete(file.full_path);
          return next;
        });
        modlandProgress.clear(file.full_path);
      }
    },
    [onLoadTrackerModule, onClose, modlandProgress.report, modlandProgress.clear],
  );

  const handleModlandRate = useCallback(async (key: string, star: number) => {
    if (!isLoggedIn) { setShowAuthModal(true); return; }
    await useRatingsStore.getState().rate('modland', key, star);
  }, [isLoggedIn]);

  return (
    <>
      {/* Modland search bar */}
      <div className="flex-shrink-0 px-4 py-2 bg-dark-bgTertiary border-b border-dark-border flex gap-2 items-center">
        <div className="flex items-center gap-2 text-xs text-text-muted font-mono">
          {modlandStatus?.status === 'ready' && (
            <span>{modlandStatus.totalFiles.toLocaleString()} files</span>
          )}
          {modlandStatus?.status === 'indexing' && (
            <span className="text-accent-warning flex items-center gap-1">
              <Loader2 size={10} className="animate-spin" /> Indexing...
            </span>
          )}
        </div>
        <div className="flex-1 relative">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            ref={modlandSearchRef}
            value={modlandQuery}
            onChange={(e) => setModlandQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Search modules..."
            className="w-full pl-7 pr-2 py-1.5 text-xs font-mono bg-dark-bg border border-dark-borderLight
                       rounded text-text-primary placeholder:text-text-muted/40
                       focus:border-accent-success focus:outline-none transition-colors"
          />
        </div>
        <CustomSelect
          value={modlandFormat}
          onChange={(v) => setModlandFormat(v)}
          options={[
            { value: '', label: 'All formats' },
            ...[...modlandFormats].sort((a, b) => a.format.localeCompare(b.format)).map((f) => ({
              value: f.format,
              label: `${f.format} (${f.count.toLocaleString()})`,
            })),
          ]}
          className="px-2 py-1.5 text-[11px] font-mono bg-dark-bg border border-dark-borderLight
                     rounded text-text-secondary cursor-pointer hover:bg-dark-bgHover transition-colors"
        />
      </div>

      {/* Modland results */}
      <div className="flex-1 min-h-0 overflow-auto p-4">
        <div className="flex flex-col gap-1">
          {modlandError && (
            <div className="flex items-center gap-1.5 text-accent-error text-xs font-mono px-3 py-2 mb-2 bg-accent-error/10 rounded border border-accent-error/20">
              <AlertCircle size={12} />
              {modlandError}
            </div>
          )}

          {modlandResults.length === 0 && !modlandLoading ? (
            <div className="flex flex-col items-center justify-center py-16 text-text-muted">
              <Globe size={32} className="mb-3 opacity-40" />
              <p className="text-sm font-mono">
                {modlandQuery || modlandFormat ? 'No results found' : 'Search the modland archive'}
              </p>
              <p className="text-xs text-text-muted/60 mt-1">
                165K+ tracker modules from ftp.modland.com
              </p>
            </div>
          ) : (
            <>
              {modlandResults.map((file) => (
                <div
                  key={file.full_path}
                  className="relative overflow-hidden flex items-center gap-3 px-3 py-2 bg-dark-bgTertiary rounded border border-transparent
                             hover:bg-dark-bgHover hover:border-dark-border transition-colors group cursor-pointer"
                  onDoubleClick={() => handleModlandLoad(file)}
                >
                  <FileAudio size={16} className="text-text-muted flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-text-primary text-sm font-mono truncate">
                      {file.filename}
                    </div>
                    <div className="flex gap-3 text-xs text-text-muted items-center">
                      <span className="text-accent-success/70">{file.format}</span>
                      <span>{file.author}</span>
                    </div>
                  </div>

                  {/* Star rating */}
                  {(() => {
                    const r = modlandRatings[ratingId('modland', file.full_path)];
                    const avg = r?.avg ?? file.avg_rating ?? 0;
                    const count = r?.count ?? file.vote_count ?? 0;
                    return (
                      <StarRating
                        avg={avg}
                        count={count}
                        userRating={r?.userRating}
                        onRate={(star) => handleModlandRate(file.full_path, star)}
                      />
                    );
                  })()}

                  {modlandDownloading.has(file.full_path) ? (
                    <Loader2 size={14} className="animate-spin text-accent-success flex-shrink-0" />
                  ) : (
                    <Button variant="ghost" size="sm"
                      onClick={() => handleModlandLoad(file)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded
                                 bg-accent-success/30 text-accent-success border border-accent-success/50
                                 hover:bg-accent-success/40 hover:text-accent-success transition-colors
                                 opacity-0 group-hover:opacity-100 flex-shrink-0"
                    >
                      <Download size={12} />
                      Load
                    </Button>
                  )}
                  {modlandDownloading.has(file.full_path) && <DownloadProgressBorder progress={modlandProgress.progress[file.full_path]} />}
                </div>
              ))}

              {modlandHasMore && (
                <Button variant="default" size="sm"
                  onClick={modlandLoadMore}
                  disabled={modlandLoading}
                  className="mt-2 py-2 text-xs font-mono text-text-secondary bg-dark-bgTertiary
                             border border-dark-borderLight rounded hover:bg-dark-bgHover
                             hover:text-text-primary transition-colors disabled:opacity-50"
                >
                  {modlandLoading ? (
                    <span className="flex items-center justify-center gap-1">
                      <Loader2 size={12} className="animate-spin" /> Loading...
                    </span>
                  ) : (
                    'Load more results'
                  )}
                </Button>
              )}
            </>
          )}

          {modlandLoading && modlandResults.length === 0 && (
            <div className="flex items-center justify-center py-16">
              <Loader2 size={20} className="animate-spin text-accent-success" />
            </div>
          )}
        </div>
      </div>
      <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} />
    </>
  );
};

interface HVSCPanelProps {
  isOpen: boolean;
  onLoadTrackerModule?: (buffer: ArrayBuffer, filename: string, companionFiles?: Map<string, ArrayBuffer>, sourceKey?: string) => Promise<void>;
  onClose: () => void;
}

export const HVSCPanel: React.FC<HVSCPanelProps> = ({ isOpen, onLoadTrackerModule, onClose }) => {
  const [hvscPath, setHvscPath] = useState('');
  const [hvscEntries, setHvscEntries] = useState<HVSCEntry[]>([]);
  const [hvscLoading, setHvscLoading] = useState(false);
  const [hvscError, setHvscError] = useState<string | null>(null);
  const [hvscQuery, setHvscQuery] = useState('');
  const [hvscSearchResults, setHvscSearchResults] = useState<HVSCEntry[]>([]);
  const [hvscDownloading, setHvscDownloading] = useState<Set<string>>(new Set());
  const hvscRatings = useRatingsStore((s) => s.ratings);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const isLoggedIn = useAuthStore(s => !!s.token);
  const hvscSearchRef = useRef<HTMLInputElement>(null);
  const hvscSearchTimer = useRef<ReturnType<typeof setTimeout>>(null);

  // Fetch HVSC featured tunes when tab activates
  useEffect(() => {
    if (!isOpen) return;
    
    if (!hvscPath && !hvscQuery) {
      setHvscLoading(true);
      getFeaturedTunes()
        .then((tunes) => {
          setHvscEntries(tunes);
          setHvscError(null);
          const keys = tunes.filter(t => !t.isDirectory).map(t => t.path);
          if (keys.length > 0) void useRatingsStore.getState().loadMany('hvsc', keys);
        })
        .catch((err) => {
          setHvscError(err instanceof Error ? err.message : 'Failed to load featured tunes');
        })
        .finally(() => setHvscLoading(false));
    }
    
    setTimeout(() => hvscSearchRef.current?.focus(), 100);
  }, [isOpen]);

  // Browse HVSC directory
  const browseHVSCDirectory = useCallback(async (path: string) => {
    setHvscLoading(true);
    setHvscError(null);
    try {
      const result = await browseHVSC(path);
      setHvscEntries(result.entries);
      setHvscPath(path);
      setHvscQuery('');
      setHvscSearchResults([]);
      const keys = result.entries.filter((e: HVSCEntry) => !e.isDirectory).map((e: HVSCEntry) => e.path);
      if (keys.length > 0) void useRatingsStore.getState().loadMany('hvsc', keys);
    } catch (err) {
      setHvscError(err instanceof Error ? err.message : 'Failed to browse directory');
    } finally {
      setHvscLoading(false);
    }
  }, []);

  // Search HVSC
  const doHVSCSearch = useCallback(async (query: string) => {
    if (!query) {
      setHvscSearchResults([]);
      if (!hvscPath) {
        getFeaturedTunes().then(setHvscEntries).catch((err) => console.warn('HVSC featured tunes unavailable:', err));
      } else {
        browseHVSCDirectory(hvscPath);
      }
      return;
    }
    
    setHvscLoading(true);
    setHvscError(null);
    try {
      const results = await searchHVSC(query, 100, 0);
      setHvscSearchResults(results);

      // Fetch ratings
      const keys = results.filter(e => !e.isDirectory).map(e => e.path);
      if (keys.length > 0) {
        void useRatingsStore.getState().loadMany('hvsc', keys);
      }
    } catch (err) {
      setHvscError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setHvscLoading(false);
    }
  }, [hvscPath, browseHVSCDirectory]);

  // Debounced HVSC search
  useEffect(() => {
    if (hvscSearchTimer.current) clearTimeout(hvscSearchTimer.current);
    hvscSearchTimer.current = setTimeout(() => {
      doHVSCSearch(hvscQuery);
    }, 300);
    return () => {
      if (hvscSearchTimer.current) clearTimeout(hvscSearchTimer.current);
    };
  }, [hvscQuery, doHVSCSearch]);

  // Handle HVSC file download and load
  const handleHVSCLoad = useCallback(
    async (entry: HVSCEntry) => {
      if (!onLoadTrackerModule) return;
      setHvscDownloading((prev) => new Set(prev).add(entry.path));
      setHvscError(null);
      try {
        const buffer = await downloadHVSCFile(entry.path);
        const filename = entry.path.split('/').pop() || entry.name;
        await onLoadTrackerModule(buffer, filename, undefined, ratingId('hvsc', entry.path));
        onClose();
      } catch (err) {
        setHvscError(err instanceof Error ? err.message : 'Failed to download');
      } finally {
        setHvscDownloading((prev) => {
          const next = new Set(prev);
          next.delete(entry.path);
          return next;
        });
      }
    },
    [onLoadTrackerModule, onClose],
  );

  // Handle HVSC directory navigation
  const handleHVSCDirectoryClick = useCallback((entry: HVSCEntry) => {
    if (entry.isDirectory) {
      browseHVSCDirectory(entry.path);
    } else {
      handleHVSCLoad(entry);
    }
  }, [browseHVSCDirectory, handleHVSCLoad]);

  const handleHvscRate = useCallback(async (key: string, star: number) => {
    if (!isLoggedIn) { setShowAuthModal(true); return; }
    await useRatingsStore.getState().rate('hvsc', key, star);
  }, [isLoggedIn]);

  return (
    <>
      {/* HVSC search/browse bar */}
      <div className="flex-shrink-0 px-4 py-2 bg-dark-bgTertiary border-b border-dark-border flex gap-2 items-center">
        <div className="flex items-center gap-2 text-xs text-text-muted font-mono">
          <FileAudio size={12} />
          <span>80K+ SID tunes</span>
        </div>
        <div className="flex-1 relative">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            ref={hvscSearchRef}
            value={hvscQuery}
            onChange={(e) => setHvscQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Search composers, songs..."
            className="w-full pl-7 pr-2 py-1.5 text-xs font-mono bg-dark-bg border border-dark-borderLight
                       rounded text-text-primary placeholder:text-text-muted/40
                       focus:border-accent-primary focus:outline-none transition-colors"
          />
        </div>
        {hvscPath && (
          <div className="text-xs text-text-muted font-mono truncate max-w-[200px]">
            {hvscPath}
          </div>
        )}
      </div>

      {/* HVSC content */}
      <div className="flex-1 min-h-0 overflow-auto p-4">
        <div className="flex flex-col gap-1">
          {hvscError && (
            <div className="flex items-center gap-1.5 text-accent-error text-xs font-mono px-3 py-2 mb-2 bg-accent-error/10 rounded border border-accent-error/20">
              <AlertCircle size={12} />
              {hvscError}
            </div>
          )}

          {/* Show search results if searching, otherwise show browse entries */}
          {hvscQuery ? (
            // Search results
            hvscSearchResults.length === 0 && !hvscLoading ? (
              <div className="flex flex-col items-center justify-center py-16 text-text-muted">
                <FileAudio size={32} className="mb-3 opacity-40" />
                <p className="text-sm font-mono">No results found</p>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {hvscSearchResults.map((entry) => (
                  <div
                    key={entry.path}
                    className="flex items-center gap-3 px-3 py-2 bg-dark-bgTertiary rounded border border-transparent
                               hover:bg-dark-bgHover hover:border-dark-border transition-colors group cursor-pointer"
                    onClick={() => entry.isDirectory ? browseHVSCDirectory(entry.path) : handleHVSCLoad(entry)}
                  >
                    {entry.isDirectory ? (
                      <Folder size={16} className="text-accent-primary flex-shrink-0" />
                    ) : (
                      <FileAudio size={16} className="text-text-muted flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-text-primary text-sm font-mono truncate">
                        {entry.name}
                      </div>
                      <div className="flex text-xs text-text-muted truncate items-center gap-1">
                        <span>{entry.author ? `${entry.author} — ` : ''}{entry.path}</span>
                      </div>
                    </div>

                    {/* Star rating */}
                    {!entry.isDirectory && (() => {
                      const r = hvscRatings[ratingId('hvsc', entry.path)];
                      const avg = r?.avg ?? entry.avg_rating ?? 0;
                      const count = r?.count ?? entry.vote_count ?? 0;
                      return (
                        <StarRating
                          avg={avg}
                          count={count}
                          userRating={r?.userRating}
                          onRate={(star) => handleHvscRate(entry.path, star)}
                        />
                      );
                    })()}

                    {!entry.isDirectory && (
                      hvscDownloading.has(entry.path) ? (
                        <Loader2 size={14} className="animate-spin text-accent-primary flex-shrink-0" />
                      ) : (
                        <Button variant="ghost" size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleHVSCLoad(entry);
                          }}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded
                                     bg-accent-primary/30 text-accent-primary border border-accent-primary/50
                                     hover:bg-accent-primary/40 hover:text-accent-primary transition-colors
                                     opacity-0 group-hover:opacity-100 flex-shrink-0"
                        >
                          <Download size={12} />
                          Load
                        </Button>
                      )
                    )}
                  </div>
                ))}
              </div>
            )
          ) : (
            // Browse mode (featured or directory)
            hvscEntries.length === 0 && !hvscLoading ? (
              <div className="flex flex-col items-center justify-center py-16 text-text-muted">
                <FileAudio size={32} className="mb-3 opacity-40" />
                <p className="text-sm font-mono">Browse the HVSC collection</p>
                <p className="text-xs text-text-muted/60 mt-1">
                  80K+ C64 SID tunes
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {/* Back button for directories */}
                {hvscPath && (
                  <div
                    className="sticky -top-4 z-10 -mx-4 -mt-4 flex items-center gap-3 px-4 py-2 bg-dark-bgTertiary border-b border-dark-borderLight
                               hover:bg-dark-bgHover transition-colors cursor-pointer"
                    onClick={() => {
                      const parentPath = hvscPath.split('/').slice(0, -1).join('/');
                      browseHVSCDirectory(parentPath);
                    }}
                  >
                    <ArrowLeft size={16} className="text-text-muted" />
                    <span className="text-text-secondary text-sm font-mono">..(back)</span>
                  </div>
                )}

                {hvscEntries.map((entry) => (
                  <div
                    key={entry.path}
                    className="flex items-center gap-3 px-3 py-2 bg-dark-bgTertiary rounded border border-transparent
                               hover:bg-dark-bgHover hover:border-dark-border transition-colors group cursor-pointer"
                    onClick={() => handleHVSCDirectoryClick(entry)}
                  >
                    {entry.isDirectory ? (
                      <Folder size={16} className="text-accent-primary flex-shrink-0" />
                    ) : (
                      <FileAudio size={16} className="text-text-muted flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-text-primary text-sm font-mono truncate">
                        {entry.name}
                      </div>
                      {entry.size && (
                        <div className="text-xs text-text-muted">
                          {(entry.size / 1024).toFixed(1)} KB
                        </div>
                      )}
                    </div>

                    {/* Star rating */}
                    {!entry.isDirectory && (() => {
                      const r = hvscRatings[ratingId('hvsc', entry.path)];
                      const avg = r?.avg ?? entry.avg_rating ?? 0;
                      const count = r?.count ?? entry.vote_count ?? 0;
                      return (
                        <StarRating
                          avg={avg}
                          count={count}
                          userRating={r?.userRating}
                          onRate={(star) => handleHvscRate(entry.path, star)}
                        />
                      );
                    })()}

                    {!entry.isDirectory && (
                      hvscDownloading.has(entry.path) ? (
                        <Loader2 size={14} className="animate-spin text-accent-primary flex-shrink-0" />
                      ) : (
                        <Button variant="ghost" size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleHVSCLoad(entry);
                          }}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded
                                     bg-accent-primary/30 text-accent-primary border border-accent-primary/50
                                     hover:bg-accent-primary/40 hover:text-accent-primary transition-colors
                                     opacity-0 group-hover:opacity-100 flex-shrink-0"
                        >
                          <Download size={12} />
                          Load
                        </Button>
                      )
                    )}
                  </div>
                ))}
              </div>
            )
          )}

          {hvscLoading && (
            <div className="flex items-center justify-center py-16">
              <Loader2 size={20} className="animate-spin text-accent-primary" />
            </div>
          )}
        </div>
      </div>
      <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} />
    </>
  );
};

// ── Unified Online Panel ─────────────────────────────────────────────────

type SearchSource = 'all' | 'modland' | 'hvsc' | 'modarchive';

interface OnlineResult {
  source: 'modland' | 'hvsc' | 'modarchive';
  key: string;
  filename: string;
  format: string;
  author: string;
  avg_rating?: number;
  vote_count?: number;
  /** The Mod Archive only: the real file name (filename above carries the title). */
  archiveFilename?: string;
  /** Bytes, when the source reports it (HVSC, The Mod Archive; Modland does not). */
  size?: number;
}

function modlandToResult(f: ModlandFile): OnlineResult {
  return { source: 'modland', key: f.full_path, filename: f.filename, format: f.format, author: f.author, avg_rating: f.avg_rating, vote_count: f.vote_count };
}

function hvscToResult(e: HVSCEntry): OnlineResult {
  return { source: 'hvsc', key: e.path, filename: e.name, format: 'SID', author: e.author || '', avg_rating: e.avg_rating, vote_count: e.vote_count, size: e.size };
}

function modarchiveToResult(f: ModArchiveFile): OnlineResult {
  return { source: 'modarchive', key: String(f.id), filename: modArchiveDisplayName(f), format: f.format || f.extension.toUpperCase(), author: f.author, archiveFilename: f.filename, size: f.bytes || undefined };
}

interface OnlinePanelProps {
  isOpen: boolean;
  onLoadTrackerModule?: (buffer: ArrayBuffer, filename: string, companionFiles?: Map<string, ArrayBuffer>, sourceKey?: string) => Promise<void>;
  onClose: () => void;
}

const ONLINE_LIMIT = 50;

export const OnlinePanel: React.FC<OnlinePanelProps> = ({ isOpen, onLoadTrackerModule, onClose }) => {
  // The last search and its results come back when the dialog reopens.
  const [remembered] = useState(() => readFileBrowserMemory().online);
  // A finger has no double-click (iOS turns double-tap into zoom): one tap loads.
  const coarsePointer = useIsCoarsePointer();
  const restoredSearch = useRef(remembered);
  const [query, setQuery] = useState(remembered?.query ?? '');
  const [source, setSource] = useState<SearchSource>(remembered?.source ?? 'all');
  const [format, setFormat] = useState(remembered?.format ?? '');
  const [results, setResults] = useState<OnlineResult[]>((remembered?.results as OnlineResult[] | undefined) ?? []);
  const [previewingKey, setPreviewingKey] = useState<string | null>(null);
  const [formats, setFormats] = useState<ModlandFormat[]>([]);
  const [status, setStatus] = useState<ModlandStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(remembered?.offset ?? 0);
  const [hasMore, setHasMore] = useState(remembered?.hasMore ?? false);
  const [downloading, setDownloading] = useState<Set<string>>(new Set());
  const downloadProgress = useDownloadProgress();
  const [sort, _setSort] = useState<SortState<OnlineSortKey>>(() => readFileBrowserMemory().onlineSort);
  const setSort = useCallback((next: SortState<OnlineSortKey>) => {
    updateFileBrowserMemory({ onlineSort: next });
    _setSort(next);
  }, []);
  const sortedResults = useMemo(() => sortEntries(results, sort, {
    name: (r) => r.filename,
    format: (r) => r.format,
    author: (r) => r.author,
    size: (r) => r.size,
  }, { tieBreak: 'name' }), [results, sort]);
  const ratings = useRatingsStore((s) => s.ratings);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const isLoggedIn = useAuthStore(s => !!s.token);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(null);
  const previewEngineRef = useRef<{
    mode: 'uade' | 'openmpt' | 'sid';
    stop: () => void;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    getModlandStatus().then(setStatus).catch(() => {});
    getModlandFormats().then(fmts => setFormats(fmts.sort((a, b) => a.format.localeCompare(b.format)))).catch(() => {});
    setTimeout(() => searchRef.current?.focus(), 100);
  }, [isOpen]);

  // Stop preview when dialog closes
  useEffect(() => {
    if (!isOpen && previewEngineRef.current) {
      try { previewEngineRef.current.stop(); } catch { /* ok */ }
      previewEngineRef.current = null;
      setPreviewingKey(null);
    }
  }, [isOpen]);

  const doSearch = useCallback(async (q: string, fmt: string, src: SearchSource, newOffset: number, append: boolean) => {
    if (!q && (!fmt || src === 'modarchive')) {
      if (!append) setResults([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      let combined: OnlineResult[] = [];
      let moreResults = false;

      if (src === 'all' || src === 'modland') {
        const data = await searchModland({ q: q || undefined, format: fmt || undefined, limit: ONLINE_LIMIT, offset: newOffset });
        combined.push(...data.results.map(modlandToResult));
        if (data.results.length === ONLINE_LIMIT) moreResults = true;
      }

      if ((src === 'all' || src === 'hvsc') && q && !fmt) {
        try {
          const hvscResults = await searchHVSC(q, ONLINE_LIMIT, newOffset);
          combined.push(...hvscResults.filter(e => !e.isDirectory).map(hvscToResult));
          if (hvscResults.length === ONLINE_LIMIT) moreResults = true;
        } catch { /* HVSC may be unavailable */ }
      }

      // Explicit only: the Mod Archive API is key-gated and rate limited, so "All Sources" never calls it.
      if (src === 'modarchive' && q) {
        const page = newOffset / ONLINE_LIMIT + 1;
        const data = await searchModArchive({ q, page });
        combined.push(...data.results.map(modarchiveToResult));
        moreResults = page < data.totalPages;
      }

      if (append) {
        setResults(prev => [...prev, ...combined]);
      } else {
        setResults(combined);
      }
      setHasMore(moreResults);
      setOffset(newOffset);

      const modlandKeys = combined.filter(r => r.source === 'modland').map(r => r.key);
      const hvscKeys = combined.filter(r => r.source === 'hvsc').map(r => r.key);
      void useRatingsStore.getState().loadMany('modland', modlandKeys);
      void useRatingsStore.getState().loadMany('hvsc', hvscKeys);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    updateFileBrowserMemory({ online: { query, source, format, results, offset, hasMore } });
  }, [query, source, format, results, offset, hasMore]);

  useEffect(() => {
    // First pass after a restore: the remembered results ARE this search.
    const r = restoredSearch.current;
    if (r && r.query === query && r.format === format && r.source === source) {
      restoredSearch.current = null;
      if (r.results.length > 0) {
        const rows = r.results as OnlineResult[];
        for (const src of ['modland', 'hvsc'] as const) {
          void useRatingsStore.getState().loadMany(src, rows.filter((x) => x.source === src).map((x) => x.key));
        }
        return;
      }
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      doSearch(query, format, source, 0, false);
    }, 300);
    return () => { if (searchTimer.current) clearTimeout(searchTimer.current); };
  }, [query, format, source, doSearch]);

  const loadMore = useCallback(() => {
    doSearch(query, format, source, offset + ONLINE_LIMIT, true);
  }, [query, format, source, offset, doSearch]);

  /** Download an item and return {buffer, filename, companions}. Shared by
   *  handleLoad (load+close) and handlePreview (load+play, keep dialog open). */
  const downloadItem = useCallback(async (item: OnlineResult, onProgress?: (p: import('@/lib/modlandApi').DownloadProgress) => void) => {
    let buffer: ArrayBuffer;
    let companions: Map<string, ArrayBuffer> | undefined;
    let filename = item.filename;

    if (item.source === 'hvsc') {
      let raw: ArrayBuffer;
      try {
        raw = await downloadHVSCFile(item.key);
      } catch (fetchErr) {
        throw new Error(`HVSC download failed: ${(fetchErr as Error).message}`);
      }
      const { normalizeHVSCDownload } = await import('@/lib/hvsc/normalizeHVSCDownload');
      const normalized = normalizeHVSCDownload(raw, filename);
      buffer = normalized.buffer;
      filename = normalized.filename;
    } else if (item.source === 'modarchive') {
      filename = item.archiveFilename ?? item.filename;
      try {
        buffer = await downloadModArchiveFile(Number(item.key), filename, onProgress);
      } catch (fetchErr) {
        throw new Error(`The Mod Archive download failed: ${(fetchErr as Error).message}`);
      }
    } else {
      try {
        buffer = await downloadModlandFile(item.key, onProgress);
      } catch (fetchErr) {
        throw new Error(`Modland download failed: ${(fetchErr as Error).message}`);
      }

      companions = await acquireModlandCompanions(item.key, buffer).catch(() => undefined);
    }

    return { buffer, filename, companions };
  }, []);

  // ── Direct audio preview (no tracker load) ─────────────────────────────
  // previewEngineRef (declared with other refs above) tracks the active
  // preview engine so stopPreview can tear it down.

  const stopPreview = useCallback(() => {
    const engine = previewEngineRef.current;
    if (engine) {
      try { engine.stop(); } catch { /* ok */ }
      previewEngineRef.current = null;
    }
    setPreviewingKey(null);
  }, []);

  const handleLoad = useCallback(async (item: OnlineResult) => {
    if (!onLoadTrackerModule) return;
    stopPreview(); // stop any active preview before loading into tracker
    setDownloading(prev => new Set(prev).add(item.key));
    setError(null);
    try {
      const { buffer, filename, companions } = await downloadItem(item, downloadProgress.report(item.key));
      await onLoadTrackerModule(buffer, filename, companions, item.source === 'modarchive' ? undefined : ratingId(item.source, item.key));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download');
    } finally {
      setDownloading(prev => { const s = new Set(prev); s.delete(item.key); return s; });
      downloadProgress.clear(item.key);
    }
  }, [onLoadTrackerModule, onClose, downloadItem, stopPreview, downloadProgress.report, downloadProgress.clear]);

  const handlePreview = useCallback(async (item: OnlineResult) => {
    // Toggle off if already previewing this item
    if (previewingKey === item.key) { stopPreview(); return; }
    stopPreview();
    setPreviewingKey(item.key);
    setDownloading(prev => new Set(prev).add(item.key));
    setError(null);
    try {
      const { buffer, filename, companions } = await downloadItem(item, downloadProgress.report(item.key));

      // SID files → C64SIDEngine direct playback
      if (item.source === 'hvsc' || /\.sid$/i.test(filename)) {
        const { C64SIDEngine } = await import('@/engine/C64SIDEngine');
        const { getDevilboxAudioContext } = await import('@/utils/audio-context');
        const ctx = getDevilboxAudioContext();
        const sid = new C64SIDEngine(new Uint8Array(buffer));
        await sid.init(ctx, ctx.destination);
        await sid.play();
        previewEngineRef.current = {
          mode: 'sid',
          stop: () => {
            sid.stop();
            sid.getOutputNode()?.disconnect();
          },
        };
        return;
      }

      // UADE-family Amiga formats → UADEEngine direct playback
      const { isUADEFormat } = await import('@/lib/import/formats/UADEParser');
      if (isUADEFormat(filename)) {
        const { UADEEngine } = await import('@engine/uade/UADEEngine');
        const { getDevilboxAudioContext } = await import('@/utils/audio-context');
        // The preview's own engine: the editor song's module and companions are not touched.
        const uade = UADEEngine.getPreviewInstance();
        await uade.ready();
        uade.stop();
        await uade.loadForPlayback(buffer, filename, 0, false, companions);
        const ctx = getDevilboxAudioContext();
        try { uade.output.connect(ctx.destination); } catch { /* already connected */ }
        uade.play();
        previewEngineRef.current = {
          mode: 'uade',
          stop: () => {
            uade.stop();
            try { uade.output.disconnect(ctx.destination); } catch { /* ok */ }
          },
        };
        return;
      }

      // Everything else (MOD/XM/IT/S3M/etc.) → LibopenmptEngine direct playback
      const { LibopenmptEngine } = await import('@/engine/libopenmpt/LibopenmptEngine');
      const { getDevilboxAudioContext } = await import('@/utils/audio-context');
      const openmpt = LibopenmptEngine.getInstance();
      await openmpt.ready();
      openmpt.stop();
      await openmpt.loadTune(buffer);
      const ctx = getDevilboxAudioContext();
      try { openmpt.output.disconnect(); } catch { /* nothing connected */ }
      openmpt.output.connect(ctx.destination);
      openmpt.play();
      previewEngineRef.current = {
        mode: 'openmpt',
        stop: () => {
          openmpt.stop();
          try { openmpt.output.disconnect(ctx.destination); } catch { /* ok */ }
        },
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to preview');
      setPreviewingKey(null);
    } finally {
      setDownloading(prev => { const s = new Set(prev); s.delete(item.key); return s; });
      downloadProgress.clear(item.key);
    }
  }, [previewingKey, stopPreview, downloadItem, downloadProgress.report, downloadProgress.clear]);

  const handleRate = useCallback(async (item: OnlineResult, star: number) => {
    // The ratings service knows Modland and HVSC only; archive rows show no stars.
    if (item.source === 'modarchive') return;
    if (!isLoggedIn) { setShowAuthModal(true); return; }
    await useRatingsStore.getState().rate(item.source, item.key, star);
  }, [isLoggedIn]);

  return (
    <>
      <div className="flex-shrink-0 px-4 py-2 bg-dark-bgTertiary border-b border-dark-border flex gap-2 items-center">
        <div className="flex items-center gap-2 text-xs text-text-muted font-mono">
          {status?.status === 'ready' && (
            <span>{status.totalFiles.toLocaleString()} files</span>
          )}
        </div>
        <div className="flex-1 relative">
          <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Search modules & SIDs..."
            className="w-full pl-7 pr-2 py-1.5 text-xs font-mono bg-dark-bg border border-dark-borderLight
                       rounded text-text-primary placeholder:text-text-muted/40
                       focus:border-accent-primary focus:outline-none transition-colors"
          />
        </div>
        <CustomSelect
          value={source}
          onChange={(v) => setSource(v as SearchSource)}
          options={[
            { value: 'all', label: 'All Sources' },
            { value: 'modland', label: 'Modland' },
            { value: 'hvsc', label: 'HVSC (SID)' },
            { value: 'modarchive', label: 'The Mod Archive' },
          ]}
        />
        {(source === 'all' || source === 'modland') && (
          <CustomSelect
            value={format}
            onChange={(v) => setFormat(v)}
            options={[
              { value: '', label: 'All formats' },
              ...formats.map((f) => ({
                value: f.format,
                label: `${f.format} (${f.count.toLocaleString()})`,
              })),
            ]}
          />
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4">
        <div className="flex flex-col gap-1">
          {error && (
            <div className="flex items-center gap-1.5 text-accent-error text-xs font-mono px-3 py-2 mb-2 bg-accent-error/10 rounded border border-accent-error/20">
              <AlertCircle size={12} />
              {error}
            </div>
          )}

          {results.length === 0 && !loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-text-muted">
              <Globe size={32} className="mb-3 opacity-40" />
              <p className="text-sm font-mono">
                {query || format ? 'No results found' : 'Search online music archives'}
              </p>
              <p className="text-xs text-text-muted/60 mt-1">
                190K+ tracker modules &bull; 80K+ C64 SID tunes
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 px-3">
                <div className="w-4 flex-shrink-0" />
                <div className="flex-1 min-w-0 flex items-center gap-3">
                  <SortHeaderCell column="name" label="Name" sort={sort} onSort={setSort} />
                  <SortHeaderCell column="format" label="Format" sort={sort} onSort={setSort} />
                  <SortHeaderCell column="author" label="Author" sort={sort} onSort={setSort} />
                </div>
                <SortHeaderCell column="size" label="Size" sort={sort} onSort={setSort} className="w-16 flex-shrink-0" align="right" />
              </div>
              {sortedResults.map((item) => (
                <div
                  key={`${item.source}:${item.key}`}
                  className="relative overflow-hidden flex items-center gap-3 px-3 py-2 bg-dark-bgTertiary rounded border border-transparent
                             hover:bg-dark-bgHover hover:border-dark-border transition-colors group cursor-pointer"
                  onClick={coarsePointer ? () => handleLoad(item) : undefined}
                  onDoubleClick={() => handleLoad(item)}
                >
                  <FileAudio size={16} className="text-text-muted flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-text-primary text-sm font-mono truncate">{item.filename}</div>
                    <div className="flex gap-3 text-xs text-text-muted items-center">
                      <span className={item.source === 'hvsc' ? 'text-accent-highlight/70' : 'text-accent-success/70'}>{item.format}</span>
                      <span>{item.author}</span>
                      <span className="text-text-muted/40">{item.source === 'hvsc' ? 'HVSC' : item.source === 'modarchive' ? 'The Mod Archive' : 'Modland'}</span>
                    </div>
                  </div>

                  {item.source !== 'modarchive' && (() => {
                    const r = ratings[ratingId(item.source, item.key)];
                    const avg = r?.avg ?? item.avg_rating ?? 0;
                    const count = r?.count ?? item.vote_count ?? 0;
                    return (
                      <StarRating
                        avg={avg}
                        count={count}
                        userRating={r?.userRating}
                        onRate={(star) => handleRate(item, star)}
                      />
                    );
                  })()}

                  {downloading.has(item.key) && previewingKey !== item.key ? (
                    <Loader2 size={14} className="animate-spin text-accent-primary flex-shrink-0" />
                  ) : (
                    <>
                      <Button variant="ghost" size="sm"
                        onClick={(e) => { e.stopPropagation(); handlePreview(item); }}
                        className={`p-1.5 rounded transition-all flex-shrink-0 ${
                          previewingKey === item.key
                            ? 'text-accent-success bg-accent-success/15 hover:bg-accent-success/25 opacity-100'
                            : 'text-accent-primary bg-accent-primary/10 hover:bg-accent-primary/20 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100'
                        }`}
                        title={previewingKey === item.key ? 'Stop preview' : 'Preview'}
                      >
                        {previewingKey === item.key ? <Square size={14} /> : <Play size={14} />}
                      </Button>
                      <Button variant="ghost" size="sm"
                        onClick={(e) => { e.stopPropagation(); handleLoad(item); }}
                        className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded
                                   bg-accent-primary/10 text-accent-primary border border-accent-primary/30
                                   hover:bg-accent-primary/20 hover:text-accent-highlight transition-colors
                                   opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 flex-shrink-0"
                      >
                        <Download size={12} />
                        Load
                      </Button>
                    </>
                  )}
                  <div className="w-16 flex-shrink-0 text-right text-xs font-mono text-text-muted">{formatFileSize(item.size)}</div>
                  {downloading.has(item.key) && <DownloadProgressBorder progress={downloadProgress.progress[item.key]} />}
                </div>
              ))}

              {hasMore && (
                <Button variant="default" size="sm"
                  onClick={loadMore}
                  disabled={loading}
                  className="mt-2 py-2 text-xs font-mono text-text-secondary bg-dark-bgTertiary
                             border border-dark-borderLight rounded hover:bg-dark-bgHover
                             hover:text-text-primary transition-colors disabled:opacity-50"
                >
                  {loading ? (
                    <span className="flex items-center justify-center gap-1">
                      <Loader2 size={12} className="animate-spin" /> Loading...
                    </span>
                  ) : (
                    'Load more results'
                  )}
                </Button>
              )}
            </>
          )}

          {loading && results.length === 0 && (
            <div className="flex items-center justify-center py-16">
              <Loader2 size={20} className="animate-spin text-accent-primary" />
            </div>
          )}
        </div>
      </div>
      <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} />
    </>
  );
};
