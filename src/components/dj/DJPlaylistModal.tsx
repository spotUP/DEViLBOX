/**
 * DJPlaylistModal — Full-screen modal for playlist curation.
 *
 * Two-pane layout: playlist sidebar (left) + track list with toolbar (right).
 * Replaces the cramped inline DJPlaylistPanel for serious playlist editing.
 *
 * Uses design system tokens throughout — no raw Tailwind colors.
 */

import { deckAccent } from '@lib/deckIdentity';
import React, { useState, useCallback, useRef, useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  DndContext,
  DragOverlay,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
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
  Search,
  Copy,
  Download,
  Upload,
  ListMusic,
  Play,
  Square,
  ChevronDown,
  ChevronUp,
  Undo2,
  Redo2,
  Music,
  AlertTriangle,
  BarChart3,
  ArrowUpDown,
  Cloud,
  Globe,
  Lock,
  RefreshCw,
  Save,
  Menu,
  FastForward,
  Scissors,
  Settings,
  Hourglass,
  Sparkles,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react';
import {
  useDJPlaylistStore,
  type PlaylistTrack,
  type DJPlaylist,
} from '@/stores/useDJPlaylistStore';
import { useDJStore, type DeckId } from '@/stores/useDJStore';
import { useShallow } from 'zustand/react/shallow';
import { getDJEngine } from '@/engine/dj/DJEngine';
import { seekDeckAudio, cueDeck, playAutoDJFromIndex } from '@/engine/dj/DJActions';
import { skipTransition } from '@/engine/dj/DJQuantizedFX';
import { subscribeRendering, isRenderingFileName, loadRenderToDeck } from '@/engine/dj/DJTrackLoader';
import { markSeek } from './seekGuard';
import { openDeckTrack } from '@/lib/song/openSong';
import { acquireForDeck } from '@/lib/song/acquireSource';
import { detectBPM, estimateSongDuration } from '@/engine/dj/DJBeatDetector';
import { cacheSong } from '@/engine/dj/DJSongCache';
import { smartSort, sortByBPM, sortByKey, sortByEnergy, sortByName } from '@/engine/dj/DJPlaylistSort';
import { camelotDisplay, camelotColor } from '@/engine/dj/DJKeyUtils';
import { analyzePlaylist, playlistNeedsAnalysis, playlistFailedAnalysisCount, trackHasRemoteSource, trackIsLocal, type AnalysisProgress } from '@/engine/dj/DJPlaylistAnalyzer';
import { getDJPipeline } from '@/engine/dj/DJPipeline';
import { untilDeckCanPlay } from '@/engine/dj/growingDeckAudio';
import { isAudioFile } from '@/lib/audioFileUtils';
import { isUADEFormat } from '@/lib/import/formats/UADEParser';
import { loadUADEToDeck } from '@/engine/dj/DJUADEPrerender';
import { precachePlaylist, type PrecacheProgress } from '@/engine/dj/DJPlaylistPrecache';
import { getCachedFilenames } from '@/engine/dj/DJAudioCache';
import { ContextMenu, useContextMenu, DropdownButton, type MenuItemType } from '@components/common/ContextMenu';
import { showConfirm } from '@/stores/useConfirmStore';
import { notify } from '@/stores/useNotificationStore';
import { autoDJPlayOrder } from '@/lib/dj/autoDJPlayOrder';
import { bareLocalName, localTrackName } from '@/lib/dj/localTrackName';
import { Modal } from '@/components/ui/Modal';
import { ModalHeader } from '@/components/ui/ModalHeader';
import { Button } from '@/components/ui/Button';
import { useCloudPublicPlaylists } from '@/hooks/useCloudPublicPlaylists';
import { fetchHippoPlaylistSummaries, type HippoPlaylistSummary } from '@/lib/dj/hippoPlaylistApi';
import { PlaylistVisibilitySwitch } from './PlaylistVisibilitySwitch';
import { DJPlaylistPhonePage } from './DJPlaylistPhonePage';
import { useAuthStore } from '@/stores/useAuthStore';
import {
  savePlaylistToCloud,
  setPlaylistVisibility as apiSetVisibility,
} from '@/lib/playlistCloudApi';
import { FX_PRESETS } from '@/constants/fxPresets';
import { applyPerSongMasterFx } from '@/engine/dj/DJPerSongFx';
import { useUIStore } from '@/stores/useUIStore';

// Group master FX presets by primary tag (first tag wins) for <optgroup>.
// Module-scope so every row memo-reuses the same reference instead of
// recomputing on each render.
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
import { DJTrackEditModal } from './DJTrackEditModal';
import { DJModlandBrowser } from './DJModlandBrowser';
import { getStemStatus, subscribeStemStatus, type StemJobStatus } from '@/engine/dj/DJStemQueue';
import { hashFile, getCachedAudioByFilename } from '@/engine/dj/DJAudioCache';
import { CustomSelect } from '@components/common/CustomSelect';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Track context menu entries a public (read only) playlist keeps: loading and reading, no edits. */
const READ_ONLY_TRACK_MENU_IDS: ReadonlySet<string> = new Set(['play-from-here', 'load-1', 'load-2', 'load-3', 'copy-info']);

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Compact format label for list rows. Modland hands us long names
 *  (e.g. "Protracker") that overflow a narrow badge; map the common
 *  tracker formats to their canonical short code and leave everything
 *  else truncated to 6 chars for predictable width. */
function formatShort(fmt: string): string {
  const key = fmt.toLowerCase().trim();
  const map: Record<string, string> = {
    'protracker': 'MOD',
    'noisetracker': 'MOD',
    'soundtracker': 'MOD',
    'startrekker': 'AM',
    'startrekker am': 'AM',
    'fasttracker': 'XM',
    'fasttracker 2': 'XM',
    'impulse tracker': 'IT',
    'screamtracker 3': 'S3M',
    'screamtracker': 'S3M',
    'octamed': 'MED',
    'octamed soundstudio': 'MED',
    'oktalyzer': 'OKT',
    'digibooster pro': 'DBM',
    'futurecomposer': 'FC',
    'future composer': 'FC',
    'ahx': 'AHX',
    'hively tracker': 'HVL',
    'thx': 'THX',
  };
  if (map[key]) return map[key];
  return fmt.length <= 6 ? fmt.toUpperCase() : fmt.slice(0, 6).toUpperCase();
}

function formatTotalDuration(seconds: number): string {
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `${h}h ${m}m`;
  }
  const m = Math.floor(seconds / 60);
  return `${m}m`;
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

const TRACK_ROW_HEIGHT = 72;
/** Row of the phone page: two lines of text and 44 px deck buttons. */
const PHONE_TRACK_ROW_HEIGHT = 56;

// ── Shared inline rename input ──────────────────────────────────────────────

interface RenameInputProps {
  value: string;
  onChange: (v: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  inputClassName: string;
  buttonSize?: number;
}

const RenameInput: React.FC<RenameInputProps> = ({ value, onChange, onCommit, onCancel, inputClassName, buttonSize = 14 }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);
  return (
    <>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.stopPropagation(); onCommit(); }
          if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
        }}
        className={inputClassName}
      />
      <button onMouseDown={(e) => e.preventDefault()} onClick={onCommit} className="p-1 text-accent-success hover:text-accent-success/80 shrink-0" title="Save (Enter)">
        <Check size={buttonSize} />
      </button>
      <button onMouseDown={(e) => e.preventDefault()} onClick={onCancel} className="p-1 text-text-muted hover:text-text-primary shrink-0" title="Cancel (Esc)">
        <X size={buttonSize} />
      </button>
    </>
  );
};
RenameInput.displayName = 'RenameInput';

// ── Playing-deck lookup + inline scrubber ────────────────────────────────────

interface PlayingDeckInfo {
  deckId: DeckId;
  playbackMode: 'tracker' | 'audio';
  // Audio-mode fields
  audioPosition: number;
  durationMs: number;
  // Tracker-mode fields
  songPos: number;
  totalPositions: number;
  // Hot cues for visual overlay (audio mode only — positions are ms from start)
  hotCues: ReadonlyArray<{ position: number; color: string; name: string } | null>;
}

/**
 * Returns just the deck ID currently playing this file, or null.
 * Uses a primitive return value (string | null) so React.memo rows
 * skip re-renders when position ticks but the playing-deck hasn't changed.
 */
function usePlayingDeckId(fileName: string): DeckId | null {
  return useDJStore(
    useCallback((s) => {
      for (const id of ['A', 'B', 'C'] as const) {
        const d = s.decks[id];
        if (!d.isPlaying || d.fileName !== fileName) continue;
        const hasProgress =
          (d.playbackMode === 'audio' && d.durationMs > 0) ||
          (d.playbackMode === 'tracker' && d.totalPositions > 0);
        if (hasProgress) return id;
      }
      return null;
    }, [fileName]),
  );
}

/**
 * Returns full playback info for a specific deck. Only used inside
 * TrackScrubber which needs position data and is allowed to re-render
 * at polling rate (~20fps).
 */
function usePlayingDeckInfo(deckId: DeckId): PlayingDeckInfo | null {
  return useDJStore(
    useShallow((s) => {
      const d = s.decks[deckId];
      if (!d.isPlaying) return null;
      return {
        deckId,
        playbackMode: d.playbackMode,
        audioPosition: d.audioPosition,
        durationMs: d.durationMs,
        songPos: d.songPos,
        totalPositions: d.totalPositions,
        hotCues: d.hotCues,
      };
    })
  );
}

/**
 * Returns the render progress (0-100) from whichever deck is currently
 * rendering this track, or null if no deck is rendering it. The pipeline
 * updates `deck.analysisProgress` with a smoothed 0-100 value — render
 * phase covers 0-50, analysis phase 50-100 — and also runs an interpolation
 * ticker so the bar keeps advancing even between real progress events.
 *
 * Used to drive a real width-based progress fill on the playlist row, so
 * the user sees smooth motion instead of a sweeping indeterminate chunk.
 */
function useDeckRenderingProgress(fileName: string): number | null {
  return useDJStore(
    useCallback((s) => {
      for (const id of ['A', 'B', 'C'] as const) {
        const d = s.decks[id];
        if (d.fileName === fileName && d.analysisState === 'rendering') {
          return d.analysisProgress ?? 0;
        }
      }
      return null;
    }, [fileName]),
  );
}

/**
 * Returns true if `preRenderTrack` is currently running for this fileName
 * (Auto DJ pre-render, precache pass, etc.). These render-in-background
 * paths don't load to a deck so `useDeckRenderingTrack` can't see them.
 * Subscribes to the DJTrackLoader module-level rendering Set.
 */
function useIsPreRendering(fileName: string): boolean {
  return useSyncExternalStore(
    useCallback((cb) => subscribeRendering(cb), []),
    useCallback(() => isRenderingFileName(fileName), [fileName]),
    useCallback(() => false, []), // server snapshot — always false
  );
}

const DECK_COLOR: Record<DeckId, string> = {
  A: 'bg-deck-a',
  B: 'bg-deck-b',
  C: 'bg-deck-c',
};

