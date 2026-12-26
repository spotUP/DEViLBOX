/**
 * Edits of a FastTracker 2 instrument envelope and of the note-to-sample map. Every function returns a new value.
 *
 * Limits from the FastTracker 2 source (ft2_inst_ed.c, the envelope mouse and button handlers): 12 points, ticks
 * 0 to 324, volume 0 to 64, panning 0 to 63 with 32 as the centre. The ten stored shapes follow MilkyTracker's
 * instrument editor (Peter Barth and Christopher O'Neill).
 */
import type { EnvelopePoints } from '@typedefs/tracker';
import { XM_MAP_SIZE, XM_MAX_ENVELOPE_POINTS } from '@lib/import/formats/xmInstrumentBody';

export type EnvelopeKind = 'volume' | 'panning';
export const MAX_ENVELOPE_TICK = 324;
const MAX_ENVELOPE_VALUE: Record<EnvelopeKind, number> = { volume: 64, panning: 63 };
/** The value the level scale turns around: silence for volume, the centre for panning. */
const LEVEL_ORIGIN: Record<EnvelopeKind, number> = { volume: 0, panning: 32 };

const clamp = (v: number, low: number, high: number): number => Math.max(low, Math.min(high, Math.round(v)));

type Mark = 'sustainPoint' | 'loopStartPoint' | 'loopEndPoint';
const MARKS: Mark[] = ['sustainPoint', 'loopStartPoint', 'loopEndPoint'];

/** The envelope of an instrument that has none: off, and flat at full volume or at the centre. */
export function flatEnvelope(kind: EnvelopeKind): EnvelopePoints {
  const value = kind === 'volume' ? 64 : 32;
  return { enabled: false, points: [{ tick: 0, value }, { tick: MAX_ENVELOPE_TICK, value }], sustainPoint: null, loopStartPoint: null, loopEndPoint: null };
}

/** Move a point; it stays between its neighbours, and the first stays at tick 0. */
export function movePoint(env: EnvelopePoints, index: number, tick: number, value: number, kind: EnvelopeKind): EnvelopePoints {
  const low = index === 0 ? 0 : env.points[index - 1]!.tick + 1;
  const next = env.points[index + 1];
  const high = index === 0 ? 0 : next ? next.tick - 1 : MAX_ENVELOPE_TICK;
  const moved = { tick: clamp(tick, low, Math.max(low, high)), value: clamp(value, 0, MAX_ENVELOPE_VALUE[kind]) };
  return { ...env, points: env.points.map((p, i) => (i === index ? moved : p)) };
}

/** Add a point; `index` is where it landed, -1 when the envelope is full or a point already holds the tick. */
export function addPoint(env: EnvelopePoints, tick: number, value: number, kind: EnvelopeKind): { env: EnvelopePoints; index: number } {
  const at = clamp(tick, 0, MAX_ENVELOPE_TICK);
  if (env.points.length >= XM_MAX_ENVELOPE_POINTS || env.points.some((p) => p.tick === at)) return { env, index: -1 };
  const found = env.points.findIndex((p) => p.tick > at);
  const index = found < 0 ? env.points.length : found;
  const next: EnvelopePoints = { ...env, points: [...env.points.slice(0, index), { tick: at, value: clamp(value, 0, MAX_ENVELOPE_VALUE[kind]) }, ...env.points.slice(index)] };
  for (const m of MARKS) if (env[m] !== null && env[m]! >= index) next[m] = env[m]! + 1;
  return { env: next, index };
}

/** Remove a point. The first point and the last two stay, as in FastTracker 2; a mark on the point is taken off. */
export function removePoint(env: EnvelopePoints, index: number): EnvelopePoints {
  if (index <= 0 || index >= env.points.length || env.points.length <= 2) return env;
  const next: EnvelopePoints = { ...env, points: env.points.filter((_, i) => i !== index) };
  for (const m of MARKS) {
    const mark = env[m];
    if (mark === null) continue;
    next[m] = mark === index ? null : mark > index ? mark - 1 : mark;
  }
  // A loop needs both ends.
  if (next.loopStartPoint === null || next.loopEndPoint === null) next.loopStartPoint = next.loopEndPoint = null;
  return next;
}

/** Set the sustain point, or take it off when it is already there. */
export function toggleSustain(env: EnvelopePoints, index: number): EnvelopePoints {
  return { ...env, sustainPoint: env.sustainPoint === index ? null : index };
}

