/**
 * Automation Types - Parameter Automation Curves
 */

/**
 * `bezier` (2026-12-23): points carry handles and each segment is a cubic Bezier. A song saved
 * before that date never has it, so its lanes go through the branches they always did.
 */
export type AutomationMode = 'steps' | 'curve' | 'keyframes' | 'bezier';

export type InterpolationType = 'linear' | 'exponential' | 'easeIn' | 'easeOut' | 'easeBoth';

/** Automation parameter key — NKS param id (e.g. 'tb303.cutoff', 'dexed.algorithm') */
export type AutomationParameter = string;

/** Reference to the data source that produced an automation point, enabling write-back */
export type AutomationSourceRef =
  | { type: 'table'; tableType: 'wave' | 'pulse' | 'filter'; tableId: number; index: number }
  | { type: 'effect'; row: number; channel: number; effectCol: number }
  | { type: 'macro'; instrumentId: number; macroType: string; frame: number }
  | { type: 'furnace-effect'; row: number; channel: number; effectCol: number };

/** A curve handle, as an offset from its point: rows down the pattern and value across the lane. */
export interface AutomationHandle {
  row: number;
  value: number;
}

export interface AutomationPoint {
  row: number;
  value: number; // 0-1 normalized
  /** Bezier lanes only. The handle towards the previous point (row <= 0). Absent = no bend on that side. */
  handleIn?: AutomationHandle;
  /** Bezier lanes only. The handle towards the next point (row >= 0). */
  handleOut?: AutomationHandle;
  /** Bezier lanes only. True = the two handles move apart (a corner); absent = they stay in one line. */
  corner?: boolean;
  tension?: number; // 0-1, per-point curve tension (optional override)
  curveType?: InterpolationType; // per-segment interpolation override
  sourceRef?: AutomationSourceRef;
}

/** How a lane meets the value under it (the knob, or the song lane below a pattern lane). */
export type LaneBlend = 'replace' | 'add' | 'multiply';

/** `patternId` of a song lane: it belongs to no pattern, and its point rows count from the start of the song. */
export const SONG_LANE_PATTERN_ID = 'song';

export interface AutomationCurve {
  id: string;
  patternId: string;
  channelIndex: number;
  parameter: AutomationParameter;
  mode: AutomationMode;
  interpolation: InterpolationType;
  points: AutomationPoint[];
  enabled: boolean;
  /** Absent (every song saved before 2026-12-22) = replace. */
  blend?: LaneBlend;
  /** The lane is a view of effect commands in the cells of its track (lib/automation/hybridLanes.ts): never saved, sent or played itself. */
  fromCells?: true;
  /** Of such a lane: the rows that were drawn but had no free effect column. */
  refused?: number[];
}

/** The lanes that belong to the song beside its cells; the same list when that is all of them. */
export const songCurves = <T extends Pick<AutomationCurve, 'fromCells'>>(curves: T[]): T[] =>
  (curves.some((c) => c.fromCells) ? curves.filter((c) => !c.fromCells) : curves);

export type AutomationShape =
  | 'rampUp'
  | 'rampDown'
  | 'triangle'
  | 'sine'
  | 'saw'
  | 'reverseSaw'
  | 'square'
  | 'random'
  | 'sweepUp'
  | 'sweepDown'
  | 'buildDrop'
  | 'lfo1_4'
  | 'lfo1_8'
  | 'lfo1_16'
  | 'lfo1_32';

export interface AutomationPreset {
  id: string;
  name: string;
  shape: AutomationShape;
  points: AutomationPoint[];
}

export interface AutomationState {
  curves: AutomationCurve[];
  selectedCurveId: string | null;
  editMode: 'pencil' | 'line' | 'curve' | 'select';
  presets: AutomationPreset[];
}

/** Add and multiply lanes move with their knob; replace lanes set the value themselves. */
export const isBlended = (curve: Pick<AutomationCurve, 'blend'>): boolean => (curve.blend ?? 'replace') !== 'replace';

/**
 * A lane value on top of `base`, both 0..1. Add: the centre of the lane changes nothing, the top
 * adds the whole range and the bottom takes it away. Multiply: the top of the lane changes nothing, the bottom gives 0.
 */
