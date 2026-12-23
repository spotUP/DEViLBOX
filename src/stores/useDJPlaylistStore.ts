/**
 * DJ Playlist Store
 *
 * Manages ordered playlists of tracker module files for the DJ view.
 * Persisted to localStorage and synced to server when logged in.
 *
 * Features: CRUD, multi-select, undo/redo, batch ops, duplicate detection,
 * clone, import/export, cloud sync.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { current } from 'immer';
import { pushToCloud, pullFromCloud } from '@/lib/cloudSync';
import { savePlaylistToCloud, getCloudPlaylist } from '@/lib/playlistCloudApi';
import { useAuthStore } from '@/stores/useAuthStore';
import { SYNC_KEYS } from '@/hooks/useCloudSync';
import type { EffectConfig } from '@/types/instrument/effects';
import type { DJEnvironment } from '@/types/djEnvironment';
import type { DJTrackSummary } from '@/engine/dj/autodj/types';
import { useAudioStore } from '@/stores/useAudioStore';
import { fetchHippoPlaylist } from '@/lib/dj/hippoPlaylistApi';
import { dropServerHippoPlaylists } from '@/lib/persistence/migrations/hippoPlaylistsServerOnly';
import { applyLoadOutcome } from '@/lib/dj/playlistTrackSource';
import { isDevilboxSong } from '@/engine/dj/DJSongRender';

/** Confirm a playlist edit on screen: every playlist UI routes its edits through these actions. */
function toast(kind: 'success' | 'error', message: string): void {
  void import('@/stores/useNotificationStore').then(({ notify }) => { notify[kind](message); });
}
const plural = (n: number) => `${n} track${n === 1 ? '' : 's'}`;

// ── Types ────────────────────────────────────────────────────────────────────

export interface PlaylistTrack {
  /** Stable unique ID for this track entry (for @dnd-kit, selection, etc.) */
  id: string;
  /** Original filename (e.g. "axelf.mod") or "modland:path/to/file" */
  fileName: string;
  /** Display name (from song.name or filename) */
  trackName: string;
  /** Optional artist/author (e.g. from Modland's author field, HVSC's composer) */
  author?: string;
  /** File format (MOD, XM, IT, S3M, etc.) */
  format: string;
  /** Detected BPM (0 if unknown) */
  bpm: number;
  /** Estimated duration in seconds (0 if unknown) */
  duration: number;
  /** When this track was added */
  addedAt: number;
  /** Optional download URL (e.g. Modland HTTP URL) */
  sourceUrl?: string;
  /** Musical key from analysis (e.g. "C minor", "8B") */
  musicalKey?: string;
  /** Energy level 0-1 from analysis */
  energy?: number;
  /** Integrated RMS loudness in dB (negative, typical mastered music ≈ -14) */
  rmsDb?: number;
  /** Peak level in dB (negative, typical -1 to -3) */
  peakDb?: number;
  /** True if analysis was skipped (404, render fail) — don't re-scan */
  analysisSkipped?: boolean;
  /** True if this track was played in the current session (cleared on playlist load) */
  played?: boolean;
  /** True if this track failed to load (UADE crash, parse error, timeout, etc.) */
  isBad?: boolean;
  /** Error message from last failed load attempt */
  badReason?: string;
  /** Timestamp of last failed load */
  badTimestamp?: number;
  /** Number of consecutive load failures */
  badFailCount?: number;
  /** Per-song master FX preset key — overrides global master FX when this song plays */
  masterFxPreset?: string;
  /** Compact Auto DJ analysis summary (plan section 3), written by the playlist analyser and by Auto DJ when a render arrives. */
  djSummary?: DJTrackSummary;
  /**
   * Set by the playlist migration on a track whose key was read before analyses recorded a key
   * confidence (a key, no djSummary): Smart Sort weighs that key as unknown until the track is
   * analysed again. Any analysis write clears it.
   */
  keyConfidenceStale?: boolean;
  /**
   * DJ_ANALYSIS_VERSION of the analysis that last wrote this row's tempo. A row
   * below the current version (or without it: analysed before the field) is
   * analysed again once, in the background (DJPlaylistAnalyzer.reanalyzeOutdatedTracks).
   */
  analysisVersion?: number;
}

export interface DJPlaylist {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
  tracks: PlaylistTrack[];
  /** @deprecated Use environment.masterEffects instead. Kept for backward compat. */
  masterEffects?: EffectConfig[];
  /** Full DJ environment snapshot — crossfader, volumes, Auto DJ, master FX, drumpads */
  environment?: DJEnvironment;
  /** Cloud storage ID (set when saved to server) */
  cloudId?: string;
  /** Visibility: 'private' (default) or 'public' (visible to community) */
  visibility?: 'private' | 'public';
  /** Id of the track most recently loaded to a deck / previewed from this
   *  playlist. The modal uses it to scroll back to that row when the user
   *  reopens the playlist or clears an active search. Persists across
   *  sessions so the DJ can resume exactly where they left off. */
  lastPlayedTrackId?: string;
}