const TrackScrubber: React.FC<{ deckId: DeckId }> = React.memo(({ deckId }) => {
  const info = usePlayingDeckInfo(deckId);
  const barRef = useRef<HTMLDivElement>(null);

  if (!info) return null;
  const { playbackMode, audioPosition, durationMs, songPos, totalPositions, hotCues } = info;

  let progress = 0;
  let currentLabel = '';
  let totalLabel = '';
  if (playbackMode === 'audio') {
    const durationSec = durationMs / 1000;
    progress = durationSec > 0 ? Math.min(1, Math.max(0, audioPosition / durationSec)) : 0;
    currentLabel = formatDuration(audioPosition);
    totalLabel = durationSec > 0 ? formatDuration(durationSec) : '--:--';
  } else {
    progress = totalPositions > 0 ? Math.min(1, Math.max(0, songPos / totalPositions)) : 0;
    currentLabel = `${songPos}`;
    totalLabel = `${totalPositions}`;
  }

  // Convert hot cue ms positions to scrubber fractions. Tracker mode has no
  // durationMs so the ticks only appear in audio mode — which is how every
  // deck plays tracker modules after pipeline pre-render anyway.
  const hotCueTicks = playbackMode === 'audio' && durationMs > 0
    ? hotCues
        .map((cue, i) => cue ? { index: i, fraction: Math.max(0, Math.min(1, cue.position / durationMs)), color: cue.color, name: cue.name } : null)
        .filter((t): t is NonNullable<typeof t> => t !== null)
    : [];

  const seekFromEvent = useCallback((clientX: number) => {
    const bar = barRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    if (playbackMode === 'audio') {
      const durationSec = durationMs / 1000;
      if (durationSec <= 0) return;
      markSeek(deckId);
      seekDeckAudio(deckId, fraction * durationSec);
    } else {
      if (totalPositions <= 0) return;
      const targetPos = Math.min(Math.floor(fraction * totalPositions), totalPositions - 1);
      cueDeck(deckId, targetPos, 0);
    }
  }, [deckId, playbackMode, durationMs, totalPositions]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    seekFromEvent(e.clientX);
  }, [seekFromEvent]);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0) return;
    e.stopPropagation();
    seekFromEvent(e.clientX);
  }, [seekFromEvent]);

  const color = DECK_COLOR[deckId];

  return (
    <div
      ref={barRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="absolute bottom-0 left-0 right-0 h-2 bg-dark-bgTertiary/70 cursor-ew-resize group/scrub hover:h-3 transition-[height]"
      title={`Deck ${deckId} · drag to scrub · ${currentLabel} / ${totalLabel}`}
    >
      {/* Filled progress bar */}
      <div className={`h-full ${color} opacity-70 group-hover/scrub:opacity-100 transition-opacity`} style={{ width: `${progress * 100}%` }} />

      {/* Hot cue ticks — 2 px tall colored bars above the slider, visible
          always so the user can eyeball their cue points while scrubbing.
          Clicking on a tick jumps the playhead to that cue. */}
      {hotCueTicks.map((tick) => (
        <div
          key={tick.index}
          onPointerDown={(e) => {
            e.stopPropagation();
            const cue = hotCues[tick.index];
            if (cue && durationMs > 0) {
              markSeek(deckId);
              seekDeckAudio(deckId, cue.position / 1000);
            }
          }}
          className="absolute top-0 bottom-0 w-0.5 cursor-pointer hover:w-1 transition-[width]"
          style={{ left: `${tick.fraction * 100}%`, backgroundColor: tick.color, boxShadow: `0 0 4px ${tick.color}` }}
          title={`Hot cue ${tick.index + 1}${tick.name ? `: ${tick.name}` : ''} (click to jump)`}
        />
      ))}

      {/* Always-visible playhead thumb so users see the slider at a glance */}
      <div
        className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full ${color} shadow-md border border-dark-bg group-hover/scrub:w-4 group-hover/scrub:h-4 transition-all pointer-events-none`}
        style={{ left: `calc(${progress * 100}% - 6px)` }}
      />

      {/* Time labels — visible on hover, positioned beside the thumb.
          Fade in via group-hover so idle rows stay clean. */}
      <div
        className="absolute bottom-full mb-1 left-0 right-0 flex justify-between px-1 text-[9px] font-mono text-text-muted pointer-events-none opacity-0 group-hover/scrub:opacity-100 transition-opacity"
      >
        <span className="tabular-nums">{currentLabel}</span>
        <span className="tabular-nums text-text-muted/70">{totalLabel}</span>
      </div>
    </div>
  );
});
TrackScrubber.displayName = 'TrackScrubber';

// ── Stem status per track ────────────────────────────────────────────────────

// Cache filename → fileHash so we don't recompute on every render.
const _fileHashCache = new Map<string, string>();
const _hashPending = new Set<string>();

async function resolveFileHash(fileName: string): Promise<string | null> {
  if (_fileHashCache.has(fileName)) return _fileHashCache.get(fileName)!;
  if (_hashPending.has(fileName)) return null;
  _hashPending.add(fileName);
  try {
    const cached = await getCachedAudioByFilename(fileName);
    if (!cached || cached.audioData.byteLength === 0) return null;
    const hash = await hashFile(cached.audioData);
    _fileHashCache.set(fileName, hash);
    return hash;
  } catch {
    return null;
  } finally {
    _hashPending.delete(fileName);
  }
}

/** Reactive stem status for a playlist track. Returns null while hash is resolving. */
function useStemStatus(fileName: string): StemJobStatus | 'unknown' | null {
  const [hash, setHash] = useState<string | null>(_fileHashCache.get(fileName) ?? null);

  useEffect(() => {
    if (_fileHashCache.has(fileName)) {
      setHash(_fileHashCache.get(fileName)!);
      return;
    }
    let cancelled = false;
    resolveFileHash(fileName).then((h) => {
      if (!cancelled && h) setHash(h);
    });
    return () => { cancelled = true; };
  }, [fileName]);

  // Subscribe to stem status changes
  return useSyncExternalStore(
    useCallback((cb) => subscribeStemStatus(cb), []),
    useCallback(() => {
      if (!hash) return null;
      return getStemStatus(hash) ?? 'unknown';
    }, [hash]),
    useCallback(() => null, []),
  );
}

// Signs come from the icon set, never from sign characters: those are drawn by the system's emoji
// font on a phone and break the no-emoji rule.
const STEM_STATUS_BADGE: Record<string, { Icon: LucideIcon; color: string; title: string }> = {
  cached:     { Icon: Scissors,  color: 'text-accent-success',  title: 'Stems ready' },
  separating: { Icon: Settings,  color: 'text-accent-primary animate-spin-slow', title: 'Separating stems…' },
  queued:     { Icon: Hourglass, color: 'text-text-muted',      title: 'Queued for separation' },
  failed:     { Icon: X,         color: 'text-accent-error',     title: 'Stem separation failed' },
};

const StemStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const badge = STEM_STATUS_BADGE[status];
  if (!badge) return null;
  const { Icon } = badge;
  return (
    <span
      data-stem-status={status}
      role="img"
      aria-label={badge.title}
      title={badge.title}
      className={`inline-flex ${badge.color}`}
    >
      <Icon size={16} aria-hidden="true" />
    </span>
  );
};

// ── Sortable Track Row (enhanced for modal) ──────────────────────────────────

interface ModalTrackRowProps {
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
  onMixNow: (track: PlaylistTrack, index: number) => void;
  onClick: (index: number, e: React.MouseEvent) => void;
  onDoubleClick: (track: PlaylistTrack, index: number) => void;
  onPreview: (track: PlaylistTrack, index: number) => void;
  onStopPreview: () => void;
  onSetFxPreset: (index: number, preset: string | undefined) => void;
  onReRender: (track: PlaylistTrack, index: number) => void;
  isReRendering: boolean;
}

const ModalTrackRow: React.FC<ModalTrackRowProps> = React.memo(({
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
  onMixNow,
  onClick,
  onDoubleClick,
  onPreview,
  onStopPreview,
  onSetFxPreset,
  onReRender,
  isReRendering,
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
  const playingDeckId = usePlayingDeckId(track.fileName);
  const deckRenderProgress = useDeckRenderingProgress(track.fileName);
  const deckIsRendering = deckRenderProgress !== null;
  const isPreRendering = useIsPreRendering(track.fileName);
  const stemStatus = useStemStatus(track.fileName);
  // Any source of "this row is busy rendering/loading" — merged so the bar
  // doesn't flicker between the deck's rendering → loading → playing states.
  const isRendering = isReRendering || deckIsRendering || isPreRendering;

  const bgClass = isLoading
    ? 'bg-accent-primary/10'
    : isDragging
      ? 'bg-accent-primary/20'
      : isPreviewing
        ? 'bg-accent-success/10'
        : isSelected
          ? 'bg-accent-primary/15'
          : playingDeckId
            ? 'bg-accent-success/10'
            : isAutoDJCurrent
              ? 'bg-accent-success/10'
              : isAutoDJNext
                ? 'bg-accent-primary/5'
                : isHovered
                  ? 'bg-dark-bgHover'
                  : '';

  // muted and secondary text vanish on bg-dark-bgHover in dark themes (owner theme ~#3a3a3a on #222): hovered rows use primary text.
  const lifted = isHovered || isFocused;
  const mutedText = lifted ? 'text-text-primary' : 'text-text-muted';
  const secondaryText = lifted ? 'text-text-primary' : 'text-text-secondary';

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-track-index={index}
      // select-none — without it, shift-click on a row triggers the browser's
      // native text-range selection across rows (the big blue highlight) even
      // though our onClick also fires and updates multi-select. The native
      // selection overlays the playlist selection chrome and reads as the
      // wrong thing getting selected.
      className={`relative flex items-center gap-2 px-3 border-b border-dark-border/30 transition-colors cursor-pointer select-none ${bgClass} ${isFocused ? 'ring-1 ring-accent-primary/40 ring-inset' : ''} ${isPreviewing ? 'border-l-2 border-l-accent-success' : ''}`}
      onClick={(e) => onClick(index, e)}
      onDoubleClick={() => onDoubleClick(track, index)}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
    >
      {/* Drag handle */}
      <div {...attributes} {...listeners} className="cursor-grab touch-none w-7 shrink-0 flex items-center justify-center">
        <GripVertical size={22} className="text-text-muted/30 hover:text-text-muted/60" />
      </div>

      {/* Track number */}
      <span className={`text-[20px] font-mono ${mutedText} w-10 text-right shrink-0`}>
        {index + 1}
      </span>

      {/* Status indicator */}
      <span className="w-6 shrink-0 text-center">
        {isLoading ? (
          <span className="text-accent-primary text-[20px] animate-pulse font-bold" title={`Loading to deck ${loadingDeckId}`}>
            {loadingDeckId}
          </span>
        ) : track.isBad ? (
          <span data-row-status="bad" role="img" aria-label={`Bad: ${track.badReason}`} className="inline-flex text-accent-error" title={`Bad: ${track.badReason}`}><X size={18} aria-hidden="true" /></span>
        ) : playingDeckId ? (
          <span
            className="text-[20px] font-bold"
            style={{ color: deckAccent(playingDeckId) }}
            title={`Playing on deck ${playingDeckId}`}
          >
            {playingDeckId}
          </span>
        ) : track.played ? (
          <span data-row-status="played" role="img" aria-label="Played" className="inline-flex text-text-muted" title="Played"><Check size={18} aria-hidden="true" /></span>
        ) : isAutoDJCurrent ? (
          <span data-row-status="now-playing" role="img" aria-label="Now playing" className="inline-flex text-accent-primary" title="Now playing"><Play size={18} aria-hidden="true" /></span>
        ) : isAutoDJNext ? (
          <span data-row-status="up-next" role="img" aria-label="Up next" className="inline-flex text-accent-primary" title="Up next"><ChevronRight size={18} aria-hidden="true" /></span>
        ) : null}
      </span>

      {/* Track name + author (author is smaller, dimmer, single line) */}
      <span className={`flex-1 min-w-0 flex flex-col justify-center leading-tight ${
        isLoading ? 'text-accent-primary' : track.isBad ? 'text-accent-error/80' : track.played ? (lifted ? 'text-text-secondary' : 'text-text-muted/40') : 'text-text-primary'
      }`}>
        <span className="text-[22px] font-mono truncate">{track.trackName}</span>
        {track.author && (
          <span className={`text-[13px] font-mono ${secondaryText} truncate`}>{track.author}</span>
        )}
      </span>

      {/* Format badge — shortened for predictable column width */}
      <span
        className={`text-[18px] font-mono ${mutedText} shrink-0 w-20 text-center px-1 bg-dark-bgTertiary rounded`}
        title={track.format}
      >
        {formatShort(track.format)}
      </span>

      {/* BPM — rounded to integer for display. Real BPM with decimals
           (e.g. 198.8) overflows a fixed column; DJs don't care about
           tenths in a list. Tooltip shows the precise value. */}
      <span
        className={`text-[22px] font-mono ${secondaryText} shrink-0 w-14 text-right`}
        title={track.bpm > 0 ? `${track.bpm} BPM` : undefined}
      >
        {track.bpm > 0 ? Math.round(track.bpm) : ''}
      </span>

      {/* Musical key (Camelot) */}
      <span className="shrink-0 w-16 text-center">
        {track.musicalKey ? (
          <span
            className="text-[20px] font-mono font-bold px-1.5 py-0.5 rounded"
            style={{ color: camelotColor(track.musicalKey), backgroundColor: `${camelotColor(track.musicalKey)}15` }}
          >
            {camelotDisplay(track.musicalKey)}
          </span>
        ) : null}
      </span>

      {/* Energy bar */}
      <span className="shrink-0 w-16">
        {track.energy != null && track.energy > 0 ? (
          <div className="w-full h-2 bg-dark-bgTertiary rounded-full overflow-hidden" title={`Energy: ${Math.round(track.energy * 100)}%`}>
            <div
              className="h-full rounded-full bg-accent-primary"
              style={{ width: `${track.energy * 100}%` }}
            />
          </div>
        ) : null}
      </span>

      {/* Stem status badge */}
      <span className="shrink-0 w-8 text-center">
        {stemStatus && stemStatus !== 'unknown' ? <StemStatusBadge status={stemStatus} /> : null}
      </span>

      {/* Duration */}
      <span className={`text-[22px] font-mono ${mutedText} shrink-0 w-16 text-right`}>
        {track.duration > 0 ? formatDuration(track.duration) : ''}
      </span>

      {/* Preview button */}
      <span className="shrink-0 w-10 flex items-center justify-center">
        <button
          onClick={(e) => { e.stopPropagation(); isPreviewing ? onStopPreview() : onPreview(track, index); }}
          className={`p-2 rounded transition-all ${
            isPreviewing
              ? 'text-accent-success bg-accent-success/15 hover:bg-accent-success/25'
              : `text-text-secondary hover:text-text-primary ${isHovered || isFocused ? 'opacity-100' : 'opacity-0'}`
          }`}
          title={isPreviewing ? 'Stop preview' : 'Preview track'}
        >
          {isPreviewing ? <Square size={22} /> : <Play size={22} />}
        </button>
      </span>

      {/* Actions (visible on hover) */}
      <span className={`flex items-center gap-2 shrink-0 justify-end transition-opacity ${isHovered || isFocused ? 'w-72 opacity-100' : 'w-0 opacity-0 overflow-hidden pointer-events-none'}`}>
        <span onClick={(e) => e.stopPropagation()} className="contents">
          <CustomSelect
            value={track.masterFxPreset || ''}
            onChange={(v) => onSetFxPreset(index, v || undefined)}
            options={[
            { value: '', label: '— None —' },
            ...MASTER_FX_GROUPS.map(({ category, presets }) => ({
              label: category,
              options: presets.map((p) => ({ value: p.name, label: p.name })),
            })),
          ]}
            className="text-[18px] bg-transparent border border-dark-border/50 rounded text-text-secondary hover:text-text-primary max-w-[96px] cursor-pointer"
            title="Per-song master FX preset"
          />
        </span>
        <Button
          variant="ghost"
          size="sm"
          icon={<FastForward size={14} />}
          onClick={(e) => { e.stopPropagation(); onMixNow(track, index); }}
          title="Mix Now: mix this track in right away"
        >Mix Now</Button>
        <button
          onClick={(e) => { e.stopPropagation(); onLoadToDeck(track, 'A', index); }}
          className="px-3 py-1 text-[20px] font-mono font-bold text-accent-primary hover:text-accent-primary/80 transition-colors rounded hover:bg-dark-bgHover"
          title="Load to Deck 1"
        >1</button>
        <button
          onClick={(e) => { e.stopPropagation(); onLoadToDeck(track, 'B', index); }}
          className="px-3 py-1 text-[20px] font-mono font-bold text-accent-error hover:text-accent-error/80 transition-colors rounded hover:bg-dark-bgHover"
          title="Load to Deck 2"
        >2</button>
        {thirdDeckActive && (
          <button
            onClick={(e) => { e.stopPropagation(); onLoadToDeck(track, 'C', index); }}
            className="px-3 py-1 text-[20px] font-mono font-bold text-accent-success hover:text-accent-success/80 transition-colors rounded hover:bg-dark-bgHover"
            title="Load to Deck 3"
          >3</button>
        )}
        {/* Re-render — nukes cached pre-render + stale metadata (duration=0,
            missing BPM, isBad flag) and re-fetches/renders from source. Useful
            when a track shows partial data (e.g. `fuzzball-title.fred` with
            0:00 duration) that suggests analysis failed the first time but
            playback actually works. */}
        <button
          onClick={(e) => { e.stopPropagation(); onReRender(track, index); }}
          disabled={isReRendering}
          title={isReRendering ? 'Re-rendering…' : 'Re-render track (clears cache + metadata)'}
          className={`p-2 transition-colors rounded hover:bg-dark-bgHover ${
            isReRendering
              ? 'text-accent-primary animate-spin'
              : 'text-text-secondary hover:text-accent-primary'
          }`}
        >
          <RefreshCw size={20} />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onRemove(index); }}
          title="Remove from playlist"
          className="p-2 text-accent-error/60 hover:text-accent-error transition-colors rounded hover:bg-dark-bgHover"
        >
          <X size={20} />
        </button>
      </span>

      {/* Scrub bar — pinned to bottom, only while this track is playing on a deck in audio mode */}
      {playingDeckId && <TrackScrubber deckId={playingDeckId} />}

      {/* Render-in-progress bar — shown when the pipeline is rendering or
          analyzing THIS specific track. Two visual modes:
          - Active (has deck.analysisProgress): bright primary-color fill at
            the track the user is actually loading to a deck (click-to-play,
            re-render).
          - Background (isPreRendering without a deck match): dim muted
            shimmer for Auto-DJ pre-render of the NEXT track so the user
            can distinguish "this row is loading for playback" from "this
            row is being prepped in the background". Both used to render in
            accent-primary, which looked like two tracks were playing at
            once. */}
      {!playingDeckId && isRendering && (
        <div
          className="absolute bottom-0 left-0 right-0 h-1 bg-dark-bgTertiary/50 overflow-hidden pointer-events-none"
          title={deckRenderProgress !== null ? `Rendering… ${Math.round(deckRenderProgress)}%` : 'Pre-rendering in background (Auto DJ / precache)…'}
        >
          {deckRenderProgress !== null ? (
            // Real 0–100% fill from deck.analysisProgress (render = 0-50%,
            // analyze = 50-100%, smoothed by the pipeline's interpolation
            // ticker). transition-[width] gives a butter-smooth fill between
            // discrete updates.
            <div
              className="h-full bg-accent-primary transition-[width] duration-200 ease-out"
              style={{ width: `${deckRenderProgress}%` }}
            />
          ) : (
            // Background pre-render (no deck targeting this track yet).
            // Dim + narrow chunk so it reads as "working in the background"
            // not "this track is loading for playback right now".
            <div className="h-full w-1/5 bg-text-muted/25 animate-indeterminate" />
          )}
        </div>
      )}
    </div>
  );
});

ModalTrackRow.displayName = 'ModalTrackRow';

// ── Playlist Sidebar Item ────────────────────────────────────────────────────

interface PlaylistSidebarItemProps {
  playlist: DJPlaylist;
  isActive: boolean;
  isEditing: boolean;
  editName: string;
  isAuthenticated: boolean;
  isSaving: boolean;
  analysisProgress?: AnalysisProgress | null;
  onSelect: () => void;
  onStartEdit: () => void;
  onEditName: (name: string) => void;
  onFinishEdit: () => void;
  onCancelEdit: () => void;
  onDelete: () => void;
  onClone: () => void;
  onCloudSave: () => void;
  onToggleVisibility: () => void;
}

const PlaylistSidebarItem: React.FC<PlaylistSidebarItemProps> = React.memo(({
  playlist,
  isActive,
  isEditing,
  editName,
  isAuthenticated: authed,
  isSaving,
  analysisProgress,
  onSelect,
  onStartEdit,
  onEditName,
  onFinishEdit,
  onCancelEdit,
  onDelete,
  onClone,
  onCloudSave,
  onToggleVisibility,
}) => {
  const totalDuration = playlist.tracks.reduce((s, t) => s + (t.duration || 0), 0);
  const badCount = playlist.tracks.filter(t => t.isBad).length;
  const analyzing = analysisProgress && analysisProgress.total > 0;
  const analysisPct = analyzing
    ? Math.round((analysisProgress.current / analysisProgress.total) * 100)
    : 0;

  // Only render inline edit UI when editing a non-active playlist — the header title
  // owns the edit UI for the active one (prevents two autoFocus inputs fighting for focus).
  if (isEditing && !isActive) {
    return (
      <div className="flex items-center gap-1 px-2 py-1.5">
        <RenameInput
          value={editName}
          onChange={onEditName}
          onCommit={onFinishEdit}
          onCancel={onCancelEdit}
          inputClassName="flex-1 px-2 py-0.5 text-[11px] font-mono bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary min-w-0"
          buttonSize={12}
        />
      </div>
    );
  }

  return (
    <div
      onClick={onSelect}
      onDoubleClick={onStartEdit}
      className={`group relative flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors border-l-2 ${
        isActive
          ? 'border-accent-primary bg-accent-primary/10 text-text-primary'
          : 'border-transparent text-text-secondary hover:bg-dark-bgHover hover:text-text-primary'
      }`}
    >
      <Music size={12} className={isActive ? 'text-accent-primary' : 'text-text-muted/40'} />
      <div className="flex-1 min-w-0">
        <div className="text-[11px] font-mono truncate flex items-center gap-1">
          {playlist.name}
          <span title={playlist.visibility === 'public' ? 'Public' : 'Private'}>
            {playlist.visibility === 'public'
              ? <Globe size={9} className="text-accent-success/60 shrink-0" />
              : <Lock size={9} className="text-text-muted/40 shrink-0" />}
          </span>
          {analyzing && (
            <span title={`Analyzing… ${analysisPct}%`} className="shrink-0 inline-flex">
              <BarChart3 size={9} className="text-accent-primary animate-pulse" />
            </span>
          )}
        </div>
        <div className="text-[9px] font-mono text-text-muted/50">
          {analyzing ? (
            <span className="text-accent-primary/80">Analyzing {analysisProgress.current}/{analysisProgress.total}</span>
          ) : (
            <>
              {playlist.tracks.length} tracks
              {totalDuration > 0 && ` · ${formatTotalDuration(totalDuration)}`}
              {badCount > 0 && <span className="text-accent-error ml-1">· {badCount} bad</span>}
            </>
          )}
        </div>
      </div>
      <span className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
        {authed && (
          <>
            <button
              onClick={(e) => { e.stopPropagation(); onCloudSave(); }}
              className={`p-0.5 transition-colors ${isSaving ? 'animate-spin text-accent-primary' : playlist.cloudId ? 'text-accent-success/60 hover:text-accent-success' : 'text-text-muted/40 hover:text-accent-primary'}`}
              title={playlist.cloudId ? 'Update in cloud' : 'Save to cloud'}
              disabled={isSaving}
            >
              {isSaving ? <RefreshCw size={10} /> : playlist.cloudId ? <Cloud size={10} /> : <Upload size={10} />}
            </button>
          </>
        )}
        <button
          onClick={(e) => { e.stopPropagation(); onToggleVisibility(); }}
          className="p-0.5 text-text-muted/40 hover:text-text-primary transition-colors"
          title={playlist.visibility === 'public' ? 'Make private' : 'Make public'}
        >
          {playlist.visibility === 'public' ? <Globe size={10} /> : <Lock size={10} />}
        </button>
        <button onClick={(e) => { e.stopPropagation(); onStartEdit(); }} className="p-0.5 text-text-muted/40 hover:text-text-primary" title="Rename">
          <Edit3 size={10} />
        </button>
        <button onClick={(e) => { e.stopPropagation(); onClone(); }} className="p-0.5 text-text-muted/40 hover:text-text-primary" title="Duplicate">
          <Copy size={10} />
        </button>
        <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="p-0.5 text-text-muted/40 hover:text-accent-error" title="Delete">
          <Trash2 size={10} />
        </button>
      </span>

      {/* Background-analysis progress bar, pinned to the bottom of the row.
          Persists while the user switches to another playlist — so clicking
          Analyze, then browsing or editing a different playlist, still shows
          the first playlist's progress on its sidebar entry. */}
      {analyzing && (
        <div
          className="absolute bottom-0 left-0 right-0 h-0.5 bg-dark-bgTertiary/40 overflow-hidden pointer-events-none"
          title={`Analyzing ${analysisProgress.current}/${analysisProgress.total}`}
        >
          <div
            className="h-full bg-accent-primary transition-[width] duration-200 ease-out"
            style={{ width: `${analysisPct}%` }}
          />
        </div>
      )}
    </div>
  );
});

PlaylistSidebarItem.displayName = 'PlaylistSidebarItem';

// ── Main Modal Component ─────────────────────────────────────────────────────

interface DJPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** On a phone: one page in the DJ view (playlist chosen at the top) in place of the two-column dialog. */
  page?: boolean;
}

/**
 * Outer shell — lightweight gate. When the modal is closed, this component
 * runs zero store subscriptions / memos / effects. The heavy content lives
 * in DJPlaylistModalContent and only mounts when `isOpen` becomes true.
 */
export const DJPlaylistModal: React.FC<DJPlaylistModalProps> = ({ isOpen, onClose, page = false }) => {
  if (!isOpen) return null;
  return <DJPlaylistModalContent onClose={onClose} page={page} />;
};

const DJPlaylistModalContent: React.FC<{ onClose: () => void; page: boolean }> = ({ onClose, page }) => {
  const isOpen = true;

  // Register with useUIStore so the global keyboard handler knows a modal is
  // open and skips tracker shortcuts (play, undo, delete, etc.) that could
  // fire while the user types into playlist name / search inputs.
  useEffect(() => {
    useUIStore.getState().openModal('dj-playlist');
    return () => useUIStore.getState().closeModal();
  }, []);

  // ── Store bindings (consolidated with useShallow to prevent re-render storms) ──
  const { playlists, activePlaylistId, publicPlaylists } = useDJPlaylistStore(
    useShallow((s) => ({ playlists: s.playlists, activePlaylistId: s.activePlaylistId, publicPlaylists: s.publicPlaylists }))
  );
  const {
    createPlaylist, deletePlaylist, renamePlaylist, setActivePlaylist,
    addTrack, addTracks, removeTrack: rawRemoveTrack,
  } = useDJPlaylistStore(
    useShallow((s) => ({
      createPlaylist: s.createPlaylist, deletePlaylist: s.deletePlaylist,
      renamePlaylist: s.renamePlaylist, setActivePlaylist: s.setActivePlaylist,
      addTrack: s.addTrack, addTracks: s.addTracks, removeTrack: s.removeTrack,
    }))
  );
  /**
   * Remove a track and also stop any audio attached to it. Before the store
   * removes the entry we check every deck — any deck whose fileName matches
   * gets `stop()` + deck state cleared + deckViewMode reset. Otherwise
   * removing the playlist row leaves the deck playing it, which sounds
   * broken to the user ("I removed the track but it's still playing!").
   *
   * Pipeline cancellation of an in-flight pre-render would be nicer but
   * requires adding an abort path through the worker. The render finishing
   * into cache is harmless — the playlist row is gone so the user won't see
   * its progress bar, and the cache entry is just free pre-work.
   */
  const removeTrack = useCallback((playlistId: string, index: number) => {
    const pl = useDJPlaylistStore.getState().playlists.find(p => p.id === playlistId);
    const track = pl?.tracks[index];
    if (track) {
      const s = useDJStore.getState();
      for (const id of ['A', 'B', 'C'] as const) {
        if (s.decks[id].fileName === track.fileName) {
          try {
            getDJEngine().getDeck(id).stop();
            useDJStore.getState().setDeckPlaying(id, false);
            useDJStore.getState().setDeckState(id, { fileName: null, trackName: undefined, isPlaying: false });
          } catch { /* engine / deck not ready */ }
        }
      }
    }
    // previewingIndex tracks the row index being previewed — when we remove a
    // row, every subsequent index shifts down by 1. Without this fix the
    // Preview button shows Stop on the now-DIFFERENT row that inherited the
    // removed row's index, and the row we actually previewed (shifted down)
    // shows Play. Fix both cases: clear if it's the removed row, decrement
    // if it was below.
    setPreviewingIndex((prev) => {
      if (prev == null) return prev;
      if (prev === index) return null;
      if (prev > index) return prev - 1;
      return prev;
    });
    rawRemoveTrack(playlistId, index);
  }, [rawRemoveTrack]);
  const {
    reorderTrack, sortTracks: sortTracksAction, clonePlaylist,
    removeSelectedTracks, moveSelectedTracks: rawMoveSelectedTracks, copySelectedTracks,
    updateTrackMeta,
  } = useDJPlaylistStore(
    useShallow((s) => ({
      reorderTrack: s.reorderTrack, sortTracks: s.sortTracks, clonePlaylist: s.clonePlaylist,
      removeSelectedTracks: s.removeSelectedTracks, moveSelectedTracks: s.moveSelectedTracks,
      copySelectedTracks: s.copySelectedTracks, updateTrackMeta: s.updateTrackMeta,
    }))
  );
  const { selectedTrackIndices, focusedTrackIndex } = useDJPlaylistStore(
    useShallow((s) => ({ selectedTrackIndices: s.selectedTrackIndices, focusedTrackIndex: s.focusedTrackIndex }))
  );
  const {
    selectTrack, selectTrackRange, toggleTrackSelection,
    selectAllTracks, clearSelection, setFocusedTrack,
  } = useDJPlaylistStore(
    useShallow((s) => ({
      selectTrack: s.selectTrack, selectTrackRange: s.selectTrackRange,
      toggleTrackSelection: s.toggleTrackSelection, selectAllTracks: s.selectAllTracks,
      clearSelection: s.clearSelection, setFocusedTrack: s.setFocusedTrack,
    }))
  );

  /**
   * Stop any deck that's currently playing any selected track, and reset
   * the preview state if applicable. Called before moving/removing a set
   * of selected tracks so audio doesn't continue against now-reparented
   * entries and the Preview button doesn't render a stale Stop.
   */
  const stopAudioForSelectedTracks = useCallback(() => {
    const store = useDJPlaylistStore.getState();
    const pl = store.playlists.find(p => p.id === store.activePlaylistId);
    if (!pl) return;
    const indices = store.selectedTrackIndices;
    if (indices.length === 0) return;
    const fileNames = new Set<string>();
    for (const i of indices) {
      const t = pl.tracks[i];
      if (t) fileNames.add(t.fileName);
    }
    const djState = useDJStore.getState();
    for (const id of ['A', 'B', 'C'] as const) {
      const fn = djState.decks[id].fileName;
      if (fn && fileNames.has(fn)) {
        try {
          getDJEngine().getDeck(id).stop();
          useDJStore.getState().setDeckPlaying(id, false);
          useDJStore.getState().setDeckState(id, { fileName: null, trackName: undefined, isPlaying: false });
        } catch { /* engine not ready */ }
      }
    }
    setPreviewingIndex((prev) => (prev != null && indices.includes(prev)) ? null : prev);
  }, []);

  /**
   * Wrap the store's moveSelectedTracks so audio is stopped BEFORE the
   * move. Without this, a track playing on a deck would keep playing after
   * its playlist entry has been reparented — and depending on timing the
   * UI would still render the Preview-Stop button on the now-empty source
   * row. User reported "sometimes the move didn't happen when the track
   * was playing"; stopping audio first removes that class of races.
   */
  const moveSelectedTracks = useCallback((fromId: string, toId: string) => {
    stopAudioForSelectedTracks();
    rawMoveSelectedTracks(fromId, toId);
  }, [rawMoveSelectedTracks, stopAudioForSelectedTracks]);
  const canUndo = useDJPlaylistStore((s) => s.canUndo);
  const canRedo = useDJPlaylistStore((s) => s.canRedo);
  const { undo, redo } = useDJPlaylistStore(
    useShallow((s) => ({ undo: s.undo, redo: s.redo }))
  );
  const { autoDJEnabled, autoDJCurrentIdx, autoDJNextIdx, autoDJShuffle, autoDJSessionOrder, thirdDeckActive } = useDJStore(
    useShallow((s) => ({
      autoDJEnabled: s.autoDJEnabled,
      autoDJShuffle: s.autoDJShuffle,
      autoDJSessionOrder: s.autoDJSessionOrder,
      autoDJCurrentIdx: s.autoDJCurrentTrackIndex,
      autoDJNextIdx: s.autoDJNextTrackIndex,
      thirdDeckActive: s.thirdDeckActive,
    }))
  );

  const isLoggedIn = useAuthStore((s) => !!s.token && !!s.user);
  const { setPlaylistCloudId, setPlaylistVisibility: setPlaylistVisibilityStore } = useDJPlaylistStore(
    useShallow((s) => ({ setPlaylistCloudId: s.setPlaylistCloudId, setPlaylistVisibility: s.setPlaylistVisibility }))
  );

  // ── Local state ──────────────────────────────────────────────────────────
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newVisibility, setNewVisibility] = useState<'private' | 'public'>('private');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [loadingTrackIndex, setLoadingTrackIndex] = useState<number | null>(null);
  const [loadingDeckId, setLoadingDeckId] = useState<string | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewingIndex, setPreviewingIndex] = useState<number | null>(null);
  const [editTrack, setEditTrack] = useState<{ index: number; track: PlaylistTrack } | null>(null);
  const [columnSort, setColumnSort] = useState<{ column: string; dir: 'asc' | 'desc' } | null>(null);
  // Per-playlist analysis progress map. Running analyses live here keyed by
  // playlist ID, so switching the active playlist doesn't cancel or hide
  // background runs. Each sidebar entry reads its own progress from the map.
  const [analysisProgressMap, setAnalysisProgressMap] = useState<Map<string, AnalysisProgress>>(new Map());
  const analysisProgress = activePlaylistId ? analysisProgressMap.get(activePlaylistId) ?? null : null;
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [savingPlaylistId, setSavingPlaylistId] = useState<string | null>(null);
  const [publicSummaries, setPublicSummaries] = useState<HippoPlaylistSummary[]>([]);
  const cloudPublic = useCloudPublicPlaylists();
  const [showPublic, setShowPublic] = useState(true);
  const [openingPublicId, setOpeningPublicId] = useState<string | null>(null);
  const communityPlaylists = cloudPublic.filter((cp) => !playlists.some((p) => p.cloudId === cp.id));
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [rightPaneTab, setRightPaneTab] = useState<'tracks' | 'online' | 'public'>('tracks');
  const clipboardRef = useRef<{ tracks: PlaylistTrack[]; isCut: boolean }>({ tracks: [], isCut: false });
  /** How many tracks the clipboard holds: the phone page's Paste button shows it. */
  const [clipboardCount, setClipboardCount] = useState(0);
  const previewPlayerRef = useRef<AudioBufferSourceNode | null>(null);
  const previewGainRef = useRef<GainNode | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastClickedRef = useRef<number>(-1);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // Context menu
  const contextMenu = useContextMenu();
  const [contextMenuTrackIndex, setContextMenuTrackIndex] = useState<number>(-1);

  // Close sort/export menus on outside click
  useEffect(() => {
    if (!showSortMenu && !showExportMenu) return;
    const handler = (e: MouseEvent) => {
      if (showSortMenu && sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setShowSortMenu(false);
      }
      if (showExportMenu && exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showSortMenu, showExportMenu]);

  const ownPlaylist = playlists.find((p) => p.id === activePlaylistId);
  const activePlaylist = ownPlaylist ?? publicPlaylists.find((p) => p.id === activePlaylistId) ?? null;
  /** A public playlist from the server: playable and exportable, never edited. */
  const readOnly = activePlaylist !== null && !ownPlaylist;
  const selectedSet = useMemo(() => new Set(selectedTrackIndices), [selectedTrackIndices]);

  const filteredPlaylists = useMemo(() => {
    if (!sidebarSearch.trim()) return playlists;
    const q = sidebarSearch.toLowerCase();
    return playlists.filter(p => p.name.toLowerCase().includes(q));
  }, [playlists, sidebarSearch]);

  // ── Search/filter ─────────────────────────────────────────────────────────

  const isFiltered = searchQuery.trim().length > 0;

  // Auto DJ on (and no search): show the tracks in the order the Auto DJ plays them.
  const autoDJOrder = useMemo(() => {
    if (!autoDJEnabled || isFiltered || !activePlaylist) return null;
    return autoDJPlayOrder(activePlaylist.tracks.length, autoDJCurrentIdx, autoDJNextIdx, autoDJShuffle ? [] : autoDJSessionOrder);
  }, [autoDJEnabled, isFiltered, activePlaylist, autoDJCurrentIdx, autoDJNextIdx, autoDJShuffle, autoDJSessionOrder]);
  // Display order differs from playlist order: drag and keyboard moves are off.
  const isReordered = isFiltered || autoDJOrder !== null;

  const filteredTracks = useMemo(() => {
    if (activePlaylist && autoDJOrder) return autoDJOrder.map((i) => activePlaylist.tracks[i]);
    if (!activePlaylist || !searchQuery.trim()) return activePlaylist?.tracks ?? [];
    const q = searchQuery.toLowerCase();
    return activePlaylist.tracks.filter((t) =>
      t.trackName.toLowerCase().includes(q) ||
      t.fileName.toLowerCase().includes(q) ||
      t.format.toLowerCase().includes(q) ||
      (t.musicalKey && t.musicalKey.toLowerCase().includes(q))
    );
  }, [activePlaylist, searchQuery, autoDJOrder]);

  const filteredIndexMap = useMemo(() => {
    if (autoDJOrder) return new Map(autoDJOrder.map((real, display) => [display, real]));
    if (!isFiltered || !activePlaylist) return null;
    // Use a Set for O(1) lookups instead of O(n) includes() — avoids O(n²) on large playlists.
    const filteredSet = new Set(filteredTracks);
    const map = new Map<number, number>();
    let fi = 0;
    for (let i = 0; i < activePlaylist.tracks.length; i++) {
      if (filteredSet.has(activePlaylist.tracks[i])) {
        map.set(fi, i);
        fi++;
      }
    }
    return map;
  }, [isFiltered, activePlaylist, filteredTracks, autoDJOrder]);

  const getRealIndex = useCallback((displayIndex: number): number => {
    if (!filteredIndexMap) return displayIndex;
    return filteredIndexMap.get(displayIndex) ?? displayIndex;
  }, [filteredIndexMap]);

  // ── Native contextmenu listener ─────────────────────────────────────────

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handler = (e: MouseEvent) => {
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
    estimateSize: () => (page ? PHONE_TRACK_ROW_HEIGHT : TRACK_ROW_HEIGHT),
    overscan: 10,
  });

  // ── Scroll-restore to the last-played track ─────────────────────────────
  //
  // When the modal opens (or the user clears an active search that was
  // hiding the row), jump the virtualizer to whichever track was most
  // recently previewed/loaded from this playlist. Without this, the user
  // loses their place every time they close & reopen the modal, and the
  // list snaps to index 0 after clearing a search — painful during a set.
  //
  // We ignore the restore if the user is actively searching (filteredTracks
  // is a subset; the last-played track may not be in it) and only re-run
  // when search transitions from filtered → unfiltered. `hasScrolledRef`
  // tracks "have we already restored once for this mount" so the effect
  // doesn't keep yanking the list away from the user as they scroll.
  const lastPlayedTrackId = activePlaylist?.lastPlayedTrackId;
  const scrollAnchorRef = useRef<string | null>(null); // "<playlistId>:mounted" once scrolled
  const prevIsFilteredRef = useRef(isFiltered);
  useEffect(() => {
    if (isFiltered) {
      // Entering a search — remember so we restore when they clear it.
      prevIsFilteredRef.current = true;
      return;
    }
    if (!activePlaylistId || !lastPlayedTrackId) return;
    const displayIdx = filteredTracks.findIndex((t) => t.id === lastPlayedTrackId);
    if (displayIdx < 0) return;

    const justClearedSearch = prevIsFilteredRef.current;
    prevIsFilteredRef.current = false;

    // Scroll exactly once per (playlist, open) AND every time the user
    // clears a search. Skip other re-renders so the modal stops fighting
    // the user's manual wheel scrolls. Anchor keyed by activePlaylistId so
    // switching playlists re-arms a one-shot scroll for the new list.
    const anchor = activePlaylistId;
    const needsInitialScroll = scrollAnchorRef.current !== anchor;
    if (needsInitialScroll || justClearedSearch) {
      scrollAnchorRef.current = anchor;
      // Defer to next tick — the virtualizer needs the current scroll
      // element to exist and have laid out the full list size before
      // scrollToIndex can land accurately.
      requestAnimationFrame(() => {
        virtualizer.scrollToIndex(displayIdx, { align: 'center' });
      });
    }
  }, [isFiltered, lastPlayedTrackId, activePlaylistId, filteredTracks, virtualizer]);

  // ── @dnd-kit ──────────────────────────────────────────────────────────────

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Only register visible + nearby items with dnd-kit to prevent OOM crashes.
  // DO NOT memoize getVirtualItems() on [virtualizer] — the virtualizer object
  // reference never changes, so useMemo would cache the initial empty result
  // forever. The virtualizer triggers re-renders internally via setState when
  // the scroll element resizes; calling getVirtualItems() directly each render
  // picks up the updated visible items.
  const virtualItems = virtualizer.getVirtualItems();
  const sortableIds = useMemo(() => {
    if (virtualItems.length === 0) return [] as string[];
    const startIdx = Math.max(0, virtualItems[0].index - 5);
    const endIdx = Math.min(filteredTracks.length, virtualItems[virtualItems.length - 1].index + 6);
    return filteredTracks.slice(startIdx, endIdx).map((t) => t.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredTracks, virtualItems.length, virtualItems[0]?.index, virtualItems[virtualItems.length - 1]?.index]);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    setActiveDragId(null);
    if (!activePlaylistId || isReordered) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = filteredTracks.findIndex((t) => t.id === active.id);
    const newIndex = filteredTracks.findIndex((t) => t.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      reorderTrack(activePlaylistId, oldIndex, newIndex);
      setColumnSort(null);
    }
  }, [activePlaylistId, isReordered, filteredTracks, reorderTrack]);

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveDragId(event.active.id as string);
  }, []);

  const activeDragTrack = activeDragId ? filteredTracks.find(t => t.id === activeDragId) : null;
  const dragSelectedCount = activeDragId && selectedTrackIndices.length > 1 ? selectedTrackIndices.length : 0;

  // ── Pre-cache ─────────────────────────────────────────────────────────────

  const [precacheProgress, setPrecacheProgress] = useState<PrecacheProgress | null>(null);
  const precachingRef = useRef(false);
  const [cachedCount, setCachedCount] = useState(0);

  const [retestingBad, setRetestingBad] = useState(false);

  const badTrackCount = activePlaylist
    ? activePlaylist.tracks.filter(t => t.isBad).length
    : 0;

  const handleRetestBadTracks = useCallback(async () => {
    if (!activePlaylist || !activePlaylistId || retestingBad) return;

    const badTracks = activePlaylist.tracks
      .map((t, idx) => ({ track: t, index: idx }))
      .filter(({ track }) => track.isBad);

    if (badTracks.length === 0) return;

    setRetestingBad(true);
    const { loadPlaylistTrackToDeck } = await import('@/engine/dj/DJTrackLoader');
    const { clearTrackBadFlag } = useDJPlaylistStore.getState();

    let successCount = 0;
    for (const { track, index } of badTracks) {
      clearTrackBadFlag(activePlaylistId, index);
      const success = await loadPlaylistTrackToDeck(track, 'A');
      if (success) successCount++;
    }

    setRetestingBad(false);
    console.log(`[DJPlaylistModal] Re-test: ${successCount}/${badTracks.length} now working`);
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

  // ── Batch stem separation ───────────────────────────────────────────────
  const [stemSepProgress, setStemSepProgress] = useState<{ queued: number } | null>(null);

  const handleSeparateAllStems = useCallback(async () => {
    if (!activePlaylistId) return;
    setStemSepProgress({ queued: 0 });
    try {
      const { queuePlaylistForStemSeparation } = await import('@/engine/dj/DJStemPreloader');
      const queued = await queuePlaylistForStemSeparation(activePlaylistId);
      if (queued > 0) {
        const { notify } = await import('@/stores/useNotificationStore');
        notify.success(`Queued ${queued} tracks for stem separation`);
      } else {
        const { notify } = await import('@/stores/useNotificationStore');
        notify.warning('All tracks already have stems or are not yet cached');
      }
    } catch (err) {
      console.warn('[DJPlaylistModal] Stem separation failed:', err);
    } finally {
      setStemSepProgress(null);
    }
  }, [activePlaylistId]);

  // ── Batch analyze ────────────────────────────────────────────────────────

  const needsAnalysis = activePlaylist ? playlistNeedsAnalysis(activePlaylist) : false;

  const failedAnalysisCount = activePlaylist ? playlistFailedAnalysisCount(activePlaylist) : 0;

  const runAnalyze = useCallback(async (opts: { force?: boolean; retryFailed?: boolean; trackIds?: string[] }) => {
    if (!activePlaylistId || analysisProgress) return;
    const pid = activePlaylistId;
    // Throttle progress updates to max 4/sec to avoid re-render storms during
    // batch analysis. Each progress update triggers a full React re-render of
    // the modal, which is expensive with virtualizer + dnd-kit.
    let lastProgressTime = 0;
    let pendingProgress: AnalysisProgress | null = null;
    let progressTimer: ReturnType<typeof setTimeout> | null = null;
    const flushProgress = () => {
      if (pendingProgress) {
        const p = pendingProgress;
        pendingProgress = null;
        setAnalysisProgressMap(prev => {
          const next = new Map(prev);
          next.set(pid, { ...p });
          return next;
        });
      }
    };
    const throttledProgress = (p: AnalysisProgress) => {
      pendingProgress = p;
      const now = Date.now();
      if (now - lastProgressTime >= 250 || p.status === 'done' || p.current === p.total) {
        lastProgressTime = now;
        if (progressTimer) { clearTimeout(progressTimer); progressTimer = null; }
        flushProgress();
      } else if (!progressTimer) {
        progressTimer = setTimeout(() => { progressTimer = null; flushProgress(); }, 250);
      }
    };
    try {
      await analyzePlaylist(pid, throttledProgress, undefined, opts);
    } finally {
      if (progressTimer) clearTimeout(progressTimer);
      setAnalysisProgressMap(prev => {
        const next = new Map(prev);
        next.delete(pid);
        return next;
      });
    }
  }, [activePlaylistId, analysisProgress]);

  const handleAnalyzeAll = useCallback(async () => {
    if (!activePlaylistId || analysisProgress) return;
    // If every remote track already has BPM, no tracks match the default
    // filter. Treat the user's click as a request to re-analyze everything —
    // confirm first since it's expensive (full re-download of every track).
    let force = false;
    if (activePlaylist && !playlistNeedsAnalysis(activePlaylist)) {
      // Count tracks that CAN be analyzed: any track (remote or local).
      const analyzableCount = activePlaylist.tracks.length;
      if (analyzableCount === 0) {
        console.log('[DJPlaylistModal] No tracks to analyze');
        return;
      }
      const ok = await showConfirm({
        title: 'Re-analyze all tracks?',
        message: `All ${analyzableCount} tracks already have metadata. Re-analyze anyway? (Remote tracks will be re-downloaded — Modland-throttled to ~1 per 4s.)`,
        confirmLabel: 'Re-analyze',
      });
      if (!ok) return;
      force = true;
    }
    await runAnalyze({ force });
  }, [activePlaylistId, activePlaylist, analysisProgress, runAnalyze]);

  const handleRetryFailed = useCallback(async () => {
    await runAnalyze({ retryFailed: true });
  }, [runAnalyze]);

  const handleCreate = useCallback(() => {
    if (!newName.trim()) return;
    createPlaylist(newName.trim(), newVisibility);
    setNewName('');
    setNewVisibility('private');
    setIsCreating(false);
  }, [newName, newVisibility, createPlaylist]);

  const handleRename = useCallback((id: string) => {
    if (!editName.trim()) {
      setEditingPlaylistId(null);
      return;
    }
    renamePlaylist(id, editName.trim());
    setEditingPlaylistId(null);
  }, [editName, renamePlaylist]);

  const handleDeletePlaylist = useCallback(async (playlist: DJPlaylist) => {
    const confirmed = await showConfirm({
      title: 'Delete Playlist',
      message: `Delete "${playlist.name}" and all ${playlist.tracks.length} tracks?`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (confirmed) deletePlaylist(playlist.id);
  }, [deletePlaylist]);

  // ── Cloud save/visibility handlers ────────────────────────────────────

  const handleCloudSave = useCallback(async (playlist: DJPlaylist) => {
    if (savingPlaylistId) return;
    setSavingPlaylistId(playlist.id);
    try {
      // Snapshot current DJ environment (crossfader, volumes, master FX, drumpads, Auto DJ)
      const { snapshotDJEnvironment } = await import('@/lib/dj/djEnvironment');
      const environment = snapshotDJEnvironment();

      // Also save environment to the local playlist
      useDJPlaylistStore.getState().saveEnvironmentToPlaylist(playlist.id);

      const totalDur = playlist.tracks.reduce((s, t) => s + (t.duration || 0), 0);
      const result = await savePlaylistToCloud({
        playlistId: playlist.id,
        name: playlist.name,
        description: playlist.description,
        visibility: playlist.visibility || 'private',
        tracks: playlist.tracks,
        environment,
        totalDuration: totalDur,
      });
      setPlaylistCloudId(playlist.id, result.id);
    } catch (err) {
      console.error('Failed to save playlist to cloud:', err);
    } finally {
      setSavingPlaylistId(null);
    }
  }, [savingPlaylistId, setPlaylistCloudId]);

  const handleSetVisibility = useCallback(async (playlist: DJPlaylist, newVis: 'private' | 'public') => {
    if (newVis === (playlist.visibility || 'private')) return;
    if (!playlist.cloudId) {
      // Not saved to cloud yet: local state only, sent on the first cloud save.
      setPlaylistVisibilityStore(playlist.id, newVis);
      return;
    }
    try {
      await apiSetVisibility(playlist.cloudId, newVis);
      setPlaylistVisibilityStore(playlist.id, newVis);
    } catch (err) {
      console.error('Failed to change visibility:', err);
    }
  }, [setPlaylistVisibilityStore]);

  const handleToggleVisibility = useCallback(
    (playlist: DJPlaylist) => handleSetVisibility(playlist, playlist.visibility === 'public' ? 'private' : 'public'),
    [handleSetVisibility],
  );

  const handleSaveAs = useCallback(() => {
    if (!activePlaylist) return;
    const newId = clonePlaylist(activePlaylist.id);
    // Immediately open rename for the new playlist
    const newName = `${activePlaylist.name} (Copy)`;
    setEditingPlaylistId(newId);
    setEditName(newName);
  }, [activePlaylist, clonePlaylist]);

  useEffect(() => {
    let cancelled = false;
    fetchHippoPlaylistSummaries()
      .then((list) => { if (!cancelled) setPublicSummaries(list); })
      .catch((err) => console.error('Failed to load public playlists:', err));
    return () => { cancelled = true; };
  }, []);

  const handleOpenPublicPlaylist = useCallback(async (id: string) => {
    setOpeningPublicId(id);
    try {
      await useDJPlaylistStore.getState().openPublicPlaylist(id);
    } catch (err) {
      console.error('Failed to open public playlist:', err);
    } finally {
      setOpeningPublicId(null);
    }
  }, []);

  const handleOpenCloudPlaylist = useCallback(async (cloudId: string) => {
    setOpeningPublicId(cloudId);
    try {
      await useDJPlaylistStore.getState().openCloudPlaylist(cloudId);
    } finally {
      setOpeningPublicId(null);
    }
  }, []);

  const handleCopyPublicPlaylist = useCallback(() => {
    if (!activePlaylist) return;
    const newId = createPlaylist(`${activePlaylist.name} (Copy)`);
    addTracks(newId, activePlaylist.tracks.map((t) => ({ ...t, id: undefined })));
    setActivePlaylist(newId);
  }, [activePlaylist, createPlaylist, addTracks, setActivePlaylist]);

  // ── Add files to playlist ────────────────────────────────────────────────

  const handleAddFiles = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!activePlaylistId || !e.target.files) return;
      setIsLoadingFile(true);

      for (const file of Array.from(e.target.files)) {
        try {
          const isAudio = isAudioFile(file.name);
          const fileExt = file.name.split('.').pop()?.toUpperCase() ?? 'MOD';

          // Persist raw bytes to IndexedDB so playback + Auto DJ can load
          // the file later without prompting for a file picker. Marker
          // prefix `local:` on fileName routes loaders to the cache lookup.
          const buffer = await file.arrayBuffer();
          const { cacheSourceFile } = await import('@/engine/dj/DJAudioCache');
          await cacheSourceFile(buffer, file.name);

          if (isAudio) {
            // Decode to get duration; keep BPM 0 so analysis can pick it up.
            let duration = 0;
            try {
              const ctx = new AudioContext();
              const audioBuffer = await ctx.decodeAudioData(buffer.slice(0));
              duration = audioBuffer.duration;
              ctx.close();
            } catch { /* duration stays 0 — Auto DJ will measure later */ }

            addTrack(activePlaylistId, {
              fileName: localTrackName(file.name),
              trackName: file.name.replace(/\.[^.]+$/, ''),
              format: fileExt,
              bpm: 0,
              duration,
              addedAt: Date.now(),
            });
          } else {
            const { song } = await openDeckTrack({ kind: 'file', file });
            cacheSong(file.name, song);
            const bpmResult = detectBPM(song);
            const duration = estimateSongDuration(song);

            addTrack(activePlaylistId, {
              fileName: localTrackName(file.name),
              trackName: song.name || file.name,
              format: fileExt,
              bpm: bpmResult.bpm,
              duration,
              addedAt: Date.now(),
            });
          }
        } catch (err) {
          console.error(`[DJPlaylistModal] Failed to process ${file.name}:`, err);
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
        console.error('[DJPlaylistModal] Invalid JSON playlist file');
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

  // ── Export ────────────────────────────────────────────────────────────────

  const handleExportM3U = useCallback(() => {
    if (!activePlaylist) return;
    downloadFile(exportToM3U(activePlaylist), `${activePlaylist.name}.m3u8`, 'audio/mpegurl');
  }, [activePlaylist]);

  const handleExportJSON = useCallback(() => {
    if (!activePlaylist) return;
    downloadFile(exportToJSON(activePlaylist), `${activePlaylist.name}.json`, 'application/json');
  }, [activePlaylist]);

  // ── Load track to deck ────────────────────────────────────────────────────

  const pickFreeDeck = useCallback((): 'A' | 'B' => {
    const decks = useDJStore.getState().decks;
    if (!decks.A.isPlaying) return 'A';
    if (!decks.B.isPlaying) return 'B';
    return 'A';
  }, []);

  const loadSongToDeck = useCallback(
    async (song: import('@/engine/TrackerReplayer').TrackerSong, fileName: string, deckId: 'A' | 'B' | 'C', rawBuffer?: ArrayBuffer): Promise<boolean> => {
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
          await untilDeckCanPlay(deckId, fileName, getDJPipeline().loadOrEnqueue(rawBuffer, fileName, deckId, 'high')
            .then((result) => loadRenderToDeck(engine, deckId, result, { fileName, trackName: song.name || fileName, song, interimBpm: bpmResult.bpm })));
          useDJStore.getState().setDeckViewMode('visualizer');
          return true;
        } catch (err) {
          console.error(`[DJPlaylistModal] Pipeline failed for ${fileName}:`, err);
        }
      }
      return false; // Mix Now must not blend to a deck without the song
    },
    [],
  );

  const loadTrackToDeck = useCallback(
    async (track: PlaylistTrack, deckId: 'A' | 'B' | 'C'): Promise<boolean | null> => {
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
            // Every partner file Modland lists beside the module (TFMX smpl, dum/ins
            // and its shared bank, jpn/smp, ...) travels with the load.
            const { bytes, companions } = await acquireForDeck({ kind: 'modland', path: modlandPath });
            // Pass track.fileName as the identity so the playlist row's
            // scrubber/isPlaying match works (otherwise the deck stores
            // `slipstream3.fc` and the row looks for `modland:pub/.../...`).
            await loadUADEToDeck(engine, deckId, bytes, filename, true, undefined, track.trackName, track.fileName, companions);
            useDJStore.getState().setDeckViewMode('visualizer');
          } else {
            const { song, bytes } = await openDeckTrack({ kind: 'modland', path: modlandPath }, deckId);
            cacheSong(track.fileName, song);
            return await loadSongToDeck(song, track.fileName, deckId, bytes);
          }
          return true;
        } catch (err) {
          console.error(`[DJPlaylistModal] Modland re-download failed:`, err);
          // Bail instead of falling through to the local-file-picker branch
          // below — the track has a modland: URL, not a local path, so asking
          // the user to pick a file off disk is confusing and unwanted.
          return false;
        }
      }

      if (track.fileName.startsWith('hvsc:')) {
        const hvscPath = track.fileName.slice('hvsc:'.length);
        try {
          const { downloadHVSCFile } = await import('@/lib/hvscApi');
          const buffer = await downloadHVSCFile(hvscPath);
          const filename = hvscPath.split('/').pop() || 'tune.sid';
          const trackName = track.trackName || filename.replace(/\.sid$/i, '');

          useDJStore.getState().setDeckState(deckId, {
            fileName: track.fileName,
            trackName,
            detectedBPM: track.bpm || 125,
            effectiveBPM: track.bpm || 125,
            analysisState: 'rendering',
            isPlaying: false,
          });

          const result = await getDJPipeline().loadOrEnqueue(buffer, filename, deckId, 'high');
          await loadRenderToDeck(engine, deckId, result, { fileName: track.fileName, trackName, source: buffer, interimBpm: track.bpm || 125 });
          if (useDJStore.getState().deckViewMode !== '3d') {
            useDJStore.getState().setDeckViewMode('visualizer');
          }
          return true;
        } catch (err) {
          console.error(`[DJPlaylistModal] HVSC load failed:`, err);
          return false;
        }
      }

      // `local:` — file bytes are persisted in the DJ audio cache from when
      // the user added the file to the playlist. Pull the bytes out and load
      // them to the deck without prompting for a file picker.
      if (track.fileName.startsWith('local:')) {
        const filename = bareLocalName(track.fileName);
        try {
          const { getCachedAudioByFilename } = await import('@/engine/dj/DJAudioCache');
          const cached = await getCachedAudioByFilename(filename);
          const buffer = cached?.sourceData;
          if (!buffer) {
            console.warn(`[DJPlaylistModal] Local file ${filename} not in cache — falling back to file picker`);
          } else {
            if (isAudioFile(filename)) {
              await engine.loadAudioToDeck(deckId, buffer, track.fileName, track.trackName);
              useDJStore.getState().setDeckViewMode('vinyl');
            } else if (isUADEFormat(filename)) {
              // Pass track.fileName as the identity so the playlist row's
              // scrubber/isPlaying match works for local: UADE tracks too.
              await loadUADEToDeck(engine, deckId, buffer, filename, true, undefined, track.trackName, track.fileName);
              useDJStore.getState().setDeckViewMode('visualizer');
            } else {
              const { song } = await openDeckTrack({ kind: 'bytes', name: filename, bytes: buffer }, deckId);
              cacheSong(track.fileName, song);
              return await loadSongToDeck(song, track.fileName, deckId, buffer);
            }
            return true;
          }
        } catch (err) {
          console.error('[DJPlaylistModal] Local load failed:', err);
          return false;
        }
      }

      // Before prompting for a file, try the cache using the plain filename.
      // Old playlist entries (pre-`local:` prefix) may already have bytes
      // stored under the bare name from analysis or a previous Add-Files.
      {
        // The cache is asked for the name as the row has it; the row and the deck get the file's
        // own name with one prefix, also when the row's name already carried it.
        const plainFilename = bareLocalName(track.fileName);
        try {
          const { getCachedAudioByFilename } = await import('@/engine/dj/DJAudioCache');
          const cached = await getCachedAudioByFilename(track.fileName);
          const buffer = cached?.sourceData ?? cached?.audioData;
          if (buffer && buffer.byteLength > 0) {
            // Found it — upgrade the fileName to `local:` so future loads
            // skip this probe and go straight to the local: branch.
            if (activePlaylistId) {
              const playlist = useDJPlaylistStore.getState().playlists.find((p) => p.id === activePlaylistId);
              const idx = playlist?.tracks.findIndex((t) => t.id === track.id);
              if (idx !== undefined && idx >= 0) {
                updateTrackMeta(activePlaylistId, idx, { fileName: localTrackName(plainFilename) });
              }
            }

            if (isAudioFile(plainFilename)) {
              await engine.loadAudioToDeck(deckId, buffer, localTrackName(plainFilename), track.trackName);
              useDJStore.getState().setDeckViewMode('vinyl');
            } else if (isUADEFormat(plainFilename)) {
              await loadUADEToDeck(engine, deckId, buffer, plainFilename, true, undefined, track.trackName, localTrackName(plainFilename));
              useDJStore.getState().setDeckViewMode('visualizer');
            } else {
              const { song } = await openDeckTrack({ kind: 'bytes', name: plainFilename, bytes: buffer }, deckId);
              cacheSong(localTrackName(plainFilename), song);
              return await loadSongToDeck(song, localTrackName(plainFilename), deckId, buffer);
            }
            return true;
          }
        } catch { /* cache miss — fall through to file picker */ }
      }

      // Fallback: track has no known source scheme AND the cache doesn't have
      // its bytes. Prompt for the file once, then upgrade the track: cache the
      // bytes + flip fileName to `local:` so every future preview skips this
      // prompt.
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '*/*';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const rawBuffer = await file.arrayBuffer();

          // Upgrade: persist + rename track so next time it's a local: lookup.
          try {
            const { cacheSourceFile } = await import('@/engine/dj/DJAudioCache');
            await cacheSourceFile(rawBuffer, file.name);
            if (activePlaylistId) {
              const playlist = useDJPlaylistStore.getState().playlists.find((p) => p.id === activePlaylistId);
              const idx = playlist?.tracks.findIndex((t) => t.id === track.id);
              if (idx !== undefined && idx >= 0) {
                updateTrackMeta(activePlaylistId, idx, { fileName: localTrackName(file.name) });
              }
            }
          } catch (upgradeErr) {
            console.warn('[DJPlaylistModal] Could not upgrade track to local: cache — will re-prompt next time:', upgradeErr);
          }

          if (isAudioFile(file.name)) {
            await engine.loadAudioToDeck(deckId, rawBuffer, localTrackName(file.name));
            useDJStore.getState().setDeckViewMode('vinyl');
          } else {
            const { song } = await openDeckTrack({ kind: 'file', file }, deckId);
            cacheSong(localTrackName(file.name), song);
            await loadSongToDeck(song, localTrackName(file.name), deckId, rawBuffer);
          }
        } catch (err) {
          console.error(`[DJPlaylistModal] Failed to load track:`, err);
        }
      };
      input.click();
      return null; // the file picker finishes the load later
    },
    [loadSongToDeck, activePlaylistId, updateTrackMeta],
  );

  const loadTrackWithProgress = useCallback(
    async (track: PlaylistTrack, deckId: 'A' | 'B' | 'C', index: number) => {
      setLoadingTrackIndex(index);
      setLoadingDeckId(deckId);
      try {
        // Stop the target deck before loading a new track
        const engine = getDJEngine();
        try {
          engine.getDeck(deckId).stop();
          useDJStore.getState().setDeckPlaying(deckId, false);
        } catch { /* deck may not be initialized yet */ }

        const loaded = await loadTrackToDeck(track, deckId);
        // Every playlist load (buttons, context menu, keys, Mix Now) lands here: confirm it once.
        const deckNumber = { A: 1, B: 2, C: 3 }[deckId]; // the row buttons say Deck 1/2/3
        if (loaded === true) notify.success(`Loaded '${track.trackName}' to Deck ${deckNumber}`);
        else if (loaded === false) notify.error(`Could not load '${track.trackName}' to Deck ${deckNumber}`);
        // Apply or clear the per-song master FX override. The helper clears
        // any prior per-song chain when this track has no preset, which
        // stops FX from leaking across tracks.
        try { applyPerSongMasterFx(track); } catch (err) {
          console.warn('[DJPlaylistModal] Failed to apply per-song FX:', err);
        }
        // Deck trim from the one policy (computeAutoTrim: the song plays at
        // its tracker-view level, 0 dB). rmsDb/peakDb saved by the analyzer
        // still reach the deck for the meters. Respects the user's per-deck
        // autoGainEnabled toggle.
        try {
          if (track.rmsDb != null && track.peakDb != null) {
            const { computeAutoTrim } = await import('@/engine/dj/DJPipeline');
            const autoTrimDb = computeAutoTrim(track.rmsDb, track.peakDb);
            const deckState = useDJStore.getState().decks[deckId];
            if (deckState.autoGainEnabled) {
              useDJStore.getState().setDeckState(deckId, {
                rmsDb: track.rmsDb,
                peakDb: track.peakDb,
                trimGain: autoTrimDb,
              });
            }
          }
        } catch (err) {
          console.warn('[DJPlaylistModal] Auto-gain apply failed:', err);
        }
        // Remember this track for scroll-restore on next modal open / search clear.
        // Also mark as played so the user can visually tell what they've played
        // across view switches during a live set.
        if (activePlaylistId) {
          useDJPlaylistStore.getState().setLastPlayedTrack(activePlaylistId, track.id);
          useDJPlaylistStore.getState().markTrackPlayed(activePlaylistId, index);
        }
        return loaded;
      } finally {
        setLoadingTrackIndex(null);
        setLoadingDeckId(null);
      }
    },
    [loadTrackToDeck, activePlaylistId],
  );

  /** Mix Now: jump to this track instead of following the playlist. Auto DJ on:
   *  its own jump (transition now, then carry on from this track). Off: load to
   *  the off-air deck and run the same short skip blend the Auto DJ uses. */
  const mixNow = useCallback(
    async (track: PlaylistTrack, index: number) => {
      if (useDJStore.getState().autoDJEnabled) {
        try {
          await playAutoDJFromIndex(index);
          notify.success(`Mixing '${track.trackName}' now`);
        } catch (err) {
          notify.error(`Could not mix '${track.trackName}': ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      const { decks, crossfaderPosition } = useDJStore.getState();
      const onAir: 'A' | 'B' = decks.A.isPlaying && !decks.B.isPlaying ? 'A'
        : decks.B.isPlaying && !decks.A.isPlaying ? 'B'
        : crossfaderPosition <= 0.5 ? 'A' : 'B';
      const target: 'A' | 'B' = onAir === 'A' ? 'B' : 'A';
      const loaded = await loadTrackWithProgress(track, target, index);
      if (loaded !== true) return; // the load path already toasted the failure (or the file picker is open)
      skipTransition(onAir, target);
      notify.success(`Mixing '${track.trackName}' in on Deck ${target === 'A' ? 1 : 2}`);
    },
    [loadTrackWithProgress],
  );

  // ── Preview ──────────────────────────────────────────────────────────────

  const previewDeckRef = useRef<'A' | 'B' | null>(null);

  const stopPreview = useCallback(() => {
    // Stop the deck that was used for previewing
    if (previewDeckRef.current) {
      try {
        getDJEngine().getDeck(previewDeckRef.current).stop();
        useDJStore.getState().setDeckPlaying(previewDeckRef.current, false);
      } catch { /* deck not initialized */ }
      previewDeckRef.current = null;
    }
    if (previewPlayerRef.current) {
      try { previewPlayerRef.current.stop(); } catch { /* already stopped */ }
      previewPlayerRef.current = null;
    }
    if (previewGainRef.current) {
      previewGainRef.current.disconnect();
      previewGainRef.current = null;
    }
    setPreviewingIndex(null);
  }, []);

  const handlePreview = useCallback(async (track: PlaylistTrack, index: number) => {
    stopPreview();
    const deckId: 'A' | 'B' = 'A';
    previewDeckRef.current = deckId;
    setPreviewingIndex(index);
    try {
      // Stop the deck first, then load and play
      try {
        getDJEngine().getDeck(deckId).stop();
        useDJStore.getState().setDeckPlaying(deckId, false);
      } catch { /* */ }
      await loadTrackToDeck(track, deckId);
      // Apply or clear per-song FX for this track. Without this, a per-song
      // chain applied from a previous Load-to-Deck would keep playing on
      // every subsequent preview. The helper only clears chains we ourselves
      // applied (tagged with the "persong-" id prefix), leaving the user's
      // manually-set master FX intact.
      try { applyPerSongMasterFx(track); } catch (err) {
        console.warn('[DJPlaylistModal] Failed to apply per-song FX:', err);
      }
      // Remember this track for scroll-restore on next modal open / search clear.
      if (activePlaylistId) {
        useDJPlaylistStore.getState().setLastPlayedTrack(activePlaylistId, track.id);
      }
      try {
        await getDJEngine().getDeck(deckId).play();
        useDJStore.getState().setDeckPlaying(deckId, true);
      } catch (err) {
        console.error('[DJPlaylistModal] Preview play failed:', err);
      }
    } catch (err) {
      console.error('[DJPlaylistModal] Preview failed:', err);
      previewDeckRef.current = null;
      setPreviewingIndex(null);
    }
  }, [loadTrackToDeck, stopPreview, activePlaylistId]);

  // NOTE: we intentionally do NOT stop the preview on unmount.
  // Closing the playlist modal to go back to the DJ view must leave the deck
  // playing — the "preview" here is really just loading+playing on deck A,
  // which becomes the live DJ mix the user keeps spinning in the main view.
  // Stopping on unmount used to kill the music mid-set, which is unacceptable
  // for a live gig. The DJ engine owns deck lifetime; the modal is only a UI
  // view over it.

  // ── Per-song FX ──────────────────────────────────────────────────────────

  const handleSetFxPreset = useCallback((index: number, preset: string | undefined) => {
    if (!activePlaylistId) return;
    updateTrackMeta(activePlaylistId, index, { masterFxPreset: preset });

    // If this track is currently loaded on a playing deck, apply the new FX
    // preset immediately — without this the dropdown change is silent until
    // the track is reloaded. Reads store state after the updateTrackMeta
    // above so applyPerSongMasterFx sees the new preset.
    const track = activePlaylist?.tracks[index];
    if (!track) return;
    const decks = useDJStore.getState().decks;
    const playingOnAnyDeck = (['A', 'B', 'C'] as const).some(
      (id) => decks[id].fileName === track.fileName && decks[id].isPlaying,
    );
    if (playingOnAnyDeck) {
      try { applyPerSongMasterFx({ ...track, masterFxPreset: preset }); }
      catch (err) { console.warn('[DJPlaylistModal] Live per-song FX apply failed:', err); }
    }
  }, [activePlaylistId, activePlaylist, updateTrackMeta]);

  // ── Per-track re-render ──────────────────────────────────────────────────
  // Drops cached pre-render + stale analysis metadata (duration, BPM, isBad
  // flag) and runs a fresh pre-render against the current code. Lets the user
  // recover tracks that were marked bad by an earlier build (pre-sanitizer
  // fix, pre-60s-timeout, etc.) without having to re-add them to the playlist.
  const [reRenderingTracks, setReRenderingTracks] = useState<Set<string>>(new Set());
  const handleReRender = useCallback(async (track: PlaylistTrack, index: number) => {
    if (!activePlaylistId) return;
    const realIndex = getRealIndex(index);
    setReRenderingTracks(prev => new Set(prev).add(track.id));
    try {
      updateTrackMeta(activePlaylistId, realIndex, {
        duration: 0,
        bpm: 0,
        isBad: false,
        badReason: undefined,
        analysisSkipped: false,
      });
      const { preRenderTrack } = await import('@/engine/dj/DJTrackLoader');
      const result = await preRenderTrack(track);
      if (result) {
        updateTrackMeta(activePlaylistId, realIndex, {
          duration: result.duration,
          bpm: result.bpm,
          isBad: false,
        });
      }
    } catch (err) {
      console.warn('[DJPlaylistModal] Re-render failed:', err);
    } finally {
      setReRenderingTracks(prev => {
        const next = new Set(prev);
        next.delete(track.id);
        return next;
      });
    }
  }, [activePlaylistId, getRealIndex, updateTrackMeta]);

  // ── Drop files onto playlist ──────────────────────────────────────────────

  const handleDropOnPlaylist = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      // Do NOT stopPropagation — the drop zones are tagged with
      // `data-dj-playlist-drop` so GlobalDragDropHandler sees the drop, clears
      // its overlay, and skips its own file loader. If we stopPropagation here,
      // the window-level drop listener never fires and the "Drop a file or
      // folder here" overlay stays stuck until the user refreshes.
      if (!activePlaylistId) return;

      const droppedFiles = Array.from(e.dataTransfer.files);
      if (droppedFiles.length === 0) return;

      setIsLoadingFile(true);
      for (const file of droppedFiles) {
        try {
          const isAudio = isAudioFile(file.name);
          const fileExt = file.name.split('.').pop()?.toUpperCase() ?? 'MOD';

          // Persist to IndexedDB + use `local:` prefix so the loader can
          // resolve the track without re-prompting the user for the file.
          const buffer = await file.arrayBuffer();
          const { cacheSourceFile } = await import('@/engine/dj/DJAudioCache');
          await cacheSourceFile(buffer, file.name);

          if (isAudio) {
            let duration = 0;
            try {
              const ctx = new AudioContext();
              const audioBuffer = await ctx.decodeAudioData(buffer.slice(0));
              duration = audioBuffer.duration;
              ctx.close();
            } catch { /* ok */ }

            addTrack(activePlaylistId, {
              fileName: localTrackName(file.name),
              trackName: file.name.replace(/\.[^.]+$/, ''),
              format: fileExt,
              bpm: 0,
              duration,
              addedAt: Date.now(),
            });
          } else {
            const { song } = await openDeckTrack({ kind: 'file', file });
            cacheSong(file.name, song);
            const bpmResult = detectBPM(song);
            const duration = estimateSongDuration(song);

            addTrack(activePlaylistId, {
              fileName: localTrackName(file.name),
              trackName: song.name || file.name,
              format: fileExt,
              bpm: bpmResult.bpm,
              duration,
              addedAt: Date.now(),
            });
          }
        } catch (err) {
          console.error(`[DJPlaylistModal] Drop process error:`, err);
        }
      }
      setIsLoadingFile(false);
    },
    [activePlaylistId, addTrack],
  );

  // ── Sort handlers ────────────────────────────────────────────────────────

  const handleSort = useCallback((mode: 'smart' | 'bpm' | 'bpm-desc' | 'key' | 'energy' | 'name' | 'broken') => {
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
      case 'broken': {
        // Bad tracks first — so the user can quickly re-render/remove them.
        // Within each bucket, preserve the current order (stable partition).
        const bad: PlaylistTrack[] = [];
        const good: PlaylistTrack[] = [];
        for (const t of tracks) (t.isBad ? bad : good).push(t);
        sorted = [...bad, ...good];
        break;
      }
      default: sorted = tracks;
    }
    sortTracksAction(activePlaylist.id, sorted);
    setShowSortMenu(false);
    setColumnSort(null);
  }, [activePlaylist, sortTracksAction]);

  // ── Column header sort ──────────────────────────────────────────────────

  const handleColumnSort = useCallback((column: string) => {
    if (!activePlaylist) return;
    const tracks = [...activePlaylist.tracks];
    const newDir = columnSort?.column === column && columnSort.dir === 'asc' ? 'desc' : 'asc';
    setColumnSort({ column, dir: newDir });
    let sorted: PlaylistTrack[];
    switch (column) {
      case 'name':
        sorted = sortByName(tracks);
        if (newDir === 'desc') sorted.reverse();
        break;
      case 'bpm':
        sorted = sortByBPM(tracks, newDir === 'desc');
        break;
      case 'key':
        sorted = sortByKey(tracks);
        if (newDir === 'desc') sorted.reverse();
        break;
      case 'energy':
        sorted = sortByEnergy(tracks);
        if (newDir === 'desc') sorted.reverse();
        break;
      case 'time':
        sorted = [...tracks].sort((a, b) => newDir === 'asc' ? (a.duration || 0) - (b.duration || 0) : (b.duration || 0) - (a.duration || 0));
        break;
      case 'format':
        sorted = [...tracks].sort((a, b) => newDir === 'asc' ? a.format.localeCompare(b.format) : b.format.localeCompare(a.format));
        break;
      default:
        sorted = tracks;
    }
    sortTracksAction(activePlaylist.id, sorted);
  }, [activePlaylist, columnSort, sortTracksAction]);

  // ── Multi-select click handler ────────────────────────────────────────────

  const handleTrackClick = useCallback((displayIndex: number, e: React.MouseEvent) => {
    const realIndex = getRealIndex(displayIndex);
    if (e.metaKey || e.ctrlKey) {
      toggleTrackSelection(realIndex);
    } else if (e.shiftKey) {
      // Pick an anchor even if the user hasn't single-clicked yet: fall back
      // to the focused row, then the first already-selected row, then 0.
      // Without this the very first shift-click of a session has no anchor
      // (lastClickedRef = -1) and silently degrades to a single-select,
      // which reads as "shift-click doesn't work".
      const storeState = useDJPlaylistStore.getState();
      const anchor =
        lastClickedRef.current >= 0
          ? lastClickedRef.current
          : storeState.focusedTrackIndex >= 0
          ? storeState.focusedTrackIndex
          : storeState.selectedTrackIndices[0] ?? 0;
      selectTrackRange(anchor, realIndex);
    } else {
      selectTrack(realIndex);
    }
    lastClickedRef.current = realIndex;
  }, [getRealIndex, toggleTrackSelection, selectTrackRange, selectTrack]);

  const handleTrackDoubleClick = useCallback(async (track: PlaylistTrack, displayIndex: number) => {
    const realIndex = getRealIndex(displayIndex);
    if (!activePlaylistId) return;

    // Stop all playing decks first
    const engine = getDJEngine();
    const decks = useDJStore.getState().decks;
    for (const id of ['A', 'B', 'C'] as const) {
      if (decks[id].isPlaying) {
        try {
          engine.getDeck(id).stop();
          useDJStore.getState().setDeckPlaying(id, false);
        } catch { /* deck not initialized */ }
      }
    }

    // Load and play on a free deck
    const deckId = pickFreeDeck();
    await loadTrackWithProgress(track, deckId, realIndex);
    try {
      engine.getDeck(deckId).play();
      useDJStore.getState().setDeckPlaying(deckId, true);
    } catch { /* engine not ready */ }
  }, [getRealIndex, activePlaylistId, pickFreeDeck, loadTrackWithProgress]);

  // ── Context menu ──────────────────────────────────────────────────────────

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
        if (error) console.error('[DJPlaylistModal] Auto DJ start failed:', error);
      }},
      { type: 'divider' },
      { id: 'load-1', label: 'Load to Deck 1', onClick: () => loadTrackWithProgress(track, 'A', contextMenuTrackIndex) },
      { id: 'load-2', label: 'Load to Deck 2', onClick: () => loadTrackWithProgress(track, 'B', contextMenuTrackIndex) },
    ];

    if (thirdDeckActive) {
      items.push({ id: 'load-3', label: 'Load to Deck 3', onClick: () => loadTrackWithProgress(track, 'C', contextMenuTrackIndex) });
    }

    items.push({ type: 'divider' });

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

    // Single-track Analyze — works for both remote (modland/hvsc) and local
    // files. Local files use the WASM pipeline for BPM/key detection.
    const canAnalyze = trackHasRemoteSource(track) || trackIsLocal(track);
    if (canAnalyze) {
      items.push({
        id: 'analyze-track',
        label: track.bpm > 0 ? 'Re-analyze track' : 'Analyze track',
        disabled: !!analysisProgress,
        onClick: () => { void runAnalyze({ trackIds: [track.id], force: true }); },
      });
    }

    items.push({
      id: 'edit-info',
      label: 'Edit Track Info',
      onClick: () => setEditTrack({ index: contextMenuTrackIndex, track }),
    });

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
        navigator.clipboard.writeText(info);
      },
    });

    items.push({ type: 'divider' });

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
            useDJPlaylistStore.getState().markTrackBad(activePlaylistId, contextMenuTrackIndex, 'Manually marked');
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

    return readOnly ? items.filter((it) => 'id' in it && READ_ONLY_TRACK_MENU_IDS.has(it.id)) : items;
  }, [readOnly, activePlaylist, activePlaylistId, contextMenuTrackIndex, playlists, selectedTrackIndices, thirdDeckActive, loadTrackWithProgress, moveSelectedTracks, copySelectedTracks, removeSelectedTracks, removeTrack, reorderTrack, runAnalyze, analysisProgress]);

  // ── Cut, copy, paste (keys on the desktop, buttons on the phone page) ─────

  /** Selected tracks to the clipboard; a cut takes them out of the playlist too. */
  const copySelection = useCallback((cut: boolean) => {
    if (!activePlaylist || !activePlaylistId || selectedTrackIndices.length === 0) return;
    const sorted = [...selectedTrackIndices].sort((a, b) => a - b);
    clipboardRef.current = {
      tracks: sorted.map(i => ({ ...activePlaylist.tracks[i] })),
      isCut: cut,
    };
    setClipboardCount(sorted.length);
    if (cut) removeSelectedTracks(activePlaylistId);
    import('@/stores/useNotificationStore').then(({ notify }) => {
      notify.success(`${cut ? 'Cut' : 'Copied'} ${sorted.length} track${sorted.length > 1 ? 's' : ''}`);
    });
  }, [activePlaylist, activePlaylistId, selectedTrackIndices, removeSelectedTracks]);

  /** Clipboard tracks in after the focused row; after a cut the clipboard is empty again. */
  const pasteClipboard = useCallback(() => {
    if (!activePlaylist || !activePlaylistId || clipboardRef.current.tracks.length === 0) return;
    const insertAt = Math.max(0, focusedTrackIndex + 1);
    const newTracks = [...activePlaylist.tracks];
    const pastedTracks = clipboardRef.current.tracks.map(t => ({
      ...t,
      id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    }));
    newTracks.splice(insertAt, 0, ...pastedTracks);
    sortTracksAction(activePlaylistId, newTracks);
    clearSelection();
    for (const idx of pastedTracks.map((_, i) => insertAt + i)) {
      toggleTrackSelection(idx);
    }
    setFocusedTrack(insertAt);
    import('@/stores/useNotificationStore').then(({ notify }) => {
      notify.success(`Pasted ${pastedTracks.length} track${pastedTracks.length > 1 ? 's' : ''}`);
    });
    if (clipboardRef.current.isCut) {
      clipboardRef.current = { tracks: [], isCut: false };
      setClipboardCount(0);
    }
  }, [activePlaylist, activePlaylistId, focusedTrackIndex, sortTracksAction, clearSelection, toggleTrackSelection, setFocusedTrack]);

  /** The selected tracks one place up (-1) or down (1). Not while the list is filtered or in Auto DJ order. */
  const moveSelection = useCallback((dir: -1 | 1) => {
    if (!activePlaylist || !activePlaylistId || isReordered || selectedTrackIndices.length === 0) return;
    const sorted = [...selectedTrackIndices].sort((a, b) => (dir === 1 ? b - a : a - b));
    if (dir === 1 ? sorted[0] >= activePlaylist.tracks.length - 1 : sorted[0] <= 0) return;
    for (const idx of sorted) {
      reorderTrack(activePlaylistId, idx, idx + dir);
    }
    const newFocus = Math.min(Math.max(focusedTrackIndex + dir, 0), filteredTracks.length - 1);
    setFocusedTrack(newFocus);
    virtualizer.scrollToIndex(newFocus, { align: 'auto' });
  }, [activePlaylist, activePlaylistId, isReordered, selectedTrackIndices, reorderTrack, focusedTrackIndex, filteredTracks.length, setFocusedTrack, virtualizer]);

  // ── Keyboard navigation ─────────────────────────────────────────────────

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!activePlaylist || !activePlaylistId) return;
    const trackCount = filteredTracks.length;
    if (trackCount === 0 && e.key !== 'v') return;

    const isMeta = e.metaKey || e.ctrlKey;

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault();
        if (isMeta && !isReordered && selectedTrackIndices.length > 0) {
          // Ctrl/Cmd+Down: move selected tracks down
          moveSelection(1);
        } else {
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
        }
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        if (isMeta && !isReordered && selectedTrackIndices.length > 0) {
          // Ctrl/Cmd+Up: move selected tracks up
          moveSelection(-1);
        } else {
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
        }
        break;
      }
      case 'Enter': {
        e.preventDefault();
        if (focusedTrackIndex >= 0 && focusedTrackIndex < trackCount) {
          const realIdx = getRealIndex(focusedTrackIndex);
          const track = activePlaylist.tracks[realIdx];
          if (track) {
            // Stop all playing decks, then load to a free one
            const eng = getDJEngine();
            const dks = useDJStore.getState().decks;
            for (const id of ['A', 'B', 'C'] as const) {
              if (dks[id].isPlaying) {
                try { eng.getDeck(id).stop(); useDJStore.getState().setDeckPlaying(id, false); } catch { /* */ }
              }
            }
            const dk = pickFreeDeck();
            loadTrackWithProgress(track, dk, realIdx).then(() => {
              try { eng.getDeck(dk).play(); useDJStore.getState().setDeckPlaying(dk, true); } catch { /* */ }
            });
          }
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
      case 'x': {
        if (isMeta && selectedTrackIndices.length > 0) {
          e.preventDefault();
          copySelection(true);
        }
        break;
      }
      case 'c': {
        if (isMeta && selectedTrackIndices.length > 0) {
          e.preventDefault();
          copySelection(false);
        }
        break;
      }
      case 'v': {
        if (isMeta && clipboardRef.current.tracks.length > 0) {
          e.preventDefault();
          pasteClipboard();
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
        if (searchQuery) {
          setSearchQuery('');
          scrollContainerRef.current?.focus();
        } else {
          clearSelection();
        }
        break;
      }
      case 'f': {
        if (isMeta) {
          e.preventDefault();
          e.stopPropagation();
          searchInputRef.current?.focus();
        }
        break;
      }
    }
  }, [activePlaylist, activePlaylistId, filteredTracks, isReordered, focusedTrackIndex, selectedTrackIndices, getRealIndex, selectTrack, selectTrackRange, toggleTrackSelection, setFocusedTrack, selectAllTracks, clearSelection, removeSelectedTracks, reorderTrack, sortTracksAction, loadTrackWithProgress, pickFreeDeck, canUndo, canRedo, undo, redo, virtualizer, copySelection, pasteClipboard, moveSelection]);

  // ── Computed stats ────────────────────────────────────────────────────────

  const totalDuration = activePlaylist
    ? activePlaylist.tracks.reduce((s, t) => s + (t.duration || 0), 0)
    : 0;
  const analyzedCount = activePlaylist
    ? activePlaylist.tracks.filter(t => t.bpm > 0 || t.musicalKey).length
    : 0;
  const playedCount = activePlaylist
    ? activePlaylist.tracks.filter(t => t.played).length
    : 0;

  // Selection stats
  const selectedDuration = activePlaylist
    ? selectedTrackIndices.reduce((s, i) => s + (activePlaylist.tracks[i]?.duration || 0), 0)
    : 0;

  // BPM range + most common key for status bar
  const { bpmMin, bpmMax, topKey } = useMemo(() => {
    if (!activePlaylist || activePlaylist.tracks.length === 0) return { bpmMin: 0, bpmMax: 0, topKey: '' };
    const bpms = activePlaylist.tracks.map(t => t.bpm).filter(b => b > 0);
    const keyCounts = new Map<string, number>();
    for (const t of activePlaylist.tracks) {
      if (t.musicalKey) {
        const k = camelotDisplay(t.musicalKey);
        keyCounts.set(k, (keyCounts.get(k) || 0) + 1);
      }
    }
    let topK = '';
    let topC = 0;
    for (const [k, c] of keyCounts) { if (c > topC) { topK = k; topC = c; } }
    return {
      bpmMin: bpms.length > 0 ? Math.min(...bpms) : 0,
      bpmMax: bpms.length > 0 ? Math.max(...bpms) : 0,
      topKey: topC >= 2 ? topK : '',
    };
  }, [activePlaylist]);

  const handleInvertSelection = useCallback(() => {
    if (!activePlaylist) return;
    const allIndices = activePlaylist.tracks.map((_, i) => i);
    const currentSet = new Set(selectedTrackIndices);
    clearSelection();
    for (const i of allIndices) {
      if (!currentSet.has(i)) toggleTrackSelection(i);
    }
  }, [activePlaylist, selectedTrackIndices, clearSelection, toggleTrackSelection]);

  const handleClearPlayed = useCallback(() => {
    if (!activePlaylistId || !activePlaylist) return;
    activePlaylist.tracks.forEach((_, i) => {
      updateTrackMeta(activePlaylistId, i, { played: undefined });
    });
  }, [activePlaylistId, activePlaylist, updateTrackMeta]);

  // ── Header dropdown menu (playlist-level actions) ─────────────────────────

  const headerMenuItems = useMemo((): MenuItemType[] => {
    if (!activePlaylist || !activePlaylistId) return [];
    const cloud = !!activePlaylist.cloudId;
    const items: MenuItemType[] = [
      {
        id: 'rename',
        label: 'Rename…',
        icon: <Edit3 size={12} />,
        onClick: () => {
          setEditingPlaylistId(activePlaylistId);
          setEditName(activePlaylist.name);
        },
      },
      {
        id: 'duplicate',
        label: 'Duplicate',
        icon: <Copy size={12} />,
        onClick: () => { clonePlaylist(activePlaylistId); },
      },
      { type: 'divider' },
      {
        id: 'export-json',
        label: 'Export as JSON',
        icon: <Download size={12} />,
        onClick: handleExportJSON,
      },
      {
        id: 'export-m3u',
        label: 'Export as M3U',
        icon: <Download size={12} />,
        onClick: handleExportM3U,
      },
    ];

    items.push({ type: 'divider' });
    items.push({
      id: 'toggle-visibility',
      label: activePlaylist.visibility === 'public' ? 'Make private' : 'Make public',
      icon: activePlaylist.visibility === 'public' ? <Lock size={12} /> : <Globe size={12} />,
      onClick: () => { handleToggleVisibility(activePlaylist); },
    });

    if (isLoggedIn) {
      items.push({
        id: 'cloud-save',
        label: cloud ? 'Update in cloud' : 'Save to cloud',
        icon: cloud ? <Cloud size={12} /> : <Upload size={12} />,
        onClick: () => { handleCloudSave(activePlaylist); },
        disabled: savingPlaylistId === activePlaylistId,
      });
    }

    const maintenanceItems: MenuItemType[] = [];
    // Analyze entry is always present — label swaps to "Re-analyze all" when
    // nothing needs analysis, which triggers a confirm-then-force-rescan flow.
    maintenanceItems.push({
      id: 'analyze',
      label: needsAnalysis ? 'Analyze unscanned' : 'Re-analyze all tracks',
      icon: <BarChart3 size={12} />,
      onClick: handleAnalyzeAll,
      disabled: !!analysisProgress,
    });
    // "Retry failed" — only when there are analysisSkipped tracks. Much
    // cheaper than Re-analyze all: only the N skipped tracks get re-run.
    if (failedAnalysisCount > 0) {
      maintenanceItems.push({
        id: 'retry-failed',
        label: `Retry ${failedAnalysisCount} failed analys${failedAnalysisCount === 1 ? 'is' : 'es'}`,
        icon: <RefreshCw size={12} />,
        onClick: handleRetryFailed,
        disabled: !!analysisProgress,
      });
    }
    if (uncachedCount > 0 && !precacheProgress) {
      maintenanceItems.push({
        id: 'precache',
        label: `Cache ${uncachedCount} online track${uncachedCount === 1 ? '' : 's'}`,
        icon: <Download size={12} />,
        onClick: handlePrecache,
      });
    }
    maintenanceItems.push({
      id: 'separate-stems',
      label: 'Separate all stems',
      onClick: handleSeparateAllStems,
      disabled: !!stemSepProgress,
    });
    if (badTrackCount > 0) {
      maintenanceItems.push({
        id: 'retest',
        label: retestingBad ? 'Testing bad tracks…' : `Re-test ${badTrackCount} bad track${badTrackCount === 1 ? '' : 's'}`,
        icon: <RefreshCw size={12} />,
        onClick: handleRetestBadTracks,
        disabled: retestingBad,
      });
    }
    if (maintenanceItems.length > 0) {
      items.push({ type: 'divider' });
      items.push(...maintenanceItems);
    }

    const clearItems: MenuItemType[] = [];
    if (playedCount > 0) {
      clearItems.push({
        id: 'clear-played',
        label: `Clear ${playedCount} played mark${playedCount === 1 ? '' : 's'}`,
        icon: <Check size={12} />,
        onClick: handleClearPlayed,
      });
    }
    if (badTrackCount > 0) {
      clearItems.push({
        id: 'clear-bad',
        label: `Clear ${badTrackCount} bad flag${badTrackCount === 1 ? '' : 's'}`,
        icon: <AlertTriangle size={12} />,
        onClick: () => { useDJPlaylistStore.getState().clearAllBadFlags(activePlaylistId); },
      });
    }
    if (clearItems.length > 0) {
      items.push({ type: 'divider' });
      items.push(...clearItems);
    }

    items.push({ type: 'divider' });
    items.push({
      id: 'delete',
      label: 'Delete playlist…',
      icon: <Trash2 size={12} />,
      danger: true,
      onClick: () => { handleDeletePlaylist(activePlaylist); },
    });

    if (readOnly) {
      return [
        { id: 'copy-public', label: 'Copy to my playlists', icon: <Copy size={12} />, onClick: handleCopyPublicPlaylist },
        ...items.filter((it) => 'id' in it && (it.id === 'export-json' || it.id === 'export-m3u')),
      ];
    }
    return items;
  }, [
    readOnly, handleCopyPublicPlaylist,
    activePlaylist, activePlaylistId, isLoggedIn, savingPlaylistId,
    needsAnalysis, failedAnalysisCount, analysisProgress, uncachedCount, precacheProgress,
    badTrackCount, retestingBad, playedCount,
    clonePlaylist, handleExportJSON, handleExportM3U, handleCloudSave,
    handleToggleVisibility, handleAnalyzeAll, handleRetryFailed, handlePrecache,
    handleRetestBadTracks, handleClearPlayed, handleDeletePlaylist,
    handleSeparateAllStems, stemSepProgress,
  ]);

  // ── Hidden file inputs ────────────────────────────────────────────────────

  const hiddenInputs = (
    <>
      <input ref={fileInputRef} type="file" multiple accept="*/*" onChange={handleAddFiles} className="hidden" />
      <input ref={importInputRef} type="file" accept=".m3u,.m3u8,.json" onChange={handleImport} className="hidden" />
    </>
  );

  // ── Phone: one page, the playlist chosen at the top ───────────────────────

  if (page) {
    const firstSelected = selectedTrackIndices.length > 0 ? Math.min(...selectedTrackIndices) : -1;
    const markedTrack = firstSelected >= 0 ? activePlaylist?.tracks[firstSelected] : undefined;
    const playlistMenu: MenuItemType[] = [
      { id: 'new', label: 'New playlist', icon: <Plus size={12} />, onClick: () => { setIsCreating(true); setNewName(''); setNewVisibility('private'); } },
      { id: 'import', label: 'Import playlist (M3U or JSON)', icon: <Upload size={12} />, onClick: () => importInputRef.current?.click() },
      ...(headerMenuItems.length > 0 ? [{ type: 'divider' as const }, ...headerMenuItems] : []),
      ...(activePlaylist && !readOnly ? [
        { type: 'divider' as const },
        { id: 'undo', label: 'Undo', disabled: !canUndo, onClick: undo },
        { id: 'redo', label: 'Redo', disabled: !canRedo, onClick: redo },
      ] : []),
      ...(activePlaylist && activePlaylist.tracks.length > 0 ? [
        { type: 'divider' as const },
        { id: 'select-all', label: 'Mark all tracks', onClick: selectAllTracks },
        { id: 'invert', label: 'Invert the marks', onClick: handleInvertSelection },
      ] : []),
    ];
    // What the desktop row shows on hover (preview, Mix Now, FX preset, re-render), then its right-click menu.
    const trackMenu: MenuItemType[] = markedTrack ? [
      previewingIndex === firstSelected
        ? { id: 'preview-stop', label: 'Stop preview', onClick: stopPreview }
        : { id: 'preview', label: 'Preview', onClick: () => { void handlePreview(markedTrack, firstSelected); } },
      { id: 'mix-now', label: 'Mix now', onClick: () => { void mixNow(markedTrack, firstSelected); } },
      ...(readOnly ? [] : [
        { id: 're-render', label: 'Render again (clears cache and metadata)', disabled: reRenderingTracks.has(markedTrack.id), onClick: () => {
          const shown = filteredTracks.indexOf(markedTrack);
          if (shown >= 0) void handleReRender(markedTrack, shown);
        } },
        { id: 'fx-preset', label: `Master FX preset: ${markedTrack.masterFxPreset || 'none'}`, submenu: [
          { id: 'fx-none', label: 'None', checked: !markedTrack.masterFxPreset, onClick: () => handleSetFxPreset(firstSelected, undefined) },
          ...MASTER_FX_GROUPS.map(({ category, presets }) => ({
            id: `fx-${category}`, label: category,
            submenu: presets.map((preset) => ({ id: `fx-${category}-${preset.name}`, label: preset.name, onClick: () => handleSetFxPreset(firstSelected, preset.name) })),
          })),
        ] },
      ]),
      { type: 'divider' as const },
      ...contextMenuItems,
    ] : [];
    const summary = activePlaylist ? [
      `${activePlaylist.tracks.length} track${activePlaylist.tracks.length === 1 ? '' : 's'}`,
      totalDuration > 0 ? formatTotalDuration(totalDuration) : '',
      bpmMin > 0 && bpmMax > 0 ? (bpmMin === bpmMax ? `${bpmMin} BPM` : `${bpmMin} to ${bpmMax} BPM`) : '',
      playedCount > 0 ? `${playedCount} played` : '',
      readOnly ? 'public, read only' : (activePlaylist.visibility || 'private'),
      analysisProgress ? `analysing ${analysisProgress.current} of ${analysisProgress.total}` : '',
    ].filter(Boolean).join(' · ') : '';
    return (
      <>
        <DJPlaylistPhonePage
          playlists={playlists.map((pl) => ({ id: pl.id, name: pl.name, trackCount: pl.tracks.length }))}
          publicPlaylists={[
            ...publicSummaries.map((hp) => ({
              id: hp.id, name: hp.name, detail: `${hp.trackCount} tracks`, opening: openingPublicId === hp.id,
              open: () => { void handleOpenPublicPlaylist(hp.id).then(() => setRightPaneTab('tracks')); },
            })),
            ...communityPlaylists.map((cp) => ({
              id: `cloud:${cp.id}`, name: cp.name, detail: `${cp.trackCount} tracks, by ${cp.authorName}`, opening: openingPublicId === cp.id,
              open: () => { void handleOpenCloudPlaylist(cp.id).then(() => setRightPaneTab('tracks')); },
            })),
          ]}
          activePlaylistId={activePlaylist ? activePlaylistId : null}
          activeName={activePlaylist?.name ?? null}
          readOnly={readOnly}
          onSelectPlaylist={(id) => { setActivePlaylist(id); setRightPaneTab('tracks'); }}
          tab={rightPaneTab}
          onTab={setRightPaneTab}
          summary={summary}
          search={searchQuery}
          onSearch={setSearchQuery}
          onSort={handleSort}
          onAdd={() => fileInputRef.current?.click()}
          addDisabled={!activePlaylist || readOnly || isLoadingFile}
          playlistMenu={playlistMenu}
          rename={editingPlaylistId && editingPlaylistId === activePlaylistId ? {
            value: editName, onChange: setEditName,
            onCommit: () => handleRename(editingPlaylistId), onCancel: () => setEditingPlaylistId(null),
          } : null}
          creating={isCreating ? {
            name: newName, onName: setNewName, visibility: newVisibility, onVisibility: setNewVisibility,
            onCreate: handleCreate, onCancel: () => setIsCreating(false),
          } : null}
          tracks={filteredTracks}
          rows={virtualItems}
          totalHeight={virtualizer.getTotalSize()}
          scrollRef={scrollContainerRef}
          realIndex={getRealIndex}
          selected={selectedSet}
          detailOf={(t) => [
            t.author, formatShort(t.format), t.bpm > 0 ? `${t.bpm} BPM` : '',
            t.musicalKey ? camelotDisplay(t.musicalKey) : '', t.duration > 0 ? formatDuration(t.duration) : '',
            t.isBad ? 'bad' : '',
          ].filter(Boolean).join(' · ')}
          onTapTrack={(displayIndex) => {
            const real = getRealIndex(displayIndex);
            toggleTrackSelection(real);
            setFocusedTrack(displayIndex);
            lastClickedRef.current = real;
          }}
          onLoad={(t, deck, real) => { void loadTrackWithProgress(t, deck, real); }}
          thirdDeck={thirdDeckActive}
          loadingIndex={loadingTrackIndex}
          emptyText={!activePlaylist ? 'No playlist yet. The three dots make a new one or import one.'
            : isFiltered ? 'No tracks match the filter.' : readOnly ? 'This playlist is empty.' : 'No tracks yet. Add puts files in; Online search finds more.'}
          canMove={!isReordered}
          onMove={moveSelection}
          onCut={() => copySelection(true)}
          onCopy={() => copySelection(false)}
          onPaste={pasteClipboard}
          clipboardCount={clipboardCount}
          onClearSelection={clearSelection}
          trackMenu={trackMenu}
          onOpenTrackMenu={() => setContextMenuTrackIndex(firstSelected)}
          onlineSearch={<DJModlandBrowser variant="fullHeight" />}
          onClose={onClose}
        />
        {hiddenInputs}
        {editTrack && activePlaylistId && (
          <DJTrackEditModal
            isOpen={!!editTrack}
            onClose={() => setEditTrack(null)}
            playlistId={activePlaylistId}
            trackIndex={editTrack.index}
            track={editTrack.track}
          />
        )}
      </>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="fullscreen" closeOnEscape closeOnBackdropClick={false}>
      <div className="flex flex-col h-full font-mono">
        {/* Header */}
        <ModalHeader
          title="Playlist Manager"
          subtitle="⌘↑↓ move · ⌘XCV cut/copy/paste · Drag to reorder · Double-click to play"
          icon={<ListMusic size={18} />}
          onClose={onClose}
        />

        <div className="flex flex-1 min-h-0">
          {/* ── Left sidebar: Playlist list ──────────────────────────── */}
          <div className="w-60 shrink-0 border-r border-dark-border bg-dark-bg flex flex-col">
            <div className="px-3 py-2 border-b border-dark-border flex items-center justify-between">
              <span className="text-[10px] font-mono text-text-muted uppercase tracking-wider">Playlists</span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => importInputRef.current?.click()}
                  className="p-1 text-text-muted/50 hover:text-text-primary transition-colors"
                  title="Import playlist (M3U/JSON)"
                >
                  <Upload size={11} />
                </button>
                <button
                  onClick={() => { setIsCreating(true); setNewName(''); setNewVisibility('private'); }}
                  className="p-1 text-text-muted/50 hover:text-accent-primary transition-colors"
                  title="New playlist"
                >
                  <Plus size={12} />
                </button>
              </div>
            </div>

            {/* Sidebar search */}
            {playlists.length > 3 && (
              <div className="px-2 py-1.5 border-b border-dark-border/30">
                <div className="flex items-center gap-1 bg-dark-bgTertiary border border-dark-borderLight rounded px-2 py-0.5">
                  <Search size={10} className="text-text-muted/30 shrink-0" />
                  <input
                    value={sidebarSearch}
                    onChange={(e) => setSidebarSearch(e.target.value)}
                    placeholder="Filter playlists…"
                    className="flex-1 bg-transparent text-[10px] font-mono text-text-primary placeholder:text-text-muted/25 outline-none min-w-0"
                  />
                  {sidebarSearch && (
                    <button onClick={() => setSidebarSearch('')} className="p-0.5 text-text-muted/30 hover:text-text-primary"><X size={9} /></button>
                  )}
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto scroll-list">
              {filteredPlaylists.map((pl) => (
                <PlaylistSidebarItem
                  key={pl.id}
                  playlist={pl}
                  isActive={pl.id === activePlaylistId}
                  isEditing={editingPlaylistId === pl.id}
                  editName={editName}
                  analysisProgress={analysisProgressMap.get(pl.id) ?? null}
                  isAuthenticated={isLoggedIn}
                  isSaving={savingPlaylistId === pl.id}
                  onSelect={() => setActivePlaylist(pl.id)}
                  onStartEdit={() => { setEditingPlaylistId(pl.id); setEditName(pl.name); }}
                  onEditName={setEditName}
                  onFinishEdit={() => handleRename(pl.id)}
                  onCancelEdit={() => setEditingPlaylistId(null)}
                  onDelete={() => handleDeletePlaylist(pl)}
                  onClone={() => clonePlaylist(pl.id)}
                  onCloudSave={() => handleCloudSave(pl)}
                  onToggleVisibility={() => handleToggleVisibility(pl)}
                />
              ))}

              {filteredPlaylists.length === 0 && !isCreating && (
                <div className="p-4 text-center">
                  <p className="text-[10px] font-mono text-text-muted/40 mb-2">
                    {sidebarSearch ? 'No matches' : 'No playlists yet'}
                  </p>
                  {!sidebarSearch && (
                    <Button variant="ghost" size="sm" onClick={() => { setIsCreating(true); setNewName(''); }}>
                      Create one
                    </Button>
                  )}
                </div>
              )}
            </div>

            {/* ── Public Playlists Section (server, read only) ───────── */}
            <div className="border-t border-dark-border" data-testid="public-playlists">
              <button
                onClick={() => setShowPublic(!showPublic)}
                className="w-full px-3 py-2 flex items-center justify-between text-[10px] font-mono text-text-muted uppercase tracking-wider hover:bg-dark-bgHover transition-colors"
              >
                <span className="flex items-center gap-1.5">
                  <Lock size={10} />
                  Public ({publicSummaries.length + communityPlaylists.length}, read only)
                </span>
                {showPublic ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
              </button>
              {showPublic && (
                <div className="max-h-48 overflow-y-auto scroll-list">
                  {publicSummaries.map((hp) => (
                    <button
                      key={hp.id}
                      onClick={() => handleOpenPublicPlaylist(hp.id)}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-dark-bgHover transition-colors ${hp.id === activePlaylistId ? 'bg-dark-bgActive' : ''}`}
                    >
                      <Lock size={10} className="text-text-muted/40 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[10px] font-mono text-text-secondary truncate">{hp.name}</div>
                        <div className="text-[9px] font-mono text-text-muted/40">{hp.trackCount} tracks</div>
                      </div>
                      {openingPublicId === hp.id && <RefreshCw size={10} className="animate-spin text-text-muted/40" />}
                    </button>
                  ))}
                  {communityPlaylists.map((cp) => (
                    <button
                      key={cp.id}
                      onClick={() => handleOpenCloudPlaylist(cp.id)}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-dark-bgHover transition-colors ${`cloud:${cp.id}` === activePlaylistId ? 'bg-dark-bgActive' : ''}`}
                    >
                      <Globe size={10} className="text-text-muted/40 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[10px] font-mono text-text-secondary truncate">{cp.name}</div>
                        <div className="text-[9px] font-mono text-text-muted/40">{cp.trackCount} tracks, by {cp.authorName}</div>
                      </div>
                      {openingPublicId === cp.id && <RefreshCw size={10} className="animate-spin text-text-muted/40" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* New playlist input */}
            {isCreating && (
              <div className="px-2 py-2 border-t border-dark-border">
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') setIsCreating(false); }}
                  placeholder="Playlist name..."
                  className="w-full px-2 py-1 text-[11px] font-mono bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary placeholder:text-text-muted/30"
                />
                <div className="mt-1">
                  <PlaylistVisibilitySwitch value={newVisibility} onChange={setNewVisibility} />
                </div>
                <div className="flex justify-end gap-1 mt-1">
                  <Button variant="ghost" size="sm" onClick={() => setIsCreating(false)}>Cancel</Button>
                  <Button variant="primary" size="sm" onClick={handleCreate} disabled={!newName.trim()}>Create</Button>
                </div>
              </div>
            )}
          </div>

          {/* ── Right pane: Track list ────────────────────────────── */}
          <div className="flex-1 flex flex-col min-w-0 bg-dark-bgSecondary">
            {activePlaylist ? (
              <>
                {/* Tab strip */}
                <div className="flex items-center border-b border-dark-border bg-dark-bg/50 shrink-0">
                  <button
                    onClick={() => setRightPaneTab('tracks')}
                    className={`px-4 py-2 text-[11px] font-mono font-bold border-b-2 transition-colors truncate max-w-[50%] ${
                      rightPaneTab === 'tracks'
                        ? 'border-accent-primary text-accent-primary bg-dark-bg/50'
                        : 'border-transparent text-text-muted hover:text-text-primary hover:bg-dark-bgHover'
                    }`}
                    title={activePlaylist.name}
                  >
                    <ListMusic size={11} className="inline mr-1.5 -mt-0.5" />
                    {activePlaylist.name}
                    <span className="ml-1.5 text-text-muted/50 font-normal">({activePlaylist.tracks.length})</span>
                  </button>
                  <button
                    onClick={() => setRightPaneTab('online')}
                    className={`px-4 py-2 text-[11px] font-mono font-bold border-b-2 transition-colors flex items-center gap-1.5 ${
                      rightPaneTab === 'online'
                        ? 'border-accent-primary text-accent-primary bg-dark-bg/50'
                        : 'border-transparent text-text-muted hover:text-text-primary hover:bg-dark-bgHover'
                    }`}
                    title="Search Modland + HVSC online archives"
                  >
                    <Globe size={11} />
                    Online Search
                  </button>
                </div>

                {rightPaneTab === 'online' ? (
                  <div className="flex-1 min-h-0 overflow-hidden">
                    <DJModlandBrowser variant="fullHeight" />
                  </div>
                ) : (
                  <>
                {/* Toolbar */}
                <div className="px-3 py-2 border-b border-dark-border flex items-center gap-2">
                  {/* Playlist title + actions menu */}
                  <div className="flex-1 min-w-0 flex items-center gap-1.5">
                    {editingPlaylistId && editingPlaylistId === activePlaylistId ? (
                      <RenameInput
                        value={editName}
                        onChange={setEditName}
                        onCommit={() => handleRename(editingPlaylistId)}
                        onCancel={() => setEditingPlaylistId(null)}
                        inputClassName="flex-1 min-w-0 px-2 py-0.5 text-[13px] font-mono font-bold bg-dark-bgTertiary border border-accent-primary/60 rounded text-text-primary"
                      />
                    ) : (
                      <>
                        <span
                          onClick={readOnly ? undefined : () => {
                            setEditingPlaylistId(activePlaylistId);
                            setEditName(activePlaylist.name);
                          }}
                          className={readOnly
                            ? 'text-[13px] font-mono font-bold text-text-primary truncate'
                            : 'text-[13px] font-mono font-bold text-text-primary truncate cursor-text hover:text-accent-primary transition-colors'}
                          title={readOnly ? 'Public playlist, read only' : 'Click to rename'}
                        >
                          {activePlaylist.name}
                        </span>
                        <DropdownButton
                          items={headerMenuItems}
                          className="p-1 text-text-muted/50 hover:text-text-primary hover:bg-dark-bgHover rounded transition-colors shrink-0"
                        >
                          <Menu size={14} />
                        </DropdownButton>
                        <span className="text-[10px] font-mono text-text-muted/50 ml-1 truncate">
                          {activePlaylist.tracks.length} tracks
                          {totalDuration > 0 && ` · ${formatTotalDuration(totalDuration)}`}
                        </span>
                        {readOnly ? (
                          <span className="flex items-center gap-1 text-[10px] font-mono text-text-muted/60 shrink-0">
                            <Lock size={10} />
                            Public, read only
                          </span>
                        ) : (
                          <PlaylistVisibilitySwitch
                            value={activePlaylist.visibility || 'private'}
                            onChange={(v) => handleSetVisibility(activePlaylist, v)}
                            disabled={!!activePlaylist.cloudId && !isLoggedIn}
                          />
                        )}
                      </>
                    )}
                  </div>

                  {/* Search */}
                  <div className="flex items-center gap-1 bg-dark-bgTertiary border border-dark-borderLight rounded px-2 py-0.5">
                    <Search size={11} className="text-text-muted/40 shrink-0" />
                    <input
                      ref={searchInputRef}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') { setSearchQuery(''); scrollContainerRef.current?.focus(); e.stopPropagation(); }
                      }}
                      placeholder="Filter… (⌘F)"
                      className="w-48 bg-transparent text-[11px] font-mono text-text-primary placeholder:text-text-muted/30 outline-none"
                    />
                    {searchQuery && (
                      <>
                        <span className="text-[9px] font-mono text-text-muted/40 shrink-0">{filteredTracks.length}/{activePlaylist.tracks.length}</span>
                        <button onClick={() => { setSearchQuery(''); scrollContainerRef.current?.focus(); }} className="p-0.5 text-text-muted/40 hover:text-text-primary"><X size={10} /></button>
                      </>
                    )}
                  </div>

                  {/* Divider */}
                  <div className="w-px h-5 bg-dark-border/30" />

                  {/* Undo / Redo */}
                  <button onClick={undo} disabled={!canUndo} className="p-1 text-text-muted/40 hover:text-text-primary disabled:opacity-20 transition-colors" title="Undo (⌘Z)">
                    <Undo2 size={13} />
                  </button>
                  <button onClick={redo} disabled={!canRedo} className="p-1 text-text-muted/40 hover:text-text-primary disabled:opacity-20 transition-colors" title="Redo (⌘⇧Z)">
                    <Redo2 size={13} />
                  </button>

                  {/* Divider */}
                  <div className="w-px h-5 bg-dark-border/30" />

                  {/* Sort */}
                  <div ref={sortMenuRef} className="relative">
                    <button data-ui="button"
                      onClick={() => setShowSortMenu(v => !v)}
                      className={`flex items-center gap-1 px-2 py-1 text-[10px] font-mono rounded border transition-colors ${
                        showSortMenu ? 'border-accent-primary text-accent-primary bg-accent-primary/10' : 'border-dark-borderLight text-text-muted hover:text-text-primary hover:bg-dark-bgHover'
                      }`}
                      title="Sort playlist"
                    >
                      <ArrowUpDown size={10} /> Sort <ChevronDown size={10} />
                    </button>
                    {showSortMenu && (
                      <div className="absolute top-full right-0 mt-1 z-50 bg-dark-bg border border-dark-border rounded-lg shadow-xl min-w-[160px] py-1">
                        <button onClick={() => handleSort('smart')}
                          className="w-full flex items-center gap-1.5 text-left px-3 py-1.5 text-[11px] font-mono text-accent-primary hover:bg-dark-bgHover transition-colors">
                          <Sparkles size={11} aria-hidden="true" /> Smart Mix
                        </button>
                        <div className="border-t border-dark-border/20 my-0.5" />
                        {(['bpm', 'bpm-desc', 'key', 'energy', 'name'] as const).map((mode) => (
                          <button key={mode} onClick={() => handleSort(mode)}
                            className="w-full text-left px-3 py-1.5 text-[11px] font-mono text-text-secondary hover:bg-dark-bgHover transition-colors">
                            {{ bpm: 'BPM (low → high)', 'bpm-desc': 'BPM (high → low)', key: 'Key (Camelot)', energy: 'Energy', name: 'Name (A→Z)' }[mode]}
                          </button>
                        ))}
                        <div className="border-t border-dark-border/20 my-0.5" />
                        <button
                          onClick={() => handleSort('broken')}
                          className="w-full flex items-center gap-1.5 text-left px-3 py-1.5 text-[11px] font-mono text-accent-error hover:bg-dark-bgHover transition-colors"
                          title="Show all bad (unplayable) tracks at the top of the list"
                        >
                          <X size={11} aria-hidden="true" /> Broken first
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Analyze — always visible so the user can force a re-scan. When
                       everything already has BPM, click confirms then re-downloads all. */}
                  {!analysisProgress && (
                    <Button variant="ghost" size="sm" onClick={handleAnalyzeAll} icon={<BarChart3 size={12} />} title={needsAnalysis ? 'Analyze unscanned tracks for BPM, key, and energy' : 'Re-analyze all tracks (will re-download)'}>
                      {needsAnalysis ? 'Analyze' : 'Re-analyze'}
                    </Button>
                  )}
                  {analysisProgress && (
                    <div className="flex items-center gap-2">
                      <div className="w-20 h-1.5 bg-dark-bgTertiary rounded-full overflow-hidden">
                        <div className="h-full bg-accent-primary transition-all duration-300"
                          style={{ width: `${(analysisProgress.current / Math.max(analysisProgress.total, 1)) * 100}%` }} />
                      </div>
                      <span className="text-[9px] font-mono text-accent-primary">{analysisProgress.current}/{analysisProgress.total}</span>
                    </div>
                  )}

                  {/* Divider */}
                  <div className="w-px h-5 bg-dark-border/30" />

                  {/* Add files */}
                  {!readOnly && <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} disabled={isLoadingFile} icon={<Plus size={12} />} title="Add files (drag & drop also works)">
                    Add
                  </Button>}

                  {/* Export */}
                  <div ref={exportMenuRef} className="relative">
                    <button
                      onClick={() => setShowExportMenu(v => !v)}
                      className={`p-1 transition-colors ${showExportMenu ? 'text-accent-primary' : 'text-text-muted/40 hover:text-text-primary'}`}
                      title="Export playlist"
                    >
                      <Download size={13} />
                    </button>
                    {showExportMenu && (
                      <div className="absolute top-full right-0 mt-1 z-50 bg-dark-bg border border-dark-border rounded-lg shadow-xl min-w-[130px] py-1">
                        <button onClick={() => { handleExportJSON(); setShowExportMenu(false); }}
                          className="w-full text-left px-3 py-1.5 text-[11px] font-mono text-text-secondary hover:bg-dark-bgHover transition-colors">
                          Export JSON
                        </button>
                        <button onClick={() => { handleExportM3U(); setShowExportMenu(false); }}
                          className="w-full text-left px-3 py-1.5 text-[11px] font-mono text-text-secondary hover:bg-dark-bgHover transition-colors">
                          Export M3U
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Save As */}
                  <button
                    onClick={handleSaveAs}
                    className="p-1 text-text-muted/40 hover:text-text-primary transition-colors"
                    title="Save As… (duplicate playlist)"
                  >
                    <Save size={13} />
                  </button>

                  {/* Cloud save */}
                  {isLoggedIn && activePlaylist && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleCloudSave(activePlaylist)}
                      disabled={savingPlaylistId === activePlaylist.id}
                      icon={savingPlaylistId === activePlaylist.id
                        ? <RefreshCw size={12} className="animate-spin" />
                        : activePlaylist.cloudId ? <Cloud size={12} /> : <Upload size={12} />}
                      title={activePlaylist.cloudId ? 'Update in cloud' : 'Save to cloud'}
                    >
                      {activePlaylist.cloudId ? 'Synced' : 'Save'}
                    </Button>
                  )}
                </div>

                {/* Selection bar */}
                {selectedTrackIndices.length > 1 && (
                  <div className="flex items-center gap-2 px-3 py-1 text-[10px] font-mono text-accent-primary/70 bg-accent-primary/5 border-b border-dark-border">
                    <span className="font-bold">{selectedTrackIndices.length} selected</span>
                    {selectedDuration > 0 && (
                      <span className="text-text-muted/40">· {formatTotalDuration(selectedDuration)}</span>
                    )}
                    <div className="w-px h-3 bg-dark-border/30" />
                    <button onClick={() => { if (activePlaylistId) removeSelectedTracks(activePlaylistId); }} className="text-accent-error/70 hover:text-accent-error transition-colors" title="Remove selected">
                      <Trash2 size={10} className="inline mr-0.5" />Remove
                    </button>
                    {playlists.filter(p => p.id !== activePlaylistId).length > 0 && (
                      <>
                        <button
                          onClick={() => {
                            const others = playlists.filter(p => p.id !== activePlaylistId);
                            if (others.length === 1 && activePlaylistId) {
                              copySelectedTracks(activePlaylistId, others[0].id);
                            }
                          }}
                          className="text-text-muted hover:text-text-primary transition-colors"
                          title="Copy selected to another playlist"
                        >
                          <Copy size={10} className="inline mr-0.5" />Copy to…
                        </button>
                      </>
                    )}
                    <button onClick={handleInvertSelection} className="text-text-muted hover:text-text-primary transition-colors" title="Invert selection">
                      Invert
                    </button>
                    <div className="flex-1" />
                    <button onClick={clearSelection} className="text-text-muted hover:text-text-primary transition-colors">Clear</button>
                  </div>
                )}

                {/* Column headers (sortable) */}
                {filteredTracks.length > 0 && (
                  <div className="flex items-center gap-2 px-3 py-1 border-b border-dark-border bg-dark-bg/50 text-[18px] font-mono text-text-muted/40 uppercase tracking-wider select-none shrink-0">
                    <span className="w-7 shrink-0" />
                    <span className="w-10 text-right shrink-0">#</span>
                    <span className="w-6 shrink-0" />
                    <span className="flex-1 min-w-0 cursor-pointer hover:text-text-muted transition-colors" onClick={() => handleColumnSort('name')}>
                      Title {columnSort?.column === 'name' && (columnSort.dir === 'asc' ? <ChevronUp size={16} className="inline" /> : <ChevronDown size={16} className="inline" />)}
                    </span>
                    <span className="shrink-0 w-20 text-center cursor-pointer hover:text-text-muted transition-colors" onClick={() => handleColumnSort('format')}>
                      Format {columnSort?.column === 'format' && (columnSort.dir === 'asc' ? <ChevronUp size={16} className="inline" /> : <ChevronDown size={16} className="inline" />)}
                    </span>
                    <span className="shrink-0 w-14 text-right cursor-pointer hover:text-text-muted transition-colors" onClick={() => handleColumnSort('bpm')}>
                      BPM {columnSort?.column === 'bpm' && (columnSort.dir === 'asc' ? <ChevronUp size={16} className="inline" /> : <ChevronDown size={16} className="inline" />)}
                    </span>
                    <span className="shrink-0 w-16 text-center cursor-pointer hover:text-text-muted transition-colors" onClick={() => handleColumnSort('key')}>
                      Key {columnSort?.column === 'key' && (columnSort.dir === 'asc' ? <ChevronUp size={16} className="inline" /> : <ChevronDown size={16} className="inline" />)}
                    </span>
                    <span className="shrink-0 w-16 text-center cursor-pointer hover:text-text-muted transition-colors" onClick={() => handleColumnSort('energy')}>
                      Energy {columnSort?.column === 'energy' && (columnSort.dir === 'asc' ? <ChevronUp size={16} className="inline" /> : <ChevronDown size={16} className="inline" />)}
                    </span>
                    <span className="shrink-0 w-8" />
                    <span className="shrink-0 w-16 text-right cursor-pointer hover:text-text-muted transition-colors" onClick={() => handleColumnSort('time')}>
                      Time {columnSort?.column === 'time' && (columnSort.dir === 'asc' ? <ChevronUp size={16} className="inline" /> : <ChevronDown size={16} className="inline" />)}
                    </span>
                    <span className="shrink-0 w-10" />
                  </div>
                )}

                {/* Track list */}
                {filteredTracks.length === 0 ? (
                  <div
                    data-dj-playlist-drop
                    className="flex-1 flex items-center justify-center border-2 border-dashed border-dark-border/30 m-4 rounded-xl"
                    onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('border-accent-primary/50', 'bg-accent-primary/5'); }}
                    onDragLeave={(e) => { e.currentTarget.classList.remove('border-accent-primary/50', 'bg-accent-primary/5'); }}
                    onDrop={(e) => { e.currentTarget.classList.remove('border-accent-primary/50', 'bg-accent-primary/5'); handleDropOnPlaylist(e); }}
                  >
                    <div className="text-center">
                      <Music size={48} className="text-text-muted/15 mx-auto mb-3" />
                      <p className="text-[13px] font-mono text-text-muted/40 mb-1">
                        {isFiltered ? 'No tracks match your search' : 'Drop files here to add tracks'}
                      </p>
                      {!isFiltered && (
                        <p className="text-[11px] font-mono text-text-muted/25">
                          or click <span className="text-accent-primary/50">+ Add</span> in the toolbar
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div
                    ref={scrollContainerRef}
                    data-dj-playlist-drop
                    className="flex-1 overflow-y-auto scroll-list min-h-0"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={handleDropOnPlaylist}
                    tabIndex={0}
                    onKeyDown={handleKeyDown}
                  >
                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
                      <SortableContext items={analysisProgress ? [] : sortableIds} strategy={verticalListSortingStrategy}>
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
                                  willChange: 'transform',
                                }}
                              >
                                <ModalTrackRow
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
                                  onMixNow={(t) => { void mixNow(t, realIndex); }}
                                  onRemove={(i) => removeTrack(activePlaylist.id, getRealIndex(i))}
                                  onClick={handleTrackClick}
                                  onDoubleClick={handleTrackDoubleClick}
                                  onPreview={handlePreview}
                                  onStopPreview={stopPreview}
                                  onSetFxPreset={handleSetFxPreset}
                                  onReRender={handleReRender}
                                  isReRendering={reRenderingTracks.has(track.id)}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </SortableContext>
                      <DragOverlay>
                        {activeDragTrack && (
                          <div className="bg-dark-bg border border-accent-primary/50 rounded px-3 py-2 shadow-xl flex items-center gap-2 text-text-primary">
                            <GripVertical size={14} className="text-accent-primary/50" />
                            <span className="text-[11px] font-mono truncate max-w-[300px]">{activeDragTrack.trackName}</span>
                            {dragSelectedCount > 1 && (
                              <span data-ui="badge" className="text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-accent-primary text-text-inverse font-bold">{dragSelectedCount}</span>
                            )}
                          </div>
                        )}
                      </DragOverlay>
                    </DndContext>
                  </div>
                )}

                {/* Preview strip */}
                {previewingIndex != null && activePlaylist.tracks[previewingIndex] && (
                  <div className="px-3 py-1.5 border-t border-dark-border bg-dark-bg flex items-center gap-2">
                    <button onClick={stopPreview} className="p-1 text-accent-primary hover:text-accent-primary/80 transition-colors" title="Stop preview">
                      <Square size={12} />
                    </button>
                    <span data-preview-label="" className="inline-flex items-center gap-1 text-[11px] font-mono text-accent-primary"><Play size={10} aria-hidden="true" /> Preview:</span>
                    <span className="text-[11px] font-mono text-text-primary truncate flex-1 min-w-0">
                      {activePlaylist.tracks[previewingIndex].trackName}
                    </span>
                    {activePlaylist.tracks[previewingIndex].bpm > 0 && (
                      <span className="text-[10px] font-mono text-text-muted/50">{activePlaylist.tracks[previewingIndex].bpm} BPM</span>
                    )}
                    {activePlaylist.tracks[previewingIndex].musicalKey && (
                      <span
                        className="text-[10px] font-mono font-bold px-1 rounded"
                        style={{ color: camelotColor(activePlaylist.tracks[previewingIndex].musicalKey!) }}
                      >
                        {camelotDisplay(activePlaylist.tracks[previewingIndex].musicalKey!)}
                      </span>
                    )}
                  </div>
                )}

                {/* Status bar */}
                <div className="px-3 py-2 border-t border-dark-border bg-dark-bg flex items-center gap-3 text-[10px] font-mono">
                  <span className="text-text-muted/50">
                    {activePlaylist.tracks.length} tracks
                    {totalDuration > 0 && ` · ${formatTotalDuration(totalDuration)}`}
                    {analyzedCount > 0 && ` · ${analyzedCount} analyzed`}
                    {playedCount > 0 && ` · ${playedCount} played`}
                  </span>

                  {bpmMin > 0 && bpmMax > 0 && (
                    <span className="text-text-muted/35">
                      {bpmMin === bpmMax ? `${bpmMin} BPM` : `${bpmMin}–${bpmMax} BPM`}
                    </span>
                  )}

                  {topKey && (
                    <span className="text-text-muted/35">Top key: {topKey}</span>
                  )}

                  {playedCount > 0 && (
                    <button
                      onClick={handleClearPlayed}
                      className="text-text-muted/40 hover:text-text-primary transition-colors"
                      title="Clear played marks"
                    >
                      Clear played
                    </button>
                  )}

                  <div className="flex-1" />

                  {/* Precache progress */}
                  {precacheProgress && (
                    <div className="flex items-center gap-2">
                      <div className="w-24 h-1.5 bg-dark-bgTertiary rounded-full overflow-hidden">
                        <div className="h-full bg-accent-primary transition-all duration-300"
                          style={{ width: `${(precacheProgress.current / precacheProgress.total) * 100}%` }} />
                      </div>
                      <span className="text-accent-primary">{precacheProgress.current}/{precacheProgress.total}</span>
                    </div>
                  )}

                  {/* Cache button */}
                  {!precacheProgress && uncachedCount > 0 && (
                    <Button variant="ghost" size="sm" onClick={handlePrecache}>
                      Cache ({uncachedCount})
                    </Button>
                  )}

                  {/* Stem separation button */}
                  {!stemSepProgress && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Scissors size={12} aria-hidden="true" />}
                      onClick={handleSeparateAllStems}
                      title="Separate stems for all cached tracks"
                    >
                      Stems
                    </Button>
                  )}
                  {stemSepProgress && (
                    <span className="text-[10px] text-accent-primary animate-pulse">Queueing stems…</span>
                  )}

                  {/* Bad tracks */}
                  {badTrackCount > 0 && (
                    <>
                      <span className="text-accent-error">
                        <AlertTriangle size={10} className="inline mr-0.5" />
                        {badTrackCount} bad
                      </span>
                      <Button variant="ghost" size="sm" onClick={handleRetestBadTracks} disabled={retestingBad}>
                        {retestingBad ? 'Testing...' : 'Re-test'}
                      </Button>
                      <button
                        onClick={() => activePlaylistId && useDJPlaylistStore.getState().clearAllBadFlags(activePlaylistId)}
                        className="text-text-muted/40 hover:text-text-primary transition-colors"
                        title="Clear all bad marks"
                      >
                        Clear
                      </button>
                    </>
                  )}

                  {/* Online cache status */}
                  {onlineCount > 0 && !precacheProgress && (
                    <span data-cached-count="" className="inline-flex items-center gap-1 text-accent-success/50">
                      {cachedCount}/{onlineCount} cached
                      {uncachedCount === 0 && <Check size={11} role="img" aria-label="All cached" />}
                    </span>
                  )}
                </div>
                  </>
                )}
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center">
                <div className="text-center">
                  <ListMusic size={56} className="text-text-muted/10 mx-auto mb-4" />
                  <p className="text-[14px] font-mono text-text-muted/30 mb-1">
                    {playlists.length > 0 ? 'Select a playlist' : 'No playlists yet'}
                  </p>
                  <p className="text-[11px] font-mono text-text-muted/20 mb-4">
                    {playlists.length > 0 ? 'Choose from the sidebar to start curating' : 'Create your first playlist to get started'}
                  </p>
                  {playlists.length === 0 && (
                    <Button variant="primary" size="sm" onClick={() => { setIsCreating(true); setNewName(''); }}>
                      New Playlist
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Context menu */}
        <ContextMenu items={contextMenuItems} position={contextMenu.position} onClose={contextMenu.close} />
      </div>

      {hiddenInputs}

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
    </Modal>
  );
};
