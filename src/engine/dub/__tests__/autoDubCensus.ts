/**
 * The Auto Dub census harness: the real planner (simulatePerformance) feeding
 * the real chooser (chooseMove) and the real ride decision (chooseRide +
 * RideBook), the way the live tick runs them. Shared by the census tests.
 */
import { chooseMove, fireHistoryKey, getPhraseIntensityMult, type AutoDubTickCtx } from '../AutoDub';
import { getPersona } from '../AutoDubPersonas';
import { chooseRide, clampRide, MASTER_ALL_PARAM, masterAllSends } from '../chooseRide';
import { RideBook } from '../rideRunner';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import { simulatePerformance, seededRng, type SimulationProject } from '@/lib/dub/simulator';
import { buildMusicalChannelProfile } from '@/lib/dub/musicalChannelProfile';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';

export const ROLES: ChannelRole[] = ['percussion', 'percussion', 'bass', 'skank', 'chord', 'lead', 'pad', 'percussion'];
export const BARS = 64;

export function riddim(bars = BARS): SimulationProject {
  const rowsPerBar = 16;
  const lanes: { row: number }[][] = [[], [], [], []];
  for (let bar = 0; bar < bars; bar++) {
    const base = bar * rowsPerBar;
    lanes[0].push({ row: base }, { row: base + 8 });
    lanes[1].push({ row: base + 4 }, { row: base + 12 });
    lanes[2].push({ row: base + 2 }, { row: base + 10 });
    lanes[3].push({ row: base + 6 }, { row: base + 14 });
  }
  return {
    bpm: 140,
    ticksPerRow: 6,
    sources: lanes.map((onsets, channel) => ({ channel, onsets })),
    channelProfiles: new Map([
      [0, buildMusicalChannelProfile({ channel: 0 }, { instrumentFamily: 'drums', musicalFunction: 'groove', rhythmicRole: 'downbeat' })],
      [1, buildMusicalChannelProfile({ channel: 1 }, { instrumentFamily: 'drums', rhythmicRole: 'backbeat' })],
      [2, buildMusicalChannelProfile({ channel: 2 }, { instrumentFamily: 'bass', musicalFunction: 'foundation', register: 'sub' })],
      [3, buildMusicalChannelProfile({ channel: 3 }, { instrumentFamily: 'guitar', musicalFunction: 'harmony', rhythmicRole: 'offbeat' })],
    ]),
  };
}

export interface Fire {
  bar: number; moveId: string; echoOut: boolean;
  /** Bar inside the planner's phrase, the tick's place in its bar (0..1), and
   *  the hold the chooser gave the move (bars, measured from the fire). */
  barInPhrase: number; barPos: number; holdBars: number; intention: string;
  /** Channel a channel-targeted move aimed at. */
  channelId?: number;
  /** Starts on the next bar line (quantizeStart 'bar'), not at barPos. */
  startOnBar?: boolean;
}

/** The real planner (simulator) feeding the real chooseMove; every fire, in order. */
export function performFires(personaId: AutoDubPersonaId, seed: number, intensity: number, roles: ChannelRole[], bars = BARS): Fire[] {
  const persona = getPersona(personaId);
  const sim = simulatePerformance(riddim(bars), { persona: personaId, seed, bars, intensity });
  const rng = seededRng(seed + 1000);
  const moveLastFiredBar = new Map<string, number>();
  const fires: Fire[] = [];
  let riddimUntilBar = -1;
  let lastGlobalFireBar = -99;
  let rollArmed = false;
  let bar = -1;
  let movesFiredThisBar = 0;
  let wetFiredThisBar = 0;

  for (const e of sim.entries) {
    if (e.fired === null) continue; // the planner chose not to fire
    if (e.bar !== bar) { bar = e.bar; movesFiredThisBar = 0; wetFiredThisBar = 0; }
    const ctx: AutoDubTickCtx = {
      bar: e.bar,
      barPos: e.positionInBar,
      isNewBar: e.positionInBar === 0,
      intensity,
      persona,
      blacklist: new Set(),
      movesFiredThisBar,
      wetFiredThisBar,
      nextWetAllowedMs: -Infinity,
      moveLastFiredBar,
      channelCount: roles.length,
      roles,
      transientChannels: [],
      currentPattern: null,
      currentRow: e.row,
      channelNames: [],
      densityByRole: new Map(),
      phraseIntensityMult: getPhraseIntensityMult((e.barInPhrase + e.positionInBar) / 16, persona.phraseArcShape ?? 'standard'),
      barInPhrase: e.barInPhrase,
      lastGlobalFireBar,
      eqSnapshot: null,
      inRiddimSection: e.bar < riddimUntilBar,
      intention: e.intention,
      rollArmed,
      onReject: gate => { if (gate === 'noEligibleRule') rollArmed = true; },
    };
    const choice = chooseMove(ctx, rng);
    if (!choice) continue;
    fires.push({
      bar: e.bar, moveId: choice.moveId, echoOut: (choice.params?.echoOut ?? 0) > 0,
      barInPhrase: e.barInPhrase, barPos: e.positionInBar, holdBars: choice.holdBars, intention: e.intention,
      channelId: choice.channelId,
      ...(choice.startOnBar ? { startOnBar: true } : {}),
    });
    if (choice.moveId === 'riddimSection') riddimUntilBar = e.bar + choice.holdBars;
    moveLastFiredBar.set(fireHistoryKey(choice), e.bar);
    // An owed skank drop is outside the fire-rate budget (AutoDubChoice.owed).
    if (!choice.owed) {
      lastGlobalFireBar = e.bar;
      rollArmed = false;
      movesFiredThisBar += 1;
    }
    if (choice.wet) wetFiredThisBar += 1;
  }
  return fires;
}