interface DJPlaylistState {
  playlists: DJPlaylist[];
  activePlaylistId: string | null;
  /**
   * Public, read-only playlists served by the server (HippoPlayer). Never persisted, never in
   * `playlists`: every edit action looks up `playlists` by id, so none of them can touch these.
   * Filled one playlist at a time by `openPublicPlaylist`.
   */
  publicPlaylists: DJPlaylist[];

  // ── Selection (ephemeral, not persisted) ──────────────────────────────
  selectedTrackIndices: number[];
  focusedTrackIndex: number;

  // ── Undo/Redo (ephemeral, not persisted) ──────────────────────────────
  _undoStack: DJPlaylist[][];
  _redoStack: DJPlaylist[][];
  canUndo: boolean;
  canRedo: boolean;

  // ── Playlist CRUD ─────────────────────────────────────────────────────
  createPlaylist: (name: string, visibility?: 'private' | 'public') => string;
  deletePlaylist: (playlistId: string) => void;
  renamePlaylist: (playlistId: string, name: string) => void;
  setActivePlaylist: (playlistId: string | null) => void;
  updatePlaylistDescription: (playlistId: string, description: string) => void;
  clonePlaylist: (playlistId: string) => string;
  setPlaylistCloudId: (playlistId: string, cloudId: string | undefined) => void;
  setPlaylistVisibility: (playlistId: string, visibility: 'private' | 'public') => void;

  // ── Track CRUD ────────────────────────────────────────────────────────
  addTrack: (playlistId: string, track: Omit<PlaylistTrack, 'id'> & { id?: string }) => void;
  addTracks: (playlistId: string, tracks: Array<Omit<PlaylistTrack, 'id'> & { id?: string }>, opts?: { skipDuplicates?: boolean }) => void;
  removeTrack: (playlistId: string, index: number) => void;
  reorderTrack: (playlistId: string, fromIndex: number, toIndex: number) => void;
  sortTracks: (playlistId: string, sortedTracks: PlaylistTrack[]) => void;
  updateTrackMeta: (playlistId: string, index: number, meta: Partial<Pick<PlaylistTrack, 'trackName' | 'author' | 'musicalKey' | 'energy' | 'rmsDb' | 'peakDb' | 'bpm' | 'duration' | 'fileName' | 'sourceUrl' | 'analysisSkipped' | 'played' | 'isBad' | 'badReason' | 'badTimestamp' | 'badFailCount' | 'masterFxPreset' | 'djSummary' | 'keyConfidenceStale' | 'analysisVersion'>>) => void;
  /** Batch-update multiple tracks in a single Immer transaction (single re-render). */
  batchUpdateTrackMeta: (playlistId: string, updates: Array<{ index: number; meta: Partial<Pick<PlaylistTrack, 'trackName' | 'author' | 'musicalKey' | 'energy' | 'rmsDb' | 'peakDb' | 'bpm' | 'duration' | 'fileName' | 'sourceUrl' | 'analysisSkipped' | 'played' | 'isBad' | 'badReason' | 'badTimestamp' | 'badFailCount' | 'masterFxPreset' | 'djSummary' | 'keyConfidenceStale' | 'analysisVersion'>> }>) => void;
  markTrackPlayed: (playlistId: string, index: number) => void;
  /** Remember the last track loaded to a deck from this playlist.
   *  Modal uses it to scroll-restore on open and after search clear. */
  setLastPlayedTrack: (playlistId: string, trackId: string) => void;
  /** The owner marks a track bad by hand (context menu). Loaders report through recordTrackLoad instead. */
  markTrackBad: (playlistId: string, index: number, reason: string) => void;
  /**
   * THE writer of a load outcome: every entry with this source, in every
   * playlist, is flagged bad on a failed load and cleared on a successful
   * load or render. See `applyLoadOutcome`.
   */
  recordTrackLoad: (fileName: string, outcome: { ok: true } | { ok: false; reason: string }) => void;
  clearTrackBadFlag: (playlistId: string, index: number) => void;
  clearAllBadFlags: (playlistId: string) => void;
  importPlaylists: (playlists: DJPlaylist[]) => void;
  /** Fetch a public playlist from the server (once), keep it in `publicPlaylists` and make it the active one. */
  openPublicPlaylist: (playlistId: string) => Promise<void>;
  /** Same as openPublicPlaylist for a user-published playlist (shared_playlists row); its id here is `cloud:<cloudId>`. */
  openCloudPlaylist: (cloudId: string) => Promise<void>;
  setPlaylistMasterEffects: (playlistId: string, effects: EffectConfig[] | undefined) => void;
  /** Save current DJ environment snapshot to the active playlist */
  saveEnvironmentToPlaylist: (playlistId: string) => void;

