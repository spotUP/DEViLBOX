/**
 * Automation Store - Parameter Automation Curves
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { checkFormatViolation, getActiveFormatLimits, isViolationConfirmed } from '@/lib/formatCompatibility';
import { canBakeParameter } from '@/lib/export/AutomationBaker';
import { laneMode, laneSteps } from '@/lib/automation/laneSteps';
import type { PadSetup } from '@/lib/automation/padLanes';
import type {
  AutomationCurve,
  AutomationHandle,
  AutomationPoint,
  AutomationPreset,
  AutomationParameter,
  InterpolationType,
} from '@typedefs/automation';
import { AUTOMATION_PRESETS, SONG_LANE_PATTERN_ID, interpolateAutomationValue, songCurves } from '@typedefs/automation';
import { useAudioStore } from './useAudioStore';
import { rebindMasterFxCurves } from '@engine/automation/MasterFxAutomationParams';


interface AutomationData {
  [patternId: string]: {
    [channelIndex: number]: {
      [parameter: string]: AutomationCurve;
    };
  };
}

/** A change to one point's handles: absent = leave as it is, null = remove. */
export interface PointHandles {
  handleIn?: AutomationHandle | null;
  handleOut?: AutomationHandle | null;
  corner?: boolean;
}

/** Presets are drawn over rows 0..63 (types/automation.ts AUTOMATION_PRESETS). */
const PRESET_LAST_ROW = 63;

/**
 * A preset's points placed on rows lo..hi, whole rows only. Where two preset points land on one
 * row (a range shorter than the preset) the later one stays, so a row still has one value.
 */
export function presetPointsForRows(preset: AutomationPreset, lo: number, hi: number): AutomationPoint[] {
  const byRow = new Map<number, AutomationPoint>();
  for (const p of preset.points) {
    const row = lo + Math.round((p.row / PRESET_LAST_ROW) * (hi - lo));
    byRow.set(row, { row, value: p.value });
  }
  return [...byRow.values()].sort((x, y) => x.row - y.row);
}

interface ChannelLaneState {
  activeParameter: AutomationParameter;
  activeParameters: AutomationParameter[];
  showLane: boolean;
  laneHeight: number; // 24 = compact, 48 = normal, 72 = expanded
  collapsed: boolean;
}

interface AutomationStore {
  // State
  curves: AutomationCurve[];
  selectedCurveId: string | null;
  editMode: 'pencil' | 'line' | 'curve' | 'select';
  presets: AutomationPreset[];
  automation: AutomationData;
  channelLanes: Map<number, ChannelLaneState>;

  // Actions
  addCurve: (
    patternId: string,
    channelIndex: number,
    parameter: AutomationParameter
  ) => string;
  removeCurve: (curveId: string) => void;
  updateCurve: (curveId: string, updates: Partial<AutomationCurve>) => void;
  setSelectedCurve: (curveId: string | null) => void;
  setEditMode: (mode: 'pencil' | 'line' | 'curve' | 'select') => void;

  // Point manipulation
  addPoint: (curveId: string, row: number, value: number) => void;
  removePoint: (curveId: string, row: number) => void;
  updatePoint: (curveId: string, row: number, value: number) => void;
  clearPoints: (curveId: string) => void;
  setPointCurveType: (curveId: string, row: number, curveType: InterpolationType | undefined) => void;
  /**
   * Set a point's Bezier handles (null removes one). The lane becomes a Bezier lane: from then on
   * it is drawn, played and exported from its handles (types/automation.ts bezierSegmentValue).
   */
  setPointHandles: (curveId: string, row: number, handles: PointHandles) => void;
  /** Move a point to another row and value, handles kept. It stays between its two neighbours. */
  movePoint: (curveId: string, fromRow: number, toRow: number, value: number) => void;
  /** Put a preset shape on rows fromRow..toRow only; points outside those rows stay. */
  applyPresetToRows: (curveId: string, preset: AutomationPreset, fromRow: number, toRow: number) => void;

  // Preset application
  applyPreset: (curveId: string, preset: AutomationPreset) => void;

  // Utility
  getCurvesForPattern: (patternId: string, channelIndex: number) => AutomationCurve[];
  getValueAtRow: (curveId: string, row: number) => number | null;
  getAutomation: (patternId: string, channelIndex: number, parameter: string) => AutomationCurve;
  setAutomation: (
    patternId: string,
    channelIndex: number,
    parameter: string,
    curve: AutomationCurve
  ) => void;
  buildAutomationData: () => AutomationData;

