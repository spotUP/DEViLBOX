/**
 * useCheeseCutterStore — Zustand store for CheeseCutter tracker state.
 *
 * Manages the complete CheeseCutter song state including metadata, sequences,
 * track lists, instrument data, and editor state.
 * CheeseCutterView consumes this store via
 * the shared useCheeseCutterFormatData hook.
 *
 * CheeseCutter is a C64 SID tracker (3 channels, single SID chip).
 * Data lives entirely in this store (parsed from the .ct file at load time).
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Draft } from 'immer';

// ── Sequence row ────────────────────────────────────────────────────────

export interface CCSequenceRow {
  instrument: number;
  tied: boolean;
  note: number;
  command: number;
}

// ── Track list entry ────────────────────────────────────────────────────

export interface CCTrackListEntry {
  transpose: number;
  sequence: number;
  isEnd: boolean;
}

// ── Instrument data ─────────────────────────────────────────────────────

export interface CCInstrument {
  name: string;
  ad: number;
  sr: number;
  wavePtr: number;
  pulsePtr: number;
  filterPtr: number;
  bytes: number[];
}

// ── Table data ──────────────────────────────────────────────────────────

export interface CCWaveTable {
  wave1: Uint8Array;
  wave2: Uint8Array;
}

// ── Editor cursor ───────────────────────────────────────────────────────

export type CCSeqView = 'sequence' | 'tracklist';

export interface CCEditorCursor {
  channel: number;   // 0-2
  row: number;
  column: number;    // 0=note, 1=instrument, 2=command
  digit: number;     // 0 or 1 for hex editing
}

// ── Playback position ───────────────────────────────────────────────────

export interface CCPlaybackPosition {
  row: number;
  songPos: number;
}

// ── Store state ─────────────────────────────────────────────────────────

export interface CheeseCutterState {
  loaded: boolean;
  version: number;
  clock: number;           // 0=PAL, 1=NTSC
  speedMultiplier: number;
  sidModel: number;        // 0=6581, 1=8580
  title: string;
  author: string;
  release: string;
  subtuneCount: number;
  currentSubtune: number;
  subtuneSpeeds: number[];
  highlight: number;
  highlightOffset: number;

  // Pattern data
  sequences: Array<{ rows: CCSequenceRow[] }>;
  trackLists: Array<CCTrackListEntry[]>; // [voice][entry]

  // Instruments
  instruments: CCInstrument[];

  // Tables
  waveTable: CCWaveTable | null;
  pulseTable: Uint8Array | null;
  filterTable: Uint8Array | null;
  commandTable: Uint8Array | null;
  pointerTable: number[];
  sequenceAddrs: number[];
  sourceFile: Uint8Array | null;

  // Editor state
  cursor: CCEditorCursor;
  orderCursor: number;
  // Left sequencer pane shows one view at a time, as the original (F6 sequence, F5/F7 track list)
  seqView: CCSeqView;
  playing: boolean;
  playbackPos: CCPlaybackPosition;
  editStep: number;
  currentOctave: number;
  currentInstrument: number;

  // Undo/redo: whole `sequences` snapshots (immer shares untouched sequences/rows, so
  // restoring one is diffed row-by-row into engine RAM by useCheeseCutterLiveSync).
  undoStack: CheeseCutterState['sequences'][];
  redoStack: CheeseCutterState['sequences'][];
  clipboard: CCSequenceRow[] | null;
  /** Per voice: true = muted (sent to the engine as a mask by useCheeseCutterLiveSync). */
  channelMutes: boolean[];
  /** Per voice: track-list position the original F1 ("play from mark") starts at; Backspace sets it. */
  playbackMark: number[];
  /** Start position for the next engine start (F1/F2/F3); NativeEngineRouting takes it once. */
  pendingPlayStart: CCPlayStart | null;
  /** Original ';' toggle: note entry also writes the active instrument. */
  autoInsertInstrument: boolean;
  /** Original memvalue: last value typed in the instrument/command column (-1 = none); Space re-inserts it. */
  memValue: number;

  // Actions
  loadData: (data: CheeseCutterLoadPayload) => void;
  setCursor: (partial: Partial<CCEditorCursor>) => void;
  setOrderCursor: (pos: number) => void;
  setSeqView: (view: CCSeqView) => void;
  setPlaying: (playing: boolean) => void;
  updatePlaybackPos: (pos: CCPlaybackPosition) => void;
  setCurrentSubtune: (idx: number) => void;
  setEditStep: (step: number) => void;
  setCurrentOctave: (octave: number) => void;
  setCurrentInstrument: (inst: number) => void;
  setSequenceCell: (seqIdx: number, row: number, field: keyof CCSequenceRow, value: number | boolean) => void;
  eraseEvent: (seqIdx: number, row: number) => void;
  deleteRow: (seqIdx: number, row: number) => void;
  insertRow: (seqIdx: number, row: number) => void;
  copyBlock: (seqIdx: number, fromRow: number, toRow: number) => void;
  pasteBlock: (seqIdx: number, atRow: number) => void;
  undo: () => void;
  redo: () => void;
  toggleChannelMute: (ch: number) => void;
  /** Mute every other voice; soloing the only unmuted voice again unmutes all. */
  soloChannel: (ch: number) => void;
  setPlaybackMark: (pos: number) => void;
  requestPlayStart: (start: CCPlayStart) => void;
  /** Returns the pending start and clears it. */
  takePlayStart: () => CCPlayStart | null;
  toggleAutoInsertInstrument: () => void;
  setMemValue: (value: number) => void;
  /** Original ',' key: toggle the tie flag of a row. */
  toggleTie: (seqIdx: number, row: number) => void;
  reset: () => void;
}

