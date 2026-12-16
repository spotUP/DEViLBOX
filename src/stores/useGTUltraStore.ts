/**
 * GTUltra Store — Zustand store for GoatTracker Ultra tracker state.
 *
 * Manages cursor position, editor state, and provides accessors that
 * read pattern/instrument/table data directly from WASM heap memory
 * (zero-copy via HEAPU8 views when running in main thread for reads).
 *
 * The WASM engine runs in an AudioWorklet, so all mutations go through
 * postMessage. This store tracks the UI-side state and receives position
 * updates from the worklet.
 */

import { create } from 'zustand';
import type { GTUltraEngine } from '../engine/gtultra/GTUltraEngine';
import { resolveOrderPattern } from '../components/gtultra/gtuAdapter';
import type { InstrumentConfig } from '../types/instrument/defaults';
import type { GTUltraConfig } from '../types/instrument/exotic';

// --- GoatTracker data structures ---

export interface GTPatternCell {
  note: number;       // 0=empty, 1-95=note, 0xFE=keyoff, 0xFF=keyon
  instrument: number; // 0=no change, 1-63=instrument
  command: number;    // 0-255 command byte
  data: number;       // 0-255 command parameter
}

export interface GTInstrument {
  ad: number;         // Attack/Decay (ADSR high byte)
  sr: number;         // Sustain/Release (ADSR low byte)
  vibdelay: number;
  gatetimer: number;
  firstwave: number;
  name: string;
  tablePointers: number[]; // [wave, pulse, filter, speed]
}

export interface GTEditorCursor {
  channel: number;    // 0-5
  row: number;        // 0-127
  column: number;     // 0=note, 1=instrument, 2=command, 3=data
  digit: number;      // 0 or 1 (for hex editing)
}

export interface GTSelection {
  active: boolean;
  startChannel: number;
  startRow: number;
  endChannel: number;
  endRow: number;
}

export interface GTPlaybackPosition {
  row: number;
  position: number;  // alias for songPos (order list position)
  songPos: number;
  /** Packed table positions per voice: wave | (pulse << 8) | (filter << 16) */
  tablePositions?: number[];
}

export interface GTInstrumentView {
  ad: number;
  sr: number;
  vibdelay: number;
  gatetimer: number;
  firstwave: number;
  name: string;
  wavePtr: number;
  pulsePtr: number;
  filterPtr: number;
  speedPtr: number;
}

export interface GTTableData {
  left: Uint8Array;   // 255 entries
  right: Uint8Array;  // 255 entries
}

export type GTEditMode = 'pattern' | 'instrument' | 'table' | 'order' | 'songname';
export type GTSidModel = 0 | 1; // 0=6581, 1=8580
/** Sound chip core of the song: 'sid' = reSID, 'sid3' = Furnace SID3, 'devilsid' = DevilSID. Per song, new songs start on 'sid'. */
export type GTChipEngine = 'sid' | 'sid3' | 'devilsid';
/** WASM engine numbers (gt_set_engine, .sng block 0x9d). */
const CHIP_ENGINE_IDS: readonly GTChipEngine[] = ['sid', 'sid3', 'devilsid'];
export const chipEngineId = (chip: GTChipEngine): 0 | 1 | 2 => CHIP_ENGINE_IDS.indexOf(chip) as 0 | 1 | 2;
export const chipEngineFromId = (id: number): GTChipEngine => CHIP_ENGINE_IDS[id] ?? 'sid';
export type GTViewMode = 'pro' | 'studio' | 'daw'; // Pro = hex editor, Studio = visual, DAW = modern DAW UI

export interface GTUltraState {
  // Engine reference
  engine: GTUltraEngine | null;
  /** Song data queued before engine was ready — consumed on init */
  pendingSongData: Uint8Array | null;

  // Editor mode
  editMode: GTEditMode;
  viewMode: GTViewMode;
  activeTable: number; // 0=wave, 1=pulse, 2=filter, 3=speed

