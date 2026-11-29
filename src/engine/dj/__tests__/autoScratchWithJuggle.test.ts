/**
 * Scratch beside a running juggle (owner scratch plan sections 26, 49; ledger SCR-P7.9), through
 * the controller's entry `DJScratchDJ.tick()` with `juggleActive` (what DJAutoDJ.scratchTick passes
 * while the juggle controller performs): the decks are the juggle's - every scratch event is a crate
 * record rendered the demo's way on its section's overlay bus (PG-J), never a feature; no scratch gesture touches
 * the crossfader (the juggle sink owns it); the same set without a juggle plays its full phrases.
 * P13 (owner 2026-10-12): the demo's overlay strokes play under the juggle as the demo plans them; the
 * restriction (answers and accents only) and the juggle response are DEViLBOX extras on top.
 */
import { describe, it, expect } from 'vitest';
import { DJScratchDJ } from '../scratch/DJScratchDJ';
import { corpusAnalysis } from '../autodj/testing/corpus';
import { timeAtBeat, barStartBeat } from '../autodj/beatGrid';
import type { DJPerformanceContext } from '../autodj/types';
import type { ScratchEvent } from '../scratch/scratchTypes';

type Shape = Parameters<DJScratchDJ['tick']>[0]['juggleShape'];

function run(juggleActive: boolean, opts: { shape?: Shape; permission?: number } = {}) {
  const track = corpusAnalysis('steady');
  const events: ScratchEvent[] = [];
  const plans: NonNullable<DJScratchDJ['lastPlan']>[] = [];
  const all: NonNullable<DJScratchDJ['lastPlan']>[] = [];
  const ctrl = new DJScratchDJ({ seed: 4, executorFor: () => ({ schedule: (e) => { events.push(e); }, cancel: () => {}, active: 0 }) });
  for (let b = 0; b < track.downbeats.bars.length - 1; b++) for (const f of [0.1, 0.6]) {
    const t = timeAtBeat(track.beatGrid, barStartBeat(track.downbeats, b)) + f;
    ctrl.tick({
      perf: { currentDeck: 'A', currentTrack: track, incomingTrack: null, currentPosition: t, setPhase: 'PEAK', setEnergy: 0.8, targetEnergy: 0.9 } as unknown as DJPerformanceContext,
      deck: 'A', mode: 'PERFORMER', style: 'electro', genreHint: 'house', scratchPermission: opts.permission ?? 2, juggleActive, juggleShape: opts.shape,
    });
    if (ctrl.lastPlan?.routine === 'juggleResponse' && !plans.includes(ctrl.lastPlan)) plans.push(ctrl.lastPlan);
    if (ctrl.lastPlan && !all.includes(ctrl.lastPlan)) all.push(ctrl.lastPlan);
  }
  // the scheduled strokes of every plan with their layer (the demo's or a DEViLBOX extra)
  const placed = all.flatMap((p) => p.events);
  return { events, ctrl, plans, track, placed };
}

describe('scratch beside a juggle (SCR-P7.9)', () => {
  // owner 2026-11-28 ("not during beat juggling") supersedes P13 / section 49 here: a running juggle holds every stroke
  it('under a juggle: nothing reaches the decks, no feature', () => {
    const { events, ctrl, placed } = run(true);
    expect(events).toEqual([]);
    expect(placed).toEqual([]);
    expect(ctrl.states.history.some((h) => h.to === 'FEATURE')).toBe(false);
  });

  it('without a juggle the same set plays its full phrases (the restriction belongs to the juggle)', () => {
    const { events } = run(false);
    expect(events.some((e) => e.gesture !== 'drop' && e.gesture !== 'dropPhrase' && e.role !== 'ANSWER' && e.role !== 'ACCENT')).toBe(true);
  });
});