/** Resting send every channel sits at in the census. */
export const RESTING_SEND = 0.3;

export interface RideCensus {
  moves: number;
  sendRides: number;
  otherRides: number;
  /** Master ALL rides: every channel send thrown up together. */
  masterRides: number;
  /** Bar the first master ALL ride started on, or null. */
  firstMasterBar: number | null;
  /** Highest master fader value (largest channel send) during a master ride. */
  masterPeak: number;
  /** Bars each send ride took, in start order. */
  sendRideBars: number[];
  /** Largest send change between two consecutive bar lines. */
  maxSendStepPerBar: number;
  /** Largest send change in one sixteenth of a bar: the slew a viewer sees. */
  maxSendStepPerSixteenth: number;
  /** Every channel send when the performance ended. */
  finalSends: number[];
  /** Share of sixteenths with any channel send above RESTING_SEND: how much
   *  of the time the sends are out rather than pulled back. */
  sendsOutFraction: number;
}

/**
 * Moves and rides over one performance. Rides are decided on every bar line,
 * whatever the planner chose for that tick, as the live tick does; sends start
 * at RESTING_SEND and every ride writes back into that table, the master ALL
 * ride through masterAllSends as AutoDub's writeRideValue does.
 */
export function performCensus(personaId: AutoDubPersonaId, seed: number, intensity: number, roles: ChannelRole[], bars = BARS): RideCensus {
  const persona = getPersona(personaId);
  const moves = performFires(personaId, seed, intensity, roles, bars).length;
  const rng = seededRng(seed + 2000);
  const sendKey = (ch: number) => `dub.channelSend.ch${ch}`;
  const values = new Map<string, number>(roles.map((_, ch) => [sendKey(ch), RESTING_SEND]));
  const book = new RideBook();
  const heldParams = new Set<string>();
  const out: RideCensus = {
    moves, sendRides: 0, otherRides: 0, masterRides: 0, firstMasterBar: null, masterPeak: 0,
    sendRideBars: [], maxSendStepPerBar: 0, maxSendStepPerSixteenth: 0, finalSends: [], sendsOutFraction: 0,
  };
  let outSteps = 0;
  let lastRideBar: number | null = null;
  let lastMasterRideBar: number | null = null;
  let masterPrior: number[] = [];
  const stepsPerBar = 16;
  const sends = () => roles.map((_, ch) => values.get(sendKey(ch)) ?? 0);
  let prevAtBar = sends();
  let prevStep = sends();
  for (let step = 0; step <= bars * stepsPerBar; step++) {
    const bar = step / stepsPerBar;
    const nowMs = bar * 2000;
    for (const o of book.tick({ bar, nowMs, heldParams })) {
      if (o.kind === 'abandoned') continue;
      if (o.param === MASTER_ALL_PARAM) masterAllSends(masterPrior, o.value).forEach((v, ch) => values.set(sendKey(ch), v));
      else values.set(o.param, o.value);
      if (o.kind === 'done') lastRideBar = bar;
    }
    const now = sends();
    if (book.isRiding(MASTER_ALL_PARAM)) out.masterPeak = Math.max(out.masterPeak, ...now);
    now.forEach((v, ch) => { out.maxSendStepPerSixteenth = Math.max(out.maxSendStepPerSixteenth, Math.abs(v - prevStep[ch])); });
    prevStep = now;
    if (step < bars * stepsPerBar && now.some((v) => v > RESTING_SEND + 1e-6)) outSteps += 1;
    if (step % stepsPerBar !== 0) continue;
    now.forEach((v, ch) => { out.maxSendStepPerBar = Math.max(out.maxSendStepPerBar, Math.abs(v - prevAtBar[ch])); });
    prevAtBar = now;
    if (bar >= bars) break;
    const ride = chooseRide({
      bar, isNewBar: true, intensity, persona, lastRideBar, lastMasterRideBar,
      ridingParams: new Set(book.active.map(a => a.ride.param)),
      channelCount: roles.length, roles, heldParams,
      currentValue: p => values.get(p) ?? (p.startsWith('dub.channelSend.') ? null : 0.5),
    }, rng);
    if (!ride) continue;
    const clamped = clampRide(ride);
    const isMaster = clamped.param === MASTER_ALL_PARAM;
    if (isMaster) masterPrior = sends();
    const from = isMaster ? 0 : values.get(clamped.param) ?? 0.5;
    if (!book.start(clamped, from, bar, nowMs)) continue;
    if (isMaster) {
      lastMasterRideBar = bar;
      out.masterRides += 1;
      out.firstMasterBar ??= bar;
      continue;
    }
    lastRideBar = bar;
    if (clamped.param.startsWith('dub.channelSend.')) { out.sendRides += 1; out.sendRideBars.push(clamped.bars); }
    else out.otherRides += 1;
  }
  // Let the rides still out land, with no new ones, so finalSends is the
  // desk the performer leaves behind.
  for (let step = 1; book.active.length > 0 && step <= 16 * stepsPerBar; step++) {
    const bar = bars + step / stepsPerBar;
    for (const o of book.tick({ bar, nowMs: bar * 2000, heldParams })) {
      if (o.kind === 'abandoned') continue;
      if (o.param === MASTER_ALL_PARAM) masterAllSends(masterPrior, o.value).forEach((v, ch) => values.set(sendKey(ch), v));
      else values.set(o.param, o.value);
    }
  }
  out.finalSends = sends();
  out.sendsOutFraction = outSteps / (bars * stepsPerBar);
  return out;
}