  // Cursor
  cursor: GTEditorCursor;
  selection: GTSelection;

  // Song info
  songName: string;
  /** Bumped when a song load puts the SID 303 voice knobs back to center (sid303KnobAdapter), so the panel remounts */
  sid303VoiceResets: number;
  songAuthor: string;
  /** Copyright info string; holds the "8580" chip tag (sngChipTag). */
  songCopyright: string;

  // Song state
  currentPattern: number; // per-channel patterns are in orderlist
  patternLength: number;  // rows per pattern (default 0x3F = 63)
  currentInstrument: number; // 1-63

  // Playback
  playing: boolean;
  followPlay: boolean;
  playbackPos: GTPlaybackPosition;

  // SID configuration
  sidModel: GTSidModel;
  /** Player calls per frame (GoatTracker speed multiplier): 1, 2, 4 ...; 0 = 25 Hz. Saved in the .sng, used by the .sid export. */
  multiplier: number;
  sidCount: 1 | 2;
  chipEngine: GTChipEngine;

  // Edit settings
  recordMode: boolean;
  keyHelpOpen: boolean;
  clipboardInstrument: number; // for instrument copy/paste
  mutedChannels: Set<number>;  // muted channel indices
  orderClipboard: Uint8Array | null; // for order list track copy/paste
  autoAdvanceMode: 'note' | 'all' | 'off'; // advance mode after entry

  // Instrument data (read from WASM or default)
  instrumentData: GTInstrumentView[];

  // Order data per channel (array of arrays)
  orderData: Uint8Array[];

  // Table data (wave/pulse/filter/speed)
  tableData: Record<string, GTTableData>;

  /** Sound Designer: show the raw table bytes and instrument bytes under the visual editor */
  designerShowBytes: boolean;

  // Pattern data cache (pattern# → {length, data})
  patternData: Map<number, { length: number; data: Uint8Array }>;

  // SID register snapshots (per SID chip)
  sidRegisters: Uint8Array[];
  /** Flat SID 303 knob commands per SID chip during playback (gt_get_knob_commands): 4 blocks of 10, [0] = instrument
   *  running the live envelope (-1 none), [1..9] = knob command values (-1 = the set's own knob). Null before the first poll. */
  sid303KnobCommands: Int32Array | null;

  // Order list cursor
  orderCursor: number;
  orderChannelCol: number;
  // Table cursor
  tableCursor: number;

  // DAW mode state
  dawBottomPanel: 'mixer' | 'tables' | 'monitor' | 'presets' | 'clips' | 'steps' | 'scope';
  dawSidebarOpen: boolean;
  dawSelectedChannel: number;
  dawSelectedPattern: number;
  dawZoomX: number;
  dawZoomY: number;
  dawGridSnap: 1 | 2 | 4 | 8 | 16;
  dawSelection: { startRow: number; endRow: number; startNote: number; endNote: number } | null;
  dawClipboard: Array<{ relRow: number; note: number; instrument: number }>;

