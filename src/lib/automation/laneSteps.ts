/**
 * Lanes whose parameter has named steps instead of a range. Such a lane holds each value until the next point (curve
 * mode 'steps'): a line between two steps would play every step in between.
 */
import type { WobbleLFOSync } from '@/types/instrument/tonejs';
import { PAD_ON_LANE } from './padLanes';

/** Slow to fast. A lane stores the place in this list, so songs depend on it: never reorder, insert or remove. */
export const WOBBLE_SYNC_STEPS = [
  'free', '1/1', '1/2D', '1/2', '1/2T', '1/4D', '1/4', '1/4T', '1/8D', '1/8', '1/8T', '1/16D', '1/16', '1/16T', '1/32', '1/32T',
] as const satisfies readonly WobbleLFOSync[];

/** Cycles per 4 beats of each tempo step: the Wobble Bass LFO and the modulators run on these. */
export const WOBBLE_SYNC_CYCLES: Readonly<Record<string, number>> = {
  '1/1': 1, '1/2': 2, '1/2T': 3, '1/2D': 1.5, '1/4': 4, '1/4T': 6, '1/4D': 3, '1/8': 8, '1/8T': 12, '1/8D': 6,
  '1/16': 16, '1/16T': 24, '1/16D': 12, '1/32': 32, '1/32T': 48,
};

export const WOBBLE_VOICE_STEPS: readonly string[] = Array.from({ length: 16 }, (_, i) => String(i + 1));

const STEPPED_LANES: Readonly<Record<string, readonly string[]>> = {
  'wobblebass.lfo.sync': WOBBLE_SYNC_STEPS,
  'wobblebass.unison.voices': WOBBLE_VOICE_STEPS,
  [PAD_ON_LANE]: ['Off', 'On'],
};

/** The step names of a lane, first step at value 0 and last at 1; null for a lane that moves freely. */
export const laneSteps = (parameter: string): readonly string[] | null => STEPPED_LANES[parameter] ?? null;

/** The mode a new lane of this parameter starts in. */
export const laneMode = (parameter: string): 'steps' | 'curve' => (laneSteps(parameter) ? 'steps' : 'curve');
