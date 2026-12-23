/**
 * The three lanes of the X/Y effect pad (down, X, Y) and the pad setup a song with such lanes carries.
 * A lane on a channel plays the pad on that channel, a lane on the Global row (-1) plays it on the master.
 */
import { getPadProgram, PAD_AXES, type PadSlot } from '@/lib/xypad/padPrograms';
import type { AutomationCurve } from '@typedefs/automation';

export const PAD_ON_LANE = 'pad.on';
export const PAD_X_LANE = 'pad.x';
export const PAD_Y_LANE = 'pad.y';

export const isPadLane = (parameter: string): boolean => parameter.startsWith('pad.');

/** Where the pad rests: up, and in the middle. Null for any other parameter. */
export const padLaneRest = (parameter: string): number | null =>
  isPadLane(parameter) ? (parameter === PAD_ON_LANE ? 0 : 0.5) : null;

/** The lane channel of a pad target; null for a DJ deck, which has no lanes. */
export function padLaneChannel(target: string): number | null {
  if (target === 'master') return -1;
  return target.startsWith('channel:') ? Number(target.slice(8)) : null;
}
export const padLaneTarget = (channelIndex: number): string => (channelIndex < 0 ? 'master' : `channel:${channelIndex}`);

/** The effects the lanes were recorded with. */
export interface PadSetup { slots: PadSlot[]; space: number }

export const hasPadLanes = (curves: AutomationCurve[]): boolean =>
  curves.some((c) => isPadLane(c.parameter) && c.points.length > 0);

/** The pad setup of a song file; null when it is missing or damaged (the lanes then play the user's own slots). */
export function readPadSetup(raw: unknown): PadSetup | null {
  const { slots, space } = (raw ?? {}) as Partial<PadSetup>;
  const unit = (v: unknown): boolean => typeof v === 'number' && v >= 0 && v <= 1;
  if (!Array.isArray(slots) || slots.length === 0 || !unit(space)) return null;
  const good = slots.every((s) => s && typeof s.on === 'boolean' && unit(s.depth)
    && getPadProgram(s.program) && PAD_AXES.some((a) => a.value === s.axes));
  return good ? { slots, space: space! } : null;
}