  // Import/Export
  loadCurves: (curves: AutomationCurve[]) => void;
  /** Put back a curve list from an undo step; keeps bake records, unlike loadCurves. */
  restoreCurves: (curves: AutomationCurve[]) => void;
  getCurves: () => AutomationCurve[];

  // Global (pattern-level, not tied to a channel — channelIndex sentinel = -1).
  // Used for bus-wide dub params and song-level global.* params. The curve
  // payload is identical to a normal AutomationCurve so serialization and
  // the edit tools work unchanged; AutomationPlayer dispatches these via
  // routeParameterToEngine instead of through an instrumentId lookup.
  addGlobalCurve: (patternId: string, parameter: AutomationParameter) => string;
  getGlobalCurves: (patternId: string) => AutomationCurve[];

  // Channel lane UI state
  setActiveParameter: (channelIndex: number, parameter: AutomationParameter) => void;
  getActiveParameter: (channelIndex: number) => AutomationParameter;
  setShowLane: (channelIndex: number, show: boolean) => void;
  getShowLane: (channelIndex: number) => boolean;

  // Multi-lane support
  addActiveParameter: (channelIndex: number, parameter: AutomationParameter) => void;
  removeActiveParameter: (channelIndex: number, parameter: AutomationParameter) => void;
  getActiveParameters: (channelIndex: number) => AutomationParameter[];
  setLaneHeight: (channelIndex: number, height: number) => void;
  setLaneCollapsed: (channelIndex: number, collapsed: boolean) => void;

  // Copy/paste
  copiedCurvePoints: AutomationCurve['points'] | null;
  copyCurve: (curveId: string) => void;
  pasteCurve: (patternId: string, channelIndex: number, parameter: string) => void;

  // Curve transforms
  flipCurve: (curveId: string) => void;            // Invert values (1-v)
  reverseCurve: (curveId: string) => void;          // Reverse time order
  scaleCurve: (curveId: string, min: number, max: number) => void; // Scale to range
  offsetCurve: (curveId: string, amount: number) => void;  // Shift all values
  smoothCurve: (curveId: string, passes?: number) => void;  // Gaussian smooth
  thinCurve: (curveId: string, tolerance?: number) => void;  // Reduce point count
  humanizeCurve: (curveId: string, amount?: number) => void; // Random variation

  /** The lane being edited in the pattern view (started from its name in the channel header); view state, not saved. */
  editingLane: { channelIndex: number; parameter: string } | null;
  /**
   * The channel shown alone with its lanes as wide columns (ChannelFocusLanes.tsx); null = all channels.
   * A view state only: never saved, and the song's channels and their order are not touched.
   */
  focusChannel: number | null;
  setFocusChannel: (channelIndex: number | null) => void;
  setEditingLane: (lane: { channelIndex: number; parameter: string } | null) => void;

  // Automation recording
  recordMode: boolean;
  setRecordMode: (enabled: boolean) => void;
  recordPoint: (patternId: string, channelIndex: number, parameter: string, row: number, value: number) => void;

  /** The effect pad's slots and Space the song's pad lanes were recorded with; null: none recorded. */
  padSetup: PadSetup | null;
  setPadSetup: (setup: PadSetup | null) => void;

  // Reset to initial state
  reset: () => void;
}

/** The lanes that are a view of effect commands (lib/automation/hybridLanes.ts, which cannot be imported here: it reads this store). */
export interface CellLanes {
  /** The id of the lane when the cells of the track hold this parameter, else null. */
  idOf: (patternId: string, channelIndex: number, parameter: string) => string | null;
  /** Put an edited lane into the cells. */
  write: (curve: AutomationCurve) => void;
  /** Draw the lanes from the cells again, soon. */
  refresh: () => void;
}
let cellLanes: CellLanes | null = null;
export const setCellLanes = (lanes: CellLanes | null): void => { cellLanes = lanes; };

/** An empty lane, or one with `points`. */
function newCurve(patternId: string, channelIndex: number, parameter: string, points: AutomationPoint[] = []): AutomationCurve {
  const cellId = cellLanes?.idOf(patternId, channelIndex, parameter);
  return {
    // Unique, not a timestamp: two curves made in the same millisecond (the
    // dub-lane conversion makes them in a loop) shared an id, and every
    // later edit to the second landed on the first (2026-09-29).
    id: cellId ?? `curve-${crypto.randomUUID()}`,
    patternId,
    channelIndex,
    parameter,
    mode: laneMode(parameter),
    interpolation: 'linear',
    points,
    enabled: true,
    ...(cellId ? { fromCells: true as const } : {}),
  };
}

