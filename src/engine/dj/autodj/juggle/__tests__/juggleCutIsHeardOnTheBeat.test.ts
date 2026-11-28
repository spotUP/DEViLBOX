/**
 * AUTO-DJ-CROSSFADER-LATE (owner 2026-11): Auto DJ juggle cuts sounded late.
 * The executor fired a crossfader action only once the tick saw its beat pass
 * (0-15 ms late) and the cut is a 30 ms fader sweep whose midpoint - the heard
 * cut - lands half a sweep after it starts: every cut was heard 15-30 ms after
 * its beat. The live controller now fires crossfader actions JUGGLE_CUT_LEAD_MS
 * early, so the sweep's midpoint lands on the beat within half a tick; seeks
 * and FX still fire on their beat, after the actions planned before them.
 *
 * Real pattern builder and executor, virtual timers; a beat length that is not
 * a whole number of ticks so the tick phase varies from cut to cut.
 */
import { describe, it, expect } from 'vitest';
import { VirtualTimers } from '../../testing/setSimulator';
import { executeJuggle, JUGGLE_CUT_LEAD_MS, type JuggleActionSink } from '../juggleExecutor';
import { JUGGLE_CUT_SWEEP_MS } from '../crossfaderSweep';
import { PATTERN_BUILDERS } from '../jugglePatterns';
import type { MaterialWindow } from '../juggleTypes';

const BEAT = 0.4731;
const START = 64;
const TICK_MS = 15;
const window = (deck: 'A' | 'B', startSec: number): MaterialWindow => ({
  deck, startSec, endSec: startSec + 8 * BEAT, startBar: Math.round(startSec / (4 * BEAT)), bars: 2, drums: 1, bass: 1, percussionDensity: 1, melodic: 0.5, vocal: 0,
  harmonic: 0.5, spectralDensity: 0.5, energy: 0.7, rhythmicDensity: 1, confidence: 0.9, classes: ['FULL_GROOVE'], primary: 'FULL_GROOVE',
} as unknown as MaterialWindow);

const CUTS = new Set(['CutIn', 'CutOut', 'HoldDeck', 'ReleaseDeck']);

async function run(cutLeadMs: number | undefined) {
  const timers = new VirtualTimers();
  // The clock starts a fraction of a beat before the pattern, so ticks never sit on the beats.
  const clock = { beatNow: () => START - 0.37 + timers.now() / 1000 / BEAT, beatSec: () => BEAT };
  const beatMs = (beat: number) => (beat - (START - 0.37)) * BEAT * 1000;
  const cuts: Array<{ heardMs: number; plannedMs: number }> = [];
  const seeks: Array<{ firedMs: number; plannedMs: number }> = [];
  const sink: JuggleActionSink = {
    apply: (action) => {
      if (/fallback|invariant|release to|reset the other/.test(action.reason ?? '')) return;
      const plannedMs = beatMs(START + action.executeAtBeat);
      // The heard cut is the fader sweep's midpoint.
      if (CUTS.has(action.type)) cuts.push({ heardMs: timers.now() + JUGGLE_CUT_SWEEP_MS / 2, plannedMs });
      if (action.type === 'JumpToBar') seeks.push({ firedMs: timers.now(), plannedMs });
    },
    // Deck A heard (the no-silence guard never fires), deck B silent (its seeks land).
    state: () => ({ playing: { A: true, B: true }, audible: { A: true, B: false }, crossfader: 0.5, loops: { A: false, B: false } }),
  };
  const pattern = PATTERN_BUILDERS.callResponse({
    primary: 'A', beatsPerBar: 4, intensity: 0.5, phraseBars: 8, confidence: 0.9, minRung: 2,
    material: { call: window('A', 80 * BEAT), response: window('B', 20) },
  });
  const exec = executeJuggle(pattern, START, { clock, sink, timers, tickMs: TICK_MS, ...(cutLeadMs === undefined ? {} : { cutLeadMs }) });
  await timers.run(60_000);
  await exec.done;
  return { cuts, seeks };
}

describe('a juggle cut is heard on its beat', () => {
  it('the live lead puts every cut sweep midpoint within half a tick of its beat', async () => {
    const { cuts, seeks } = await run(JUGGLE_CUT_LEAD_MS);
    expect(cuts.length).toBeGreaterThan(2);
    const errors = cuts.map((c) => c.heardMs - c.plannedMs);
    for (const e of errors) expect(Math.abs(e)).toBeLessThanOrEqual(TICK_MS / 2 + 1);
    // Seeks are not led: they fire on or after their beat.
    for (const s of seeks) expect(s.firedMs).toBeGreaterThanOrEqual(s.plannedMs - 1e-6);
  });

  it('without the lead every cut is heard late (the bug)', async () => {
    const { cuts } = await run(undefined);
    for (const c of cuts) expect(c.heardMs - c.plannedMs).toBeGreaterThanOrEqual(JUGGLE_CUT_SWEEP_MS / 2 - 1e-6);
  });
});