  // Actions
  setEngine: (engine: GTUltraEngine | null) => void;
  setPendingSongData: (data: Uint8Array | null) => void;
  setEditMode: (mode: GTEditMode) => void;
  setViewMode: (mode: GTViewMode) => void;
  setActiveTable: (table: number) => void;
  setCursor: (patch: Partial<GTEditorCursor>) => void;
  moveCursor: (dir: 'up' | 'down' | 'left' | 'right') => void;
  setSelection: (sel: Partial<GTSelection>) => void;
  clearSelection: () => void;
  setCurrentInstrument: (num: number) => void;
  setPatternLength: (len: number) => void;
  setSidModel: (model: GTSidModel) => void;
  setChipEngine: (chipEngine: GTChipEngine) => void;
  setSidCount: (count: 1 | 2) => void;
  setPlaying: (playing: boolean) => void;
  setFollowPlay: (follow: boolean) => void;
  updatePlaybackPos: (pos: Partial<GTPlaybackPosition>) => void;
  setRecordMode: (record: boolean) => void;
  setKeyHelpOpen: (open: boolean) => void;
  setDesignerShowBytes: (show: boolean) => void;
  setClipboardInstrument: (inst: number) => void;
  toggleChannelMute: (ch: number) => void;
  /** Replace the muted set from a mask (bit c = channel c muted) and hand it to the engine. */
  setMutedMask: (mask: number) => void;
  /** Mute every other channel; soloing the only unmuted channel again unmutes all. */
  soloChannel: (ch: number) => void;
  setOrderClipboard: (data: Uint8Array | null) => void;
  cycleAutoAdvanceMode: () => void;
  setOrderCursor: (idx: number) => void;
  setOrderChannelCol: (col: number) => void;
  setTableCursor: (idx: number) => void;
  // DAW mode actions
  setDawBottomPanel: (panel: GTUltraState['dawBottomPanel']) => void;
  setDawSidebarOpen: (open: boolean) => void;
  setDawSelectedChannel: (ch: number) => void;
  setDawSelectedPattern: (pat: number) => void;
  setDawZoom: (x: number, y: number) => void;
  setDawGridSnap: (snap: GTUltraState['dawGridSnap']) => void;
  setDawSelection: (sel: GTUltraState['dawSelection']) => void;
  setDawClipboard: (data: GTUltraState['dawClipboard']) => void;
  setSongName: (name: string) => void;
  setSongAuthor: (author: string) => void;
  setSongCopyright: (copyright: string) => void;

  // Data update actions (from WASM)
  updatePatternData: (pattern: number, length: number, data: Uint8Array) => void;
  updateOrderData: (channel: number, data: Uint8Array) => void;
  updateInstrumentData: (instrument: number, data: Uint8Array) => void;
  updateTableData: (tableType: number, left: Uint8Array, right: Uint8Array) => void;
  updateSidRegisters: (sidIdx: number, data: Uint8Array) => void;
  setSid303KnobCommands: (data: Int32Array | null) => void;

  // Request data refresh from WASM engine
  /** Request pattern `pattern` after an edit; its echo is marked as an edit (takePatternEdit). */
  refreshPatternData: (pattern: number) => void;
  refreshAllPatterns: (numPatterns: number) => void;
  refreshAllOrders: () => void;
  refreshAllInstruments: () => void;
  refreshAllTables: () => void;
  refreshSidRegisters: () => void;
  refreshSongInfo: () => void;

  // Build InstrumentConfig[] from loaded GT instrument data
  buildInstrumentConfigs: () => InstrumentConfig[];
}

// Column navigation order within a channel
/** Engine mute mask: bit c = channel c muted (gt_set_mute_mask). */
export const muteMaskOf = (muted: Set<number>): number => {
  let mask = 0;
  for (const c of muted) mask |= 1 << c;
  return mask;
};

const COLUMNS_PER_CHANNEL = 4; // note, instrument, command, data
const MAX_PATTERN_ROWS = 128;

// Default instrument data
const defaultInstruments: GTInstrumentView[] = Array.from({ length: 64 }, () => ({
  ad: 0x00, sr: 0x00, vibdelay: 0, gatetimer: 0, firstwave: 0,
  name: '',
  wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0,
}));

// Default empty table
const emptyTable = (): GTTableData => ({
  left: new Uint8Array(255),
  right: new Uint8Array(255),
});

/**
 * Last row index of the GT pattern the cursor channel plays at the current order position.
 * patternLength mirrors it, so the cursor wrap and block operations follow the song's real pattern
 * length (a loaded 32-row pattern wraps at row 31, not the 0x3F default).
 */
export function gtLastRow(s: Pick<GTUltraState, 'orderData' | 'patternData' | 'cursor' | 'playbackPos' | 'patternLength'>): number {
  const len = s.patternData.get(resolveOrderPattern(s.orderData[s.cursor.channel], s.playbackPos.position))?.length;
  return len ? len - 1 : s.patternLength;
}