/** Player start: per-voice track-list positions and per-voice sequence rows. */
export interface CCPlayStart {
  trk: number[];
  seq: number[];
}

// ── Load payload ────────────────────────────────────────────────────────

export interface CheeseCutterLoadPayload {
  version: number;
  clock: number;
  speedMultiplier: number;
  sidModel: number;
  title: string;
  author: string;
  release: string;
  subtuneCount: number;
  currentSubtune: number;
  subtuneSpeeds: number[];
  highlight: number;
  highlightOffset: number;
  sequences: Array<{ rows: CCSequenceRow[] }>;
  trackLists: Array<CCTrackListEntry[]>;
  instruments: CCInstrument[];
  waveTable: CCWaveTable | null;
  pulseTable: Uint8Array | null;
  filterTable: Uint8Array | null;
  commandTable: Uint8Array | null;
  pointerTable: number[];
  /** C64 address of each sequence's raw rows; absent in snapshots saved before live edit. */
  sequenceAddrs?: number[];
  /** The .ct file as loaded (the native export patches edits into it); absent in older snapshots. */
  sourceFile?: Uint8Array;
}

// ── Initial state ───────────────────────────────────────────────────────

const INITIAL_CURSOR: CCEditorCursor = { channel: 0, row: 0, column: 0, digit: 0 };
const INITIAL_PLAYBACK: CCPlaybackPosition = { row: 0, songPos: 0 };

const EMPTY_ROW: CCSequenceRow = { instrument: -1, tied: false, note: 0, command: 0 };
const MAX_UNDO = 100;
const NO_MUTES = [false, false, false];

// ── Store ───────────────────────────────────────────────────────────────

