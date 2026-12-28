/**
 * History Store - Undo/Redo system for tracker edits
 * Tracks all pattern modifications with action types and state snapshots
 */

import type { InstrumentModulators } from '@typedefs/instrument/modulators';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Pattern, InstrumentConfig, CursorPosition } from '@typedefs';
import { songCurves, type AutomationCurve } from '@typedefs/automation';
import type { KlysNativeData } from '@/types/tracker';
// Through the storeAccess leaf: importing useCursorStore would pull TrackerReplayer into the store import cycle.
import { getCursorStoreRef } from './storeAccess';

function currentCursor(): CursorPosition | undefined {
  try { return { ...(getCursorStoreRef().getState() as { cursor: CursorPosition }).cursor }; }
  catch { return undefined; } // cursor store not loaded yet (store-only tests)
}

export type ActionType =
  | 'EDIT_CELL'
  | 'INSTRUMENT_MODULATORS'
  | 'INSTRUMENT_KIT'
  | 'AMIGA_HYBRID_SONG'
  | 'PASTE_BLOCK'
  | 'DELETE_BLOCK'
  | 'CUT_BLOCK'
  | 'TRANSPOSE_BLOCK'
  | 'AMPLIFY_BLOCK'
  | 'INTERPOLATE_BLOCK'
  | 'CLEAR_CELL'
  | 'CLEAR_ROW'
  | 'CLEAR_CHANNEL'
  | 'CLEAR_PATTERN'
  | 'INSERT_ROW'
  | 'DELETE_ROW'
  | 'RESIZE_PATTERN'
  | 'CUT_SELECTION'
  | 'PASTE'
  | 'PASTE_MIX'
  | 'PASTE_FLOOD'
  | 'PASTE_PUSH_FORWARD'
  | 'SWAP_SELECTION'
  | 'CUT_TRACK'
  | 'PASTE_TRACK'
  | 'CUT_PATTERN'
  | 'PASTE_PATTERN'
  | 'READ_MACRO'
  | 'TRANSPOSE'
  | 'INTERPOLATE'
  | 'HUMANIZE'
  | 'STRUM'
  | 'LEGATO'
  | 'SCALE_VOLUME'
  | 'FADE_VOLUME'
  | 'AMPLIFY'
  | 'SWAP_CHANNELS'
  | 'JOIN_PATTERNS'
  | 'CUT_COMMANDS'
  | 'PASTE_COMMANDS'
  | 'KILL_TO_END'
  | 'KILL_TO_START'
  | 'REVERSE_BLOCK'
  | 'DOUBLE_BLOCK'
  | 'HALVE_BLOCK'
  | 'BULK_BLOCK_EDIT'
  | 'AUTOMATION_EDIT'
  | 'TRACK_STATE';

/**
 * One pattern an action changed. `before: null` means the action appended this
 * pattern (undo removes it again); appended patterns sit at the end of the list.
 */
export interface PatternChange {
  patternIndex: number;
  before: Pattern | null;
  after: Pattern;
}

/** One instrument an action changed. `before: null` means the action added it (undo removes it again). */
export interface InstrumentChange {
  id: number;
  before: InstrumentConfig | null;
  after: InstrumentConfig;
}

/**
 * One undo step: every pattern it changed and, when it changed the song order,
 * the order before and after. Undo and redo restore these exact indices, never
 * whatever pattern happens to be on screen (useTrackerStore.undoEdit/redoEdit).
 */
export interface HistoryAction {
  id: string;
  type: ActionType;
  timestamp: number;
  description: string;
  changes: PatternChange[];
  order?: { before: number[]; after: number[] };
  /** The order edit in the format's own song data, for a format whose grid is drawn from it. */
  nativeOrder?: NativeOrderChange;
  instruments?: InstrumentChange[];
  /** The song tempo in BPM, when the step changed it with its instruments. */
  tempo?: { before: number; after: number };
  /** Edit cursor when the step was recorded; undo and redo put it back (Furnace restores the cursor with the undo step). */
  cursor?: CursorPosition;
  /** Set by a gesture (a knob turn): later pushes with the same key amend this step instead of adding one. */
  coalesceKey?: string;
  /** Automation curves before and after (one sweep insert); undo and redo restore the whole list. */
  curves?: { before: AutomationCurve[]; after: AutomationCurve[] };
  /** A ProTrekkr TRACK STATE toggle (track on/off at one song position); undo and redo resend it to the replayer. */
  trackState?: { position: number; track: number; before: boolean; after: boolean };
  /** An edit of one instrument's macros and modulators; its knobs are no part of the step. */
  modulators?: { instrumentId: number; before?: InstrumentModulators; after?: InstrumentModulators };
  /** An edit of the effects or settings of an Amiga Hybrid song: its two blocks before and after. */
  hybridSong?: { before: HybridSongState; after: HybridSongState };
  /** Patterns split, joined or moved; `order` holds the song order of the same step. */
  patternList?: PatternListChange;
  /**
   * The other person of a session edited patterns, or the curves or instrument of this step, since it was recorded: undo
   * and redo merge instead of writing the snapshots back. 'list': the pattern list or the order changed too, so recorded numbers no longer fit.
   */
  peerEdited?: 'cells' | 'list';
}

