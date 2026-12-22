/** Which blend modes a lane can have, and the mode change itself (lane list and lane menu use the same action). */
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { readLaneBase } from '@/engine/automation/laneBase';
import { isBlended, type AutomationCurve, type LaneBlend } from '@typedefs/automation';
import { performanceRest } from './performanceLanes';

export const LANE_BLENDS: ReadonlyArray<{ id: LaneBlend; label: string; title: string }> = [
  { id: 'replace', label: 'Replace', title: 'The lane sets the value' },
  { id: 'add', label: 'Add', title: 'The lane moves the value up or down from where the knob is; the middle changes nothing' },
  { id: 'multiply', label: 'Multiply', title: 'The lane scales the value, 100 percent at the top' },
];

/** The value at which a lane of this mode leaves the knob alone. */
const NEUTRAL: Record<LaneBlend, number> = { replace: 1, add: 0.5, multiply: 1 };

/** The instrument a lane drives: the channel's own, else the first one its cells name. */
function laneInstrument(curve: AutomationCurve): number | null {
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  const pattern = patterns.find((p) => p.id === curve.patternId) ?? patterns[currentPatternIndex];
  const channel = pattern?.channels[curve.channelIndex];
  return channel?.instrumentId ?? channel?.rows.find((cell) => cell.instrument > 0)?.instrument ?? null;
}

/** Add and multiply need a knob to work on: a wheel, a dub move or the channel filter has none that can be read. */
export const canBlendLane = (curve: AutomationCurve): boolean =>
  performanceRest(curve.parameter) === null
  && readLaneBase(curve.parameter, curve.channelIndex, laneInstrument(curve)) !== null;

/** Change the mode. A lane that holds only its first point has no drawing yet: the point goes where it changes nothing. */
export function setLaneBlend(curveId: string, blend: LaneBlend): void {
  const { curves, updateCurve } = useAutomationStore.getState();
  const curve = curves.find((c) => c.id === curveId);
  if (!curve || (curve.blend ?? 'replace') === blend) return;
  if (blend !== 'replace' && !canBlendLane(curve)) return;
  const seedOnly = curve.points.length === 1 && (blend !== 'replace' || isBlended(curve));
  updateCurve(curveId, {
    blend,
    ...(seedOnly && { points: [{ ...curve.points[0], value: NEUTRAL[blend] }] }),
  });
}