  // ── Selection actions ─────────────────────────────────────────────────
  selectTrack: (index: number) => void;
  selectTrackRange: (from: number, to: number) => void;
  toggleTrackSelection: (index: number) => void;
  selectAllTracks: () => void;
  clearSelection: () => void;
  setFocusedTrack: (index: number) => void;

  // ── Batch operations ──────────────────────────────────────────────────
  removeSelectedTracks: (playlistId: string) => void;
  moveSelectedTracks: (fromPlaylistId: string, toPlaylistId: string) => void;
  copySelectedTracks: (fromPlaylistId: string, toPlaylistId: string) => void;

  // ── Undo/Redo actions ─────────────────────────────────────────────────
  undo: () => void;
  redo: () => void;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function generateTrackId(): string {
  return `t-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function ensureTrackId(track: Omit<PlaylistTrack, 'id'> & { id?: string }): PlaylistTrack {
  return { ...track, id: track.id || generateTrackId() } as PlaylistTrack;
}

function deepClonePlaylists(playlists: DJPlaylist[]): DJPlaylist[] {
  // structuredClone is ~2-4x faster than JSON round-trip and handles
  // undefined values correctly. Available in all modern browsers + Node 17+.
  try {
    return structuredClone(playlists);
  } catch {
    return JSON.parse(JSON.stringify(playlists));
  }
}

const MAX_UNDO = 30;

// Throttle undo snapshots to prevent rapid-fire deep clones (e.g. during
// drag-reorder or rapid clicks). At most one snapshot per 500ms window.
let _lastUndoPushTime = 0;
const UNDO_THROTTLE_MS = 500;

// ── Store ────────────────────────────────────────────────────────────────────

export const useDJPlaylistStore = create<DJPlaylistState>()(
  persist(
    immer((set, _get) => ({
      playlists: [],
      activePlaylistId: null,
      publicPlaylists: [],

      // Ephemeral state
      selectedTrackIndices: [],
      focusedTrackIndex: -1,
      _undoStack: [],
      _redoStack: [],
      canUndo: false,
      canRedo: false,

      // ── Internal: push undo snapshot ──────────────────────────────────

      // ── Playlist CRUD ─────────────────────────────────────────────────

      createPlaylist: (name: string, visibility: 'private' | 'public' = 'private') => {
        const id = `playlist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const now = Date.now();
        set((state) => {
          pushUndo(state);
          state.playlists.push({
            id,
            name,
            createdAt: now,
            updatedAt: now,
            tracks: [],
            visibility,
          });
          state.activePlaylistId = id;
        });
        syncPlaylists();
        return id;
      },

      deletePlaylist: (playlistId: string) => {
        const name = _get().playlists.find((p) => p.id === playlistId)?.name;
        set((state) => {
          pushUndo(state);
          state.playlists = state.playlists.filter((p) => p.id !== playlistId);
          if (state.activePlaylistId === playlistId) {
            state.activePlaylistId = state.playlists[0]?.id ?? null;
          }
          state.selectedTrackIndices = [];
          state.focusedTrackIndex = -1;
        });
        syncPlaylists();
        if (name !== undefined) toast('success', `Deleted playlist '${name}'`);
      },

