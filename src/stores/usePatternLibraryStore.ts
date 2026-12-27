/**
 * Pattern library (GF-5): the saved patterns of this browser and the actions on them.
 * Rules live in lib/patternLibrary; this store reads and writes the song and the database.
 */
import { create } from 'zustand';
import { saveAs } from 'file-saver';
import { notify, useNotificationStore } from '@stores/useNotificationStore';
import { useTrackerStore, createEmptyPattern } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { findNextId } from '@stores/instrumentNumbers';
import { useProjectStore } from '@stores/useProjectStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { activeSongCapabilities } from '@hooks/useSongCapabilities';
import { freeSampleSlots, sampleSlotLimitNow } from '@engine/libopenmpt/sampleSlots';
import {
  buildLibraryPattern, bundleToJson, insertRefusal, parseBundle, planInstruments, remapCells,
  BUNDLE_EXTENSION, type LibraryPattern, type PatternKind,
} from '@/lib/patternLibrary/patternLibrary';
import { readStoredPatterns, removeStoredPattern, storePatterns } from '@/lib/patternLibrary/patternLibraryDB';

export type InsertMode = 'new-pattern' | 'at-cursor';

interface PatternLibraryState {
  entries: LibraryPattern[];
  loaded: boolean;
  panelOpen: boolean;
  /** The entry playing as a preview and what stopping it puts back. */
  preview: { id: string; actionId: string; patternIndex: number } | null;
  setPanelOpen: (open: boolean) => void;
  load: () => Promise<void>;
  /** Saves the selected block, or the whole current pattern when nothing is selected. */
  saveCurrent: (name: string, kind?: PatternKind) => Promise<LibraryPattern | null>;
  /** Puts the entry in the song as one undo step. False (with the reason shown) when the song cannot take it. */
  insert: (id: string, mode: InsertMode) => boolean;
  rename: (id: string, name: string) => Promise<void>;
  /** Undefined takes the kind away ("Other"). */
  setKind: (id: string, kind: PatternKind | undefined) => Promise<void>;
  /** Deletes; the notice carries Undo. */
  remove: (id: string) => Promise<void>;
  startPreview: (id: string) => void;
  stopPreview: () => void;
  exportBundle: (ids: readonly string[], filename?: string) => void;
  /** Adds every pattern of a bundle file beside the stored ones, or none when the file is broken. Returns the count. */
  importBundle: (file: File) => Promise<number>;
}

const failed = (what: string) => (err: unknown) => { notify.error(`${what}: ${err instanceof Error ? err.message : String(err)}`); };

/** Insert into the song. Returns the history step's id, or null when refused. */
function insertIntoSong(entry: LibraryPattern, mode: InsertMode, label: string): string | null {
  const tracker = useTrackerStore.getState();
  const { cursor } = useCursorStore.getState();
  const pattern = tracker.patterns[tracker.currentPatternIndex];
  const songChannels = tracker.patterns[0]?.channels.length ?? 0;
  const newPattern = mode === 'new-pattern';
  const refusal = insertRefusal(entry, {
    newPattern, patternCount: tracker.patterns.length,
    channels: newPattern ? songChannels : songChannels - cursor.channelIndex,
    rows: newPattern ? Infinity : (pattern?.length ?? 0) - cursor.rowIndex,
  }, activeSongCapabilities());
  if (refusal) { notify.warning(refusal); return null; }

  const instruments = useInstrumentStore.getState().instruments;
  const limit = sampleSlotLimitNow();
  const plan = planInstruments(entry, instruments, { nextId: findNextId, freeSampleSlots: limit === null ? null : freeSampleSlots(instruments, limit) });
  if ('refusal' in plan) { notify.warning(plan.refusal); return null; }

  const cells = remapCells(entry, plan.map);
  tracker.multiPatternEdit(label, (state) => {
    let target = state.patterns[tracker.currentPatternIndex];
    let ch0 = cursor.channelIndex;
    let row0 = cursor.rowIndex;
    if (newPattern) {
      target = { ...createEmptyPattern(entry.rows, songChannels), name: entry.name };
      state.patterns.push(target);
      state.patternOrder.push(state.patterns.length - 1);
      target = state.patterns[state.patterns.length - 1];
      ch0 = 0;
      row0 = 0;
    }
    cells.forEach((rows, c) => rows.forEach((cell, r) => { target.channels[ch0 + c].rows[row0 + r] = cell; }));
  }, plan.changes);
  return useHistoryStore.getState().undoStack.at(-1)?.id ?? null;
}