/**
 * The pattern list before and after an edit that shifts patterns to other numbers. A number is the index of the same,
 * unchanged pattern in the other list, so undo keeps what was edited there since. `from[i]`: the position order entry i
 * had before the edit; `back[i]`: the position it has after it.
 */
export interface PatternListChange {
  before: Array<number | Pattern>;
  after: Array<number | Pattern>;
  from: number[];
  back: number[];
  /** The pattern on screen before and after the edit. */
  shown: { before: number; after: number };
}

export type KlysOrderFields = Pick<KlysNativeData, 'sequences' | 'songLength' | 'loopPoint'>;

export interface NativeOrderChange {
  /** A klystrack song's sequences; they replace the step's order and patterns. */
  klys?: { before: KlysOrderFields; after: KlysOrderFields };
  /** One row of a Furnace order matrix, inserted or deleted: a value per channel. */
  furnaceRow?: { position: number; values: number[]; inserted: boolean };
}

export interface HybridSongState { effects: number[]; song: number[] }

interface HistoryStore {
  // State
  undoStack: HistoryAction[];
  redoStack: HistoryAction[];
  maxStackSize: number;
  currentActionId: string | null;

  // Actions
  pushAction: (
    type: ActionType,
    description: string,
    patternIndex: number,
    beforeState: Pattern,
    afterState: Pattern
  ) => void;
  /**
   * One undo step spanning several patterns and, optionally, the song order.
   * With a coalesceKey equal to the top step's key the top step is amended: its
   * "before" states stay, its "after" states take the new values (one step per gesture).
   */
  pushMultiAction: (
    type: ActionType,
    description: string,
    changes: PatternChange[],
    order?: { before: number[]; after: number[] },
    instruments?: InstrumentChange[],
    coalesceKey?: string
  ) => void;
  /** Add the format's own side of the order edit to the step just pushed. */
  attachNativeOrder: (nativeOrder: NativeOrderChange) => void;
  /** One undo step for an automation edit: the curve list before and after (store arrays, immutable). */
  pushCurvesAction: (description: string, before: AutomationCurve[], after: AutomationCurve[]) => void;
  /** One undo step for a ProTrekkr TRACK STATE toggle. */
  pushTrackStateAction: (description: string, trackState: NonNullable<HistoryAction['trackState']>) => void;
  /** One undo step for a whole new kit in an instrument. Holds the store's own objects, not copies: a kit has megabytes of samples. */
  pushKitAction: (description: string, instrument: InstrumentChange, tempo?: HistoryAction['tempo']) => void;
  /** One undo step for an edit of macros or modulators. With the top step's coalesceKey it amends that step. */
  pushModulatorsAction: (description: string, modulators: NonNullable<HistoryAction['modulators']>, coalesceKey?: string) => void;
  /** One undo step for an edit of an Amiga Hybrid song's effects or settings. With the top step's coalesceKey it amends that step. */
  pushHybridSongAction: (description: string, hybridSong: NonNullable<HistoryAction['hybridSong']>, coalesceKey?: string) => void;
  /** One undo step for patterns split, joined or moved, with the song order that follows them. */
  pushPatternListAction: (type: ActionType, description: string, patternList: PatternListChange, order: { before: number[]; after: number[] }) => void;
  /** The other person of a session changed patterns (`list`: their list or order), or what the steps in `touched` hold: see HistoryAction.peerEdited. */
  markPeerEdit: (list: boolean, touched?: (step: HistoryAction) => boolean) => void;
  /** Pops the step and returns it; apply it with useTrackerStore.undoEdit, which calls this. */
  undo: () => HistoryAction | null;
  redo: () => HistoryAction | null;
  canUndo: () => boolean;
  canRedo: () => boolean;
  clearHistory: () => void;
  setMaxStackSize: (size: number) => void;