export function blendLane(blend: LaneBlend | undefined, base: number, lane: number): number {
  const value = blend === 'add' ? base + (lane - 0.5) * 2 : blend === 'multiply' ? base * lane : lane;
  return Math.max(0, Math.min(1, value));
}

/**
 * The two control points of the Bezier segment from `before` to `after`, as drawn and as played.
 * Each handle's row is held inside the segment: with both control rows between the two point rows
 * the curve's row only ever grows along it, so a row has exactly one value and time never runs back.
 */
export function bezierControls(
  before: AutomationPoint, after: AutomationPoint,
): { out: AutomationHandle; in: AutomationHandle } {
  const h = Math.max(0, after.row - before.row);
  return {
    out: {
      row: before.row + Math.max(0, Math.min(h, before.handleOut?.row ?? 0)),
      value: before.value + (before.handleOut?.value ?? 0),
    },
    in: {
      row: after.row + Math.max(-h, Math.min(0, after.handleIn?.row ?? 0)),
      value: after.value + (after.handleIn?.value ?? 0),
    },
  };
}

/** Value of the Bezier segment `before`..`after` at `row` (between the two), held to 0..1. */
export function bezierSegmentValue(before: AutomationPoint, after: AutomationPoint, row: number): number {
  const c = bezierControls(before, after);
  const at = (a: number, b: number, d: number, e: number, t: number): number => {
    const u = 1 - t;
    return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * d + t * t * t * e;
  };
  // The row along the curve never falls, so halving finds the one place it equals `row`.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (at(before.row, c.out.row, c.in.row, after.row, mid) < row) lo = mid; else hi = mid;
  }
  return Math.max(0, Math.min(1, at(before.value, c.out.value, c.in.value, after.value, (lo + hi) / 2)));
}

/**
 * Interpolate an automation curve value at a given row.
 * Handles all interpolation modes. Works with any AutomationCurve or bare points array.
 */
export function interpolateAutomationValue(
  points: AutomationPoint[],
  row: number,
  interpolation: InterpolationType = 'linear',
  mode: AutomationMode = 'curve',
): number | null {
  if (points.length === 0) return null;

  // Find surrounding points
  let before: AutomationPoint | null = null;
  let after: AutomationPoint | null = null;

  for (let i = 0; i < points.length; i++) {
    if (points[i].row <= row) before = points[i];
    if (points[i].row >= row) { after = points[i]; break; }
  }

  // Exact match or edge cases
  if (before && before.row === row) return before.value;
  if (after && after.row === row) return after.value;
  if (!before && after) return after.value;
  if (before && !after) return before.value;

  // Step mode — hold previous value
  if (mode === 'steps') return before ? before.value : null;

  if (mode === 'bezier' && before && after) return bezierSegmentValue(before, after, row);

  // Interpolate between surrounding points
  if (before && after) {
    const t = (row - before.row) / (after.row - before.row);
    const diff = after.value - before.value;

    // Per-point curveType override takes priority over global interpolation
    const segInterp = before.curveType ?? interpolation;

    switch (segInterp) {
      case 'linear':
        return before.value + diff * t;
      case 'exponential':
        return before.value + diff * (t * t);
      case 'easeIn':
        return before.value + diff * (t * t * t);
      case 'easeOut': {
        const tInv = 1 - t;
        return before.value + diff * (1 - tInv * tInv * tInv);
      }
      case 'easeBoth':
        if (t < 0.5) {
          return before.value + diff * (4 * t * t * t);
        } else {
          const s = 2 * t - 2;
          return before.value + diff * (1 + s * s * s / 2);
        }
      default:
        return before.value + diff * t;
    }
  }

  return null;
}