export const usePatternLibraryStore = create<PatternLibraryState>((set, get) => ({
  entries: [],
  loaded: false,
  panelOpen: false,
  preview: null,

  setPanelOpen: (open) => {
    if (!open) get().stopPreview();
    set({ panelOpen: open });
    if (open && !get().loaded) void get().load();
  },

  load: () => readStoredPatterns().then((entries) => set({ entries, loaded: true })).catch(failed('The pattern library could not be read')),

  saveCurrent: async (name, kind) => {
    const tracker = useTrackerStore.getState();
    const pattern = tracker.patterns[tracker.currentPatternIndex];
    if (!pattern) return null;
    const entry = buildLibraryPattern(pattern, useCursorStore.getState().selection, useInstrumentStore.getState().instruments, {
      id: crypto.randomUUID(), name: name.trim() || pattern.name || 'Pattern', kind, createdAt: Date.now(),
      from: useProjectStore.getState().metadata.name,
    });
    try { await storePatterns([entry]); } catch (err) { failed('The pattern was not saved')(err); return null; }
    set((s) => ({ entries: [entry, ...s.entries] }));
    return entry;
  },

  insert: (id, mode) => {
    const entry = get().entries.find((e) => e.id === id);
    if (!entry) return false;
    get().stopPreview();
    const done = insertIntoSong(entry, mode, `Insert "${entry.name}" from the library`) !== null;
    if (done) notify.success(mode === 'new-pattern' ? `"${entry.name}" added as a new pattern at the end of the song` : `"${entry.name}" pasted at the cursor`);
    return done;
  },

  rename: async (id, name) => {
    const entry = get().entries.find((e) => e.id === id);
    if (!entry || !name.trim() || name.trim() === entry.name) return;
    const renamed = { ...entry, name: name.trim() };
    await storePatterns([renamed]).then(() => set((s) => ({ entries: s.entries.map((e) => (e.id === id ? renamed : e)) })), failed('The pattern was not renamed'));
  },

  setKind: async (id, kind) => {
    const entry = get().entries.find((e) => e.id === id);
    if (!entry || kind === entry.kind) return;
    const changed = { ...entry, kind };
    await storePatterns([changed]).then(() => set((s) => ({ entries: s.entries.map((e) => (e.id === id ? changed : e)) })), failed('The kind was not changed'));
  },

  remove: async (id) => {
    const entry = get().entries.find((e) => e.id === id);
    if (!entry) return;
    if (get().preview?.id === id) get().stopPreview();
    try { await removeStoredPattern(id); } catch (err) { failed('The pattern was not deleted')(err); return; }
    set((s) => ({ entries: s.entries.filter((e) => e.id !== id) }));
    useNotificationStore.getState().addNotification({
      type: 'info', message: `Deleted "${entry.name}" from the library`, duration: 8000,
      action: { label: 'Undo', run: () => {
        void storePatterns([entry]).then(
          () => set((s) => ({ entries: [...s.entries, entry].sort((x, y) => y.createdAt - x.createdAt) })),
          failed('The pattern was not restored'),
        );
      } },
    });
  },

  // The preview is the song's own pattern playback: the entry goes in as a pattern, plays looped,
  // and stopping takes that step out again. No second player.
  startPreview: (id) => {
    get().stopPreview();
    const entry = get().entries.find((e) => e.id === id);
    const play = useFT2ToolbarActions.getState().playPattern;
    if (!entry || !play) return;
    if (useTransportStore.getState().isPlaying) { notify.warning('Stop the song before you preview a library pattern.'); return; }
    const patternIndex = useTrackerStore.getState().currentPatternIndex;
    const actionId = insertIntoSong(entry, 'new-pattern', `Preview "${entry.name}"`);
    if (!actionId) return;
    useTrackerStore.getState().setCurrentPattern(useTrackerStore.getState().patterns.length - 1);
    set({ preview: { id, actionId, patternIndex } });
    play();
  },

  stopPreview: () => {
    const preview = get().preview;
    if (!preview) return;
    set({ preview: null });
    // Play Song is the transport's stop while anything plays (FT2Toolbar).
    if (useTransportStore.getState().isPlaying) useFT2ToolbarActions.getState().playSong?.();
    // Only when the preview is still the newest step: an edit made meanwhile stays the user's to undo.
    if (useHistoryStore.getState().undoStack.at(-1)?.id === preview.actionId) {
      useTrackerStore.getState().undoEdit();
      useHistoryStore.setState((s) => ({ redoStack: s.redoStack.filter((a) => a.id !== preview.actionId) }));
    }
    const tracker = useTrackerStore.getState();
    tracker.setCurrentPattern(Math.min(preview.patternIndex, tracker.patterns.length - 1));
  },

  exportBundle: (ids, filename = 'pattern-library') => {
    const picked = get().entries.filter((e) => ids.includes(e.id));
    if (picked.length === 0) { notify.warning('Choose at least one library pattern to export.'); return; }
    saveAs(new Blob([bundleToJson(picked)], { type: 'application/json' }), `${filename}${BUNDLE_EXTENSION}`);
  },

  importBundle: async (file) => {
    // Fully checked before the first write; the write is one transaction.
    const patterns = parseBundle(await file.text()).map((p) => ({ ...p, id: crypto.randomUUID() }));
    await storePatterns(patterns);
    if (get().loaded) set((s) => ({ entries: [...patterns, ...s.entries].sort((a, b) => b.createdAt - a.createdAt) }));
    return patterns.length;
  },
}));