  // Getters
  getUndoCount: () => number;
  getRedoCount: () => number;
  getLastAction: () => HistoryAction | null;
  getActionHistory: () => HistoryAction[];
}

/** Keeps each "before" the step already holds and takes every "after" from the new edit. */
function amendTop(
  top: HistoryAction,
  changes: PatternChange[],
  order?: { before: number[]; after: number[] },
  instruments?: InstrumentChange[],
): void {
  for (const c of changes) {
    const held = top.changes.find((h) => h.patternIndex === c.patternIndex);
    if (held) held.after = structuredClone(c.after);
    else top.changes.push({ patternIndex: c.patternIndex, before: c.before ? structuredClone(c.before) : null, after: structuredClone(c.after) });
  }
  if (order) {
    if (top.order) top.order.after = [...order.after];
    else top.order = { before: [...order.before], after: [...order.after] };
  }
  for (const inst of instruments ?? []) {
    top.instruments ??= [];
    const held = top.instruments.find((h) => h.id === inst.id);
    if (held) held.after = structuredClone(inst.after);
    else top.instruments.push(structuredClone(inst));
  }
  top.timestamp = Date.now();
}

/** Push a step that changes no pattern (automation curves, a track state toggle). */
function pushSideAction(
  state: Pick<HistoryStore, 'undoStack' | 'redoStack' | 'maxStackSize' | 'currentActionId'>,
  step: Pick<HistoryAction, 'type' | 'description' | 'curves' | 'trackState' | 'instruments' | 'tempo' | 'modulators' | 'hybridSong' | 'coalesceKey' | 'patternList' | 'order' | 'cursor'>,
): void {
  const action: HistoryAction = {
    id: `action-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    timestamp: Date.now(),
    changes: [],
    ...step,
  };
  state.undoStack.push(action);
  if (state.undoStack.length > state.maxStackSize) state.undoStack.shift();
  state.redoStack = [];
  state.currentActionId = action.id;
}

export const useHistoryStore = create<HistoryStore>()(
  immer((set, get) => ({
    // Initial state
    undoStack: [],
    redoStack: [],
    maxStackSize: 100,
    currentActionId: null,

    // Push new action to undo stack
    pushAction: (type, description, patternIndex, beforeState, afterState) =>
      get().pushMultiAction(type, description, [{ patternIndex, before: beforeState, after: afterState }]),

    pushMultiAction: (type, description, changes, order, instruments, coalesceKey) =>
      set((state) => {
        const top = state.undoStack[state.undoStack.length - 1];
        // Amended after a peer's edit, the step would hold that edit as its own.
        if (coalesceKey !== undefined && top?.coalesceKey === coalesceKey && !top.peerEdited) {
          amendTop(top, changes, order, instruments);
          state.redoStack = [];
          return;
        }
        const action: HistoryAction = {
          id: `action-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          type,
          timestamp: Date.now(),
          description,
          // Deep clone
          changes: changes.map((c) => ({
            patternIndex: c.patternIndex,
            before: c.before ? structuredClone(c.before) : null,
            after: structuredClone(c.after),
          })),
          cursor: currentCursor(),
          ...(order ? { order: { before: [...order.before], after: [...order.after] } } : {}),
          ...(instruments?.length ? { instruments: structuredClone(instruments) } : {}),
          ...(coalesceKey !== undefined ? { coalesceKey } : {}),
        };

        // Add to undo stack
        state.undoStack.push(action);

        // Trim stack if exceeds max size
        if (state.undoStack.length > state.maxStackSize) {
          state.undoStack.shift();
        }

        // Clear redo stack when new action is pushed
        state.redoStack = [];

        state.currentActionId = action.id;
      }),

    attachNativeOrder: (nativeOrder) =>
      set((state) => {
        const top = state.undoStack[state.undoStack.length - 1];
        if (top) top.nativeOrder = structuredClone(nativeOrder);
      }),

    pushCurvesAction: (description, before, after) =>
      set((state) => {
        // A lane drawn from the cells has put its edit on the stack as a pattern edit; this is the end of that gesture.
        const top = state.undoStack[state.undoStack.length - 1];
        if (top?.coalesceKey?.startsWith('lane|')) delete top.coalesceKey;
        const was = songCurves(before), now = songCurves(after);
        if (was !== before || now !== after) {
          if (was.length === now.length && was.every((c, i) => c === now[i])) return;
        }
        pushSideAction(state, { type: 'AUTOMATION_EDIT', description, curves: { before: was, after: now } });
      }),

    pushPatternListAction: (type, description, patternList, order) =>
      set((state) => pushSideAction(state, {
        type, description, patternList: structuredClone(patternList), order: { before: [...order.before], after: [...order.after] }, cursor: currentCursor(),
      })),

    pushTrackStateAction: (description, trackState) =>
      set((state) => pushSideAction(state, { type: 'TRACK_STATE', description, trackState: { ...trackState } })),

    pushKitAction: (description, instrument, tempo) =>
      set((state) => pushSideAction(state, { type: 'INSTRUMENT_KIT', description, instruments: [instrument], ...(tempo ? { tempo } : {}) })),

    pushModulatorsAction: (description, modulators, coalesceKey) =>
      set((state) => {
        const top = state.undoStack[state.undoStack.length - 1];
        if (coalesceKey !== undefined && top?.coalesceKey === coalesceKey && top.modulators && !top.peerEdited) {
          top.modulators.after = modulators.after;
          state.redoStack = [];
          return;
        }
        pushSideAction(state, {
          type: 'INSTRUMENT_MODULATORS', description, modulators: { ...modulators }, ...(coalesceKey !== undefined ? { coalesceKey } : {}),
        });
      }),

    pushHybridSongAction: (description, hybridSong, coalesceKey) =>
      set((state) => {
        const top = state.undoStack[state.undoStack.length - 1];
        if (coalesceKey !== undefined && top?.coalesceKey === coalesceKey && top.hybridSong && !top.peerEdited) {
          top.hybridSong.after = hybridSong.after;
          state.redoStack = [];
          return;
        }
        pushSideAction(state, { type: 'AMIGA_HYBRID_SONG', description, hybridSong: { ...hybridSong }, ...(coalesceKey !== undefined ? { coalesceKey } : {}) });
      }),

    markPeerEdit: (list, touched = () => true) =>
      set((state) => {
        for (const step of [...state.undoStack, ...state.redoStack]) {
          if (step.peerEdited !== 'list' && touched(step)) step.peerEdited = list ? 'list' : 'cells';
        }
      }),

    // Undo last action
    undo: () => {
      const state = get();
      if (state.undoStack.length === 0) return null;

      const action = state.undoStack[state.undoStack.length - 1];

      set((draft) => {
        // Pop from undo stack
        const poppedAction = draft.undoStack.pop();
        if (poppedAction) {
          // Push to redo stack
          draft.redoStack.push(poppedAction);

          // Update current action ID
          draft.currentActionId =
            draft.undoStack.length > 0 ? draft.undoStack[draft.undoStack.length - 1].id : null;
        }
      });

      return action;
    },

    // Redo last undone action
    redo: () => {
      const state = get();
      if (state.redoStack.length === 0) return null;

      const action = state.redoStack[state.redoStack.length - 1];

      set((draft) => {
        // Pop from redo stack
        const poppedAction = draft.redoStack.pop();
        if (poppedAction) {
          // Push back to undo stack
          draft.undoStack.push(poppedAction);

          // Update current action ID
          draft.currentActionId = poppedAction.id;
        }
      });

      return action;
    },

    // Check if undo is available
    canUndo: () => {
      return get().undoStack.length > 0;
    },

    // Check if redo is available
    canRedo: () => {
      return get().redoStack.length > 0;
    },

    // Clear all history
    clearHistory: () =>
      set((state) => {
        state.undoStack = [];
        state.redoStack = [];
        state.currentActionId = null;
      }),

    // Set maximum stack size
    setMaxStackSize: (size) =>
      set((state) => {
        state.maxStackSize = Math.max(1, size);

        // Trim stacks if needed
        if (state.undoStack.length > state.maxStackSize) {
          state.undoStack = state.undoStack.slice(-state.maxStackSize);
        }
        if (state.redoStack.length > state.maxStackSize) {
          state.redoStack = state.redoStack.slice(-state.maxStackSize);
        }
      }),

    // Get undo count
    getUndoCount: () => {
      return get().undoStack.length;
    },

    // Get redo count
    getRedoCount: () => {
      return get().redoStack.length;
    },

    // Get last action
    getLastAction: () => {
      const stack = get().undoStack;
      return stack.length > 0 ? stack[stack.length - 1] : null;
    },

    // Get action history (last 20 actions)
    getActionHistory: () => {
      return get().undoStack.slice(-20);
    },
  }))
);