export const useCheeseCutterStore = create<CheeseCutterState>()(
  immer((set, get) => {
  /** Run a sequence edit, keeping the pre-edit sequences for undo. */
  const edit = (fn: (state: Draft<CheeseCutterState>) => void) => {
    const before = get().sequences;
    set(fn);
    if (get().sequences === before) return; // no-op edit, nothing to undo
    set({ undoStack: [...get().undoStack.slice(-(MAX_UNDO - 1)), before], redoStack: [] });
  };
  return {
    loaded: false,
    version: 0,
    clock: 0,
    speedMultiplier: 1,
    sidModel: 0,
    title: '',
    author: '',
    release: '',
    subtuneCount: 1,
    currentSubtune: 0,
    subtuneSpeeds: [6],
    highlight: 4,
    highlightOffset: 0,

    sequences: [],
    trackLists: [[], [], []],

    instruments: [],

    waveTable: null,
    pulseTable: null,
    filterTable: null,
    commandTable: null,
    pointerTable: [],
    sequenceAddrs: [],
    sourceFile: null,

    cursor: { ...INITIAL_CURSOR },
    orderCursor: 0,
    seqView: 'sequence',
    playing: false,
    playbackPos: { ...INITIAL_PLAYBACK },
    editStep: 1,
    currentOctave: 3,
    currentInstrument: 1,
    undoStack: [],
    redoStack: [],
    clipboard: null,
    channelMutes: [...NO_MUTES],
    playbackMark: [0, 0, 0],
    pendingPlayStart: null,
    autoInsertInstrument: true,
    memValue: -1,

    loadData: (data: CheeseCutterLoadPayload) =>
      set((state) => {
        state.loaded = true;
        state.version = data.version;
        state.clock = data.clock;
        state.speedMultiplier = data.speedMultiplier;
        state.sidModel = data.sidModel;
        state.title = data.title;
        state.author = data.author;
        state.release = data.release;
        state.subtuneCount = data.subtuneCount;
        state.currentSubtune = data.currentSubtune;
        state.subtuneSpeeds = data.subtuneSpeeds;
        state.highlight = data.highlight;
        state.highlightOffset = data.highlightOffset;
        state.sequences = data.sequences;
        state.trackLists = data.trackLists;
        state.instruments = data.instruments;
        state.waveTable = data.waveTable;
        state.pulseTable = data.pulseTable;
        state.filterTable = data.filterTable;
        state.commandTable = data.commandTable;
        state.pointerTable = data.pointerTable;
        state.sequenceAddrs = data.sequenceAddrs ?? [];
        state.sourceFile = data.sourceFile ?? null;
        state.cursor = { ...INITIAL_CURSOR };
        state.orderCursor = 0;
        state.playing = false;
        state.playbackPos = { ...INITIAL_PLAYBACK };
        state.undoStack = [];
        state.redoStack = [];
        state.channelMutes = [...NO_MUTES];
      }),

    setCursor: (partial: Partial<CCEditorCursor>) =>
      set((state) => {
        if (partial.channel !== undefined) state.cursor.channel = partial.channel;
        if (partial.row !== undefined) state.cursor.row = partial.row;
        if (partial.column !== undefined) state.cursor.column = partial.column;
        if (partial.digit !== undefined) state.cursor.digit = partial.digit;
      }),

    setOrderCursor: (pos: number) =>
      set((state) => {
        state.orderCursor = pos;
      }),

    setSeqView: (view: CCSeqView) =>
      set((state) => {
        state.seqView = view;
      }),

    setPlaying: (playing: boolean) =>
      set((state) => {
        state.playing = playing;
      }),

    updatePlaybackPos: (pos: CCPlaybackPosition) =>
      set((state) => {
        state.playbackPos.row = pos.row;
        state.playbackPos.songPos = pos.songPos;
      }),

    setCurrentSubtune: (idx: number) =>
      set((state) => {
        if (idx >= 0 && idx < state.subtuneCount) {
          state.currentSubtune = idx;
        }
      }),

    setEditStep: (step: number) =>
      set((state) => {
        state.editStep = Math.max(0, Math.min(16, step));
      }),

    setCurrentOctave: (octave: number) =>
      set((state) => {
        state.currentOctave = Math.max(0, Math.min(6, octave)); // original range 0..6
      }),

    setCurrentInstrument: (inst: number) =>
      set((state) => {
        state.currentInstrument = Math.max(0, Math.min(0x3F, inst));
      }),

    setSequenceCell: (seqIdx: number, row: number, field: keyof CCSequenceRow, value: number | boolean) =>
      edit((state) => {
        const seq = state.sequences[seqIdx];
        if (!seq || row < 0 || row >= seq.rows.length) return;
        (seq.rows[row] as Record<string, number | boolean>)[field] = value;
      }),

    setPlaybackMark: (pos: number) =>
      set((state) => {
        state.playbackMark = [pos, pos, pos];
      }),

    requestPlayStart: (start: CCPlayStart) =>
      set((state) => {
        state.pendingPlayStart = start;
      }),

    takePlayStart: () => {
      const start = get().pendingPlayStart;
      if (start) set((state) => { state.pendingPlayStart = null; });
      return start;
    },

    toggleAutoInsertInstrument: () =>
      set((state) => {
        state.autoInsertInstrument = !state.autoInsertInstrument;
      }),

    setMemValue: (value: number) =>
      set((state) => {
        state.memValue = value;
      }),

    toggleTie: (seqIdx: number, row: number) =>
      edit((state) => {
        const r = state.sequences[seqIdx]?.rows[row];
        if (r) r.tied = !r.tied;
      }),

    eraseEvent: (seqIdx: number, row: number) =>
      edit((state) => {
        const seq = state.sequences[seqIdx];
        if (!seq || row < 0 || row >= seq.rows.length) return;
        seq.rows[row] = { ...EMPTY_ROW };
      }),

    deleteRow: (seqIdx: number, row: number) =>
      edit((state) => {
        const seq = state.sequences[seqIdx];
        if (!seq || row < 0 || row >= seq.rows.length || seq.rows.length <= 1) return;
        seq.rows.splice(row, 1);
      }),

    insertRow: (seqIdx: number, row: number) =>
      edit((state) => {
        const seq = state.sequences[seqIdx];
        if (!seq || row < 0) return;
        seq.rows.splice(row, 0, { ...EMPTY_ROW });
      }),

    copyBlock: (seqIdx: number, fromRow: number, toRow: number) => {
      const seq = get().sequences[seqIdx];
      if (!seq) return;
      const from = Math.max(0, Math.min(fromRow, toRow));
      const to = Math.min(seq.rows.length - 1, Math.max(fromRow, toRow));
      set({ clipboard: seq.rows.slice(from, to + 1).map((r) => ({ ...r })) });
    },

    // Overwrite from atRow, clipped at the sequence end: growing it in place could run into
    // the next sequence's bytes in engine RAM (ccSequenceWrites would then skip the write).
    pasteBlock: (seqIdx: number, atRow: number) =>
      edit((state) => {
        const seq = state.sequences[seqIdx];
        const clip = state.clipboard;
        if (!seq || !clip || atRow < 0) return;
        for (let i = 0; i < clip.length && atRow + i < seq.rows.length; i++) seq.rows[atRow + i] = { ...clip[i] };
      }),

    undo: () => {
      const s = get();
      if (s.undoStack.length === 0) return;
      set({ sequences: s.undoStack[s.undoStack.length - 1], undoStack: s.undoStack.slice(0, -1), redoStack: [...s.redoStack, s.sequences] });
    },

    redo: () => {
      const s = get();
      if (s.redoStack.length === 0) return;
      set({ sequences: s.redoStack[s.redoStack.length - 1], redoStack: s.redoStack.slice(0, -1), undoStack: [...s.undoStack, s.sequences] });
    },

    toggleChannelMute: (ch: number) =>
      set((state) => {
        if (ch >= 0 && ch < state.channelMutes.length) state.channelMutes[ch] = !state.channelMutes[ch];
      }),

    soloChannel: (ch: number) =>
      set((state) => {
        const soloed = state.channelMutes.every((m, i) => m === (i !== ch));
        state.channelMutes = state.channelMutes.map((_, i) => !soloed && i !== ch);
      }),

    reset: () =>
      set((state) => {
        state.loaded = false;
        state.version = 0;
        state.clock = 0;
        state.speedMultiplier = 1;
        state.sidModel = 0;
        state.title = '';
        state.author = '';
        state.release = '';
        state.subtuneCount = 1;
        state.currentSubtune = 0;
        state.subtuneSpeeds = [6];
        state.highlight = 4;
        state.highlightOffset = 0;
        state.sequences = [];
        state.trackLists = [[], [], []];
        state.instruments = [];
        state.waveTable = null;
        state.pulseTable = null;
        state.filterTable = null;
        state.commandTable = null;
        state.sequenceAddrs = [];
        state.sourceFile = null;
        state.cursor = { ...INITIAL_CURSOR };
        state.orderCursor = 0;
        state.playing = false;
        state.playbackPos = { ...INITIAL_PLAYBACK };
        state.editStep = 1;
        state.currentOctave = 3;
        state.currentInstrument = 1;
        state.undoStack = [];
        state.redoStack = [];
        state.clipboard = null;
        state.channelMutes = [...NO_MUTES];
      }),
  };
  }),
);

/** The loaded song as the load payload again - edits included - for a save (the inverse of loadData). */
export function cheeseCutterPayloadOf(s: CheeseCutterState): CheeseCutterLoadPayload {
  return {
    version: s.version, clock: s.clock, speedMultiplier: s.speedMultiplier, sidModel: s.sidModel,
    title: s.title, author: s.author, release: s.release,
    subtuneCount: s.subtuneCount, currentSubtune: s.currentSubtune, subtuneSpeeds: s.subtuneSpeeds,
    highlight: s.highlight, highlightOffset: s.highlightOffset,
    sequences: s.sequences, trackLists: s.trackLists, instruments: s.instruments,
    waveTable: s.waveTable, pulseTable: s.pulseTable, filterTable: s.filterTable, commandTable: s.commandTable,
    pointerTable: s.pointerTable, sequenceAddrs: s.sequenceAddrs, sourceFile: s.sourceFile ?? undefined,
  };
}
