/**
 * The Bezier lane (points with two handles, 2026-12-23): one function gives the value that is
 * drawn, played and exported; a lane of an old song keeps every value it had; a song file keeps
 * the handles; and a row always has exactly one value, whatever the handles say.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  bezierControls, interpolateAutomationValue,
  type AutomationCurve, type AutomationMode, type AutomationPoint, type InterpolationType,
} from '@typedefs/automation';
import { makeLaneEvaluator, sampleLane, LANE_SAMPLES_PER_CELL } from '../lanePath';
import { savedSongToApply, savedSongToJson } from '@/lib/song/savedSong';
import { presetPointsForRows, useAutomationStore } from '@stores/useAutomationStore';

/** interpolateAutomationValue as it stood on 2026-12-22, before the Bezier lane. Never edit. */
function valueBeforeBezier(
  points: AutomationPoint[], row: number, interpolation: InterpolationType = 'linear', mode: string = 'curve',
): number | null {
  if (points.length === 0) return null;
  let before: AutomationPoint | null = null;
  let after: AutomationPoint | null = null;
  for (let i = 0; i < points.length; i++) {
    if (points[i].row <= row) before = points[i];
    if (points[i].row >= row) { after = points[i]; break; }
  }
  if (before && before.row === row) return before.value;
  if (after && after.row === row) return after.value;
  if (!before && after) return after.value;
  if (before && !after) return before.value;
  if (mode === 'steps') return before ? before.value : null;
  if (before && after) {
    const t = (row - before.row) / (after.row - before.row);
    const diff = after.value - before.value;
    const segInterp = before.curveType ?? interpolation;
    switch (segInterp) {
      case 'linear': return before.value + diff * t;
      case 'exponential': return before.value + diff * (t * t);
      case 'easeIn': return before.value + diff * (t * t * t);
      case 'easeOut': { const tInv = 1 - t; return before.value + diff * (1 - tInv * tInv * tInv); }
      case 'easeBoth':
        if (t < 0.5) return before.value + diff * (4 * t * t * t);
        { const s = 2 * t - 2; return before.value + diff * (1 + s * s * s / 2); }
      default: return before.value + diff * t;
    }
  }
  return null;
}

const INTERPOLATIONS: InterpolationType[] = ['linear', 'exponential', 'easeIn', 'easeOut', 'easeBoth'];
const OLD_MODES: AutomationMode[] = ['steps', 'curve', 'keyframes'];
const rowsOf = (last: number): number[] => Array.from({ length: last * 8 + 17 }, (_, k) => k / 8 - 1);

const bent: AutomationPoint[] = [
  { row: 0, value: 0.1, handleOut: { row: 3, value: 0.7 } },
  { row: 8, value: 0.9, handleIn: { row: -2, value: 0 }, handleOut: { row: 2, value: 0 } },
  { row: 16, value: 0.2, handleIn: { row: -6, value: 0.5 }, corner: true },
];

describe('lanes of old songs', () => {
  it('give the value they always gave, in every mode and easing', () => {
    const points: AutomationPoint[] = [
      { row: 0, value: 0.2 }, { row: 3.25, value: 0.9, curveType: 'easeOut' }, { row: 7, value: 0.05 },
      { row: 12, value: 1, curveType: 'exponential' }, { row: 30, value: 0.4 },
    ];
    let compared = 0;
    for (const mode of OLD_MODES) for (const interpolation of INTERPOLATIONS) for (const row of rowsOf(32)) {
      expect(interpolateAutomationValue(points, row, interpolation, mode)).toBe(valueBeforeBezier(points, row, interpolation, mode));
      compared++;
    }
    expect(compared).toBe(3 * 5 * 273);
  });

  it('ignore handles: only a Bezier lane reads them', () => {
    for (const mode of OLD_MODES) for (const row of rowsOf(16)) {
      expect(interpolateAutomationValue(bent, row, 'linear', mode)).toBe(valueBeforeBezier(bent, row, 'linear', mode));
    }
  });
});

