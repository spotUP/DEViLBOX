/**
 * Owner report 2026-12-05: Auto Dub never dropped the mix to bass and drums and
 * never swept a filter. Cause: the planner chooses DROP at the phrase seam and
 * BUILD late in the phrase, but the strip/filter rules carried fixed bar clocks
 * (bar % 16 === 4, bar % 8 === 7 ...) that almost never agreed with those
 * windows, so every DROP/BUILD tick fell to noEligibleRule.
 *
 * This runs the real planner (simulatePerformance) over a riddim, then hands
 * each planner fire point to the real chooser, the way the live tick does.
 */
import { describe, it, expect } from 'vitest';
import { chooseMove, type AutoDubTickCtx } from '../AutoDub';
import { AUTO_DUB_PERSONAS, getPersona } from '../AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import { performFires, ROLES, type Fire } from './autoDubCensus';

const STRIP = new Set(['channelMute', 'riddimSection', 'versionDrop', 'masterDrop']);
const FILTER = new Set(['filterDrop', 'hpfRise', 'eqSweep', 'combSweep']);
function perform(personaId: AutoDubPersonaId, seed: number, intensity: number): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const f of performFires(personaId, seed, intensity, ROLES)) counts[f.moveId] = (counts[f.moveId] ?? 0) + 1;
  return counts;
}

describe('Auto Dub strips the mix and sweeps filters for every persona', () => {
  for (const personaId of Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[]) {
    it(`${personaId} fires strip and filter moves at intensity 0.35`, () => {
      const total: Record<string, number> = {};
      for (const seed of [1, 2, 3, 4]) {
        for (const [move, n] of Object.entries(perform(personaId, seed, 0.35))) {
          total[move] = (total[move] ?? 0) + n;
        }
      }
      const strip = Object.entries(total).filter(([m]) => STRIP.has(m)).reduce((s, [, n]) => s + n, 0);
      const filter = Object.entries(total).filter(([m]) => FILTER.has(m)).reduce((s, [, n]) => s + n, 0);
      expect(strip, JSON.stringify(total)).toBeGreaterThan(0);
      expect(filter, JSON.stringify(total)).toBeGreaterThan(0);
    });
  }
});

const ROLES_4: ChannelRole[] = ['percussion', 'bass', 'skank', 'lead'];

describe('the two signature drops fire: strip to bass and drums, and the full-song echo-out', () => {
  const setups = [['4 channels', ROLES_4], ['8 channels', ROLES]] as const;
  const firstBars = (fires: Fire[], stripMove: string) => ({
    strip: fires.find(f => f.moveId === stripMove)?.bar ?? Infinity,
    echoOut: fires.find(f => f.moveId === 'masterDrop' && f.echoOut)?.bar ?? Infinity,
  });

  for (const personaId of Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[]) {
    for (const [label, roles] of setups) {
      it(`${personaId}, ${label}: both inside 32 bars`, () => {
        for (const intensity of [0.35, 0.5]) {
          for (const seed of [1, 2, 3, 4, 5, 6]) {
            const { strip, echoOut } = firstBars(performFires(personaId, seed, intensity, roles), 'riddimSection');
            expect(strip, `strip, seed ${seed}, intensity ${intensity}`).toBeLessThanOrEqual(32);
            expect(echoOut, `echo-out, seed ${seed}, intensity ${intensity}`).toBeLessThanOrEqual(32);
          }
        }
      });
    }
  }
});

describe('pinned skank motif', () => {
  it('does not consume the global breathing gap', () => {
    const ctx: AutoDubTickCtx = {
      bar: 5, barPos: 0, isNewBar: true, intensity: 0.8, persona: getPersona('jammy'),
      blacklist: new Set(), movesFiredThisBar: 0, wetFiredThisBar: 0, nextWetAllowedMs: -Infinity,
      moveLastFiredBar: new Map(), channelCount: 8, roles: ROLES, transientChannels: [],
      currentPattern: null, currentRow: 0, channelNames: [], densityByRole: new Map(),
      phraseIntensityMult: 1, lastGlobalFireBar: 5, eqSnapshot: null, inRiddimSection: false,
      parts: {
        channels: want => ROLES.flatMap((r, ch) => (r === want ? [ch] : [])),
        hasNote: () => true,
        inSong: () => true,
        pinned: ch => ROLES[ch] === 'skank',
      },
    };
    const choice = chooseMove(ctx, () => 0);
    expect(choice?.moveId).toBe('skankEchoThrow');
    expect(choice?.motif).toBe(true);
  });
});