/** Rebuild the denormalized automation index from the curves array */
function rebuildAutomationIndex(state: { automation: AutomationData; curves: AutomationCurve[] }): void {
  state.automation = {};
  songCurves(state.curves).forEach((c) => {
    if (!state.automation[c.patternId]) state.automation[c.patternId] = {};
    if (!state.automation[c.patternId][c.channelIndex]) state.automation[c.patternId][c.channelIndex] = {};
    state.automation[c.patternId][c.channelIndex][c.parameter] = c;
  });
}

/**
 * Sync a curve to its pattern cells (live bake).
 * Looks up the pattern in the tracker store, runs syncCurveToCells, and
 * notifies the tracker store that the pattern changed.
 *
 * Lazy import to avoid circular dependency at module load time.
 */
function syncCurveToTracker(curveId: string): void {
  const own = useAutomationStore.getState().curves.find((c) => c.id === curveId);
  if (own?.fromCells) {
    cellLanes?.write(own);
    return;
  }
  // Use dynamic import to avoid circular dependency
  void (async () => {
    try {
      const [
        { syncCurveToCells, forgetCurveBake },
        { useTrackerStore },
        { getActiveFormatLimits },
      ] = await Promise.all([
        import('@/lib/automation/syncCurveToCells'),
        import('@stores/useTrackerStore'),
        import('@/lib/formatCompatibility'),
      ]);

      const curve = useAutomationStore.getState().curves.find(c => c.id === curveId);
      if (!curve) {
        forgetCurveBake(curveId);
        return;
      }

      const limits = getActiveFormatLimits();
      if (!limits) return; // No native format active — nothing to bake into

      // Mutate the pattern via immer producer so subscribers get notified
      useTrackerStore.setState((state) => {
        const pattern = state.patterns.find((p) => p.id === curve.patternId);
        if (!pattern) return;
        syncCurveToCells(curve, pattern, limits);
      });
    } catch (e) {
      console.error('[automation] syncCurveToTracker failed:', e);
    }
  })();
}

