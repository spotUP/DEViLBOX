import { describe, it, expect } from 'vitest';
import { chooseMixOut } from '../transitionPlanner';
import { corpusAnalysis } from '../testing/corpus';

// AUTODJ-EARLY-CUT (owner 2026-11-28): "chip tunes are often short and it cuts them 1 minute early".
// The plan is made right after the preload, which starts long before the end of a short track; the
// mix-out then took the first phrase after the plan time. It must sit near the end of the track.
describe('the mix-out plays the track out', () => {
  for (const id of ['breakdowns', 'tracker', 'steady'] as const) {
    it(`${id}: planned early in the track, the mix-out still lands in the last 16 bars`, () => {
      const a = corpusAnalysis(id);
      const barSec = a.downbeats.meter.beatsPerBar * 60 / a.bpm;
      const lengthSec = 4 * barSec;
      const end = a.cuePoints.finalBeat ?? a.durationSec;
      const m = chooseMixOut(a, 5, lengthSec, 2, 0.5, barSec);
      expect(m.time + lengthSec).toBeLessThanOrEqual(end + 0.5);
      expect(end - (m.time + lengthSec)).toBeLessThan(16 * barSec);
    });
  }
});