/** Row the GT editor shows: the playing row during playback, else the cursor row. */
export function gtDisplayRow(s: Pick<GTUltraState, 'playing' | 'playbackPos' | 'cursor'>): number {
  return s.playing ? s.playbackPos.row : s.cursor.row;
}

/** Patterns requested after an edit (refreshPatternData), not by a song load (refreshAllPatterns). */
const editedPatterns = new Set<number>();
/** True once for the engine echo of an edited pattern. */
export const takePatternEdit = (pattern: number): boolean => editedPatterns.delete(pattern);

export const useGTUltraStore = create<GTUltraState>()((set, get) => ({
  // Engine
  engine: null,
  pendingSongData: null,

  // Editor mode
  editMode: 'pattern',
  viewMode: 'pro',
  activeTable: 0,

  // Cursor
  cursor: { channel: 0, row: 0, column: 0, digit: 0 },
  selection: { active: false, startChannel: 0, startRow: 0, endChannel: 0, endRow: 0 },

  // Song info
  songName: '',
  sid303VoiceResets: 0,
  songAuthor: '',
  songCopyright: '',

  // Song state
  currentPattern: 0,
  patternLength: 0x3F,
  currentInstrument: 1,

  // Playback
  playing: false,
  followPlay: true,
  playbackPos: { row: 0, position: 0, songPos: 0 },

  // SID config
  sidModel: 0,
  multiplier: 1,
  sidCount: 1,
  chipEngine: 'sid',

  // Edit settings
  recordMode: false,
  keyHelpOpen: false,
  clipboardInstrument: 0,
  mutedChannels: new Set<number>(),
  orderClipboard: null,
  autoAdvanceMode: 'all' as const,

  // Data
  instrumentData: defaultInstruments,
  orderData: Array.from({ length: 6 }, () => {
    const d = new Uint8Array(256);
    d[0] = 0x00; d[1] = 0xFF; // pattern 00, then end
    return d;
  }),
  tableData: {
    wave: emptyTable(),
    pulse: emptyTable(),
    filter: emptyTable(),
    speed: emptyTable(),
  },
  designerShowBytes: false,
  patternData: new Map(),
  sidRegisters: [new Uint8Array(25), new Uint8Array(25)],
  sid303KnobCommands: null,
  orderCursor: 0,
  orderChannelCol: 0,
  tableCursor: 0,

  // DAW mode defaults
  dawBottomPanel: 'mixer',
  dawSidebarOpen: true,
  dawSelectedChannel: 0,
  dawSelectedPattern: 0,
  dawZoomX: 16,
  dawZoomY: 8,
  dawGridSnap: 1,
  dawSelection: null,
  dawClipboard: [],

  // --- Actions ---

  setEngine: (engine) => {
    set({ engine });
    if (engine) engine.setMuteMask(muteMaskOf(get().mutedChannels));
  },
  setPendingSongData: (data) => set({ pendingSongData: data }),
  setEditMode: (editMode) => set({ editMode }),
  setViewMode: (viewMode) => set({ viewMode }),
  setActiveTable: (activeTable) => set({ activeTable }),

  // Cursor channel and play position pick the pattern, so both refresh patternLength (gtLastRow).
  setCursor: (patch) => set((s) => {
    const cursor = { ...s.cursor, ...patch };
    return { cursor, patternLength: gtLastRow({ ...s, cursor }) };
  }),

  moveCursor: (dir) => set((s) => {
    const { cursor, sidCount } = s;
    const patternLength = gtLastRow(s);
    const maxCh = sidCount * 3;
    const c = { ...cursor };

    switch (dir) {
      case 'up':
        c.row = c.row > 0 ? c.row - 1 : patternLength;
        break;
      case 'down':
        c.row = c.row < patternLength ? c.row + 1 : 0;
        break;
      case 'left':
        if (c.digit > 0) {
          c.digit--;
        } else if (c.column > 0) {
          c.column--;
          c.digit = c.column === 0 ? 0 : 1; // note has 0 digits, others have 2 hex digits
        } else if (c.channel > 0) {
          c.channel--;
          c.column = COLUMNS_PER_CHANNEL - 1;
          c.digit = 1;
        }
        break;
      case 'right': {
        const maxDigit = c.column === 0 ? 0 : 1;
        if (c.digit < maxDigit) {
          c.digit++;
        } else if (c.column < COLUMNS_PER_CHANNEL - 1) {
          c.column++;
          c.digit = 0;
        } else if (c.channel < maxCh - 1) {
          c.channel++;
          c.column = 0;
          c.digit = 0;
        }
        break;
      }
    }

    return { cursor: c, patternLength: gtLastRow({ ...s, cursor: c }) };
  }),

  setSelection: (sel) => set((s) => ({
    selection: { ...s.selection, ...sel }
  })),

  clearSelection: () => set({
    selection: { active: false, startChannel: 0, startRow: 0, endChannel: 0, endRow: 0 }
  }),

  setCurrentInstrument: (currentInstrument) => set({ currentInstrument: Math.max(1, Math.min(63, currentInstrument)) }),
  setPatternLength: (patternLength) => set({ patternLength: Math.max(1, Math.min(MAX_PATTERN_ROWS - 1, patternLength)) }),

  setSidModel: (sidModel) => {
    const { engine } = get();
    engine?.setSidModel(sidModel);
    set({ sidModel });
  },

  setChipEngine: (chipEngine) => {
    get().engine?.setEngine(chipEngineId(chipEngine));
    set({ chipEngine });
  },

  setSidCount: (sidCount) => {
    const { engine } = get();
    engine?.setSidCount(sidCount);
    set({ sidCount });
  },

  setPlaying: (playing) => set({ playing }),
  setFollowPlay: (followPlay) => set({ followPlay }),
  updatePlaybackPos: (pos) => set((s) => {
    const playbackPos = {
      ...s.playbackPos,
      ...pos,
      // Keep position and songPos in sync
      position: pos.position ?? pos.songPos ?? s.playbackPos.position,
      songPos: pos.songPos ?? pos.position ?? s.playbackPos.songPos,
    };
    return { playbackPos, patternLength: gtLastRow({ ...s, playbackPos }) };
  }),
  setRecordMode: (recordMode) => set({ recordMode }),
  setKeyHelpOpen: (keyHelpOpen) => set({ keyHelpOpen }),
  setDesignerShowBytes: (designerShowBytes) => set({ designerShowBytes }),
  setClipboardInstrument: (clipboardInstrument) => set({ clipboardInstrument }),
  toggleChannelMute: (ch) => {
    const mutedChannels = new Set(get().mutedChannels);
    if (mutedChannels.has(ch)) mutedChannels.delete(ch); else mutedChannels.add(ch);
    set({ mutedChannels });
    get().engine?.setMuteMask(muteMaskOf(mutedChannels));
  },
  setMutedMask: (mask) => {
    const mutedChannels = new Set<number>();
    for (let c = 0; c < get().sidCount * 3; c++) if ((mask >> c) & 1) mutedChannels.add(c);
    set({ mutedChannels });
    get().engine?.setMuteMask(muteMaskOf(mutedChannels));
  },
  soloChannel: (ch) => {
    const { mutedChannels: cur, sidCount, engine } = get();
    const total = sidCount * 3;
    const soloed = !cur.has(ch) && cur.size === total - 1;
    const mutedChannels = new Set<number>();
    if (!soloed) for (let c = 0; c < total; c++) if (c !== ch) mutedChannels.add(c);
    set({ mutedChannels });
    engine?.setMuteMask(muteMaskOf(mutedChannels));
  },
  setOrderClipboard: (orderClipboard) => set({ orderClipboard }),
  cycleAutoAdvanceMode: () => set((s) => {
    const modes: Array<'note' | 'all' | 'off'> = ['note', 'all', 'off'];
    const idx = modes.indexOf(s.autoAdvanceMode);
    return { autoAdvanceMode: modes[(idx + 1) % 3] };
  }),
  setOrderCursor: (orderCursor) => set({ orderCursor }),
  setOrderChannelCol: (orderChannelCol: number) => set({ orderChannelCol }),
  setTableCursor: (tableCursor) => set({ tableCursor }),

  // DAW mode actions
  setDawBottomPanel: (dawBottomPanel) => set({ dawBottomPanel }),
  setDawSidebarOpen: (dawSidebarOpen) => set({ dawSidebarOpen }),
  setDawSelectedChannel: (dawSelectedChannel) => set({ dawSelectedChannel }),
  setDawSelectedPattern: (dawSelectedPattern) => set({ dawSelectedPattern }),
  setDawZoom: (dawZoomX, dawZoomY) => set({ dawZoomX, dawZoomY }),
  setDawGridSnap: (dawGridSnap) => set({ dawGridSnap }),
  setDawSelection: (dawSelection) => set({ dawSelection }),
  setDawClipboard: (dawClipboard) => set({ dawClipboard }),

  setSongName: (songName) => set({ songName }),
  setSongAuthor: (songAuthor) => set({ songAuthor }),
  setSongCopyright: (songCopyright) => set({ songCopyright }),

  // --- Data update actions (from WASM) ---

  updatePatternData: (pattern, length, data) => set((s) => {
    const next = new Map(s.patternData);
    next.set(pattern, { length, data });
    return { patternData: next, patternLength: gtLastRow({ ...s, patternData: next }) };
  }),

  updateOrderData: (channel, data) => set((s) => {
    const next = [...s.orderData];
    next[channel] = data;
    return { orderData: next, patternLength: gtLastRow({ ...s, orderData: next }) };
  }),

  updateInstrumentData: (instrument, rawData) => set((s) => {
    const next = [...s.instrumentData];
    // INSTR struct layout (gcommon.h):
    //   ad(1), sr(1), ptr[4](4), vibdelay(1), gatetimer(1), firstwave(1), pan(1), name[16]
    const ad = rawData[0];
    const sr = rawData[1];
    const wavePtr = rawData[2];
    const pulsePtr = rawData[3];
    const filterPtr = rawData[4];
    const speedPtr = rawData[5];
    const vibdelay = rawData[6];
    const gatetimer = rawData[7];
    const firstwave = rawData[8];
    // rawData[9] = pan (not used in UI yet)
    let name = '';
    for (let i = 10; i < 26; i++) {
      if (rawData[i] === 0) break;
      name += String.fromCharCode(rawData[i]);
    }
    next[instrument] = { ad, sr, vibdelay, gatetimer, firstwave, name, wavePtr, pulsePtr, filterPtr, speedPtr };
    return { instrumentData: next };
  }),

  updateTableData: (tableType, left, right) => set((s) => {
    const TABLE_NAMES = ['wave', 'pulse', 'filter', 'speed'];
    const key = TABLE_NAMES[tableType] || 'wave';
    return {
      tableData: {
        ...s.tableData,
        [key]: { left, right },
      },
    };
  }),

  updateSidRegisters: (sidIdx, data) => set((s) => {
    const next = [...s.sidRegisters];
    next[sidIdx] = data;
    return { sidRegisters: next };
  }),
  setSid303KnobCommands: (data) => set({ sid303KnobCommands: data }),

  // --- Request data refresh from WASM engine ---

  refreshPatternData: (pattern) => {
    const engine = get().engine;
    if (!engine) return;
    editedPatterns.add(pattern);
    engine.requestPatternData(pattern);
  },

  refreshAllPatterns: (numPatterns) => {
    const engine = get().engine;
    if (!engine) return;
    for (let p = 0; p < numPatterns; p++) {
      engine.requestPatternData(p);
    }
  },

  refreshAllOrders: () => {
    const engine = get().engine;
    if (!engine) return;
    const maxCh = get().sidCount * 3;
    for (let ch = 0; ch < maxCh; ch++) {
      engine.requestOrderData(ch);
    }
  },

  refreshAllInstruments: () => {
    const engine = get().engine;
    if (!engine) return;
    for (let i = 0; i < 64; i++) {
      engine.requestInstrumentData(i);
    }
  },

  refreshAllTables: () => {
    const engine = get().engine;
    if (!engine) return;
    for (let t = 0; t < 4; t++) {
      engine.requestTableData(t);
    }
  },

  refreshSidRegisters: () => {
    const engine = get().engine;
    if (!engine) return;
    engine.requestSidRegisters(0);
    if (get().sidCount === 2) engine.requestSidRegisters(1);
  },

  refreshSongInfo: () => {
    get().engine?.requestSongInfo();
  },

  buildInstrumentConfigs: () => {
    const { instrumentData } = get();
    const configs: InstrumentConfig[] = [];

    for (let i = 1; i <= 63; i++) {
      const inst = instrumentData[i];
      if (inst && !isGTInstrumentEmpty(inst)) configs.push(gtInstrumentConfig(i, inst));
    }

    return configs;
  },
}));