export const useAutomationStore = create<AutomationStore>()(
  immer((set, get) => ({
    // Initial state
    curves: [],
    selectedCurveId: null,
    editMode: 'pencil',
    presets: [...AUTOMATION_PRESETS],
    automation: {},
    channelLanes: new Map(),

    // Actions
    addCurve: (patternId, channelIndex, parameter) => {
      // Check if this parameter can be baked into native effects on export.
      // Same mapping the exporters bake with (AutomationBaker.getEffectMapping).
      // Global curves (channelIndex === -1) are bus-wide / song-level; they
      // have no native-effect-command equivalent and only live inside .dbx,
      // so the bake check is meaningless for them — skip it.
      // Song lanes have no pattern whose cells could hold them, so they are the same.
      // A lane that is a view of commands in the cells is saved with them.
      const added = newCurve(patternId, channelIndex, parameter);
      if (get().curves.some((c) => c.id === added.id)) return added.id;
      const limits = channelIndex === -1 || patternId === SONG_LANE_PATTERN_ID || added.fromCells ? null : getActiveFormatLimits();
      if (limits) {
        const canBake = canBakeParameter(parameter, limits);
        if (!canBake && !isViolationConfirmed('automation')) {
          void checkFormatViolation('automation',
            `"${parameter}" automation cannot be exported to ${limits.name} format — no equivalent effect command exists.`,
          ).then((ok) => { if (ok) get().addCurve(patternId, channelIndex, parameter); });
          return '';
        }
        // Parameter CAN be baked on export — no warning needed
      }
      set((state) => {
        state.curves.push(added);
        state.selectedCurveId = added.id;
        // Rebuild automation data
        rebuildAutomationIndex(state);
      });
      return added.id;
    },

    removeCurve: (curveId) => {
      const own = get().curves.find((c) => c.id === curveId);
      if (own?.fromCells) cellLanes?.write({ ...own, points: [] });
      set((state) => {
        const index = state.curves.findIndex((c) => c.id === curveId);
        if (index !== -1) {
          state.curves.splice(index, 1);
          if (state.selectedCurveId === curveId) {
            state.selectedCurveId = null;
          }
          rebuildAutomationIndex(state);
        }
      });
      // Sync (curve no longer exists, will clear cells and forget)
      syncCurveToTracker(curveId);
    },

    updateCurve: (curveId, updates) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        if (curve) {
          Object.assign(curve, updates);
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    setSelectedCurve: (curveId) =>
      set((state) => {
        state.selectedCurveId = curveId;
      }),

    setEditMode: (mode) =>
      set((state) => {
        state.editMode = mode;
      }),

    // Point manipulation
    addPoint: (curveId, row, value) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        if (curve) {
          // Check if point already exists at this row
          const existingIndex = curve.points.findIndex((p) => p.row === row);
          if (existingIndex !== -1) {
            // Update existing point
            curve.points[existingIndex].value = value;
          } else {
            // Add new point and sort by row
            curve.points.push({ row, value });
            curve.points.sort((a, b) => a.row - b.row);
          }
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    removePoint: (curveId, row) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        if (curve) {
          const index = curve.points.findIndex((p) => p.row === row);
          if (index !== -1) {
            curve.points.splice(index, 1);
            rebuildAutomationIndex(state);
          }
        }
      });
      syncCurveToTracker(curveId);
    },

    updatePoint: (curveId, row, value) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        if (curve) {
          const point = curve.points.find((p) => p.row === row);
          if (point) {
            point.value = value;
            rebuildAutomationIndex(state);
          }
        }
      });
      syncCurveToTracker(curveId);
    },

    clearPoints: (curveId) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        if (curve) {
          curve.points = [];
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    setPointCurveType: (curveId, row, curveType) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        if (curve) {
          const point = curve.points.find((p) => p.row === row);
          if (point) {
            point.curveType = curveType;
            rebuildAutomationIndex(state);
          }
        }
      });
      syncCurveToTracker(curveId);
    },

    setPointHandles: (curveId, row, handles) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        const point = curve?.points.find((p) => p.row === row);
        // A stepped lane (a list of choices) has no line between its steps, so it takes no handles.
        if (!curve || !point || laneSteps(curve.parameter)) return;
        curve.mode = 'bezier';
        if (handles.handleIn !== undefined) { if (handles.handleIn) point.handleIn = handles.handleIn; else delete point.handleIn; }
        if (handles.handleOut !== undefined) { if (handles.handleOut) point.handleOut = handles.handleOut; else delete point.handleOut; }
        if (handles.corner !== undefined) { if (handles.corner) point.corner = true; else delete point.corner; }
        rebuildAutomationIndex(state);
      });
      syncCurveToTracker(curveId);
    },

    movePoint: (curveId, fromRow, toRow, value) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        const i = curve ? curve.points.findIndex((p) => p.row === fromRow) : -1;
        if (!curve || i < 0) return;
        // Between the neighbours, never onto or past one: the point order is the order of time.
        const prev = curve.points[i - 1]?.row ?? -Infinity;
        const next = curve.points[i + 1]?.row ?? Infinity;
        const row = toRow <= prev || toRow >= next ? fromRow : toRow;
        curve.points[i].row = row;
        curve.points[i].value = Math.max(0, Math.min(1, value));
        rebuildAutomationIndex(state);
      });
      syncCurveToTracker(curveId);
    },

    applyPresetToRows: (curveId, preset, fromRow, toRow) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        if (!curve) return;
        const lo = Math.min(fromRow, toRow);
        const hi = Math.max(fromRow, toRow);
        curve.points = [
          ...curve.points.filter((p) => p.row < lo || p.row > hi),
          ...presetPointsForRows(preset, lo, hi),
        ].sort((a, b) => a.row - b.row);
        rebuildAutomationIndex(state);
      });
      syncCurveToTracker(curveId);
    },

    // Preset application
    applyPreset: (curveId, preset) => {
      set((state) => {
        const curve = state.curves.find((c) => c.id === curveId);
        if (curve) {
          curve.points = [...preset.points];
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    // Utility
    getCurvesForPattern: (patternId, channelIndex) => {
      return get().curves.filter(
        (c) => c.patternId === patternId && c.channelIndex === channelIndex
      );
    },

    addGlobalCurve: (patternId, parameter) => {
      // Re-uses the normal addCurve path with channelIndex=-1 sentinel so
      // every downstream feature (bake-check, point ops, serialization,
      // copy/paste) works unchanged. AutomationPlayer and UI filter on
      // channelIndex === -1 when they need the "global lane" view.
      return get().addCurve(patternId, -1, parameter);
    },

    getGlobalCurves: (patternId) => {
      return get().curves.filter(
        (c) => c.patternId === patternId && c.channelIndex === -1
      );
    },

    getValueAtRow: (curveId, row) => {
      const curve = get().curves.find((c) => c.id === curveId);
      if (!curve || curve.points.length === 0) return null;
      return interpolateAutomationValue(curve.points, row, curve.interpolation, curve.mode);
    },

    getAutomation: (patternId, channelIndex, parameter) => {
      const state = get();

      // Try to find existing curve
      const existing = state.curves.find(
        (c) =>
          c.patternId === patternId &&
          c.channelIndex === channelIndex &&
          c.parameter === parameter
      );

      if (existing) {
        return existing;
      }

      // Return empty curve
      return {
        id: `temp-${patternId}-${channelIndex}-${parameter}`,
        patternId,
        channelIndex,
        parameter,
        mode: laneMode(parameter),
        interpolation: 'linear',
        points: [],
        enabled: true,
      };
    },

    setAutomation: (patternId, channelIndex, parameter, given) => {
      const own = newCurve(patternId, channelIndex, parameter);
      const curve: AutomationCurve = own.fromCells ? { ...given, id: own.id, fromCells: true } : given;
      set((state) => {
        // Find existing curve
        const existingIndex = state.curves.findIndex(
          (c) =>
            c.patternId === patternId &&
            c.channelIndex === channelIndex &&
            c.parameter === parameter
        );

        if (existingIndex !== -1) {
          // Update existing curve
          state.curves[existingIndex] = curve;
        } else {
          // Add new curve
          state.curves.push(curve);
        }

        rebuildAutomationIndex(state);
      });
      syncCurveToTracker(curve.id);
    },

    buildAutomationData: () => {
      const state = get();
      const data: AutomationData = {};

      // The commands in the cells play the lanes that are drawn from them.
      songCurves(state.curves).forEach((curve) => {
        if (!data[curve.patternId]) {
          data[curve.patternId] = {};
        }
        if (!data[curve.patternId][curve.channelIndex]) {
          data[curve.patternId][curve.channelIndex] = {};
        }
        data[curve.patternId][curve.channelIndex][curve.parameter] = curve;
      });

      return data;
    },

    // Import/Export
    restoreCurves: (curves) =>
      set((state) => {
        // Lanes drawn from the cells follow the cells, which have their own undo.
        state.curves = [...songCurves(curves), ...state.curves.filter((c) => c.fromCells)];
        rebuildAutomationIndex(state);
      }),

    loadCurves: (newCurves) => {
      // Forget all prior bake records — new song, fresh state
      void import('@/lib/automation/syncCurveToCells').then(({ forgetAllCurveBakes }) => {
        forgetAllCurveBakes();
      });
      set((state) => {
        state.curves = songCurves(newCurves);
        state.selectedCurveId = null;
        rebuildAutomationIndex(state);
      });
      cellLanes?.refresh();
    },

    getCurves: () => get().curves,

    // Channel lane UI state
    setActiveParameter: (channelIndex, parameter) =>
      set((state) => {
        const existing = state.channelLanes.get(channelIndex) || { activeParameter: '', activeParameters: [], showLane: false, laneHeight: 48, collapsed: false };
        state.channelLanes.set(channelIndex, { ...existing, activeParameter: parameter });
      }),

    getActiveParameter: (channelIndex) => {
      const state = get();
      return state.channelLanes.get(channelIndex)?.activeParameter || '';
    },

    setShowLane: (channelIndex, show) =>
      set((state) => {
        const existing = state.channelLanes.get(channelIndex) || { activeParameter: '', activeParameters: [], showLane: false, laneHeight: 48, collapsed: false };
        state.channelLanes.set(channelIndex, { ...existing, showLane: show });
      }),

    getShowLane: (channelIndex) => {
      const state = get();
      return state.channelLanes.get(channelIndex)?.showLane || false;
    },

    // Multi-lane support
    addActiveParameter: (channelIndex, parameter) => {
      set((state) => {
        const existing = state.channelLanes.get(channelIndex) || { activeParameter: '', activeParameters: [], showLane: false, laneHeight: 48, collapsed: false };
        const params = [...(existing.activeParameters || [])];
        if (!params.includes(parameter)) params.push(parameter);
        state.channelLanes.set(channelIndex, { ...existing, activeParameters: params, activeParameter: parameter });
      });
    },

    removeActiveParameter: (channelIndex, parameter) =>
      set((state) => {
        const existing = state.channelLanes.get(channelIndex);
        if (!existing) return;
        const params = (existing.activeParameters || []).filter(p => p !== parameter);
        const activeParam = params.length > 0 ? params[0] : '';
        state.channelLanes.set(channelIndex, { ...existing, activeParameters: params, activeParameter: activeParam });
      }),

    getActiveParameters: (channelIndex) => {
      const state = get();
      const lane = state.channelLanes.get(channelIndex);
      if (!lane) return [];
      if (lane.activeParameters && lane.activeParameters.length > 0) return lane.activeParameters;
      return lane.activeParameter ? [lane.activeParameter] : [];
    },

    setLaneHeight: (channelIndex, height) =>
      set((state) => {
        const existing = state.channelLanes.get(channelIndex) || { activeParameter: '', activeParameters: [], showLane: false, laneHeight: 48, collapsed: false };
        state.channelLanes.set(channelIndex, { ...existing, laneHeight: height });
      }),

    setLaneCollapsed: (channelIndex, collapsed) =>
      set((state) => {
        const existing = state.channelLanes.get(channelIndex) || { activeParameter: '', activeParameters: [], showLane: false, laneHeight: 48, collapsed: false };
        state.channelLanes.set(channelIndex, { ...existing, collapsed });
      }),

    // Copy/paste
    copiedCurvePoints: null,

    copyCurve: (curveId) =>
      set((state) => {
        const curve = state.curves.find(c => c.id === curveId);
        if (curve) {
          state.copiedCurvePoints = [...curve.points];
        }
      }),

    pasteCurve: (patternId, channelIndex, parameter) => {
      const points = get().copiedCurvePoints;
      if (!points || points.length === 0) return;

      const existing = get().curves.find(
        c => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === parameter
      );

      if (existing) {
        set((s) => {
          const curve = s.curves.find(c => c.id === existing.id);
          if (curve) curve.points = [...points];
          rebuildAutomationIndex(s);
        });
        if (existing.fromCells) syncCurveToTracker(existing.id);
      } else {
        const pasted = newCurve(patternId, channelIndex, parameter, [...points]);
        set((s) => {
          s.curves.push(pasted);
          rebuildAutomationIndex(s);
        });
        if (pasted.fromCells) syncCurveToTracker(pasted.id);
      }
    },

    // ── Curve transforms ──────────────────────────────────────────────────

    flipCurve: (curveId) => {
      set((state) => {
        const curve = state.curves.find(c => c.id === curveId);
        if (curve) {
          curve.points = curve.points.map(p => ({ ...p, value: 1 - p.value }));
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    reverseCurve: (curveId) => {
      set((state) => {
        const curve = state.curves.find(c => c.id === curveId);
        if (curve && curve.points.length > 1) {
          const maxRow = Math.max(...curve.points.map(p => p.row));
          curve.points = curve.points.map(p => ({ ...p, row: maxRow - p.row }));
          curve.points.sort((a, b) => a.row - b.row);
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    scaleCurve: (curveId, min, max) => {
      set((state) => {
        const curve = state.curves.find(c => c.id === curveId);
        if (curve && curve.points.length > 0) {
          const range = max - min;
          curve.points = curve.points.map(p => ({
            ...p,
            value: Math.max(0, Math.min(1, min + p.value * range)),
          }));
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    offsetCurve: (curveId, amount) => {
      set((state) => {
        const curve = state.curves.find(c => c.id === curveId);
        if (curve) {
          curve.points = curve.points.map(p => ({
            ...p,
            value: Math.max(0, Math.min(1, p.value + amount)),
          }));
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    smoothCurve: (curveId, passes = 2) => {
      set((state) => {
        const curve = state.curves.find(c => c.id === curveId);
        if (curve && curve.points.length > 2) {
          let pts = [...curve.points];
          for (let pass = 0; pass < passes; pass++) {
            const smoothed = pts.map((p, i) => {
              if (i === 0 || i === pts.length - 1) return p; // Keep endpoints
              const prev = pts[i - 1].value;
              const next = pts[i + 1].value;
              return { ...p, value: prev * 0.25 + p.value * 0.5 + next * 0.25 };
            });
            pts = smoothed;
          }
          curve.points = pts;
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    thinCurve: (curveId, tolerance = 0.02) => {
      set((state) => {
        const curve = state.curves.find(c => c.id === curveId);
        if (curve?.mode === 'steps') {
          curve.points = curve.points.filter((p, i, all) => i === 0 || p.value !== all[i - 1].value);
          rebuildAutomationIndex(state);
        } else if (curve && curve.points.length > 2) {
          // Ramer-Douglas-Peucker algorithm
          const pts = curve.points;
          const keep = new Set<number>([0, pts.length - 1]);

          const rdp = (start: number, end: number) => {
            if (end - start < 2) return;
            let maxDist = 0;
            let maxIdx = start;
            const dx = pts[end].row - pts[start].row;
            const dy = pts[end].value - pts[start].value;
            const len = Math.sqrt(dx * dx + dy * dy) || 1;
            for (let i = start + 1; i < end; i++) {
              const dist = Math.abs(
                dy * (pts[i].row - pts[start].row) -
                dx * (pts[i].value - pts[start].value)
              ) / len;
              if (dist > maxDist) { maxDist = dist; maxIdx = i; }
            }
            if (maxDist > tolerance) {
              keep.add(maxIdx);
              rdp(start, maxIdx);
              rdp(maxIdx, end);
            }
          };

          rdp(0, pts.length - 1);
          curve.points = pts.filter((_, i) => keep.has(i));
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    humanizeCurve: (curveId, amount = 0.05) => {
      set((state) => {
        const curve = state.curves.find(c => c.id === curveId);
        if (curve) {
          curve.points = curve.points.map(p => ({
            ...p,
            value: Math.max(0, Math.min(1, p.value + (Math.random() * 2 - 1) * amount)),
          }));
          rebuildAutomationIndex(state);
        }
      });
      syncCurveToTracker(curveId);
    },

    editingLane: null,
    setEditingLane: (lane) => set((state) => { state.editingLane = lane; }),

    focusChannel: null,
    setFocusChannel: (channelIndex) => set((state) => { state.focusChannel = channelIndex; }),

    padSetup: null,
    setPadSetup: (setup) => set({ padSetup: setup }),

    // Automation recording
    recordMode: false,

    setRecordMode: (enabled) =>
      set((state) => {
        state.recordMode = enabled;
      }),

    recordPoint: (patternId, channelIndex, parameter, row, value) => {
      set((state) => {
        let curve = state.curves.find(
          c => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === parameter
        );

        if (!curve) {
          state.curves.push(newCurve(patternId, channelIndex, parameter));
          curve = state.curves[state.curves.length - 1];
        }

        const existingIdx = curve.points.findIndex(p => p.row === row);
        if (existingIdx >= 0) {
          curve.points[existingIdx].value = value;
        } else {
          curve.points.push({ row, value });
          curve.points.sort((a, b) => a.row - b.row);
        }

        rebuildAutomationIndex(state);
      });
      const recorded = get().curves.find((c) => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === parameter);
      if (recorded?.fromCells) syncCurveToTracker(recorded.id);
    },

    // Reset to initial state (for new project/tab)
    // NOTE: Use direct set({}) rather than an Immer producer, so the fresh Map
    // is handed out unproxied. A consumer that stores identities out of the Map
    // (a renderer keeping node references, say) gets the real objects back
    // rather than draft proxies that stop matching after the next produce.
    reset: () => {
      set({
        curves: [],
        selectedCurveId: null,
        editMode: 'pencil' as const,
        automation: {},
        channelLanes: new Map<number, ChannelLaneState>(),
        copiedCurvePoints: null,
        editingLane: null,
        focusChannel: null,
        padSetup: null,
        recordMode: false,
      });
      cellLanes?.refresh();
    },
  }))
);

// Plan D6: keep Global lane master effect curves bound when their effect
// leaves the chain (remove, master preset, Auto FX).
useAudioStore.subscribe((state, prevState) => {
  if (state.masterEffects === prevState.masterEffects) return;
  if (prevState.masterEffects.every((e) => state.masterEffects.some((n) => n.id === e.id))) return;
  const auto = useAutomationStore.getState();
  for (const { curveId, parameter } of rebindMasterFxCurves(auto.curves, prevState.masterEffects, state.masterEffects)) {
    auto.updateCurve(curveId, { parameter });
  }
});
