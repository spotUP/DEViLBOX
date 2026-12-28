/**
 * The automation lanes of an Amiga Hybrid song. They are not stored: a lane of a knob is a view of the Set and Slide commands in
 * the cells of its track (hybridKnobLane.ts). This file keeps those views in the automation store, marked `fromCells`, so every
 * lane control draws and edits them like any other lane, and writes an edited one back into the cells.
 *
 * Plan: thoughts/shared/plans/2026-12-27-automation-lanes-as-effect-commands.md
 */
import type { Pattern, TrackerCell } from '@/types';
import type { AutomationCurve, AutomationPoint } from '@/types/automation';
import { HYBRID_MAX_COLUMNS, HYBRID_SET_PARAMETER, HYBRID_SLIDE_PARAMETER, hybridColumnBytes } from '@/engine/amigahybrid/amigaHybridCommands';
import { HYBRID_PARAMS, hybridParam, type HybridKind } from '@/engine/amigahybrid/amigaHybridParams';
import { setCellLanes, useAutomationStore } from '@/stores/useAutomationStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { notify } from '@/stores/useNotificationStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import {
  cellsFromLane, HYBRID_LANE, hybridKnobLimits, hybridKnobTicks, hybridLaneValue, hybridRowTicks, laneFromCells, type HybridKnob, type HybridLane, type HybridLanePoint,
} from './hybridKnobLane';

const SPEED_AT = 0x18; // the ticks per row of a .hyb file, in its header

type Limits = ReturnType<typeof hybridKnobLimits>;
/** Where a pattern begins in the song: the value of the knob and the ticks per row. */
interface Begin { start: number; speed: number }

const rowsOf = (pattern: Pattern, channel: number): readonly TrackerCell[] => pattern.channels[channel]?.rows ?? [];
const laneId = (patternId: string, channel: number, parameter: string): string => `cells-${patternId}-${channel}-${parameter}`;
const patchOf = (instrument: number | null | undefined) => (instrument ? useInstrumentStore.getState().instruments.find((i) => i.id === instrument)?.amigaHybrid : undefined);

/** Ticks per row at the start of the song; null without an Amiga Hybrid song. */
function songSpeed(): number | null {
  const file = useFormatStore.getState().amigaHybridFileData;
  return file && file.byteLength > SPEED_AT ? new Uint8Array(file)[SPEED_AT] : null;
}

/* What a knob does in a pattern, kept while the pattern and the instruments stay the same objects. */
let playedFor: unknown = null;
let playedCache = new WeakMap<Pattern, Map<string, { knob: HybridKnob; end: Begin }>>();

function play(pattern: Pattern, channel: number, limits: Limits, { start, speed }: Begin): { knob: HybridKnob; end: Begin } {
  const { instruments } = useInstrumentStore.getState();
  if (playedFor !== instruments) { playedFor = instruments; playedCache = new WeakMap(); }
  let known = playedCache.get(pattern);
  if (!known) playedCache.set(pattern, known = new Map());
  const key = `${channel}|${limits.parameter}|${limits.max}|${start}|${speed}`;
  let found = known.get(key);
  if (!found) {
    const cells = rowsOf(pattern, channel);
    const ticks = hybridRowTicks(cells.map((_, row) => pattern.channels.flatMap((c) => c.rows[row] ?? [])), speed);
    const knob: HybridKnob = { ...limits, start, ticks, reload: (instrument) => patchOf(instrument)?.params[limits.parameter] };
    found = { knob, end: { start: hybridKnobTicks(cells, knob).at(-1)?.at(-1) ?? start, speed: ticks.at(-1) ?? speed } };
    known.set(key, found);
  }
  return found;
}

/**
 * The knob in every pattern, as the song first comes to it; a pattern outside the order begins like the song.
 * shortcut: Jump to Order and Pattern Break are not followed, so a value carried over such a jump can start wrong; follow them when a song shows it.
 */
function knobInPatterns(channel: number, limits: Limits, speed: number): Map<number, HybridKnob> {
  const { patterns, patternOrder } = useTrackerStore.getState();
  const knobs = new Map<number, HybridKnob>();
  let at: Begin = { start: 0, speed };
  for (const index of patternOrder) {
    if (!patterns[index]) continue;
    const { knob, end } = play(patterns[index], channel, limits, at);
    if (!knobs.has(index)) knobs.set(index, knob);
    at = end;
  }
  patterns.forEach((pattern, index) => { if (!knobs.has(index)) knobs.set(index, play(pattern, channel, limits, { start: 0, speed }).knob); });
  return knobs;
}