describe('Bezier lane', () => {
  const at = (row: number, points = bent) => interpolateAutomationValue(points, row, 'linear', 'bezier')!;

  it('is a straight line between points that have no handles', () => {
    const plain = bent.map(({ row, value }) => ({ row, value }));
    for (const row of rowsOf(16)) expect(at(row, plain)).toBeCloseTo(valueBeforeBezier(plain, row)!, 9);
  });

  it('passes through its points and bends between them', () => {
    for (const p of bent) expect(at(p.row)).toBe(p.value);
    // The first handle pulls the value up early: well above the straight line at row 2.
    expect(at(2)).toBeGreaterThan(0.1 + (0.8 * 2) / 8 + 0.1);
  });

  it('gives one value per row, inside 0..1, however far a handle is pulled', () => {
    const wild: AutomationPoint[] = [
      { row: 0, value: 0.5, handleOut: { row: 40, value: 9 } },
      { row: 4, value: 0.5, handleIn: { row: -40, value: -9 }, handleOut: { row: -5, value: 2 } },
      { row: 8, value: 0, handleIn: { row: 7, value: 3 } },
    ];
    const c = bezierControls(wild[0], wild[1]);
    expect(c.out.row).toBe(4); // held at the next point's row
    expect(c.in.row).toBe(0); // held at the previous point's row
    expect(bezierControls(wild[1], wild[2]).out.row).toBe(4); // a handle never points back in time
    expect(bezierControls(wild[1], wild[2]).in.row).toBe(8);
    for (const row of rowsOf(8)) {
      const v = at(row, wild);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    // Close rows give close values wherever the row moves along the curve: no jump back in time.
    expect(Math.abs(at(6, wild) - at(6.001, wild))).toBeLessThan(0.01);
  });

  it('is drawn with the values it plays', () => {
    const draw = makeLaneEvaluator(bent, 'bezier');
    for (const row of rowsOf(16)) expect(draw(row)).toBe(at(row));
    // The grid's lane behind the notes (pattern renderer) reads the same values.
    const lane = sampleLane(bent, 17, 'bezier')!;
    const n = LANE_SAMPLES_PER_CELL;
    for (let k = 0; k < lane.samples.length; k++) expect(lane.samples[k]).toBeCloseTo(at((k + 0.5) / n - 0.5), 6);
  });

  it('is kept by a song file: mode, handles and corner', () => {
    const curve: AutomationCurve = {
      id: 'c1', patternId: 'a', channelIndex: 0, parameter: 'tb303.cutoff', mode: 'bezier', interpolation: 'linear', points: bent, enabled: true,
    };
    const old: AutomationCurve = { ...curve, id: 'c2', mode: 'curve', interpolation: 'easeBoth', points: [{ row: 0, value: 0 }, { row: 9, value: 1 }] };
    const song = { metadata: {}, bpm: 125, patterns: [{ id: 'a', name: 'A', length: 64, channels: [] }], instruments: [], automation: [curve, old] };
    const loaded = savedSongToApply(JSON.parse(savedSongToJson(song)) as never).extras?.automation;
    expect(loaded).toEqual([curve, old]);
  });
});

describe('Bezier lane in the store', () => {
  let id = '';
  beforeEach(() => {
    const s = useAutomationStore.getState();
    s.reset();
    id = s.addCurve('p', 0, 'tb303.cutoff');
    s.addPoint(id, 0, 0);
    s.addPoint(id, 8, 1);
    s.addPoint(id, 16, 0.5);
  });
  const curve = () => useAutomationStore.getState().curves.find((c) => c.id === id)!;

  it('a lane stays as it was until a handle is set, then it is a Bezier lane', () => {
    expect(curve().mode).toBe('curve');
    useAutomationStore.getState().setPointHandles(id, 8, { handleIn: { row: -2, value: 0 }, handleOut: { row: 2, value: 0 } });
    expect(curve().mode).toBe('bezier');
    expect(curve().points[1]).toEqual({ row: 8, value: 1, handleIn: { row: -2, value: 0 }, handleOut: { row: 2, value: 0 } });
    useAutomationStore.getState().setPointHandles(id, 8, { handleIn: null, corner: true });
    expect(curve().points[1]).toEqual({ row: 8, value: 1, handleOut: { row: 2, value: 0 }, corner: true });
    expect(useAutomationStore.getState().getValueAtRow(id, 9)).toBe(interpolateAutomationValue(curve().points, 9, 'linear', 'bezier'));
  });

  it('a lane of choices takes no handles', () => {
    const s = useAutomationStore.getState();
    const stepped = s.addCurve('p', 0, 'wobblebass.lfo.sync');
    s.addPoint(stepped, 0, 0);
    s.setPointHandles(stepped, 0, { handleOut: { row: 1, value: 0.2 } });
    const after = useAutomationStore.getState().curves.find((c) => c.id === stepped)!;
    expect(after.mode).not.toBe('bezier');
    expect(after.points[0].handleOut).toBeUndefined();
  });

  it('a moved point keeps its handles and never passes a neighbour', () => {
    const s = useAutomationStore.getState();
    s.setPointHandles(id, 8, { handleOut: { row: 2, value: 0.1 } });
    s.movePoint(id, 8, 11, 0.25);
    expect(curve().points[1]).toEqual({ row: 11, value: 0.25, handleOut: { row: 2, value: 0.1 } });
    s.movePoint(id, 11, 16, 2);
    expect(curve().points.map((p) => p.row)).toEqual([0, 11, 16]);
    expect(curve().points[1].value).toBe(1);
  });

  it('a preset goes on the chosen rows only', () => {
    const s = useAutomationStore.getState();
    const triangle = s.presets.find((p) => p.id === 'triangle')!;
    expect(presetPointsForRows(triangle, 4, 12)).toEqual([{ row: 4, value: 0 }, { row: 8, value: 1 }, { row: 12, value: 0 }]);
    s.applyPresetToRows(id, triangle, 12, 4);
    expect(curve().points).toEqual([{ row: 0, value: 0 }, { row: 4, value: 0 }, { row: 8, value: 1 }, { row: 12, value: 0 }, { row: 16, value: 0.5 }]);
    // A preset longer than the rows: one point per row, never two.
    const sine = s.presets.find((p) => p.id === 'sine')!;
    const rows = presetPointsForRows(sine, 0, 7).map((p) => p.row);
    expect(rows).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
});