export const AUTOMATION_PRESETS: AutomationPreset[] = [
  {
    id: 'ramp-up',
    name: 'Ramp Up',
    shape: 'rampUp',
    points: [
      { row: 0, value: 0 },
      { row: 63, value: 1 },
    ],
  },
  {
    id: 'ramp-down',
    name: 'Ramp Down',
    shape: 'rampDown',
    points: [
      { row: 0, value: 1 },
      { row: 63, value: 0 },
    ],
  },
  {
    id: 'triangle',
    name: 'Triangle',
    shape: 'triangle',
    points: [
      { row: 0, value: 0 },
      { row: 31, value: 1 },
      { row: 63, value: 0 },
    ],
  },
  {
    id: 'sine',
    name: 'Sine Wave',
    shape: 'sine',
    points: Array.from({ length: 64 }, (_, i) => ({
      row: i,
      value: (Math.sin((i / 64) * Math.PI * 2) + 1) / 2,
    })),
  },
  {
    id: 'saw',
    name: 'Sawtooth',
    shape: 'saw',
    points: [
      { row: 0, value: 0 },
      { row: 31, value: 1 },
      { row: 32, value: 0 },
      { row: 63, value: 1 },
    ],
  },
  {
    id: 'reverse-saw',
    name: 'Reverse Saw',
    shape: 'reverseSaw',
    points: [
      { row: 0, value: 1 },
      { row: 31, value: 0 },
      { row: 32, value: 1 },
      { row: 63, value: 0 },
    ],
  },
  {
    id: 'square',
    name: 'Square',
    shape: 'square',
    points: [
      { row: 0, value: 1 },
      { row: 15, value: 1 },
      { row: 16, value: 0 },
      { row: 31, value: 0 },
      { row: 32, value: 1 },
      { row: 47, value: 1 },
      { row: 48, value: 0 },
      { row: 63, value: 0 },
    ],
  },
  {
    id: 'random',
    name: 'Random',
    shape: 'random',
    points: Array.from({ length: 16 }, (_, i) => ({
      row: i * 4,
      value: Math.random(),
    })),
  },
  {
    id: 'sine-2x',
    name: 'Sine 2x',
    shape: 'sine',
    points: Array.from({ length: 64 }, (_, i) => ({
      row: i,
      value: (Math.sin((i / 64) * Math.PI * 4) + 1) / 2,
    })),
  },
  {
    id: 'sine-4x',
    name: 'Sine 4x',
    shape: 'sine',
    points: Array.from({ length: 64 }, (_, i) => ({
      row: i,
      value: (Math.sin((i / 64) * Math.PI * 8) + 1) / 2,
    })),
  },
  {
    id: 'staircase-4',
    name: 'Staircase 4',
    shape: 'rampUp',
    points: [
      { row: 0, value: 0 },
      { row: 15, value: 0 },
      { row: 16, value: 0.33 },
      { row: 31, value: 0.33 },
      { row: 32, value: 0.66 },
      { row: 47, value: 0.66 },
      { row: 48, value: 1 },
      { row: 63, value: 1 },
    ],
  },
  {
    id: 'staircase-8',
    name: 'Staircase 8',
    shape: 'rampUp',
    points: Array.from({ length: 16 }, (_, i) => ({
      row: i * 4,
      value: Math.floor(i / 2) / 7,
    })),
  },
  // ── DJ-style filter sweeps (quadratic ease-in-out from DJQuantizedFX) ──
  {
    id: 'sweep-up',
    name: 'DJ Sweep Up',
    shape: 'sweepUp',
    points: Array.from({ length: 64 }, (_, i) => {
      const t = i / 63;
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      return { row: i, value: eased };
    }),
  },
  {
    id: 'sweep-down',
    name: 'DJ Sweep Down',
    shape: 'sweepDown',
    points: Array.from({ length: 64 }, (_, i) => {
      const t = i / 63;
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      return { row: i, value: 1 - eased };
    }),
  },
  {
    id: 'build-drop',
    name: 'Build & Drop',
    shape: 'buildDrop',
    points: (() => {
      const pts: AutomationPoint[] = [];
      // Sweep up to 1 over first 75% of pattern using DJ easing
      const buildEnd = 47; // ~75% of 64
      for (let i = 0; i <= buildEnd; i++) {
        const t = i / buildEnd;
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        pts.push({ row: i, value: eased });
      }
      // Sharp drop
      pts.push({ row: 48, value: 0 });
      pts.push({ row: 63, value: 0 });
      return pts;
    })(),
  },
];
