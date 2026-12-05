/**
 * The intensity slider is heard: fires per 64 bars rise with it, for every
 * persona. Owner 2026-12-05: "is the intensity slider working at all?" It only
 * reached the rule table's roll (linear) and never the planner; 0.2 and 0.9
 * were about 2x apart, most of the low end being the seam drops, which stay.
 *
 * Measured after the fix (seeds 1-4, averaged): 4.0 / 7.9 / 16.6 fires per
 * 64 bars (before: 4.6 / 7.9 / 10.3). The smallest single step is tubby
 * 0.2 -> 0.5 at 1.56x: the low end keeps its three seam drops (they bypass the
 * roll), and 0.35-0.5 stays as tuned so the persona coverage census holds.
 * Each step must be at least 1.4x: one more move every 8-16 bars, which a
 * listener hears within a couple of phrases, with room below the measured
 * 1.56x for a persona retune.
 */
import { describe, expect, it } from 'vitest';
import { performFires, ROLES } from './autoDubCensus';
import type { AutoDubPersonaId } from '@/stores/useDubStore';

const PERSONAS: AutoDubPersonaId[] = ['custom', 'tubby', 'scientist', 'perry', 'madProfessor', 'jammy'];
const MIN_STEP = 1.4;

const firesPer64 = (id: AutoDubPersonaId, intensity: number): number => {
  let n = 0;
  for (let seed = 1; seed <= 4; seed++) n += performFires(id, seed, intensity, ROLES).length;
  return n / 4;
};

describe('Auto Dub intensity drives the fire rate', () => {
  for (const id of PERSONAS) {
    it(`${id}: fires rise 0.2 -> 0.5 -> 0.9 by at least ${MIN_STEP}x a step`, () => {
      const [low, mid, high] = [0.2, 0.5, 0.9].map(i => firesPer64(id, i));
      expect(mid, `0.5 vs 0.2 (${low} -> ${mid})`).toBeGreaterThanOrEqual(low * MIN_STEP);
      expect(high, `0.9 vs 0.5 (${mid} -> ${high})`).toBeGreaterThanOrEqual(mid * MIN_STEP);
    });
  }
});