      renamePlaylist: (playlistId: string, name: string) => {
        set((state) => {
          pushUndo(state);
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p) {
            p.name = name;
            p.updatedAt = Date.now();
          }
        });
        syncPlaylists();
      },

      setActivePlaylist: (playlistId: string | null) => {
        set((state) => {
          state.activePlaylistId = playlistId;
          state.selectedTrackIndices = [];
          state.focusedTrackIndex = -1;

          // Auto-clear stale bad flags (>1 hour old) — timeouts are transient
          if (playlistId) {
            const p = state.playlists.find((pl) => pl.id === playlistId);
            if (p) {
              const staleThreshold = Date.now() - 60 * 60 * 1000; // 1 hour
              let cleared = 0;
              for (const track of p.tracks) {
                if (track.isBad && track.badTimestamp && track.badTimestamp < staleThreshold) {
                  track.isBad = false;
                  track.badReason = undefined;
                  track.badTimestamp = undefined;
                  track.badFailCount = 0;
                  cleared++;
                }
              }
              if (cleared > 0) {
                console.log(`[DJPlaylist] Auto-cleared ${cleared} stale bad flags in "${p.name}"`);
              }
            }
          }
        });

        // Environment save/restore is explicit only (cloud save, "Save DJ Set" button).
        // Auto-restoring on every playlist switch causes phantom FX and unwanted state changes.
      },

      updatePlaylistDescription: (playlistId: string, description: string) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p) {
            p.description = description;
            p.updatedAt = Date.now();
          }
        });
        syncPlaylists();
      },

      clonePlaylist: (playlistId: string) => {
        const newId = `playlist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        set((state) => {
          pushUndo(state);
          const source = state.playlists.find((p) => p.id === playlistId);
          if (!source) return;
          // Use deepClonePlaylists (structuredClone with JSON fallback) instead of
          // JSON.parse on an Immer Draft proxy — safer and handles undefined values.
          // Keep existing track IDs: regenerating all IDs after clone was causing
          // React to unmount+remount every visible row → 120+ simultaneous async
          // effects (IndexedDB reads, SHA hashes) → Chrome OOM ("Aw Snap").
          const clone = deepClonePlaylists([current(source) as DJPlaylist])[0];
          clone.id = newId;
          clone.name = `${source.name} (Copy)`;
          clone.createdAt = Date.now();
          clone.updatedAt = Date.now();
          clone.cloudId = undefined;
          clone.visibility = 'private';
          // Don't clone the environment — it can be 200+ KB and bloats the undo stack.
          clone.environment = undefined;
          state.playlists.push(clone);
          state.activePlaylistId = newId;
        });
        syncPlaylists();
        const copy = _get().playlists.find((p) => p.id === newId);
        if (copy) toast('success', `Copied playlist to '${copy.name}'`);
        else toast('error', 'Could not copy the playlist');
        return newId;
      },

      setPlaylistCloudId: (playlistId: string, cloudId: string | undefined) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p) {
            p.cloudId = cloudId;
            p.updatedAt = Date.now();
          }
        });
        syncPlaylists();
      },

      setPlaylistVisibility: (playlistId: string, visibility: 'private' | 'public') => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p) {
            p.visibility = visibility;
            p.updatedAt = Date.now();
          }
        });
        syncPlaylists();
      },

      // ── Track CRUD ────────────────────────────────────────────────────

      addTrack: (playlistId: string, track: Omit<PlaylistTrack, 'id'> & { id?: string }) => {
        let masterFxSnapshot: EffectConfig[] | null = null;
        try {
          const fx = useAudioStore.getState().masterEffects;
          if (fx.length > 0) {
            masterFxSnapshot = JSON.parse(JSON.stringify(fx));
          }
        } catch { /* audio store not available */ }

        const fullTrack = ensureTrackId(track);
        const target = _get().playlists.find((pl) => pl.id === playlistId);
        if (target) toast('success', `Added '${fullTrack.trackName}' to '${target.name}'`);
        else toast('error', `Could not add '${fullTrack.trackName}': playlist not found`);
        set((state) => {
          pushUndo(state);
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p) {
            p.tracks.push(fullTrack);
            p.updatedAt = Date.now();
            if (!p.masterEffects && masterFxSnapshot) {
              p.masterEffects = masterFxSnapshot;
            }
          }
        });
        syncPlaylists();

        // Auto-queue stem separation in background
        import('@/engine/dj/DJStemPreloader').then(({ queueTrackForStemSeparation }) => {
          void queueTrackForStemSeparation(fullTrack as PlaylistTrack);
        }).catch(() => { /* stem preloader not available */ });
      },

      addTracks: (playlistId: string, tracks: Array<Omit<PlaylistTrack, 'id'> & { id?: string }>, opts?: { skipDuplicates?: boolean }) => {
        let masterFxSnapshot: EffectConfig[] | null = null;
        try {
          const fx = useAudioStore.getState().masterEffects;
          if (fx.length > 0) {
            masterFxSnapshot = JSON.parse(JSON.stringify(fx));
          }
        } catch { /* audio store not available */ }

        const addedTracks: PlaylistTrack[] = [];
        set((state) => {
          pushUndo(state);
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (!p) return;

          let skipped = 0;
          for (const track of tracks) {
            if (opts?.skipDuplicates) {
              const isDuplicate = p.tracks.some((t) => t.fileName === track.fileName);
              if (isDuplicate) { skipped++; continue; }
            }
            const full = ensureTrackId(track);
            p.tracks.push(full);
            addedTracks.push(full as PlaylistTrack);
          }
          p.updatedAt = Date.now();
          if (!p.masterEffects && masterFxSnapshot) {
            p.masterEffects = masterFxSnapshot;
          }

          if (skipped > 0) {
            import('@/stores/useNotificationStore').then(({ notify }) => {
              notify.warning(`Skipped ${skipped} duplicate track${skipped > 1 ? 's' : ''}`);
            });
          }
          if (addedTracks.length > 0) {
            import('@/stores/useNotificationStore').then(({ notify }) => {
              notify.success(`Added ${addedTracks.length} track${addedTracks.length > 1 ? 's' : ''}`);
            });
          }
        });
        syncPlaylists();

        // Auto-queue stem separation for all added tracks
        if (addedTracks.length > 0) {
          import('@/engine/dj/DJStemPreloader').then(({ queueTrackForStemSeparation }) => {
            for (const t of addedTracks) {
              void queueTrackForStemSeparation(t);
            }
          }).catch(() => { /* stem preloader not available */ });
        }
      },

      removeTrack: (playlistId: string, index: number) => {
        const removed = _get().playlists.find((pl) => pl.id === playlistId)?.tracks[index];
        if (removed) toast('success', `Removed '${removed.trackName}'`);
        set((state) => {
          pushUndo(state);
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p && index >= 0 && index < p.tracks.length) {
            p.tracks.splice(index, 1);
            p.updatedAt = Date.now();
            // Adjust selection
            state.selectedTrackIndices = state.selectedTrackIndices
              .filter((i) => i !== index)
              .map((i) => (i > index ? i - 1 : i));
            if (state.focusedTrackIndex === index) {
              state.focusedTrackIndex = Math.min(index, p.tracks.length - 1);
            } else if (state.focusedTrackIndex > index) {
              state.focusedTrackIndex--;
            }
          }
        });
        syncPlaylists();
      },

      reorderTrack: (playlistId: string, fromIndex: number, toIndex: number) => {
        const tracks = _get().playlists.find((pl) => pl.id === playlistId)?.tracks;
        const moving = tracks?.[fromIndex];
        if (tracks && moving && fromIndex !== toIndex) {
          toast('success', `Moved '${moving.trackName}' to position ${Math.max(0, Math.min(toIndex, tracks.length - 1)) + 1}`);
        }
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p) {
            // Bounds check: stale indices from drag-reorder race conditions
            if (fromIndex < 0 || fromIndex >= p.tracks.length) return;
            const clampedTo = Math.max(0, Math.min(toIndex, p.tracks.length - 1));
            pushUndo(state);
            const [removed] = p.tracks.splice(fromIndex, 1);
            if (!removed) return;
            p.tracks.splice(clampedTo, 0, removed);
            p.updatedAt = Date.now();
            // Update focused index to follow the moved track
            if (state.focusedTrackIndex === fromIndex) {
              state.focusedTrackIndex = clampedTo;
            }
            // Remap selected indices to follow the reorder
            if (state.selectedTrackIndices.length > 0) {
              state.selectedTrackIndices = state.selectedTrackIndices.map(idx => {
                if (idx === fromIndex) return clampedTo;
                if (fromIndex < clampedTo) {
                  // Moved forward: indices in (from, to] shift down by 1
                  if (idx > fromIndex && idx <= clampedTo) return idx - 1;
                } else {
                  // Moved backward: indices in [to, from) shift up by 1
                  if (idx >= clampedTo && idx < fromIndex) return idx + 1;
                }
                return idx;
              });
            }
          }
        });
        syncPlaylists();
      },

      sortTracks: (playlistId: string, sortedTracks: PlaylistTrack[]) => {
        set((state) => {
          pushUndo(state);
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p) {
            p.tracks = sortedTracks;
            p.updatedAt = Date.now();
            state.selectedTrackIndices = [];
            state.focusedTrackIndex = -1;
          }
        });
        syncPlaylists();
      },

      updateTrackMeta: (playlistId: string, index: number, meta) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p && index >= 0 && index < p.tracks.length) {
            Object.assign(p.tracks[index], meta);
          }
        });
      },

      batchUpdateTrackMeta: (playlistId: string, updates) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (!p) return;
          for (const { index, meta } of updates) {
            if (index >= 0 && index < p.tracks.length) {
              Object.assign(p.tracks[index], meta);
            }
          }
        });
      },

      markTrackPlayed: (playlistId: string, index: number) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p && index >= 0 && index < p.tracks.length) {
            p.tracks[index].played = true;
            p.lastPlayedTrackId = p.tracks[index].id;
          }
        });
      },

      setLastPlayedTrack: (playlistId: string, trackId: string) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p && p.tracks.some((t) => t.id === trackId)) {
            p.lastPlayedTrackId = trackId;
          }
        });
      },

      markTrackBad: (playlistId: string, index: number, reason: string) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p && index >= 0 && index < p.tracks.length) {
            const track = p.tracks[index];
            track.isBad = true;
            track.badReason = reason;
            track.badTimestamp = Date.now();
            track.badFailCount = (track.badFailCount || 0) + 1;
            console.warn(`[DJPlaylist] Marked track ${index} as bad: ${track.trackName} - ${reason}`);
          }
        });
      },

      recordTrackLoad: (fileName, outcome) => {
        if (!outcome.ok) console.warn(`[DJPlaylist] Load failed: ${fileName} - ${outcome.reason}`);
        let changed = 0;
        set((state) => {
          changed = applyLoadOutcome(state.playlists, fileName, outcome, Date.now());
        });
        if (changed > 0) syncPlaylists();
      },

      clearTrackBadFlag: (playlistId: string, index: number) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p && index >= 0 && index < p.tracks.length) {
            const track = p.tracks[index];
            track.isBad = false;
            track.badReason = undefined;
            track.badTimestamp = undefined;
            track.badFailCount = 0;
            console.log(`[DJPlaylist] Cleared bad flag for track ${index}: ${track.trackName}`);
          }
        });
      },

      clearAllBadFlags: (playlistId: string) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (!p) return;
          let cleared = 0;
          for (const track of p.tracks) {
            if (track.isBad) {
              track.isBad = false;
              track.badReason = undefined;
              track.badTimestamp = undefined;
              track.badFailCount = 0;
              cleared++;
            }
          }
          if (cleared > 0) {
            console.log(`[DJPlaylist] Cleared bad flags for ${cleared} tracks in ${p.name}`);
          }
        });
      },

      importPlaylists: (playlists: DJPlaylist[]) => {
        set((state) => {
          for (const incoming of playlists) {
            const existing = state.playlists.find((p) => p.id === incoming.id);
            if (existing) {
              Object.assign(existing, incoming);
            } else {
              state.playlists.push(incoming);
            }
          }
          // Ensure all imported tracks have IDs
          for (const pl of state.playlists) {
            for (const t of pl.tracks) {
              if (!t.id) t.id = generateTrackId();
            }
          }
        });
      },

      openPublicPlaylist: async (playlistId: string) => {
        if (!_get().publicPlaylists.some((p) => p.id === playlistId)) {
          const full = await fetchHippoPlaylist(playlistId);
          if (!full) { toast('error', 'Could not open the shared playlist'); return; }
          set((state) => { state.publicPlaylists.push(full); });
        }
        _get().setActivePlaylist(playlistId);
      },

      openCloudPlaylist: async (cloudId: string) => {
        const id = `cloud:${cloudId}`;
        if (!_get().publicPlaylists.some((p) => p.id === id)) {
          let full;
          try { full = await getCloudPlaylist(cloudId); } catch { toast('error', 'Could not open the shared playlist'); return; }
          const playlist: DJPlaylist = {
            id, name: full.name, description: full.description, createdAt: full.createdAt, updatedAt: full.updatedAt,
            tracks: full.tracks as PlaylistTrack[], environment: (full.environment ?? undefined) as DJEnvironment | undefined,
            cloudId, visibility: 'public',
          };
          set((state) => { state.publicPlaylists.push(playlist); });
        }
        _get().setActivePlaylist(id);
      },

      setPlaylistMasterEffects: (playlistId: string, effects: EffectConfig[] | undefined) => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (p) {
            p.masterEffects = effects ? JSON.parse(JSON.stringify(effects)) : undefined;
            p.updatedAt = Date.now();
          }
        });
        syncPlaylists();
      },

      saveEnvironmentToPlaylist: (playlistId: string) => {
        // Lazy import to avoid circular dependency
        import('@/lib/dj/djEnvironment').then(({ snapshotDJEnvironment }) => {
          const env = snapshotDJEnvironment();
          set((state) => {
            const p = state.playlists.find((pl) => pl.id === playlistId);
            if (p) {
              p.environment = env;
              // Also keep masterEffects in sync for backward compat
              p.masterEffects = env.masterEffects ? JSON.parse(JSON.stringify(env.masterEffects)) : undefined;
              p.updatedAt = Date.now();
            }
          });
          syncPlaylists();
        });
      },

      // ── Selection actions ─────────────────────────────────────────────

      selectTrack: (index: number) => {
        set((state) => {
          state.selectedTrackIndices = [index];
          state.focusedTrackIndex = index;
        });
      },

      selectTrackRange: (from: number, to: number) => {
        set((state) => {
          const min = Math.min(from, to);
          const max = Math.max(from, to);
          const range: number[] = [];
          for (let i = min; i <= max; i++) range.push(i);
          state.selectedTrackIndices = range;
          state.focusedTrackIndex = to;
        });
      },

      toggleTrackSelection: (index: number) => {
        set((state) => {
          const idx = state.selectedTrackIndices.indexOf(index);
          if (idx >= 0) {
            state.selectedTrackIndices.splice(idx, 1);
          } else {
            state.selectedTrackIndices.push(index);
          }
          state.focusedTrackIndex = index;
        });
      },

      selectAllTracks: () => {
        set((state) => {
          const p = state.playlists.find((pl) => pl.id === state.activePlaylistId);
          if (p) {
            state.selectedTrackIndices = p.tracks.map((_, i) => i);
          }
        });
      },

      clearSelection: () => {
        set((state) => {
          state.selectedTrackIndices = [];
        });
      },

      setFocusedTrack: (index: number) => {
        set((state) => {
          state.focusedTrackIndex = index;
        });
      },

      // ── Batch operations ──────────────────────────────────────────────

      removeSelectedTracks: (playlistId: string) => {
        const n = _get().selectedTrackIndices.length;
        if (n > 0) toast('success', `Removed ${plural(n)}`);
        set((state) => {
          pushUndo(state);
          const p = state.playlists.find((pl) => pl.id === playlistId);
          if (!p) return;
          const toRemove = new Set(state.selectedTrackIndices);
          p.tracks = p.tracks.filter((_, i) => !toRemove.has(i));
          p.updatedAt = Date.now();
          state.selectedTrackIndices = [];
          state.focusedTrackIndex = Math.min(state.focusedTrackIndex, p.tracks.length - 1);
        });
        syncPlaylists();
      },

      moveSelectedTracks: (fromPlaylistId: string, toPlaylistId: string) => {
        const dest = _get().playlists.find((p) => p.id === toPlaylistId)?.name;
        const n = _get().selectedTrackIndices.length;
        if (dest !== undefined && n > 0) toast('success', `Moved ${plural(n)} to '${dest}'`);
        set((state) => {
          pushUndo(state);
          const from = state.playlists.find((p) => p.id === fromPlaylistId);
          const to = state.playlists.find((p) => p.id === toPlaylistId);
          if (!from || !to) return;
          const indices = [...state.selectedTrackIndices].sort((a, b) => a - b);
          const moved: PlaylistTrack[] = [];
          for (const i of indices) {
            if (i >= 0 && i < from.tracks.length) {
              moved.push({ ...from.tracks[i], id: generateTrackId() });
            }
          }
          // Remove from source (reverse order to preserve indices)
          for (let j = indices.length - 1; j >= 0; j--) {
            from.tracks.splice(indices[j], 1);
          }
          to.tracks.push(...moved);
          from.updatedAt = Date.now();
          to.updatedAt = Date.now();
          state.selectedTrackIndices = [];
          state.focusedTrackIndex = -1;
        });
        syncPlaylists();
      },

      copySelectedTracks: (fromPlaylistId: string, toPlaylistId: string) => {
        const dest = _get().playlists.find((p) => p.id === toPlaylistId)?.name;
        const n = _get().selectedTrackIndices.length;
        if (dest !== undefined && n > 0) toast('success', `Copied ${plural(n)} to '${dest}'`);
        set((state) => {
          pushUndo(state);
          const from = state.playlists.find((p) => p.id === fromPlaylistId);
          const to = state.playlists.find((p) => p.id === toPlaylistId);
          if (!from || !to) return;
          const indices = [...state.selectedTrackIndices].sort((a, b) => a - b);
          for (const i of indices) {
            if (i >= 0 && i < from.tracks.length) {
              to.tracks.push({ ...from.tracks[i], id: generateTrackId() });
            }
          }
          to.updatedAt = Date.now();
        });
        syncPlaylists();
      },

      // ── Undo/Redo ─────────────────────────────────────────────────────

      undo: () => {
        set((state) => {
          if (state._undoStack.length === 0) return;
          const snapshot = state._undoStack.pop()!;
          state._redoStack.push(deepClonePlaylists(current(state).playlists));
          state.playlists = snapshot as DJPlaylist[];
          state.canUndo = state._undoStack.length > 0;
          state.canRedo = true;
          state.selectedTrackIndices = [];
          state.focusedTrackIndex = -1;
        });
        syncPlaylists();
      },

      redo: () => {
        set((state) => {
          if (state._redoStack.length === 0) return;
          const snapshot = state._redoStack.pop()!;
          state._undoStack.push(deepClonePlaylists(current(state).playlists));
          state.playlists = snapshot as DJPlaylist[];
          state.canUndo = true;
          state.canRedo = state._redoStack.length > 0;
          state.selectedTrackIndices = [];
          state.focusedTrackIndex = -1;
        });
        syncPlaylists();
      },
    })),
    {
      name: 'devilbox-dj-playlists',
      version: 5,
      // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
      // !! NEVER SET state.playlists = [] IN A MIGRATION.                !!
      // !! On 2026-04-13, a destructive migration wiped 3 user playlists !!
      // !! that took hours to create. Migrations MUST preserve all data. !!
      // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
      migrate: (persisted: unknown, version: number) => {
        let state = persisted as Record<string, unknown>;
        // v4: the HippoPlayer playlists are served read only by the server, not kept as local copies.
        if (version < 4) state = dropServerHippoPlaylists(state);
        // Preserve existing playlists during migration; only init if missing
        if (!state.playlists) state.playlists = [];
        if (!state.activePlaylistId) state.activePlaylistId = null;
        if (version < 5) retryDevilboxSongs(state.playlists as DJPlaylist[]);
        markKeyConfidenceStale(state.playlists as DJPlaylist[]);
        return state;
      },
      partialize: (state) => ({
        playlists: state.playlists,
        activePlaylistId: state.activePlaylistId,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          // Data fully rehydrated
          try {
            for (const pl of state.playlists) {
              for (const t of pl.tracks) {
                t.played = undefined;
                // Migrate: ensure all tracks have IDs
                if (!t.id) t.id = generateTrackId();
              }
              // Clear auto-saved environment/masterEffects that cause phantom FX.
              // Environment is now only saved explicitly (cloud save / "Save DJ Set").
              pl.environment = undefined;
              pl.masterEffects = undefined;
            }
          } catch (err) {
            console.error('[DJPlaylistStore] Rehydration error (playlists preserved):', err);
          }

          // If local playlists are empty, try restoring from cloud backup.
          // This recovers from accidental wipes (e.g. destructive migrations,
          // cleared localStorage, new browser profile).
          if (state.playlists.length === 0) {
            pullFromCloud<DJPlaylist[]>(SYNC_KEYS.DJ_PLAYLISTS)
              .then((remote) => {
                if (remote?.data && Array.isArray(remote.data) && remote.data.length > 0) {
                  console.log(`[DJPlaylistStore] Restored ${remote.data.length} playlists from cloud`);
                  useDJPlaylistStore.getState().importPlaylists(remote.data);
                }
              })
              .catch(() => { /* no cloud connection — that's ok */ });
          }
        }
      },
    },
  ),
);

/**
 * v3: a track analysed before analyses recorded their key confidence has a key and no djSummary.
 * Smart Sort cannot weigh that key, and the confidence is not recoverable from what was stored,
 * so the track is marked for a fresh analysis (the Analyze actions pick it up, trackNeedsAnalysis).
 * Mutates in place; never removes a track or a field.
 */
export function markKeyConfidenceStale(playlists: DJPlaylist[]): void {
  for (const pl of playlists) {
    for (const t of pl.tracks ?? []) {
      if (t.musicalKey && !t.djSummary && !t.analysisSkipped) t.keyConfidenceStale = true;
    }
  }
}

/**
 * v5: no .dbx could be rendered for a deck before 2026-12-23, so every analysis of one failed and marked its row
 * skipped for good. The mark is cleared once; the next analysis decides. Mutates in place.
 */
function retryDevilboxSongs(playlists: DJPlaylist[]): void {
  for (const pl of playlists) {
    for (const t of pl.tracks ?? []) {
      if (t.analysisSkipped && isDevilboxSong(t.fileName)) t.analysisSkipped = false;
    }
  }
}

// ── Internal: push undo snapshot (called inside immer set()) ────────────────

function pushUndo(state: DJPlaylistState): void {
  const now = Date.now();
  if (now - _lastUndoPushTime < UNDO_THROTTLE_MS) {
    state._redoStack = [];
    state.canRedo = false;
    return;
  }
  _lastUndoPushTime = now;
  // current() unwraps Immer Draft proxies into plain objects.
  // structuredClone/JSON.stringify CANNOT handle Draft proxies — they throw
  // or produce corrupt data, causing "Oh Snap" crashes on every mutation
  // that calls pushUndo (rename, duplicate, reorder, etc.).
  const plainPlaylists = current(state).playlists;
  state._undoStack.push(deepClonePlaylists(plainPlaylists));
  if (state._undoStack.length > MAX_UNDO) {
    state._undoStack.shift();
  }
  state._redoStack = [];
  state.canUndo = true;
  state.canRedo = false;
}

// ── Debounced server sync ────────────────────────────────────────────────────

let syncTimer: ReturnType<typeof setTimeout> | null = null;

function syncPlaylists(): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    const { playlists } = useDJPlaylistStore.getState();
    pushToCloud(SYNC_KEYS.DJ_PLAYLISTS, playlists).catch(() => {});
    void publishSharedPlaylists();
  }, 2000);
}

/** updatedAt of the copy last sent to shared_playlists, per playlist id (this session). */
const publishedAt = new Map<string, number>();

/**
 * The file sync above is a private per-user backup; GET /api/playlists lists only shared_playlists.
 * Send every public playlist there, and every one already there (so a flip to private lands too).
 */
export async function publishSharedPlaylists(): Promise<void> {
  const { token, user } = useAuthStore.getState();
  if (!token || !user) return;
  for (const p of useDJPlaylistStore.getState().playlists) {
    if (p.visibility !== 'public' && !p.cloudId) continue;
    if (publishedAt.get(p.id) === p.updatedAt) continue;
    publishedAt.set(p.id, p.updatedAt);
    try {
      const result = await savePlaylistToCloud({
        playlistId: p.id,
        name: p.name,
        description: p.description,
        visibility: p.visibility || 'private',
        tracks: p.tracks,
        environment: p.environment,
        totalDuration: p.tracks.reduce((s, t) => s + (t.duration || 0), 0),
      });
      if (!p.cloudId) {
        // No updatedAt bump: that would count as an edit and publish again.
        useDJPlaylistStore.setState((state) => {
          const q = state.playlists.find((pl) => pl.id === p.id);
          if (q) q.cloudId = result.id;
        });
      }
    } catch (err) {
      publishedAt.delete(p.id);
      console.warn('[DJPlaylist] Publish to shared playlists failed:', err);
    }
  }
}
