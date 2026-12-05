import { describe, it, expect, beforeEach } from 'vitest';
import { AUTO_DUB_PERSONAS } from '../AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useMixerStore } from '@/stores/useMixerStore';
import { performCensus, ROLES, RESTING_SEND, type RideCensus } from './autoDubCensus';

/**
 * Owner 2026-12-05: "i rarely see the personas pull the channel sends up/down,
 * isn't that what a dub persona does mostly? pull faders?", then "when i do
 * see the personas pull the channel sends its very rapid movements", then "i
 * have never seen the dub personas enable all for the master and pull it
 * up/down to send echoes".
 *
 * Census over 64 bars, seeds 1-6, intensity 0.35 and 0.5, 4 and 8 channels,
 * with the real chooseMove, chooseRide and RideBook. Before the fix Scientist
 * and Mad Professor rode no send at all, Perry 4 in 24 performances against
 * 192 moves, and no persona ever rode the master send.
 */
const ROLES_4: ChannelRole[] = ['percussion', 'bass', 'skank', 'lead'];
const PERSONAS = Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[];

function census(id: AutoDubPersonaId, bars?: number): RideCensus[] {
  const out: RideCensus[] = [];
  for (const intensity of [0.35, 0.5]) for (const roles of [ROLES_4, ROLES]) for (const seed of [1, 2, 3, 4, 5, 6]) {
    out.push(performCensus(id, seed, intensity, roles, bars));
  }
  return out;
}

describe('riding the channel sends is the ride a dub persona does most', () => {
  for (const id of PERSONAS) {
    it(`${id}: send rides outnumber every other ride`, () => {
      // Not pinned against moves: "pushing the channel sends to max most of
      // the time" (2026-12-05) put one hand on the sends and counts the rest
      // from the hand coming home, which leaves Tubby and Mad Professor's
      // long rides below their move count.
      const runs = census(id);
      const sum = (k: 'sendRides' | 'otherRides' | 'masterRides') => runs.reduce((n, r) => n + r[k], 0);
      expect(sum('sendRides'), `${id} send rides vs bus rides`).toBeGreaterThan(sum('otherRides'));
      expect(sum('sendRides'), `${id} send rides vs master rides`).toBeGreaterThan(sum('masterRides'));
    });

    it(`${id}: a send ride is a slow fader move, and it comes home`, () => {
      for (const r of census(id)) {
        // At least one bar out and back: a third gliding out, a third held,
        // a third gliding home.
        for (const bars of r.sendRideBars) expect(bars, id).toBeGreaterThanOrEqual(1);
        // Slew: no send moves more than 0.25 in a sixteenth of a bar. The old
        // stair-steps jumped 0.37-0.6 at once.
        expect(r.maxSendStepPerSixteenth, id).toBeLessThanOrEqual(0.25);
        for (const v of r.finalSends) expect(v, id).toBeCloseTo(RESTING_SEND, 6);
      }
    });

    it(`${id}: throws the whole mix with the master ALL ride within 32 bars, and restores it`, () => {
      for (const r of census(id, 32)) {
        expect(r.masterRides, id).toBeGreaterThanOrEqual(1);
        expect(r.firstMasterBar, id).not.toBeNull();
        // The master fader shows the largest send; at the top of the ride ALL
        // has every send at 100%.
        expect(r.masterPeak, id).toBeCloseTo(1, 6);
        for (const v of r.finalSends) expect(v, id).toBeCloseTo(RESTING_SEND, 6);
      }
    });
  }
});

describe('a ride moves the fader the deck shows', () => {
  beforeEach(() => {
    useMixerStore.getState().setChannelDubSend(2, RESTING_SEND);
  });

  it('writes the channel send into the mixer store', async () => {
    routeParameterToEngine('dub.channelSend.ch2', 0.8, undefined, 'live');
    await new Promise((r) => setTimeout(r, 0));
    await import('@/stores/useMixerStore');
    await new Promise((r) => setTimeout(r, 0));
    expect(useMixerStore.getState().channels[2]?.dubSend).toBeCloseTo(0.8);
  });
});
