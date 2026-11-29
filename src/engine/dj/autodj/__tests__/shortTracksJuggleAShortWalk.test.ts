/**
 * AUTODJ-JUGGLE-NEVER (owner 2026-11-29, "Shorter juggle walk"): Auto DJ never juggled short chip
 * tunes. MUSICAL's shortest full ladder is 4-2-2 (16 trade bars + 2), so a 16 s track never fit
 * ("outgoing has no 18 bars left", "incoming has no phrase start that 16 bars run with") and the
 * pair got a normal transition. When no full ladder fits, the planner now tries a short walk
 * (2-2, then 2) on the same phrase rules; a pair that fits a full ladder keeps it.
 */
import { describe, it, expect } from 'vitest';
import { corpusAnalysis, corpusPipelineAnalysis } from '../testing/corpus';
import { renderSyntheticTrack } from '../testing/synthTrack';
import { computeExtendedAnalysis } from '../activityTimelines';
import { buildDJTrackAnalysis } from '../trackAnalysis';
import { planTransition, type TransitionPlanInput } from '../transitionPlanner';
import { getStyle } from '../styleProfiles';
import { DJSessionMemory } from '../sessionMemory';
import type { DJTrackAnalysis, DJTransitionPlan } from '../types';

/** A 16-bar groove at 128 BPM: a 30 s chip tune. */
function thirtySecondTrack(): DJTrackAnalysis {
  const track = renderSyntheticTrack({ name: '30 s chip tune', bpm: 128, root: 57, mode: 'minor', sections: [{ bars: 16, kick: true, bass: true, hats: true, pad: true }] });
  const extended = computeExtendedAnalysis(track.pcm, track.sampleRate, { beats: track.beats });
  return buildDJTrackAnalysis({ id: 'thirty', durationSec: track.durationSec, analysis: corpusPipelineAnalysis(track), extended: { ...extended }, song: null });
}

function plan(o: DJTrackAnalysis, i: DJTrackAnalysis, position: number): DJTransitionPlan {
  const input: TransitionPlanInput = {
    outgoing: structuredClone(o), incoming: structuredClone(i), outgoingDeck: 'A', incomingDeck: 'B', outgoingPosition: position, style: getStyle('Club'),
    creativeRisk: 0.6, memory: new DJSessionMemory().snapshot(), userBars: 8, withFilter: true, smartCuts: false,
    setPhase: 'PEAK', targetEnergy: 0.8, leadSec: 1, seed: 3, juggleMode: 'MUSICAL',
  };
  return planTransition(input);
}

describe('AUTODJ-JUGGLE-NEVER: short tracks juggle a short walk', () => {
  it('a 30 s track into a 16 s track gets a juggle transition on a short walk, never under 2-bar rungs', () => {
    const thirty = thirtySecondTrack();
    const short = corpusAnalysis('short');
    expect(short.durationSec).toBeLessThan(17);
    expect(thirty.durationSec).toBeGreaterThan(29);
    const p = plan(thirty, short, 0);
    expect(p.style, p.reasons.join(' | ')).toBe('juggleTransition');
    // 15 s holds 8 bars: the 4 bars of a 2-bar trade plus the release bar fit, 2-2's 8 trade bars do not.
    expect(p.juggle!.ladderBars.join('-')).toBe('2');
  });

  it('a pair that fits a full ladder keeps 4-2-2', () => {
    const p = plan(corpusAnalysis('steady'), corpusAnalysis('compatibleKey'), 10);
    expect(p.style, p.reasons.join(' | ')).toBe('juggleTransition');
    expect(p.juggle!.ladderBars.join('-')).toBe('4-2-2');
  });
});