/** No envelope, waveform, table pointer or real name (GoatTracker's "Instrument N" placeholder counts as none). */
export function isGTInstrumentEmpty(inst: GTInstrumentView): boolean {
  const hasEnvelope = inst.ad !== 0 || inst.sr !== 0;
  // GoatTracker clears an instrument to first wave 0x09 (gate + test bit, ginstr.c), so 0x09 is blank too.
  const hasWave = (inst.firstwave !== 0 && inst.firstwave !== 0x09) || inst.wavePtr !== 0;
  const hasTables = inst.pulsePtr !== 0 || inst.filterPtr !== 0 || inst.speedPtr !== 0;
  const hasName = !!inst.name && inst.name.trim() !== '' && !inst.name.startsWith('Instrument ');
  return !hasEnvelope && !hasWave && !hasTables && !hasName;
}

/** The DEViLBOX instrument-list entry for GoatTracker instrument `id`. */
export function gtInstrumentConfig(id: number, inst: GTInstrumentView): InstrumentConfig {
  return {
    id,
    name: inst.name?.trim() || '',
    type: 'synth',
    synthType: 'GTUltraSynth',
    volume: 0,
    pan: 0,
    effects: [],
    gtUltra: {
      ad: inst.ad,
      sr: inst.sr,
      vibdelay: inst.vibdelay,
      gatetimer: inst.gatetimer,
      firstwave: inst.firstwave,
      name: inst.name || '',
      wavePtr: inst.wavePtr,
      pulsePtr: inst.pulsePtr,
      filterPtr: inst.filterPtr,
      speedPtr: inst.speedPtr,
    },
  };
}

/** Push the changed fields of a GTUltra instrument to the running engine (editor edits; the store write is the caller's). */
export function pushGTUltraInstrument(id: number, config: GTUltraConfig, updates: Partial<GTUltraConfig>): void {
  const engine = useGTUltraStore.getState().engine;
  if (!engine) return;
  if ('ad' in updates) engine.setInstrumentAD(id, config.ad);
  if ('sr' in updates) engine.setInstrumentSR(id, config.sr);
  if ('firstwave' in updates) engine.setInstrumentFirstwave(id, config.firstwave);
  if ('vibdelay' in updates) engine.setInstrumentVibdelay(id, config.vibdelay);
  if ('gatetimer' in updates) engine.setInstrumentGatetimer(id, config.gatetimer);
  if ('wavePtr' in updates) engine.setInstrumentTablePtr(id, 0, config.wavePtr);
  if ('pulsePtr' in updates) engine.setInstrumentTablePtr(id, 1, config.pulsePtr);
  if ('filterPtr' in updates) engine.setInstrumentTablePtr(id, 2, config.filterPtr);
  if ('speedPtr' in updates) engine.setInstrumentTablePtr(id, 3, config.speedPtr);
}
