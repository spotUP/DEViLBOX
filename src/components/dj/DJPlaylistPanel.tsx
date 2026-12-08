/**
 * DJPlaylistPanel - Full-featured playlist manager for the DJ view.
 *
 * Features: CRUD, multi-select (Shift/Cmd+click), keyboard nav, @dnd-kit drag
 * reorder, right-click context menu, search/filter, virtual scrolling,
 * import/export (M3U/JSON), undo/redo, confirmations, track metadata editing.
 */

import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  GripVertical,
  ArrowUpDown,
  Search,
  Copy,
  Download,
  Upload,
} from 'lucide-react';
import {
  useDJPlaylistStore,
  type PlaylistTrack,
  type DJPlaylist,
} from '@/stores/useDJPlaylistStore';
import { useDJStore } from '@/stores/useDJStore';
import { useShallow } from 'zustand/react/shallow';
import { getDJEngine } from '@/engine/dj/DJEngine';
import { openDeckTrack } from '@/lib/song/openSong';
import { acquireForDeck } from '@/lib/song/acquireSource';
import { detectBPM, estimateSongDuration } from '@/engine/dj/DJBeatDetector';
import { cacheSong } from '@/engine/dj/DJSongCache';
import { smartSort, sortByBPM, sortByKey, sortByEnergy, sortByName, typeAheadIndex } from '@/engine/dj/DJPlaylistSort';
import { camelotDisplay, camelotColor } from '@/engine/dj/DJKeyUtils';
import { getDJPipeline } from '@/engine/dj/DJPipeline';
import { loadRenderToDeck } from '@/engine/dj/DJTrackLoader';
import { isAudioFile } from '@/lib/audioFileUtils';
import { cacheSourceFile } from '@/engine/dj/DJAudioCache';
import { isUADEFormat } from '@/lib/import/formats/UADEParser';
import { loadUADEToDeck } from '@/engine/dj/DJUADEPrerender';
import { precachePlaylist, type PrecacheProgress } from '@/engine/dj/DJPlaylistPrecache';
import { getCachedFilenames } from '@/engine/dj/DJAudioCache';
import { CustomSelect } from '@components/common/CustomSelect';
import { ContextMenu, useContextMenu, type MenuItemType } from '@components/common/ContextMenu';
import { showConfirm } from '@/stores/useConfirmStore';
import { DJTrackEditModal } from './DJTrackEditModal';

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function exportToM3U(playlist: DJPlaylist): string {
  const lines = ['#EXTM3U', `#PLAYLIST:${playlist.name}`];
  for (const t of playlist.tracks) {
    const dur = Math.round(t.duration || -1);
    lines.push(`#EXTINF:${dur},${t.trackName}`);
    lines.push(t.fileName);
  }
  return lines.join('\n');
}

function exportToJSON(playlist: DJPlaylist): string {
  return JSON.stringify(playlist, null, 2);
}

