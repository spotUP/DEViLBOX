/**
 * Owner report 2026-12-05: "I still haven't heard any persona do a proper
 * skank drop". The skank channelMute was a seam strip: it could open only on
 * the phrase's first bar, where the forced signature drops (riddimSection,
 * masterDrop echo-out) always won, so no persona dropped the skank inside 32
 * bars (census: 0 of 4 seeds, every persona, 4 and 8 channels).
 *
 * A proper skank drop: the skank channel alone goes silent, from a bar line,
 * for at least one whole bar, and comes back on a downbeat. This runs the real
 * planner (simulatePerformance) into the real chooser, like the live tick.
 */
import { describe, it, expect } from 'vitest';
import { AUTO_DUB_PERSONAS } from '../AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import { performFires, ROLES } from './autoDubCensus';

const ROLES_4: ChannelRole[] = ['percussion', 'bass', 'skank', 'lead'];
const SETUPS: ReadonlyArray<readonly [string, ChannelRole[]]> = [['4 channels', ROLES_4], ['8 channels', ROLES]];

describe('Auto Dub drops the skank for every persona', () => {
  for (const personaId of Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[]) {
    for (const [label, roles] of SETUPS) {
      for (const intensity of [0.35, 0.5]) {
        it(`${personaId} drops the skank inside 32 bars on ${label} at ${intensity}`, () => {
          for (const seed of [1, 2, 3, 4]) {
            const drops = performFires(personaId, seed, intensity, roles)
              .filter(f => f.moveId === 'channelMute' && roles[f.channelId ?? -1] === 'skank');
            const first = drops[0];
            expect(first, `seed ${seed}: no skank drop`).toBeDefined();
            // A start decided mid-bar is deferred to the next bar line.
            const startBar = first.barPos > 0 ? first.bar + 1 : first.bar;
            expect(first.barPos === 0 || first.startOnBar === true, `seed ${seed}: starts off the bar line`).toBe(true);
            expect(startBar, `seed ${seed}`).toBeLessThanOrEqual(32);
            // Whole bars from the bar line: the skank comes back on a downbeat.
            expect(Number.isInteger(first.holdBars) && first.holdBars >= 1, `seed ${seed}: hold ${first.holdBars}`).toBe(true);
          }
        });
      }
    }
  }
});
