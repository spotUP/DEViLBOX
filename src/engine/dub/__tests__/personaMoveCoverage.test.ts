/**
 * Owner report 2026-12-05 (DUB-PERSONA-COVERAGE): the Auto Dub personas "use
 * very little of what is available to them". A census over the real planner
 * and chooser found three causes in the planner/chooser, not in the personas:
 *  - the two signature drops (riddimSection, masterDrop) were forced on every
 *    planner DROP, so every persona spent 43 % of its fires on the same pair;
 *  - TRANSITION / SPACE ticks met rules whose bar clocks never agreed
 *    with the planner tick, so channelMute, filterDrop, versionDrop, tapeStop,
 *    madProfPingPong ... never fired;
 *  - dubStab had a move and intentions but no rule.
 * Before the fix, seeds 1-6 at intensity 0.35 on the 8-channel riddim gave
 * custom 9, tubby 13, scientist 11, perry 15, madProfessor 10, jammy 9 distinct
 * moves and 43-50 % signature drops. After it custom, perry and madProfessor
 * measure 12 / 16 / 13 (the floors), the others at least the floors below, and
 * every persona's signature share sits under 45 % (jammy is the high one, 42 %,
 * because both signatures are owed at once the first time).
 *
 * DUB-MOMENT-TIMING (2026-12-05) then confined strips to phrase bar 0, one per
 * phrase, and tape stops to the phrase's last bar, and the seam DROP now fires
 * on the decision that lets go. Strip slots shrank and the seed streams moved:
 * perry 15, madProfessor 11 (channelMute / versionDrop compete for one strip
 * per phrase). Floors follow; the signature share check is unchanged.
 *
 * SKANK-DROP (2026-12-05): the census now runs seeds 1-18, not 1-6. Distinct
 * moves over six fixed seeds measured one seed ordering: any change to the
 * random pick order (the seam DROP in 13913b63c6, the skank channelMute leaving
 * the seam strip candidates) reshuffled which moves those six seeds happened to
 * reach, and a persona lost a move with no real coverage loss. Eighteen seeds
 * measure the persona. Floors are unchanged.
 */
import { describe, it, expect } from 'vitest';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import { performFires, ROLES } from './autoDubCensus';

const FLOORS: Record<AutoDubPersonaId, number> = {
  custom: 12, tubby: 14, scientist: 13, perry: 15, madProfessor: 11, jammy: 11,
};

function census(personaId: AutoDubPersonaId): Map<string, number> {
  const counts = new Map<string, number>();
  for (let seed = 1; seed <= 18; seed++) {
    for (const f of performFires(personaId, seed, 0.35, ROLES)) counts.set(f.moveId, (counts.get(f.moveId) ?? 0) + 1);
  }
  return counts;
}

describe('Auto Dub personas reach across the move set', () => {
  for (const personaId of Object.keys(FLOORS) as AutoDubPersonaId[]) {
    it(`${personaId} fires at least ${FLOORS[personaId]} distinct moves, signature drops under 45 %`, () => {
      const counts = census(personaId);
      const total = [...counts.values()].reduce((a, b) => a + b, 0);
      const signature = (counts.get('riddimSection') ?? 0) + (counts.get('masterDrop') ?? 0);
      expect(counts.size).toBeGreaterThanOrEqual(FLOORS[personaId]);
      expect(signature / total).toBeLessThan(0.45);
    });
  }
});