function parseM3U(content: string): Array<Omit<PlaylistTrack, 'id'>> {
  const lines = content.split(/\r?\n/).filter((l) => l.trim());
  const tracks: Array<Omit<PlaylistTrack, 'id'>> = [];
  let pendingName = '';
  let pendingDuration = 0;
  for (const line of lines) {
    if (line.startsWith('#EXTINF:')) {
      const match = line.match(/#EXTINF:(-?\d+),(.+)/);
      if (match) {
        pendingDuration = Math.max(0, parseInt(match[1], 10));
        pendingName = match[2].trim();
      }
    } else if (!line.startsWith('#')) {
      const fileName = line.trim();
      tracks.push({
        fileName,
        trackName: pendingName || fileName.replace(/\.[^.]+$/, ''),
        format: (fileName.split('.').pop() || 'MOD').toUpperCase(),
        bpm: 0,
        duration: pendingDuration,
        addedAt: Date.now(),
      });
      pendingName = '';
      pendingDuration = 0;
    }
  }
  return tracks;
}

function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const TRACK_ROW_HEIGHT = 32;

// ── DJ FX Presets (per-song master FX override) ─────────────────────────────
//
// Legacy compact list is defined in @/engine/dj/DJPerSongFx so the
// engine-side apply helper has no dependency back on this UI layer. We
// re-export here to keep existing imports (components) working.

export { DJ_FX_PRESETS } from '@/engine/dj/DJPerSongFx';
import { DJ_FX_PRESETS } from '@/engine/dj/DJPerSongFx';

// Full master FX library grouped by tag — matches the dropdown in
// DJFxQuickPresets and DJPlaylistModal so per-song assignments pick from
// the same master list the user sees everywhere else.
import { FX_PRESETS } from '@/constants/fxPresets';
const MASTER_FX_GROUPS: Array<{ category: string; presets: typeof FX_PRESETS }> = (() => {
  const byCat: Record<string, typeof FX_PRESETS> = {};
  for (const p of FX_PRESETS) {
    const cat = p.tags[0] ?? 'Other';
    if (!byCat[cat]) byCat[cat] = [];
    byCat[cat].push(p);
  }
  const cats = Object.keys(byCat).sort((a, b) => {
    if (a === 'DJ') return -1;
    if (b === 'DJ') return 1;
    return a.localeCompare(b);
  });
  return cats.map((category) => ({ category, presets: byCat[category] }));
})();

/** Resolve the human-readable label for a stored masterFxPreset value.
 *  Tries master FX_PRESETS first (new scheme — value is preset.name), then
 *  falls back to legacy DJ_FX_PRESETS (value is preset.key). */
function resolveFxPresetLabel(stored: string): string {
  const fx = FX_PRESETS.find((p) => p.name === stored);
  if (fx) return fx.name;
  const legacy = DJ_FX_PRESETS.find((p) => p.key === stored);
  return legacy?.label ?? stored;
}

// ── Sortable Track Row ──────────────────────────────────────────────────────

interface SortableTrackRowProps {
  track: PlaylistTrack;
  index: number;
  isSelected: boolean;
  isFocused: boolean;
  isLoading: boolean;
  loadingDeckId: string | null;
  isAutoDJCurrent: boolean;
  isAutoDJNext: boolean;
  thirdDeckActive: boolean;
  isPreviewing: boolean;
  onLoadToDeck: (track: PlaylistTrack, deckId: 'A' | 'B' | 'C', index: number) => void;
  onRemove: (index: number) => void;
  onClick: (index: number, e: React.MouseEvent) => void;
  onDoubleClick: (track: PlaylistTrack, index: number) => void;
  onPreview: (track: PlaylistTrack, index: number) => void;
  onStopPreview: () => void;
  onSetFxPreset: (index: number, preset: string | undefined) => void;
}

const SortableTrackRow: React.FC<SortableTrackRowProps> = React.memo(({
  track,
  index,
  isSelected,
  isFocused,
  isLoading,
  loadingDeckId,
  isAutoDJCurrent,
  isAutoDJNext,
  thirdDeckActive,
  isPreviewing,
  onLoadToDeck,
  onRemove,
  onClick,
  onDoubleClick,
  onPreview,
  onStopPreview,
  onSetFxPreset,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: track.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    height: TRACK_ROW_HEIGHT,
  };

  const [isHovered, setIsHovered] = useState(false);

  const bgClass = isLoading
    ? 'bg-accent-primary/20'
    : isDragging
      ? 'bg-accent-primary/20'
      : isSelected
        ? 'bg-accent-primary/10'
        : isAutoDJCurrent
          ? 'bg-accent-primary/20'
          : isAutoDJNext
            ? 'bg-accent-primary/20'
            : isHovered
              ? 'bg-dark-bgHover'
              : '';

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-track-index={index}
      // select-none prevents the browser's native text-range selection from
      // triggering on shift-click (which otherwise overlays a big blue
      // highlight across rows and obscures the real multi-select state).
      className={`flex items-center gap-1.5 px-1.5 border-b border-dark-border transition-colors cursor-pointer select-none ${bgClass} ${isFocused ? 'ring-1 ring-accent-primary/40 ring-inset' : ''}`}
      onClick={(e) => onClick(index, e)}
      onDoubleClick={() => onDoubleClick(track, index)}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
    >
      <div {...attributes} {...listeners} className="cursor-grab touch-none">
        <GripVertical size={8} className="text-text-muted/20 hover:text-text-muted/50 shrink-0" />
      </div>
      <span className="text-xs font-mono text-text-muted/30 w-4 text-right shrink-0">
        {index + 1}
      </span>
      {isLoading ? (
        <span className="text-text-secondary text-[9px] shrink-0 animate-pulse" title={`Loading to deck ${loadingDeckId}`}>
          {loadingDeckId}
        </span>
      ) : track.isBad ? (
        <span className="text-accent-error text-[9px] shrink-0" title={`Bad: ${track.badReason}`}>✗</span>
      ) : track.played ? (
        <span className="text-text-muted text-[9px] shrink-0" title="Played">P</span>
      ) : null}
      <span className={`flex-1 text-xs font-mono truncate min-w-0 ${
        isLoading ? 'text-accent-primary' : track.isBad ? 'text-accent-error/90' : track.played ? 'text-text-muted/40' : 'text-text-secondary'
      }`}>
        {track.trackName}
      </span>
      {track.bpm > 0 && (
        <span className="text-xs font-mono text-text-muted/40 shrink-0" title={`${track.bpm} BPM`}>
          {Math.round(track.bpm)}
        </span>
      )}
      {track.musicalKey && (
        <span
          className="text-[10px] font-mono font-bold shrink-0 px-1 rounded"
          style={{ color: camelotColor(track.musicalKey), backgroundColor: `${camelotColor(track.musicalKey)}15` }}
        >
          {camelotDisplay(track.musicalKey)}
        </span>
      )}
      {track.duration > 0 && (
        <span className="text-xs font-mono text-text-muted/30 shrink-0">{formatDuration(track.duration)}</span>
      )}
      {/* Per-song FX preset indicator */}
      {track.masterFxPreset && (
        <span className="text-[9px] font-mono text-text-secondary shrink-0 px-0.5 bg-dark-bgTertiary/10 rounded" title={`FX: ${resolveFxPresetLabel(track.masterFxPreset)}`}>
          FX
        </span>
      )}
      <span className={`flex items-center gap-0.5 shrink-0 transition-opacity ${isHovered || isFocused ? 'opacity-100' : 'opacity-0 pointer-events-none w-0 overflow-hidden'}`}>
        {/* Preview button */}
        <button
          onClick={(e) => { e.stopPropagation(); isPreviewing ? onStopPreview() : onPreview(track, index); }}
          className={`px-1 text-xs font-mono font-bold transition-colors ${isPreviewing ? 'text-accent-primary hover:text-accent-primary' : 'text-text-muted/60 hover:text-text-muted'}`}
          title={isPreviewing ? 'Stop preview' : 'Preview track'}
        >{isPreviewing ? '■' : '▸'}</button>
        {/* FX preset selector — sources the full master FX_PRESETS library */}
        <select
          value={track.masterFxPreset || ''}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => { e.stopPropagation(); onSetFxPreset(index, e.target.value || undefined); }}
          className="text-[9px] bg-transparent border border-dark-border/50 rounded text-text-muted/60 hover:text-text-muted px-0.5 max-w-[48px] cursor-pointer"
          title="Per-song master FX preset"
        >
          {/* Empty value + explicit "None" so selecting it reads as
              "remove FX from this track" rather than an ambiguous blank. */}
          <option value="">— None —</option>
          {MASTER_FX_GROUPS.map(({ category, presets }) => (
            <optgroup key={category} label={category}>
              {presets.map((p) => (
                <option key={p.name} value={p.name}>{p.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          onClick={(e) => { e.stopPropagation(); onLoadToDeck(track, 'A', index); }}
          className="px-1 text-xs font-mono font-bold text-text-secondary hover:text-text-primary transition-colors"
          title="Deck 1"
        >1</button>
        <button
          onClick={(e) => { e.stopPropagation(); onLoadToDeck(track, 'B', index); }}
          className="px-1 text-xs font-mono font-bold text-text-secondary hover:text-text-primary transition-colors"
          title="Deck 2"
        >2</button>
        {thirdDeckActive && (
          <button
            onClick={(e) => { e.stopPropagation(); onLoadToDeck(track, 'C', index); }}
            className="px-1 text-xs font-mono font-bold text-text-secondary hover:text-text-primary transition-colors"
            title="Deck 3"
          >3</button>
        )}
        <button
          onClick={(e) => { e.stopPropagation(); onRemove(index); }}
          title="Remove from playlist"
          className="p-0.5 text-accent-error hover:text-accent-error transition-colors"
        >
          <X size={8} />
        </button>
      </span>
    </div>
  );
});

SortableTrackRow.displayName = 'SortableTrackRow';

// ── Main Component ──────────────────────────────────────────────────────────

interface DJPlaylistPanelProps {
  onClose?: () => void;
}

export const DJPlaylistPanel: React.FC<DJPlaylistPanelProps> = ({ onClose }) => {
  // Consolidated selectors — useShallow prevents re-renders when unrelated state changes
  const { playlists, activePlaylistId } = useDJPlaylistStore(
    useShallow((s) => ({ playlists: s.playlists, activePlaylistId: s.activePlaylistId }))
  );
  const playlistActions = useDJPlaylistStore(
    useShallow((s) => ({
      createPlaylist: s.createPlaylist,
      deletePlaylist: s.deletePlaylist,
      renamePlaylist: s.renamePlaylist,
      setActivePlaylist: s.setActivePlaylist,
      addTrack: s.addTrack,
      addTracks: s.addTracks,
      removeTrack: s.removeTrack,
      reorderTrack: s.reorderTrack,
      sortTracks: s.sortTracks,
      clonePlaylist: s.clonePlaylist,
      removeSelectedTracks: s.removeSelectedTracks,
      moveSelectedTracks: s.moveSelectedTracks,
      copySelectedTracks: s.copySelectedTracks,
      updateTrackMeta: s.updateTrackMeta,
    }))
  );
  const {
    createPlaylist, deletePlaylist, renamePlaylist, setActivePlaylist,
    addTrack, addTracks, removeTrack, reorderTrack, sortTracks: sortTracksAction,
    clonePlaylist, removeSelectedTracks, moveSelectedTracks, copySelectedTracks,
    updateTrackMeta,
  } = playlistActions;

  const { selectedTrackIndices, focusedTrackIndex } = useDJPlaylistStore(
    useShallow((s) => ({ selectedTrackIndices: s.selectedTrackIndices, focusedTrackIndex: s.focusedTrackIndex }))
  );
  const selectionActions = useDJPlaylistStore(
    useShallow((s) => ({
      selectTrack: s.selectTrack,
      selectTrackRange: s.selectTrackRange,
      toggleTrackSelection: s.toggleTrackSelection,
      selectAllTracks: s.selectAllTracks,
      clearSelection: s.clearSelection,
      setFocusedTrack: s.setFocusedTrack,
    }))
  );
  const {
    selectTrack, selectTrackRange, toggleTrackSelection,
    selectAllTracks, clearSelection, setFocusedTrack,
  } = selectionActions;

  const canUndo = useDJPlaylistStore((s) => s.canUndo);
  const canRedo = useDJPlaylistStore((s) => s.canRedo);
  const undo = useDJPlaylistStore((s) => s.undo);
  const redo = useDJPlaylistStore((s) => s.redo);

  const { autoDJEnabled, autoDJCurrentIdx, autoDJNextIdx, thirdDeckActive } = useDJStore(
    useShallow((s) => ({
      autoDJEnabled: s.autoDJEnabled,
      autoDJCurrentIdx: s.autoDJCurrentTrackIndex,
      autoDJNextIdx: s.autoDJNextTrackIndex,
      thirdDeckActive: s.thirdDeckActive,
    }))
  );

  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [loadingTrackIndex, setLoadingTrackIndex] = useState<number | null>(null);
  const [loadingDeckId, setLoadingDeckId] = useState<string | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [editTrack, setEditTrack] = useState<{ index: number; track: PlaylistTrack } | null>(null);
  const [previewingIndex, setPreviewingIndex] = useState<number | null>(null);
  const previewDeckRef = useRef<'A' | 'B' | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lastClickedRef = useRef<number>(-1);

  // Context menu
  const contextMenu = useContextMenu();
  const [contextMenuTrackIndex, setContextMenuTrackIndex] = useState<number>(-1);

  // Click-outside to close
  useEffect(() => {
    if (!onClose) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        const contextMenuEl = document.querySelector('[data-context-menu]');
        if (contextMenuEl?.contains(e.target as Node)) return;
        onClose();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [onClose]);

  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) ?? null;
  const selectedSet = useMemo(() => new Set(selectedTrackIndices), [selectedTrackIndices]);

  // ── Search/filter ─────────────────────────────────────────────────────────

  const filteredTracks = useMemo(() => {
    if (!activePlaylist || !searchQuery.trim()) return activePlaylist?.tracks ?? [];
    const q = searchQuery.toLowerCase();
    return activePlaylist.tracks.filter((t) =>
      t.trackName.toLowerCase().includes(q) ||
      t.fileName.toLowerCase().includes(q) ||
      t.format.toLowerCase().includes(q) ||
      (t.musicalKey && t.musicalKey.toLowerCase().includes(q))
    );
  }, [activePlaylist, searchQuery]);

  const isFiltered = searchQuery.trim().length > 0;

  // Map filtered indices back to real indices
  const filteredIndexMap = useMemo(() => {
    if (!isFiltered || !activePlaylist) return null;
    const map = new Map<number, number>();
    let fi = 0;
    for (let i = 0; i < activePlaylist.tracks.length; i++) {
      if (filteredTracks.includes(activePlaylist.tracks[i])) {
        map.set(fi, i);
        fi++;
      }
    }
    return map;
  }, [isFiltered, activePlaylist, filteredTracks]);

  const getRealIndex = useCallback((displayIndex: number): number => {
    if (!filteredIndexMap) return displayIndex;
    return filteredIndexMap.get(displayIndex) ?? displayIndex;
  }, [filteredIndexMap]);

  // Native contextmenu listener - React synthetic events don't work reliably
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    
    const handler = (e: MouseEvent) => {
      // Check if we clicked on a track row
      const target = e.target as HTMLElement;
      const trackRow = target.closest('[data-track-index]');
      if (trackRow) {
        e.preventDefault();
        e.stopPropagation();
        const index = parseInt(trackRow.getAttribute('data-track-index') || '-1', 10);
        if (index >= 0) {

          const realIndex = getRealIndex(index);
          setContextMenuTrackIndex(realIndex);
          if (!selectedSet.has(realIndex)) {
            selectTrack(realIndex);
          }
          const fakeEvent = {
            preventDefault: () => {},
            stopPropagation: () => {},
            clientX: e.clientX,
            clientY: e.clientY,
          } as React.MouseEvent;
          contextMenu.open(fakeEvent);
        }
      }
    };
    
    container.addEventListener('contextmenu', handler, true);
    return () => container.removeEventListener('contextmenu', handler, true);
  }, [getRealIndex, selectedSet, selectTrack, contextMenu]);

  // ── Virtual scrolling ─────────────────────────────────────────────────────

  const virtualizer = useVirtualizer({
    count: filteredTracks.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => TRACK_ROW_HEIGHT,
    overscan: 5,
  });

  // ── @dnd-kit ──────────────────────────────────────────────────────────────

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Only register visible + nearby items with dnd-kit to prevent OOM crashes.
  // DO NOT memoize getVirtualItems() on [virtualizer] — the virtualizer object
  // reference never changes, so useMemo caches the initial result forever.
  const virtualItems = virtualizer.getVirtualItems();
  const sortableIds = useMemo(() => {
    if (virtualItems.length === 0) return [] as string[];
    const startIdx = Math.max(0, virtualItems[0].index - 5);
    const endIdx = Math.min(filteredTracks.length, virtualItems[virtualItems.length - 1].index + 6);
    return filteredTracks.slice(startIdx, endIdx).map((t) => t.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredTracks, virtualItems.length, virtualItems[0]?.index, virtualItems[virtualItems.length - 1]?.index]);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    if (!activePlaylistId || isFiltered) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = filteredTracks.findIndex((t) => t.id === active.id);
    const newIndex = filteredTracks.findIndex((t) => t.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      reorderTrack(activePlaylistId, oldIndex, newIndex);
    }
  }, [activePlaylistId, isFiltered, filteredTracks, reorderTrack]);

  // ── Pre-cache for offline ───────────────────────────────────────────────

  const [precacheProgress, setPrecacheProgress] = useState<PrecacheProgress | null>(null);
  const precachingRef = useRef(false);
  const [cachedCount, setCachedCount] = useState(0);

  // ── Re-test bad tracks ───────────────────────────────────────────────────
  
  const [retestingBad, setRetestingBad] = useState(false);
  
  const badTrackCount = activePlaylist
    ? activePlaylist.tracks.filter(t => t.isBad).length
    : 0;

  const handleRetestBadTracks = useCallback(async () => {
    if (!activePlaylist || !activePlaylistId || retestingBad) return;
    
    const badTracks = activePlaylist.tracks
      .map((t, idx) => ({ track: t, index: idx }))
      .filter(({ track }) => track.isBad);
    
    if (badTracks.length === 0) {
      console.log('[DJPlaylist] No bad tracks to re-test');
      return;
    }
    
    setRetestingBad(true);
    console.log(`[DJPlaylist] Re-testing ${badTracks.length} bad tracks...`);
    
    const { loadPlaylistTrackToDeck } = await import('@/engine/dj/DJTrackLoader');
    const { clearTrackBadFlag } = useDJPlaylistStore.getState();
    
    let successCount = 0;
    for (const { track, index } of badTracks) {
      console.log(`[DJPlaylist] Re-testing track ${index}: ${track.trackName} (reason: ${track.badReason})`);
      
      // Clear bad flag before testing
      clearTrackBadFlag(activePlaylistId, index);
      
      // Try loading to a temporary deck (use whichever deck is idle or just use A)
      const success = await loadPlaylistTrackToDeck(track, 'A');
      
      if (success) {
        successCount++;
        console.log(`[DJPlaylist] ✓ Track ${index} now loads successfully`);
      } else {
        console.warn(`[DJPlaylist] ✗ Track ${index} still fails`);
      }
    }
    
    setRetestingBad(false);
    console.log(`[DJPlaylist] Re-test complete: ${successCount}/${badTracks.length} now working`);
  }, [activePlaylist, activePlaylistId, retestingBad]);

  useEffect(() => {
    if (!activePlaylist) { setCachedCount(0); return; }
    getCachedFilenames().then(names => {
      let count = 0;
      for (const t of activePlaylist.tracks) {
        if (!t.fileName.startsWith('modland:') && !t.fileName.startsWith('hvsc:')) continue;
        const prefix = t.fileName.startsWith('hvsc:') ? 'hvsc:' : 'modland:';
        const fn = t.fileName.slice(prefix.length).split('/').pop() || '';
        if (names.has(fn)) count++;
      }
      setCachedCount(count);
    });
  }, [activePlaylist, precacheProgress]);

  const onlineCount = activePlaylist
    ? activePlaylist.tracks.filter(t => t.fileName.startsWith('modland:') || t.fileName.startsWith('hvsc:')).length
    : 0;
  const uncachedCount = onlineCount - cachedCount;

  const handlePrecache = useCallback(async () => {
    if (!activePlaylistId || precachingRef.current) return;
    precachingRef.current = true;
    setPrecacheProgress({ current: 0, total: 1, cached: 0, failed: 0, skipped: 0, trackName: 'Starting...', status: 'checking' });
    try {
      await precachePlaylist(activePlaylistId, (p) => setPrecacheProgress({ ...p }));
    } finally {
      precachingRef.current = false;
      setPrecacheProgress(null);
    }
  }, [activePlaylistId]);

  // ── Playlist CRUD ────────────────────────────────────────────────────────

  const handleCreate = useCallback(() => {
    if (!newName.trim()) return;
    createPlaylist(newName.trim());
    setNewName('');
    setIsCreating(false);
  }, [newName, createPlaylist]);

  const handleRename = useCallback(
    (id: string) => {
      if (!editName.trim()) return;
      renamePlaylist(id, editName.trim());
      setEditingId(null);
    },
    [editName, renamePlaylist],
  );

  const handleDeletePlaylist = useCallback(async () => {
    if (!activePlaylist) return;
    const confirmed = await showConfirm({
      title: 'Delete Playlist',
      message: `Delete "${activePlaylist.name}" and all ${activePlaylist.tracks.length} tracks?`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (confirmed) deletePlaylist(activePlaylist.id);
  }, [activePlaylist, deletePlaylist]);

  // ── Add files to playlist ────────────────────────────────────────────────

  const handleAddFiles = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!activePlaylistId || !e.target.files) return;
      setIsLoadingFile(true);

      for (const file of Array.from(e.target.files)) {
        try {
          const isAudio = isAudioFile(file.name);
          const fileExt = file.name.split('.').pop()?.toUpperCase() ?? 'MOD';

          // Cache raw bytes in IndexedDB so Auto DJ and the analyzer can
          // render this file in future sessions without the user re-selecting it.
          const buffer = await file.arrayBuffer();
          await cacheSourceFile(buffer, file.name);

          if (isAudio) {
            addTrack(activePlaylistId, {
              fileName: file.name,
              trackName: file.name.replace(/\.[^.]+$/, ''),
              format: fileExt,
              bpm: 0,
              duration: 0,
              addedAt: Date.now(),
            });
          } else {
            // The buffer is already read: open it as bytes so the file is not read from disk twice.
            const { song } = await openDeckTrack({ kind: 'bytes', name: file.name, bytes: buffer });
            cacheSong(file.name, song);
            const bpmResult = detectBPM(song);
            const duration = estimateSongDuration(song);

            addTrack(activePlaylistId, {
              fileName: file.name,
              trackName: song.name || file.name,
              format: fileExt,
              bpm: bpmResult.bpm,
              duration,
              addedAt: Date.now(),
            });
          }
        } catch (err) {
          console.error(`[DJPlaylistPanel] Failed to process ${file.name}:`, err);
        }
      }

      setIsLoadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [activePlaylistId, addTrack],
  );

  // ── Import playlist ───────────────────────────────────────────────────────

  const handleImport = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.[0]) return;
    const file = e.target.files[0];
    const text = await file.text();

    if (file.name.endsWith('.json')) {
      try {
        const data = JSON.parse(text) as DJPlaylist;
        if (data.tracks && Array.isArray(data.tracks)) {
          const id = createPlaylist(data.name || 'Imported');
          addTracks(id, data.tracks);
        }
      } catch {
        console.error('[DJPlaylistPanel] Invalid JSON playlist file');
      }
    } else {
      const tracks = parseM3U(text);
      if (tracks.length > 0) {
        const name = file.name.replace(/\.[^.]+$/, '');
        const id = createPlaylist(name);
        addTracks(id, tracks);
      }
    }

    if (importInputRef.current) importInputRef.current.value = '';
  }, [createPlaylist, addTracks]);

  // ── Export playlist ───────────────────────────────────────────────────────

  const handleExportM3U = useCallback(() => {
    if (!activePlaylist) return;
    downloadFile(exportToM3U(activePlaylist), `${activePlaylist.name}.m3u8`, 'audio/mpegurl');
  }, [activePlaylist]);

  const handleExportJSON = useCallback(() => {
    if (!activePlaylist) return;
    downloadFile(exportToJSON(activePlaylist), `${activePlaylist.name}.json`, 'application/json');
  }, [activePlaylist]);

  const handleExportDJSetup = useCallback(() => {
    import('@/lib/dj/djEnvironment').then(({ exportDJEnvironmentJSON }) => {
      const json = exportDJEnvironmentJSON();
      const name = activePlaylist?.name || 'dj-setup';
      downloadFile(json, `${name}.djenv.json`, 'application/json');
    });
  }, [activePlaylist]);

  const handleImportDJSetup = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.djenv.json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const { parseDJEnvironmentJSON, restoreDJEnvironment } = await import('@/lib/dj/djEnvironment');
        const env = parseDJEnvironmentJSON(text);
        restoreDJEnvironment(env);
        console.log('[DJPlaylist] Imported DJ environment from file');
      } catch (err) {
        console.error('[DJPlaylist] Failed to import DJ environment:', err);
      }
    };
    input.click();
  }, []);

  const handleSaveDJSetup = useCallback(() => {
    if (!activePlaylist) return;
    useDJPlaylistStore.getState().saveEnvironmentToPlaylist(activePlaylist.id);
    console.log(`[DJPlaylist] Saved DJ environment to "${activePlaylist.name}"`);
  }, [activePlaylist]);

  // ── Load track to deck ────────────────────────────────────────────────────

  const pickFreeDeck = useCallback((): 'A' | 'B' => {
    const decks = useDJStore.getState().decks;
    if (!decks.A.isPlaying) return 'A';
    if (!decks.B.isPlaying) return 'B';
    return 'A';
  }, []);

  const loadSongToDeck = useCallback(
    async (song: import('@/engine/TrackerReplayer').TrackerSong, fileName: string, deckId: 'A' | 'B' | 'C', rawBuffer?: ArrayBuffer) => {
      const engine = getDJEngine();
      const bpmResult = detectBPM(song);

      if (rawBuffer) {
        useDJStore.getState().setDeckState(deckId, {
          fileName,
          trackName: song.name || fileName,
          detectedBPM: bpmResult.bpm,
          effectiveBPM: bpmResult.bpm,
          analysisState: 'rendering',
          isPlaying: false,
        });

        try {
          const result = await getDJPipeline().loadOrEnqueue(rawBuffer, fileName, deckId, 'high');
          await loadRenderToDeck(engine, deckId, result, { fileName, trackName: song.name || fileName, song, interimBpm: bpmResult.bpm });
          useDJStore.getState().setDeckViewMode('visualizer');
        } catch (err) {
          console.error(`[DJPlaylistPanel] Pipeline failed for ${fileName}:`, err);
        }
      }
    },
    [],
  );

  const loadTrackToDeck = useCallback(
    async (track: PlaylistTrack, deckId: 'A' | 'B' | 'C') => {
      const engine = getDJEngine();

      if (track.fileName.startsWith('modland:')) {
        const modlandPath = track.fileName.slice('modland:'.length);
        try {
          const filename = modlandPath.split('/').pop() || 'download.mod';

          if (isAudioFile(filename)) {
            const { downloadModlandFile } = await import('@/lib/modlandApi');
            await engine.loadAudioToDeck(deckId, await downloadModlandFile(modlandPath), track.fileName);
            useDJStore.getState().setDeckViewMode('vinyl');
          } else if (isUADEFormat(filename)) {
            const { bytes, companions } = await acquireForDeck({ kind: 'modland', path: modlandPath });
            // Pass track.fileName as identity so deck store / playlist row
            // match for scrubber + isPlaying badge (see DJUADEPrerender).
            await loadUADEToDeck(engine, deckId, bytes, filename, true, undefined, track.trackName, track.fileName, companions);
            useDJStore.getState().setDeckViewMode('visualizer');
          } else {
            const { song, bytes: buffer } = await openDeckTrack({ kind: 'modland', path: modlandPath }, deckId);
            cacheSong(track.fileName, song);
            await loadSongToDeck(song, track.fileName, deckId, buffer);
          }
          return;
        } catch (err) {
          console.error(`[DJPlaylistPanel] Modland re-download failed:`, err);
          // Don't fall through to the local-file picker — a modland: track
          // has no meaningful local path to offer the user. Fail quietly.
          return;
        }
      }

      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '*/*';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const rawBuffer = await file.arrayBuffer();
          if (isAudioFile(file.name)) {
            await engine.loadAudioToDeck(deckId, rawBuffer, file.name);
            useDJStore.getState().setDeckViewMode('vinyl');
          } else {
            const { song } = await openDeckTrack({ kind: 'file', file }, deckId);
            cacheSong(file.name, song);
            await loadSongToDeck(song, file.name, deckId, rawBuffer);
          }
        } catch (err) {
          console.error(`[DJPlaylistPanel] Failed to load track:`, err);
        }
      };
      input.click();
    },
    [loadSongToDeck],
  );

  const loadTrackWithProgress = useCallback(
    async (track: PlaylistTrack, deckId: 'A' | 'B' | 'C', index: number) => {
      setLoadingTrackIndex(index);
      setLoadingDeckId(deckId);
      try {
        await loadTrackToDeck(track, deckId);
        // Apply/clear the per-song master FX override via the shared helper
        // so tracks without a preset don't inherit the last track's FX.
        try {
          const { applyPerSongMasterFx } = await import('@/engine/dj/DJPerSongFx');
          applyPerSongMasterFx(track);
        } catch (err) {
          console.warn('[DJPlaylistPanel] Failed to apply per-song FX:', err);
        }
        // Mark as played so the user can track what's been played across
        // view switches / modal toggles during a live set.
        if (activePlaylistId) {
          useDJPlaylistStore.getState().setLastPlayedTrack(activePlaylistId, track.id);
          useDJPlaylistStore.getState().markTrackPlayed(activePlaylistId, index);
        }
      } finally {
        setLoadingTrackIndex(null);
        setLoadingDeckId(null);
      }
    },
    [loadTrackToDeck, activePlaylistId],
  );

  // ── Preview playback (loads to idle deck for audition) ────────────────────

  const stopPreview = useCallback(() => {
    if (previewDeckRef.current) {
      try {
        getDJEngine().getDeck(previewDeckRef.current).stop();
        useDJStore.getState().setDeckPlaying(previewDeckRef.current, false);
      } catch { /* deck not initialized */ }
      previewDeckRef.current = null;
    }
    setPreviewingIndex(null);
  }, []);

  const handlePreview = useCallback(async (track: PlaylistTrack, index: number) => {
    // Stop any existing preview
    stopPreview();

    // Load to whichever deck is idle (not playing) using our existing load infrastructure
    const store = useDJStore.getState();
    const idleDeck: 'A' | 'B' = store.decks.A.isPlaying ? 'B' : 'A';
    previewDeckRef.current = idleDeck;

    setPreviewingIndex(index);
    try {
      await loadTrackToDeck(track, idleDeck);
      // Start playback on that deck
      try {
        getDJEngine().getDeck(idleDeck).play();
        useDJStore.getState().setDeckPlaying(idleDeck, true);
      } catch { /* engine not ready */ }
    } catch {
      previewDeckRef.current = null;
      setPreviewingIndex(null);
    }
  }, [loadTrackToDeck, stopPreview]);

  // Clean up preview on unmount
  useEffect(() => stopPreview, [stopPreview]);

  // ── Per-song FX preset ────────────────────────────────────────────────────

  const handleSetFxPreset = useCallback((index: number, preset: string | undefined) => {
    if (!activePlaylistId) return;
    updateTrackMeta(activePlaylistId, index, { masterFxPreset: preset });
  }, [activePlaylistId, updateTrackMeta]);

  // ── Drop files onto playlist ──────────────────────────────────────────────

  const handleDropOnPlaylist = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!activePlaylistId) return;

      const droppedFiles = Array.from(e.dataTransfer.files);
      if (droppedFiles.length === 0) return;

      setIsLoadingFile(true);
      for (const file of droppedFiles) {
        try {
          const isAudio = isAudioFile(file.name);
          const fileExt = file.name.split('.').pop()?.toUpperCase() ?? 'MOD';

          if (isAudio) {
            addTrack(activePlaylistId, {
              fileName: file.name,
              trackName: file.name.replace(/\.[^.]+$/, ''),
              format: fileExt,
              bpm: 0,
              duration: 0,
              addedAt: Date.now(),
            });
          } else {
            const { song } = await openDeckTrack({ kind: 'file', file });
            cacheSong(file.name, song);
            const bpmResult = detectBPM(song);
            const duration = estimateSongDuration(song);

            addTrack(activePlaylistId, {
              fileName: file.name,
              trackName: song.name || file.name,
              format: fileExt,
              bpm: bpmResult.bpm,
              duration,
              addedAt: Date.now(),
            });
          }
        } catch (err) {
          console.error(`[DJPlaylistPanel] Drop process error:`, err);
        }
      }
      setIsLoadingFile(false);
    },
    [activePlaylistId, addTrack],
  );

  // ── Sort handlers ─────────────────────────────────────────────────────────

  const handleSort = useCallback((mode: 'smart' | 'bpm' | 'bpm-desc' | 'key' | 'energy' | 'name') => {
    if (!activePlaylist) return;
    const tracks = [...activePlaylist.tracks];
    let sorted: PlaylistTrack[];
    switch (mode) {
      case 'smart': sorted = smartSort(tracks); break;
      case 'bpm': sorted = sortByBPM(tracks); break;
      case 'bpm-desc': sorted = sortByBPM(tracks, true); break;
      case 'key': sorted = sortByKey(tracks); break;
      case 'energy': sorted = sortByEnergy(tracks); break;
      case 'name': sorted = sortByName(tracks); break;
      default: sorted = tracks;
    }
    sortTracksAction(activePlaylist.id, sorted);
    setShowSortMenu(false);
  }, [activePlaylist, sortTracksAction]);

  // ── Multi-select click handler ────────────────────────────────────────────

  const handleTrackClick = useCallback((displayIndex: number, e: React.MouseEvent) => {
    const realIndex = getRealIndex(displayIndex);
    if (e.metaKey || e.ctrlKey) {
      toggleTrackSelection(realIndex);
    } else if (e.shiftKey && lastClickedRef.current >= 0) {
      selectTrackRange(lastClickedRef.current, realIndex);
    } else {
      selectTrack(realIndex);
    }
    lastClickedRef.current = realIndex;
  }, [getRealIndex, toggleTrackSelection, selectTrackRange, selectTrack]);

  const handleTrackDoubleClick = useCallback(async (_track: PlaylistTrack, displayIndex: number) => {
    const realIndex = getRealIndex(displayIndex);
    // Double-click = Play from here with Auto DJ
    if (!activePlaylistId) return;
    const { getAutoDJ } = await import('@/engine/dj/DJAutoDJ');
    const autoDJ = getAutoDJ();
    const error = await autoDJ.enable(realIndex);
    if (error) {
      console.error('[DJPlaylist] Auto DJ start failed:', error);
      alert(error); // Simple fallback - user should see the error
    }
  }, [getRealIndex, activePlaylistId]);

  // ── Context menu ──────────────────────────────────────────────────────────

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    // Check if we clicked on a track row
    const target = e.target as HTMLElement;
    const trackRow = target.closest('[data-track-index]');
    
    if (trackRow) {
      const index = parseInt(trackRow.getAttribute('data-track-index') || '-1', 10);
      if (index >= 0) {
        const realIndex = getRealIndex(index);
        setContextMenuTrackIndex(realIndex);
        if (!selectedSet.has(realIndex)) {
          selectTrack(realIndex);
        }
        contextMenu.open(e);
      }
    }
  }, [getRealIndex, selectedSet, selectTrack, contextMenu]);

  const contextMenuItems = useMemo((): MenuItemType[] => {
    if (!activePlaylist || contextMenuTrackIndex < 0) return [];
    const track = activePlaylist.tracks[contextMenuTrackIndex];
    if (!track) return [];

    const otherPlaylists = playlists.filter((p) => p.id !== activePlaylistId);
    const selCount = selectedTrackIndices.length;

    const items: MenuItemType[] = [
      { id: 'play-from-here', label: 'Play from here (Auto DJ)', onClick: async () => {
        if (!activePlaylistId) return;
        const { getAutoDJ } = await import('@/engine/dj/DJAutoDJ');
        const autoDJ = getAutoDJ();
        const error = await autoDJ.enable(contextMenuTrackIndex);
        if (error) {
          console.error('[DJPlaylist] Auto DJ start failed:', error);
          alert(error);
        }
      }},
      { type: 'divider' },
      { id: 'load-1', label: 'Load to Deck 1', onClick: () => loadTrackWithProgress(track, 'A', contextMenuTrackIndex) },
      { id: 'load-2', label: 'Load to Deck 2', onClick: () => loadTrackWithProgress(track, 'B', contextMenuTrackIndex) },
    ];

    if (thirdDeckActive) {
      items.push({ id: 'load-3', label: 'Load to Deck 3', onClick: () => loadTrackWithProgress(track, 'C', contextMenuTrackIndex) });
    }

    items.push({ type: 'divider' });

    // Move up/down
    if (selCount <= 1) {
      items.push({
        id: 'move-up',
        label: 'Move Up',
        disabled: contextMenuTrackIndex === 0,
        onClick: () => {
          if (activePlaylistId && contextMenuTrackIndex > 0) {
            reorderTrack(activePlaylistId, contextMenuTrackIndex, contextMenuTrackIndex - 1);
          }
        },
      });
      items.push({
        id: 'move-down',
        label: 'Move Down',
        disabled: contextMenuTrackIndex === activePlaylist.tracks.length - 1,
        onClick: () => {
          if (activePlaylistId && contextMenuTrackIndex < activePlaylist.tracks.length - 1) {
            reorderTrack(activePlaylistId, contextMenuTrackIndex, contextMenuTrackIndex + 1);
          }
        },
      });
      items.push({ type: 'divider' });
    }

    if (otherPlaylists.length > 0) {
      items.push({
        id: 'move-to',
        label: selCount > 1 ? `Move ${selCount} to...` : 'Move to...',
        submenu: otherPlaylists.map((pl) => ({
          id: `move-${pl.id}`,
          label: pl.name,
          onClick: () => { if (activePlaylistId) moveSelectedTracks(activePlaylistId, pl.id); },
        })),
      });
      items.push({
        id: 'copy-to',
        label: selCount > 1 ? `Copy ${selCount} to...` : 'Copy to...',
        submenu: otherPlaylists.map((pl) => ({
          id: `copy-${pl.id}`,
          label: pl.name,
          onClick: () => { if (activePlaylistId) copySelectedTracks(activePlaylistId, pl.id); },
        })),
      });
      items.push({ type: 'divider' });
    }

    items.push({
      id: 'edit-info',
      label: 'Edit Track Info',
      onClick: () => setEditTrack({ index: contextMenuTrackIndex, track }),
    });

    // Copy track info
    items.push({
      id: 'copy-info',
      label: 'Copy Track Info',
      onClick: () => {
        const info = [
          `Name: ${track.trackName}`,
          `File: ${track.fileName}`,
          track.format && `Format: ${track.format}`,
          track.bpm > 0 && `BPM: ${track.bpm}`,
          track.musicalKey && `Key: ${track.musicalKey}`,
          track.duration > 0 && `Duration: ${formatDuration(track.duration)}`,
        ].filter(Boolean).join('\n');
        navigator.clipboard.writeText(info).then(() => {
          console.log('[DJPlaylist] Track info copied to clipboard');
        });
      },
    });

    items.push({ type: 'divider' });

    // Bad track management
    if (track.isBad) {
      items.push({
        id: 'clear-bad',
        label: 'Clear Bad Flag',
        onClick: () => {
          if (activePlaylistId) {
            useDJPlaylistStore.getState().clearTrackBadFlag(activePlaylistId, contextMenuTrackIndex);
          }
        },
      });
    } else {
      items.push({
        id: 'mark-bad',
        label: 'Mark as Bad',
        onClick: () => {
          if (activePlaylistId) {
            const reason = prompt('Reason (optional):') || 'Manually marked';
            useDJPlaylistStore.getState().markTrackBad(activePlaylistId, contextMenuTrackIndex, reason);
          }
        },
      });
    }

    items.push({ type: 'divider' });

    if (selCount > 1) {
      items.push({
        id: 'remove-selected',
        label: `Remove ${selCount} tracks`,
        danger: true,
        onClick: async () => {
          if (!activePlaylistId) return;
          const confirmed = await showConfirm({
            title: 'Remove Tracks',
            message: `Remove ${selCount} selected tracks from this playlist?`,
            confirmLabel: 'Remove',
            danger: true,
          });
          if (confirmed) removeSelectedTracks(activePlaylistId);
        },
      });
    } else {
      items.push({
        id: 'remove',
        label: 'Remove from playlist',
        danger: true,
        onClick: () => { if (activePlaylistId) removeTrack(activePlaylistId, contextMenuTrackIndex); },
      });
    }

    return items;
  }, [activePlaylist, activePlaylistId, contextMenuTrackIndex, playlists, selectedTrackIndices, thirdDeckActive, loadTrackWithProgress, moveSelectedTracks, copySelectedTracks, removeSelectedTracks, removeTrack, reorderTrack]);

  // ── Keyboard navigation ───────────────────────────────────────────────────

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!activePlaylist || !activePlaylistId) return;
    const trackCount = filteredTracks.length;
    if (trackCount === 0) return;

    const isMeta = e.metaKey || e.ctrlKey;

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault();
        const next = Math.min(focusedTrackIndex + 1, trackCount - 1);
        const realNext = getRealIndex(next);
        if (e.shiftKey) {
          selectTrackRange(lastClickedRef.current >= 0 ? lastClickedRef.current : 0, realNext);
        } else {
          selectTrack(realNext);
          lastClickedRef.current = realNext;
        }
        setFocusedTrack(next);
        virtualizer.scrollToIndex(next, { align: 'auto' });
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        const prev = Math.max(focusedTrackIndex - 1, 0);
        const realPrev = getRealIndex(prev);
        if (e.shiftKey) {
          selectTrackRange(lastClickedRef.current >= 0 ? lastClickedRef.current : 0, realPrev);
        } else {
          selectTrack(realPrev);
          lastClickedRef.current = realPrev;
        }
        setFocusedTrack(prev);
        virtualizer.scrollToIndex(prev, { align: 'auto' });
        break;
      }
      case 'Enter': {
        e.preventDefault();
        if (focusedTrackIndex >= 0 && focusedTrackIndex < trackCount) {
          const realIdx = getRealIndex(focusedTrackIndex);
          const track = activePlaylist.tracks[realIdx];
          if (track) loadTrackWithProgress(track, pickFreeDeck(), realIdx);
        }
        break;
      }
      case 'Delete':
      case 'Backspace': {
        if (selectedTrackIndices.length > 0) {
          e.preventDefault();
          if (selectedTrackIndices.length > 3) {
            showConfirm({
              title: 'Remove Tracks',
              message: `Remove ${selectedTrackIndices.length} selected tracks?`,
              confirmLabel: 'Remove',
              danger: true,
            }).then((confirmed) => {
              if (confirmed) removeSelectedTracks(activePlaylistId);
            });
          } else {
            removeSelectedTracks(activePlaylistId);
          }
        }
        break;
      }
      case 'a': {
        if (isMeta) {
          e.preventDefault();
          selectAllTracks();
        }
        break;
      }
      case 'z': {
        if (isMeta) {
          e.preventDefault();
          if (e.shiftKey) {
            if (canRedo) redo();
          } else {
            if (canUndo) undo();
          }
        }
        break;
      }
      case 'Escape': {
        clearSelection();
        break;
      }
      default: {
        if (isMeta || e.altKey) break;
        const hit = typeAheadIndex(filteredTracks.map((t) => t.trackName), e.key);
        if (hit < 0) break;
        e.preventDefault();
        const realHit = getRealIndex(hit);
        selectTrack(realHit);
        lastClickedRef.current = realHit;
        setFocusedTrack(hit);
        virtualizer.scrollToIndex(hit, { align: 'auto' });
      }
    }
  }, [activePlaylist, activePlaylistId, filteredTracks, focusedTrackIndex, selectedTrackIndices, getRealIndex, selectTrack, selectTrackRange, setFocusedTrack, selectAllTracks, clearSelection, removeSelectedTracks, loadTrackWithProgress, pickFreeDeck, canUndo, canRedo, undo, redo, virtualizer]);

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div ref={panelRef} className="bg-dark-bgSecondary border border-dark-border rounded-lg p-2 flex flex-col gap-1 max-h-[500px]">
      {/* Header: dropdown + actions */}
      <div className="flex items-center gap-1.5">
        {playlists.length > 0 ? (
          <CustomSelect
            value={activePlaylistId ?? ''}
            onChange={(v) => setActivePlaylist(v)}
            options={playlists.map((pl) => {
              const totalSec = pl.tracks.reduce((s, t) => s + (t.duration || 0), 0);
              const durStr = totalSec > 0
                ? totalSec >= 3600
                  ? `${Math.floor(totalSec / 3600)}h${String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')}m`
                  : `${Math.floor(totalSec / 60)}m`
                : '';
              return {
                value: pl.id,
                label: `${pl.name} (${pl.tracks.length}${durStr ? ` \u00b7 ${durStr}` : ''})`,
              };
            })}
            className="flex-1 px-2 py-1 text-[10px] font-mono bg-dark-bg border border-dark-borderLight rounded text-text-primary cursor-pointer min-w-0"
          />
        ) : (
          <span className="flex-1 text-[10px] font-mono text-text-muted">No playlists</span>
        )}

        {activePlaylist && !isCreating && (
          <>
            <button onClick={() => fileInputRef.current?.click()} disabled={isLoadingFile}
              className="p-1 text-text-muted hover:text-text-primary transition-colors disabled:opacity-50" title="Add tracks">
              <Plus size={12} />
            </button>
            <button onClick={() => setShowSearch((v) => !v)}
              className={`p-1 transition-colors ${showSearch ? 'text-accent-primary' : 'text-text-muted hover:text-text-primary'}`} title="Search">
              <Search size={11} />
            </button>
            <button onClick={() => { setEditingId(activePlaylist.id); setEditName(activePlaylist.name); }}
              className="p-1 text-text-muted hover:text-text-primary transition-colors" title="Rename">
              <Edit3 size={10} />
            </button>
            <button onClick={() => clonePlaylist(activePlaylist.id)}
              className="p-1 text-text-muted hover:text-text-primary transition-colors" title="Duplicate playlist">
              <Copy size={10} />
            </button>
            <button onClick={handleDeletePlaylist}
              className="p-1 text-text-muted hover:text-accent-error transition-colors" title="Delete">
              <Trash2 size={10} />
            </button>

            {/* Sort dropdown */}
            <div className="relative">
              <button onClick={() => setShowSortMenu(v => !v)}
                className={`p-1 transition-colors ${showSortMenu ? 'text-accent-primary' : 'text-text-muted hover:text-text-primary'}`} title="Sort">
                <ArrowUpDown size={12} />
              </button>
              {showSortMenu && (
                <div className="absolute top-full right-0 mt-1 z-50 bg-dark-bg border border-dark-border rounded shadow-xl min-w-[140px]">
                  <button onClick={() => handleSort('smart')}
                    className="w-full text-left px-3 py-1.5 text-xs font-mono text-accent-primary hover:bg-dark-bgTertiary transition-colors">
                    Smart Mix
                  </button>
                  <div className="border-t border-dark-border/30" />
                  {(['bpm', 'bpm-desc', 'key', 'energy', 'name'] as const).map((mode) => (
                    <button key={mode} onClick={() => handleSort(mode)}
                      className="w-full text-left px-3 py-1.5 text-xs font-mono text-text-secondary hover:bg-dark-bgTertiary transition-colors">
                      {{ bpm: 'BPM (low \u2192 high)', 'bpm-desc': 'BPM (high \u2192 low)', key: 'Key (Camelot)', energy: 'Energy', name: 'Name (A\u2192Z)' }[mode]}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Export dropdown */}
            <div className="relative group">
              <button onClick={handleExportJSON}
                className="p-1 text-text-muted hover:text-text-primary transition-colors" title="Export (click=JSON, right-click=M3U)">
                <Download size={10} />
              </button>
              <div className="hidden group-hover:flex absolute top-full right-0 mt-1 z-50 bg-dark-bg border border-dark-border rounded shadow-xl min-w-[120px] flex-col">
                <button onClick={handleExportJSON}
                  className="w-full text-left px-3 py-1.5 text-xs font-mono text-text-secondary hover:bg-dark-bgTertiary transition-colors">
                  Export JSON
                </button>
                <button onClick={handleExportM3U}
                  className="w-full text-left px-3 py-1.5 text-xs font-mono text-text-secondary hover:bg-dark-bgTertiary transition-colors">
                  Export M3U
                </button>
                <div className="border-t border-dark-border my-0.5" />
                <button onClick={handleSaveDJSetup}
                  className="w-full text-left px-3 py-1.5 text-xs font-mono text-text-secondary hover:bg-dark-bgTertiary transition-colors">
                  Save DJ Setup
                </button>
                <button onClick={handleExportDJSetup}
                  className="w-full text-left px-3 py-1.5 text-xs font-mono text-text-secondary hover:bg-dark-bgTertiary transition-colors">
                  Export DJ Setup
                </button>
                <button onClick={handleImportDJSetup}
                  className="w-full text-left px-3 py-1.5 text-xs font-mono text-text-secondary hover:bg-dark-bgTertiary transition-colors">
                  Import DJ Setup
                </button>
              </div>
            </div>
            <button onClick={() => importInputRef.current?.click()}
              className="p-1 text-text-muted hover:text-text-primary transition-colors" title="Import (M3U/JSON)">
              <Upload size={10} />
            </button>
          </>
        )}

        {!isCreating ? (
          <button data-ui="button" onClick={() => setIsCreating(true)}
            title="Create new playlist"
            className="px-2 py-1 text-[10px] font-mono text-text-secondary bg-dark-bgTertiary border border-dark-borderLight rounded hover:bg-dark-bgHover hover:text-text-primary transition-colors">
            New
          </button>
        ) : (
          <div className="flex items-center gap-1">
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') setIsCreating(false); }}
              placeholder="Name..."
              className="w-24 px-2 py-0.5 text-[10px] font-mono bg-dark-bg border border-dark-borderLight rounded text-text-primary placeholder:text-text-muted/40" />
            <button onClick={handleCreate} title="Create playlist" className="p-0.5 text-text-secondary hover:text-text-primary"><Check size={12} /></button>
            <button onClick={() => setIsCreating(false)} title="Cancel" className="p-0.5 text-text-muted hover:text-text-primary"><X size={12} /></button>
          </div>
        )}

        {onClose && (
          <button onClick={onClose} title="Close playlist panel" className="text-text-muted hover:text-text-primary p-1"><X size={12} /></button>
        )}
      </div>

      {/* Inline rename */}
      {editingId && (
        <div className="flex items-center gap-1">
          <input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleRename(editingId); if (e.key === 'Escape') setEditingId(null); }}
            onBlur={() => handleRename(editingId)}
            className="flex-1 px-2 py-0.5 text-[10px] font-mono bg-dark-bg border border-dark-borderLight rounded text-text-primary" />
          <button onClick={() => handleRename(editingId)} title="Save new name" className="p-0.5 text-accent-success hover:text-accent-success"><Check size={12} /></button>
          <button onClick={() => setEditingId(null)} title="Cancel rename" className="p-0.5 text-text-muted hover:text-text-primary"><X size={12} /></button>
        </div>
      )}

      {/* Search bar */}
      {showSearch && activePlaylist && (
        <div className="flex items-center gap-1.5 px-1">
          <Search size={10} className="text-text-muted/40 shrink-0" />
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { setSearchQuery(''); setShowSearch(false); } }}
            placeholder="Filter tracks..."
            className="flex-1 px-2 py-0.5 text-[10px] font-mono bg-dark-bg border border-dark-borderLight rounded text-text-primary placeholder:text-text-muted/30"
          />
          {isFiltered && (
            <span className="text-[9px] font-mono text-text-muted/50 shrink-0">
              {filteredTracks.length} of {activePlaylist.tracks.length}
            </span>
          )}
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} title="Clear search" className="p-0.5 text-text-muted hover:text-text-primary"><X size={10} /></button>
          )}
        </div>
      )}

      {/* Selection info bar */}
      {selectedTrackIndices.length > 1 && activePlaylist && (
        <div className="flex items-center gap-2 px-2 py-0.5 text-[9px] font-mono text-accent-primary/70">
          <span>{selectedTrackIndices.length} selected</span>
          <button onClick={clearSelection} title="Clear selection" className="text-text-muted hover:text-text-primary">clear</button>
          {canUndo && <button onClick={undo} title="Undo last action" className="text-text-muted hover:text-text-primary">undo</button>}
          {canRedo && <button onClick={redo} title="Redo last undone action" className="text-text-muted hover:text-text-primary">redo</button>}
        </div>
      )}

      <input ref={fileInputRef} type="file" multiple accept="*/*" onChange={handleAddFiles} className="hidden" />
      <input ref={importInputRef} type="file" accept=".m3u,.m3u8,.json" onChange={handleImport} className="hidden" />

      {/* Cache status & actions */}
      {activePlaylist && (onlineCount > 0 || badTrackCount > 0) && (
        <div className="px-2 py-1.5 border-b border-dark-border">
          {precacheProgress ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-accent-primary">{precacheProgress.current}/{precacheProgress.total}</span>
                <span className="text-accent-success ml-1">{precacheProgress.cached + precacheProgress.skipped} cached</span>
                {precacheProgress.failed > 0 && <span className="text-accent-error ml-1">{precacheProgress.failed} fail</span>}
                <span className="text-text-muted truncate ml-2 flex-1 text-right">{precacheProgress.trackName}</span>
              </div>
              <div className="h-1 bg-dark-bgTertiary rounded-full overflow-hidden">
                <div className="h-full bg-dark-bgActive transition-all duration-300"
                  style={{ width: `${(precacheProgress.current / precacheProgress.total) * 100}%` }} />
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[10px]">
              {(() => {
                console.log('[DJPlaylist] Cache status:', { onlineCount, cachedCount, uncachedCount, badTrackCount });
                return null;
              })()}
              {onlineCount > 0 && (
                <>
                  <span className="text-accent-success">{cachedCount}/{onlineCount} cached</span>
                  {uncachedCount === 0 && <span className="text-accent-success/80">Offline ready</span>}
                  {uncachedCount > 0 && (
                    <button data-ui="button" onClick={handlePrecache}
                      title="Download and cache all uncached tracks for offline playback"
                      className="flex items-center gap-1 px-2 py-0.5 rounded border border-dark-borderLight bg-dark-bgTertiary/20 text-text-secondary hover:bg-dark-bgHover transition-all">
                      Cache ({uncachedCount})
                    </button>
                  )}
                </>
              )}
              {badTrackCount > 0 && (
                <>
                  <button data-ui="button" onClick={handleRetestBadTracks}
                    disabled={retestingBad}
                    title="Re-test all tracks marked as bad (clears bad flag and attempts reload)"
                    className="flex items-center gap-1 px-2 py-0.5 rounded border border-dark-borderLight bg-dark-bgTertiary/20 text-text-secondary hover:bg-dark-bgHover transition-all disabled:opacity-50 disabled:cursor-not-allowed ml-auto">
                    {retestingBad ? 'Testing...' : `Re-test Bad (${badTrackCount})`}
                  </button>
                  <button data-ui="button"
                    onClick={() => activePlaylistId && useDJPlaylistStore.getState().clearAllBadFlags(activePlaylistId)}
                    title="Clear all bad marks without re-testing — tracks will be retried on next load"
                    className="flex items-center gap-1 px-2 py-0.5 rounded border border-dark-borderLight bg-dark-bgTertiary/20 text-text-secondary hover:bg-dark-bgHover transition-all">
                    Clear Marks
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Track list */}
      {activePlaylist ? (
        filteredTracks.length === 0 ? (
          <div className="flex items-center justify-center py-4 text-text-muted">
            <p className="text-[10px] font-mono">
              {isFiltered ? 'No tracks match your search' : 'Drop files or click + to add tracks'}
            </p>
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto min-h-0"
            style={{ maxHeight: 360 }}
            onContextMenuCapture={handleContextMenu}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropOnPlaylist}
            tabIndex={0}
            onKeyDown={handleKeyDown}
          >
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
                <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
                  {virtualItems.map((virtualRow) => {
                    const track = filteredTracks[virtualRow.index];
                    const realIndex = getRealIndex(virtualRow.index);
                    return (
                      <div
                        key={track.id}
                        data-track-index={virtualRow.index}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: virtualRow.size,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        <SortableTrackRow
                          track={track}
                          index={virtualRow.index}
                          isSelected={selectedSet.has(realIndex)}
                          isFocused={focusedTrackIndex === virtualRow.index}
                          isLoading={loadingTrackIndex === realIndex}
                          loadingDeckId={loadingDeckId}
                          isAutoDJCurrent={autoDJEnabled && realIndex === autoDJCurrentIdx}
                          isAutoDJNext={autoDJEnabled && realIndex === autoDJNextIdx}
                          thirdDeckActive={thirdDeckActive}
                          isPreviewing={previewingIndex === realIndex}
                          onLoadToDeck={(t, d, _i) => loadTrackWithProgress(t, d, realIndex)}
                          onRemove={(i) => removeTrack(activePlaylist.id, getRealIndex(i))}
                          onClick={handleTrackClick}
                          onDoubleClick={handleTrackDoubleClick}
                          onPreview={handlePreview}
                          onStopPreview={stopPreview}
                          onSetFxPreset={handleSetFxPreset}
                        />
                      </div>
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>
          </div>
        )
      ) : (
        <div className="flex-1 flex items-center justify-center py-4 text-text-muted">
          <p className="text-[10px] font-mono">Create a playlist to get started</p>
        </div>
      )}

      {/* Context menu */}
      <ContextMenu items={contextMenuItems} position={contextMenu.position} onClose={contextMenu.close} />

      {/* Track edit modal */}
      {editTrack && activePlaylistId && (
        <DJTrackEditModal
          isOpen={!!editTrack}
          onClose={() => setEditTrack(null)}
          playlistId={activePlaylistId}
          trackIndex={editTrack.index}
          track={editTrack.track}
        />
      )}
    </div>
  );
};
