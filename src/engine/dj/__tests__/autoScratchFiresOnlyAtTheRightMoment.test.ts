/**
 * Owner 2026-11-28: "fix so scratching occurs at the correct moments in the music, not during mixes, not during
 * vocals etc not during beat juggling". Through the controller's entry `DJScratchDJ.tick()` (what
 * DJAutoDJ.scratchTick calls every poll) and the transition planner's scratch decision: the one shared moment
 * predicate (`scratchMomentVerdict` in ScratchSafety) holds every automatic stroke, the demo's included.
 * Supersedes P13 (2026-10-12: the demo's strokes played under the vocal and the juggle).
 */
import { describe, it, expect } from 'vitest';
import { DJScratchDJ } from '../scratch/DJScratchDJ';
import { scratchMomentVerdict, SCRATCH_VOCAL_LIMIT } from '../scratch/ScratchSafety';
import { corpusAnalysis } from '../autodj/testing/corpus';
import { timeAtBeat, barStartBeat } from '../autodj/beatGrid';
import type { DJPerformanceContext } from '../autodj/types';
import type { ScratchEvent } from '../scratch/scratchTypes';

type Track = ReturnType<typeof corpusAnalysis>;
interface RunOpts { track?: Track; juggleActive?: boolean; hold?: (bar: number) => boolean; transitionInSec?: (t: number) => number | null }

// a clear track: no vocal anywhere (the corpus track's own vocal estimate would hold some phrases)
// a copy: corpusAnalysis caches one object per id, and the cases below replace its vocal / lead timelines
function clearTrack(): Track {
  const track = { ...corpusAnalysis('steady') };
  track.vocalActivity = { ...track.vocalActivity, values: track.vocalActivity.values.map(() => 0) };
  return track;
}

function run(opts: RunOpts = {}) {
  const track = opts.track ?? clearTrack();
  // each event keeps the bar of the tick that scheduled it
  const events: (ScratchEvent & { bar: number })[] = [];
  let cancels = 0;
  let bar = 0;
  const ctrl = new DJScratchDJ({ seed: 4, executorFor: () => ({ schedule: (e) => { events.push({ ...e, bar }); }, cancel: () => { cancels++; }, active: 0 }) });
  const plans: NonNullable<DJScratchDJ['lastPlan']>[] = [];
  for (let b = 0; b < track.downbeats.bars.length - 1; b++) for (const f of [0.1, 0.6]) {
    bar = b;
    const t = timeAtBeat(track.beatGrid, barStartBeat(track.downbeats, b)) + f;
    ctrl.tick({
      perf: { currentDeck: 'A', currentTrack: track, incomingTrack: null, currentPosition: t, setPhase: 'BUILD', setEnergy: 0.6, targetEnergy: 0.7 } as unknown as DJPerformanceContext,
      deck: 'A', mode: 'MUSICAL', style: 'boomBap', genreHint: 'hipHop', scratchPermission: 2, decksPlaying: { A: true, B: false },
      juggleActive: opts.juggleActive, hold: opts.hold?.(b), transitionInSec: opts.transitionInSec?.(t) ?? null,
    });
    if (ctrl.lastPlan && !plans.includes(ctrl.lastPlan)) plans.push(ctrl.lastPlan);
  }
  return { track, events, plans, cancels };
}

describe('automatic scratch fires only at the right moment (owner 2026-11-28)', () => {
  it('clear section: scratches play, and every window opens on a phrase boundary', () => {
    const { events, plans } = run();
    expect(events.length).toBeGreaterThan(0);
    // the set starts at bar 0, mid-tick: the first window would open at bar 1; it waits for the bar-8 phrase
    expect(plans[0].reasons.some((r) => r.includes('starts on the next phrase'))).toBe(true);
    // the first window opens on the bar-8 phrase; its strokes are scheduled one bar ahead
    expect(Math.min(...events.map((e) => e.bar))).toBeGreaterThanOrEqual(7);
  });

  it('vocal section: a vocal over the limit holds every stroke, the demo\'s too', () => {
    const track = clearTrack();
    track.vocalActivity = { ...track.vocalActivity, values: track.vocalActivity.values.map(() => 0.95) };
    expect(run({ track }).events).toEqual([]);
  });

  it('lead melody section: a tracker lead over the limit holds every stroke', () => {
    const track = clearTrack();
    const hopSec = track.vocalActivity.hopSec;
    track.tracker = { ...(track.tracker ?? {}), melodyActivity: { hopSec, values: track.vocalActivity.values.map(() => 0.9) } } as NonNullable<Track['tracker']>;
    expect(run({ track }).events).toEqual([]);
  });

  it('beat juggle: nothing reaches the decks while a juggle runs', () => {
    expect(run({ juggleActive: true }).events).toEqual([]);
  });

  it('mix: a transition holding the decks cancels what was scheduled; nothing sounds past the mix start', () => {
    const free = run();
    expect(free.events.length).toBeGreaterThan(0);
    // the mix holds the decks from the bar the free run scheduled its first stroke: nothing is scheduled from there on
    const mixBar = Math.min(...free.events.map((e) => e.bar));
    expect(run({ hold: (b) => b >= mixBar }).events).toEqual([]);
    // the next transition mixes now at every tick: every stroke would sound into the mix, so none is scheduled
    expect(run({ transitionInSec: () => 0 }).events).toEqual([]);
  });

  it('the transition planner asks the same predicate: a mix is never a scratch moment', () => {
    expect(scratchMomentVerdict({ mixActive: true }).ok).toBe(false);
    expect(scratchMomentVerdict({ juggleActive: true }).ok).toBe(false);
    expect(scratchMomentVerdict({ vocal: SCRATCH_VOCAL_LIMIT + 0.1 }).ok).toBe(false);
    expect(scratchMomentVerdict({ vocal: 0.2, lead: 0.3 }).ok).toBe(true);
  });
});