/**
 * History panel component props
 */
export interface HistoryPanelProps {
  onSelectAction?: (action: HistoryAction) => void;
}

/**
 * Get action type display name
 */
export const getActionTypeName = (type: ActionType): string => {
  const names: Record<ActionType, string> = {
    EDIT_CELL: 'Edit Cell',
    INSTRUMENT_KIT: 'Replace Kit',
    PASTE_BLOCK: 'Paste Block',
    DELETE_BLOCK: 'Delete Block',
    CUT_BLOCK: 'Cut Block',
    TRANSPOSE_BLOCK: 'Transpose Block',
    AMPLIFY_BLOCK: 'Amplify Block',
    INTERPOLATE_BLOCK: 'Interpolate Block',
    CLEAR_CELL: 'Clear Cell',
    CLEAR_ROW: 'Clear Row',
    CLEAR_CHANNEL: 'Clear Channel',
    CLEAR_PATTERN: 'Clear Pattern',
    INSERT_ROW: 'Insert Row',
    DELETE_ROW: 'Delete Row',
    RESIZE_PATTERN: 'Resize Pattern',
    CUT_SELECTION: 'Cut Selection',
    PASTE: 'Paste',
    PASTE_MIX: 'Mix Paste',
    PASTE_FLOOD: 'Flood Paste',
    PASTE_PUSH_FORWARD: 'Push-Forward Paste',
    SWAP_SELECTION: 'Swap Selection',
    CUT_TRACK: 'Cut Track',
    PASTE_TRACK: 'Paste Track',
    CUT_PATTERN: 'Cut Pattern',
    PASTE_PATTERN: 'Paste Pattern',
    READ_MACRO: 'Apply Macro',
    TRANSPOSE: 'Transpose',
    INTERPOLATE: 'Interpolate',
    HUMANIZE: 'Humanize',
    STRUM: 'Strum',
    LEGATO: 'Legato',
    SCALE_VOLUME: 'Scale Volume',
    FADE_VOLUME: 'Fade Volume',
    AMPLIFY: 'Amplify Selection',
    SWAP_CHANNELS: 'Swap Channels',
    JOIN_PATTERNS: 'Join Patterns',
    CUT_COMMANDS: 'Cut Commands',
    PASTE_COMMANDS: 'Paste Commands',
    KILL_TO_END: 'Kill to End',
    KILL_TO_START: 'Kill to Start',
    REVERSE_BLOCK: 'Reverse Block',
    DOUBLE_BLOCK: 'Double Block',
    HALVE_BLOCK: 'Halve Block',
    BULK_BLOCK_EDIT: 'Block Edit',
    AUTOMATION_EDIT: 'Automation Edit',
    TRACK_STATE: 'Track State',
    INSTRUMENT_MODULATORS: 'Macros and Modulators',
    AMIGA_HYBRID_SONG: 'Song Effects and Settings',
  };
  return names[type] || type;
};

