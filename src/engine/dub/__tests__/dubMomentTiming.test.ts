/**
 * Owner, 2026-12-05: the tape stops, the turntable brake and the channel mutes
 * "feel a little random, no feeling for the right moments". These moves are
 * phrase events. A tape stop runs in the last bar of a phrase and stops on the
 * next phrase's downbeat; a strip (mute, riddim strip, version drop, echo-out)
 * opens at the phrase seam, holds whole bars and gives the riddim back on a
 * downbeat, one per phrase.
 */
import { describe, it, expect } from 'vitest';
import { chooseMove, gateBlacklist, type AutoDubTickCtx } from '../AutoDub';
import { AUTO_DUB_PERSONAS, getPersona } from '../AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import { performFires, ROLES } from './autoDubCensus';

type Intention = NonNullable<AutoDubTickCtx['intention']>;
const STRIPS = new Set(['channelMute', 'riddimSection', 'versionDrop', 'masterDrop']);
const PHRASE = 16;
const onBarLine = (x: number) => Math.abs(x - Math.round(x)) < 1e-9;

function ctx(over: Partial<AutoDubTickCtx> & { only: string[]; intention: Intention }): AutoDubTickCtx {
  const { only, ...rest } = over;
  return {
    bar: 31, barPos: 0.75, isNewBar: false, intensity: 0.9, persona: getPersona('jammy'),
    blacklist: gateBlacklist(only), movesFiredThisBar: 0, wetFiredThisBar: 0, nextWetAllowedMs: -Infinity,
    moveLastFiredBar: new Map(), channelCount: ROLES.length, roles: ROLES, transientChannels: [],
    currentPattern: null, currentRow: 0, channelNames: [], densityByRole: new Map(),
    phraseIntensityMult: 1, lastGlobalFireBar: -99, eqSnapshot: null, inRiddimSection: false,
    barInPhrase: 15, phraseBars: PHRASE,
    ...rest,
  };
}

describe('tape stops brake into the next phrase downbeat', () => {
  for (const moveId of ['tapeStop', 'transportTapeStop']) {
    it(`${moveId} in the last bar ends exactly on the seam`, () => {
      const choice = chooseMove(ctx({ only: [moveId], intention: 'TRANSITION' }), () => 0);
      expect(choice?.moveId).toBe(moveId);
      expect(0.75 + (choice?.holdBars ?? 0)).toBe(1);
    });
    it(`${moveId} never opens a phrase or fires mid-phrase`, () => {
      for (const barInPhrase of [0, 7, 9]) {
        const c = ctx({ only: [moveId], intention: barInPhrase === 0 ? 'DROP' : 'TRANSITION', bar: 32 + barInPhrase, barInPhrase, barPos: 0.13 });
        expect(chooseMove(c, () => 0)?.moveId, `bar ${barInPhrase} of the phrase`).not.toBe(moveId);
      }
    });
  }
});

describe('strips open at the phrase seam and release on a downbeat', () => {
  it('a mute under SPACE mid-phrase does not fire', () => {
    // The skank drop is not owed here (it fired 8 bars ago), so only ordinary mutes are in play.
    const c = ctx({ only: ['channelMute'], intention: 'SPACE', bar: 41, barInPhrase: 9, barPos: 0.75,
      moveLastFiredBar: new Map([['channelMute:skank', 33]]) });
    expect(chooseMove(c, () => 0)).toBeNull();
  });

  it('an owed skank drop is the one mute that fires under SPACE mid-phrase, on the next bar line', () => {
    const c = ctx({ only: ['channelMute'], intention: 'SPACE', bar: 41, barInPhrase: 9, barPos: 0.75 });
    const choice = chooseMove(c, () => 0);
    expect(choice?.moveId).toBe('channelMute');
    expect(ROLES[choice?.channelId ?? -1]).toBe('skank');
    expect(choice?.startOnBar).toBe(true);
    expect(choice?.holdBars).toBe(2);
  });

  it('a strip the phrase after another strip waits for the next seam', () => {
    const c = ctx({ only: ['channelMute'], intention: 'DROP', bar: 32, barInPhrase: 0, barPos: 0.13,
      moveLastFiredBar: new Map([['riddimSection', 20]]) });
    expect(chooseMove(c, () => 0)).toBeNull();
  });

  for (const personaId of Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[]) {
    it(`${personaId}: every strip opens bar 0 of a phrase, holds to a bar line, one per phrase`, () => {
      let strips = 0;
      for (const intensity of [0.35, 0.6]) {
        for (const seed of [1, 2, 3, 4]) {
          let lastStripBar = -Infinity;
          for (const f of performFires(personaId, seed, intensity, ROLES)) {
            const where = `${f.moveId} at bar ${f.bar}+${f.barPos}, seed ${seed}, intensity ${intensity}`;
            if (f.moveId === 'tapeStop' || f.moveId === 'transportTapeStop') {
              expect(f.barInPhrase, where).toBe(PHRASE - 1);
              expect(f.barPos + f.holdBars, where).toBeCloseTo(1, 9);
            }
            if (!STRIPS.has(f.moveId)) continue;
            // The owed skank drop is the exception: it may open mid-phrase, but starts on a
            // bar line and releases on a downbeat, outside the one-strip-per-phrase count.
            if (f.moveId === 'channelMute' && ROLES[f.channelId ?? -1] === 'skank') {
              expect(f.startOnBar || f.barPos === 0, where).toBe(true);
              expect(onBarLine(f.holdBars), where).toBe(true);
              expect(f.holdBars, where).toBeGreaterThanOrEqual(1);
              continue;
            }
            strips++;
            expect(f.barInPhrase, where).toBe(0);
            expect(onBarLine(f.barPos + f.holdBars), where).toBe(true);
            expect(f.barPos + f.holdBars, where).toBeGreaterThanOrEqual(1);
            expect(f.bar - lastStripBar, where).toBeGreaterThanOrEqual(PHRASE);
            lastStripBar = f.bar;
          }
        }
      }
      expect(strips).toBeGreaterThan(0);
    });
  }
});
