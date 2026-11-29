/**
 * AUTO-DJ-CROSSFADER-LATE (owner 2026-11): Auto DJ juggle cuts sounded late.
 * The executor fired a crossfader action only once the tick saw its beat pass
 * (0-15 ms late), then a 30 ms rAF fader sweep moved the gains from there:
 * every cut was heard 15-30 ms after its beat. Now a cut fires
 * JUGGLE_CUT_LEAD_MS early with its planned beat (info.targetBeat) and the
 * sink schedules the sweep on the audio clock with its midpoint on that beat,
 * so the tick's jitter no longer reaches the ear. Seeks and FX still fire on
 * their beat, after the actions planned before them.
 *
 * Real pattern builder and executor, virtual timers; a beat length that is not
 * a whole number of ticks so the tick phase varies from cut to cut. The mixer
 * half: the AudioParam calls put the curve's midpoint gains at the planned time.
 */
import { describe, it, expect } from 'vitest';
import { VirtualTimers } from '../../testing/setSimulator';
import { executeJuggle, JUGGLE_CUT_LEAD_MS, type JuggleActionSink } from '../juggleExecutor';
import { JUGGLE_CUT_SWEEP_MS } from '../crossfaderSweep';
import { PATTERN_BUILDERS } from '../jugglePatterns';
import { computeCrossfaderGains, scheduleCrossfaderSweep, type ScheduledGainParam } from '../../../DJMixerEngine';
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
  const cuts: Array<{ heardMs: number; plannedMs: number; aheadMs: number }> = [];
  const seeks: Array<{ firedMs: number; plannedMs: number }> = [];
  const sink: JuggleActionSink = {
    apply: (action, info) => {
      if (/fallback|invariant|release to|reset the other/.test(action.reason ?? '')) return;
      const plannedMs = beatMs(START + action.executeAtBeat);
      // What the sink schedules: the sweep's midpoint (the heard cut) at the target beat's clock time.
      const aheadMs = ((info.targetBeat ?? NaN) - info.beatNow) * info.beatSec * 1000;
      if (CUTS.has(action.type)) cuts.push({ heardMs: timers.now() + aheadMs, plannedMs, aheadMs });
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
  it('every cut sweep is scheduled with its midpoint on its beat (within 1 ms), with room for the whole sweep', async () => {
    const { cuts, seeks } = await run(JUGGLE_CUT_LEAD_MS);
    expect(cuts.length).toBeGreaterThan(2);
    for (const c of cuts) expect(Math.abs(c.heardMs - c.plannedMs)).toBeLessThanOrEqual(1);
    // It fired early enough that the sweep's start (half a sweep before the beat) is not in the past.
    for (const c of cuts) expect(c.aheadMs).toBeGreaterThanOrEqual(JUGGLE_CUT_SWEEP_MS / 2);
    // Seeks are not led: they fire on or after their beat.
    for (const s of seeks) expect(s.firedMs).toBeGreaterThanOrEqual(s.plannedMs - 1e-6);
  });

  it('without the lead a cut fires too late for its sweep to start in time (the bug)', async () => {
    const { cuts } = await run(undefined);
    for (const c of cuts) expect(c.aheadMs).toBeLessThan(JUGGLE_CUT_SWEEP_MS / 2);
  });
});

describe('the mixer schedules the sweep on the audio clock', () => {
  const param = () => {
    const calls: Array<{ op: string; v?: number; t: number }> = [];
    const p: ScheduledGainParam = {
      cancelAndHoldAtTime: (t) => calls.push({ op: 'hold', t }),
      setValueAtTime: (v, t) => calls.push({ op: 'set', v, t }),
      linearRampToValueAtTime: (v, t) => calls.push({ op: 'ramp', v, t }),
    };
    return { p, calls };
  };

  it('a cut centred on T has the curve midpoint gains at T and lands at T + half a sweep', () => {
    const T = 12.345;
    const half = JUGGLE_CUT_SWEEP_MS / 2000;
    const a = param(); const b = param();
    scheduleCrossfaderSweep(a.p, b.p, 0, 1, 'smooth', T - half, T + half);
    // Nothing earlier is touched: the schedule starts at the sweep's start.
    expect(a.calls[0]).toEqual({ op: 'hold', t: T - half });
    const [ma, mb] = computeCrossfaderGains(0.5, 'smooth');
    const midA = a.calls.find((c) => c.op === 'ramp' && Math.abs(c.t - T) < 1e-9);
    const midB = b.calls.find((c) => c.op === 'ramp' && Math.abs(c.t - T) < 1e-9);
    expect(midA?.v).toBeCloseTo(ma, 9);
    expect(midB?.v).toBeCloseTo(mb, 9);
    expect(a.calls[a.calls.length - 1]).toEqual({ op: 'ramp', v: computeCrossfaderGains(1, 'smooth')[0], t: T + half });
    expect(b.calls[b.calls.length - 1]).toEqual({ op: 'ramp', v: 1, t: T + half });
  });
});