/**
 * Get action type color for UI
 */
export const getActionTypeColor = (type: ActionType): string => {
  switch (type) {
    case 'EDIT_CELL':
      return 'text-blue-400';
    case 'PASTE_BLOCK':
    case 'CUT_BLOCK':
    case 'DELETE_BLOCK':
      return 'text-green-400';
    case 'TRANSPOSE_BLOCK':
    case 'AMPLIFY_BLOCK':
    case 'INTERPOLATE_BLOCK':
      return 'text-yellow-400';
    case 'CLEAR_CELL':
    case 'CLEAR_ROW':
    case 'CLEAR_CHANNEL':
    case 'CLEAR_PATTERN':
      return 'text-red-400';
    case 'INSERT_ROW':
    case 'DELETE_ROW':
    case 'RESIZE_PATTERN':
      return 'text-purple-400';
    case 'CUT_SELECTION':
    case 'CUT_TRACK':
    case 'CUT_PATTERN':
      return 'text-green-400';
    case 'PASTE':
    case 'PASTE_MIX':
    case 'PASTE_FLOOD':
    case 'PASTE_PUSH_FORWARD':
    case 'SWAP_SELECTION':
    case 'PASTE_TRACK':
    case 'PASTE_PATTERN':
      return 'text-green-400';
    case 'TRANSPOSE':
    case 'INTERPOLATE':
    case 'HUMANIZE':
    case 'STRUM':
    case 'LEGATO':
    case 'SCALE_VOLUME':
    case 'FADE_VOLUME':
    case 'READ_MACRO':
      return 'text-yellow-400';
    default:
      return 'text-text-secondary';
  }
};