/** The kinds of the instruments a track plays in a pattern, the first one first; a pattern without one goes on with the track before. */
function kindsOf(patternIndex: number, channel: number): HybridKind[] {
  const { patterns, patternOrder } = useTrackerStore.getState();
  const kinds = (index: number): HybridKind[] => (patterns[index] ? [...new Set(rowsOf(patterns[index], channel).flatMap((cell) => patchOf(cell.instrument)?.kind ?? []))] : []);
  const here = kinds(patternIndex);
  for (let i = patternOrder.indexOf(patternIndex) - 1; here.length === 0 && i >= 0; i--) here.push(...kinds(patternOrder[i]).slice(-1));
  if (here.length === 0) here.push(...[patchOf(patterns[patternIndex]?.channels[channel]?.instrumentId)?.kind ?? []].flat());
  return here;
}

const firstOf = <T>(kinds: readonly HybridKind[], find: (kind: HybridKind) => T | undefined): T | undefined => {
  for (const kind of kinds) { const found = find(kind); if (found) return found; }
  return undefined;
};

/** The knob a lane belongs to, with the cells it is written in; null when it is no lane of a Hybrid track. */
function laneTarget(patternId: string, channel: number, parameter: string): { index: number; cells: readonly TrackerCell[]; knob: HybridKnob } | null {
  if (!parameter.startsWith(HYBRID_LANE)) return null;
  const speed = songSpeed();
  const { patterns } = useTrackerStore.getState();
  const index = patterns.findIndex((p) => p.id === patternId);
  if (speed === null || !patterns[index]?.channels[channel]) return null;
  const def = firstOf(kindsOf(index, channel), (kind) => hybridParam(kind, parameter.slice(HYBRID_LANE.length)));
  const knob = def && def.bit === undefined ? knobInPatterns(channel, hybridKnobLimits(def), speed).get(index) : undefined;
  return knob ? { index, cells: rowsOf(patterns[index], channel), knob } : null;
}

const commandsCache = new WeakMap<readonly TrackerCell[], number[]>();
/** The knobs that the commands of a track move. */
function movedKnobs(rows: readonly TrackerCell[]): number[] {
  let moved = commandsCache.get(rows);
  if (!moved) {
    const found = new Set<number>();
    for (const cell of rows) {
      for (let column = 0; column < HYBRID_MAX_COLUMNS; column++) {
        const [command, parameter] = hybridColumnBytes(cell, column);
        if (command === HYBRID_SET_PARAMETER || command === HYBRID_SLIDE_PARAMETER) found.add(parameter);
      }
    }
    commandsCache.set(rows, moved = [...found]);
  }
  return moved;
}

/** Every lane that the commands of the song make. */
function lanesOfSong(speed: number): AutomationCurve[] {
  const { patterns } = useTrackerStore.getState();
  const walks = new Map<string, Map<number, HybridKnob>>();
  return patterns.flatMap((pattern, index) => pattern.channels.flatMap((_, channel) => {
    const rows = rowsOf(pattern, channel), moved = movedKnobs(rows);
    if (moved.length === 0) return [];
    const kinds = kindsOf(index, channel);
    return moved.flatMap((offset): AutomationCurve[] => {
      const def = firstOf(kinds, (kind) => HYBRID_PARAMS[kind].find((p) => p.offset === offset && p.bit === undefined));
      if (!def) return [];
      const limits = hybridKnobLimits(def), walk = `${channel}|${offset}|${limits.max}`;
      if (!walks.has(walk)) walks.set(walk, knobInPatterns(channel, limits, speed));
      return [curveOf(pattern.id, channel, HYBRID_LANE + def.key, laneFromCells(rows, walks.get(walk)!.get(index)!))];
    });
  }));
}

const curveOf = (patternId: string, channelIndex: number, parameter: string, lane: HybridLane): AutomationCurve =>
  ({ id: laneId(patternId, channelIndex, parameter), patternId, channelIndex, parameter, ...lane, enabled: true, fromCells: true });

/** Of each lane: what its cells said when it was last written or drawn (`cells`), and the points it had then. */
const last = new Map<string, { cells: string; points: readonly AutomationPoint[] }>();
const told = new Map<string, string>(); // the refused rows the person has read about
const NO_COMMANDS = '[]';

