/** Where a lane changes nothing: the one place that knows the resting value of an automation lane. */
import { isBlended, type AutomationCurve, type LaneBlend } from '@typedefs/automation';
import { DUB_CHANNEL_SEND_PARAM, DUB_NKS_PARAMETERS, MIXER_NKS_PARAMETERS } from '@/midi/performance/synthParameterMaps';
import { NKSParameterType } from '@/midi/performance/types';
import { padLaneRest } from './padLanes';
import { performanceRest } from './performanceLanes';

/** The value at which a lane of this mode leaves the knob alone. */
export const NEUTRAL: Record<LaneBlend, number> = { replace: 1, add: 0.5, multiply: 1 };

/** Half a step of the 0 to 100 the header shows; a knob of 128 steps has no exact middle. */
const REST_TOLERANCE = 0.005;

/**
 * The resting value (0..1) of a lane, or null when the parameter has none of its own. An instrument knob, a dub bus
 * setting, a master effect and the tempo rest where the user left them, and that place moves without the lane changing.
 */
export function laneRest(curve: Pick<AutomationCurve, 'parameter' | 'blend'>): number | null {
  const { parameter, blend = 'replace' } = curve;
  if (isBlended(curve)) return NEUTRAL[blend];
  const rest = performanceRest(parameter) ?? padLaneRest(parameter);
  if (rest !== null) return rest;
  const def = MIXER_NKS_PARAMETERS.find((p) => p.id === parameter)
    // Of the dub list only the moves (off) and the channel send (closed) rest at their default.
    ?? DUB_NKS_PARAMETERS.find((p) => p.id === parameter && (p.type === NKSParameterType.BOOLEAN || p === DUB_CHANNEL_SEND_PARAM));
  return def ? (def.defaultValue - def.min) / (def.max - def.min) : null;
}

/** True when `value` is where the lane rests; false when that place is not known. */
export function isAtRest(curve: Pick<AutomationCurve, 'parameter' | 'blend'>, value: number): boolean {
  const rest = laneRest(curve);
  return rest !== null && Math.abs(value - rest) <= REST_TOLERANCE;
}