/** Put one end of the loop on a point. The other end follows when it would lie on the wrong side. */
export function setLoopEnd(env: EnvelopePoints, end: 'start' | 'end', index: number): EnvelopePoints {
  const last = env.points.length - 1;
  if (end === 'start') return { ...env, loopStartPoint: index, loopEndPoint: Math.max(index, env.loopEndPoint ?? last) };
  return { ...env, loopEndPoint: index, loopStartPoint: Math.min(index, env.loopStartPoint ?? 0) };
}

/** Stretch the envelope in time and level (1 = unchanged). Points keep their order and at least a tick between them. */
export function scaleEnvelope(env: EnvelopePoints, time: number, level: number, kind: EnvelopeKind): EnvelopePoints {
  const origin = LEVEL_ORIGIN[kind];
  const count = env.points.length;
  let previous = -1;
  const points = env.points.map((p, i) => {
    const tick = i === 0 ? 0 : clamp(p.tick * time, previous + 1, MAX_ENVELOPE_TICK - (count - 1 - i));
    previous = tick;
    return { tick, value: clamp(origin + (p.value - origin) * level, 0, MAX_ENVELOPE_VALUE[kind]) };
  });
  return { ...env, points };
}

/** An envelope from the clipboard or a stored shape, inside the limits of `kind`. */
export const fitEnvelope = (env: EnvelopePoints, kind: EnvelopeKind): EnvelopePoints => scaleEnvelope(env, 1, 1, kind);

/** Give keys `from` to `to` (0 = C-0) the sample `sample`. An empty map plays sample 0 on every key. */
export function mapKeys(map: readonly number[] | undefined, from: number, to: number, sample: number): number[] {
  const low = Math.min(from, to), high = Math.max(from, to);
  return Array.from({ length: XM_MAP_SIZE }, (_, key) => (key >= low && key <= high ? sample : map?.[key] ?? 0));
}

export interface StoredShape { name: string; env: EnvelopePoints }
export const SHAPE_COUNT = 10;

const shape = (name: string, points: [number, number][], marks: Partial<Pick<EnvelopePoints, Mark>> = {}): StoredShape => ({
  name,
  env: { enabled: true, points: points.map(([tick, value]) => ({ tick, value })), sustainPoint: null, loopStartPoint: null, loopEndPoint: null, ...marks },
});

export const DEFAULT_SHAPES: Record<EnvelopeKind, StoredShape[]> = {
  volume: [
    shape('Full', [[0, 64], [16, 0]], { sustainPoint: 0 }),
    shape('Pluck', [[0, 64], [4, 32], [12, 12], [40, 0]]),
    shape('Long decay', [[0, 64], [48, 28], [120, 8], [220, 0]]),
    shape('Slow attack', [[0, 0], [48, 64], [96, 0]], { sustainPoint: 1 }),
    shape('Swell', [[0, 0], [100, 64], [200, 0]]),
    shape('Attack and sustain', [[0, 64], [12, 40], [40, 0]], { sustainPoint: 1 }),
    shape('Gate', [[0, 64], [8, 64], [9, 0]]),
    shape('Tremolo', [[0, 64], [8, 32], [16, 64]], { loopStartPoint: 0, loopEndPoint: 2 }),
    shape('Pulse', [[0, 64], [5, 64], [6, 0], [11, 0], [12, 64]], { loopStartPoint: 0, loopEndPoint: 4 }),
    shape('Echo', [[0, 64], [16, 0], [17, 36], [32, 0], [33, 18], [48, 0]]),
  ],
  panning: [
    shape('Centre', [[0, 32], [16, 32]]),
    shape('Left to right', [[0, 0], [96, 63]]),
    shape('Right to left', [[0, 63], [96, 0]]),
    shape('Slow sway', [[0, 32], [48, 63], [144, 0], [192, 32]], { loopStartPoint: 0, loopEndPoint: 3 }),
    shape('Fast sway', [[0, 32], [6, 63], [18, 0], [24, 32]], { loopStartPoint: 0, loopEndPoint: 3 }),
    shape('Ping pong', [[0, 0], [11, 0], [12, 63], [23, 63], [24, 0]], { loopStartPoint: 0, loopEndPoint: 4 }),
    shape('Narrow sway', [[0, 32], [24, 44], [72, 20], [96, 32]], { loopStartPoint: 0, loopEndPoint: 3 }),
    shape('Start left', [[0, 0], [24, 32]]),
    shape('Start right', [[0, 63], [24, 32]]),
    shape('Widening', [[0, 32], [24, 40], [48, 20], [80, 52], [112, 8], [144, 63]]),
  ],
};