/** Draw the lanes again from the cells. A lane whose commands are still the ones it wrote keeps its own points and handles. */
function refresh(): void {
  const store = useAutomationStore.getState();
  const speed = songSpeed();
  const shown = new Map(store.curves.filter((c) => c.fromCells).map((c) => [c.id, c]));
  if (speed === null && shown.size === 0) return;
  // A lane that was stored in the song before its cells could hold it plays on by itself.
  const stored = store.curves.filter((c) => !c.fromCells);
  const taken = new Set(stored.map((c) => laneId(c.patternId, c.channelIndex, c.parameter)));
  const lanes = (speed === null ? [] : lanesOfSong(speed)).filter((c) => !taken.has(c.id)).map((lane) => {
    const cells = JSON.stringify(lane.points), before = shown.get(lane.id);
    shown.delete(lane.id);
    if (before && last.get(lane.id)?.cells === cells) return before;
    last.set(lane.id, { cells, points: lane.points });
    return lane;
  });
  // A lane without commands stays open while its track is there: just opened, switched off, or emptied by an undo.
  const { patterns } = useTrackerStore.getState();
  for (const lane of speed === null ? [] : shown.values()) {
    if (!patterns.some((p) => p.id === lane.patternId && p.channels[lane.channelIndex])) continue;
    const kept = lane.points.length === 0 || last.get(lane.id)?.cells === NO_COMMANDS;
    last.set(lane.id, { cells: NO_COMMANDS, points: kept ? lane.points : [] });
    lanes.push(kept ? lane : { ...lane, points: [], refused: undefined });
  }
  const curves = [...stored, ...lanes];
  if (curves.length !== store.curves.length || curves.some((c, i) => c !== store.curves[i])) useAutomationStore.setState({ curves });
}

/** The points without the command bytes of a point that was moved: those belong to where it stood. */
const drawnPoints = (points: readonly HybridLanePoint[], before: readonly HybridLanePoint[]): HybridLanePoint[] => points.map((point) => {
  if (point.command === undefined && point.p2 === undefined) return point;
  if (before.some((b) => b.row === point.row && b.value === point.value)) return point;
  const { command: _command, p2: _p2, ...drawn } = point;
  return drawn;
});

/** Put an edited lane into the cells of its track, as one undo step per gesture. */
function write(curve: AutomationCurve): void {
  const target = laneTarget(curve.patternId, curve.channelIndex, curve.parameter);
  if (!target) return;
  const { index, cells, knob } = target;
  const points = drawnPoints(curve.points, last.get(curve.id)?.points ?? []);
  const { cells: written, refused } = cellsFromLane({ ...curve, points: curve.enabled ? points : [] }, knob, cells);
  const changed = written.flatMap((cell, row) => (cell !== cells[row] && JSON.stringify(cell) !== JSON.stringify(cells[row]) ? [row] : []));
  const { recordMode } = useAutomationStore.getState();
  if (changed.length > 0) {
    // A recording pass moves several lanes at once and is one step; pushCurvesAction ends a gesture.
    useTrackerStore.getState().multiPatternEdit('Edit Automation Lane', (song) => {
      const { rows } = song.patterns[index].channels[curve.channelIndex];
      for (const row of changed) rows[row] = written[row];
    }, undefined, `lane|${recordMode ? 'recording' : curve.id}`);
  }
  const lane = laneFromCells(rowsOf(useTrackerStore.getState().patterns[index], curve.channelIndex), knob);
  // A row without room keeps its cell, so the lane shows what the song plays there and not what was drawn.
  const shown = refused.length > 0 ? lane.points : points;
  last.set(curve.id, { cells: JSON.stringify(lane.points), points: shown });
  useAutomationStore.setState((state) => {
    const mine = state.curves.find((c) => c.id === curve.id);
    if (!mine) return;
    mine.points = shown;
    if (refused.length > 0) Object.assign(mine, { mode: lane.mode, interpolation: lane.interpolation, refused });
    else delete mine.refused;
  });
  const rows = refused.join(', ');
  if (rows && told.get(curve.id) !== rows) {
    notify.warning(`No free effect column on ${refused.length === 1 ? 'row' : 'rows'} ${rows}. The lane is not written there.`);
  }
  told.set(curve.id, rows);
}

/** The value the knob has on the first row of the pattern on screen, for the first point of a new lane. */
export function hybridLaneSeed(parameter: string, channel: number): number | null {
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  const target = laneTarget(patterns[currentPatternIndex]?.id ?? '', channel, parameter);
  if (!target) return null;
  const { cells: [first], knob } = target;
  return hybridLaneValue((first?.instrument ? knob.reload?.(first.instrument) : undefined) ?? knob.start, knob);
}

/** Keep the lanes and the cells of the loaded Amiga Hybrid song the same. Returns the way to stop. */
export function startHybridLanes(): () => void {
  let waiting = false;
  const later = (): void => {
    if (waiting) return;
    waiting = true;
    queueMicrotask(() => { waiting = false; refresh(); });
  };
  setCellLanes({
    idOf: (patternId, channel, parameter) => (laneTarget(patternId, channel, parameter) ? laneId(patternId, channel, parameter) : null),
    write,
    refresh: later,
  });
  const stops = [
    useTrackerStore.subscribe((s, p) => { if (s.patterns !== p.patterns || s.patternOrder !== p.patternOrder) later(); }),
    useInstrumentStore.subscribe((s, p) => { if (s.instruments !== p.instruments) later(); }),
    useFormatStore.subscribe((s, p) => { if (s.amigaHybridFileData !== p.amigaHybridFileData) later(); }),
  ];
  later();
  return () => { stops.forEach((stop) => stop()); setCellLanes(null); };
}
