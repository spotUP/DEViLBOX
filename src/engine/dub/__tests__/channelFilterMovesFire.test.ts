/**
 * Owner report 2026-12-05: the personas never moved a channel's filter slot;
 * the strip always said Off. channelShape served TEXTURE only, the planner
 * never gives tubby/scientist/jammy TEXTURE, and the F2 rows' fixed bar clocks
 * missed the TEXTURE ticks the others do get, so it fired 0 times everywhere.
 *
 * Runs the real planner plus the real chooser (performFires), like
 * stripAndFilterMovesFire.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { AUTO_DUB_PERSONAS } from '../AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import { performFires, ROLES } from './autoDubCensus';

describe('every persona shapes a channel, without crowding out other moves', () => {
  for (const personaId of Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[]) {
    it(`${personaId} fires channelShape at intensity 0.35`, () => {
      let shape = 0;
      let total = 0;
      // Eight seeds: channelShape is a handful of fires per persona, and four
      // seeds left it at 0 or 1 whenever the planner's timing moved.
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        for (const f of performFires(personaId, seed, 0.35, ROLES)) {
          total += 1;
          if (f.moveId === 'channelShape') shape += 1;
        }
      }
      expect(shape, `${shape} of ${total}`).toBeGreaterThan(0);
      expect(shape / total, `${shape} of ${total}`).toBeLessThanOrEqual(0.25);
    });
  }
});
