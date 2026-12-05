/**
 * Deciding when the performer puts a hand on a fader and moves it.
 *
 * AutoDub could fire and hold, but it could not move a value OVER TIME — "the
 * autodub doesn't move any sliders only buttons" (2026-09-23). For a dub
 * performer that is the missing gesture, not a missing feature: the effects
 * live on aux sends, so the work is riding the sends and the return, and a
 * performer who only presses buttons is playing the desk like a drum machine.
 *
 * This is the fourth beat of the phrase the master plan already writes out:
 *
 *     snare -> echoThrow -> short send gesture -> FEEDBACK RIDE -> release
 *
 * Pure and seeded, exactly like `chooseMove`, so a test can drive it without a
 * bus, a transport or a browser.
 *
 * Plan: thoughts/shared/plans/2026-09-23-autodub-rides-the-faders.md
 * Specified by: 2026-09-17-dub-studio-master-implementation-plan.md (AI-03,
 * P7, DSP-08).
 */

import { restScaleFor } from '@/lib/dub/personaBehaviour';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import type { AutoDubPersona } from './AutoDubPersonas';

/** The shape a hand makes between one value and another. */
export type RideCurve = 'step' | 'linear' | 'ease';

/** What a ride may take hold of. */
export type RideTarget =
  | 'channelSend'
  | 'returnGain'
  | 'echoIntensity'
  | 'hpfCutoff'
  | 'springWet';

export interface AutoDubRide {
  /** Full parameter path, e.g. `dub.channelSend.ch3` or `dub.returnGain`. */
  param: string;
  /** Where to take it, normalised 0..1. */
  target: number;
  /** How long the journey takes, in BARS — musical, because everything else
   *  in this engine is, and a ride in milliseconds is wrong at every tempo
   *  but one. */
  bars: number;
  curve: RideCurve;
  /**
   * Does the hand come BACK?
   *
   * Almost always yes, and the first version got this wrong. A ride that only
   * travels leaves its parameter wherever the journey ended, and a few minutes
   * of that walks the whole desk into a corner — measured 2026-09-23 with the
   * high-pass parked at 410 Hz, which takes the entire low end out of the dub
   * send and leaves the bus sounding dead.
   *
   * The master plan's own phrase says so: `snare -> echoThrow -> short send
   * gesture -> feedback ride -> RELEASE`. A dub gesture is an excursion. You
   * sweep the filter up and you bring it back.
   */
  returns: boolean;
}

/**
 * How each persona rides.
 *
 * The curve comes from the master plan's DSP-08 character matrix, which
 * already assigns HPF as `stepped` for Tubby and `continuous` for Scientist,
 * Perry and Mad Professor. Extending that same distinction is better than
 * writing a second personality table that can disagree with the first.
 *
 * What is deliberately NOT here: cadence and depth. Those are derived below
 * from `minBarsBetweenFires`, `variance` and `intensityDefault`, which the
 * personas already carry. Perry's `variance: 0.35` and `minBarsBetweenFires:
 * 0.25` already say "erratic and frequent"; Jammy's `3.0` already says
 * "sparse". Restating that here would be a second source of truth for one
 * fact.
 */
export const RIDE_TARGETS: Record<AutoDubPersonaId, { targets: RideTarget[]; curve: RideCurve }> = {
  // Decisive and precise — `variance: 0`. The Big Knob, in positions.
  tubby: { targets: ['hpfCutoff', 'channelSend'], curve: 'step' },
  // Long builds; `densityBias: 0.5` — comes alive as notes pile up.
  scientist: { targets: ['returnGain', 'echoIntensity'], curve: 'ease' },
  // Erratic. Short, frequent, and reaching for the spring.
  perry: { targets: ['channelSend', 'springWet'], curve: 'ease' },
  // Lush swells.
  madProfessor: { targets: ['returnGain', 'springWet'], curve: 'ease' },
  // Sparse — `minBarsBetweenFires: 3`, `densityBias: -0.6`. The echo feedback
  // as well as the send: a persona whose only target is the send never moves a
  // control the performer can SEE, which is the fault that kept the default
  // persona invisible for a whole session (2026-09-23).
  jammy: { targets: ['channelSend', 'echoIntensity'], curve: 'ease' },
  // Whatever the user has dialled in. Rides gently, but it still reaches for
  // the return: a persona whose only target is the send can never move a
  // control the performer can SEE, which is how the default persona went a
  // whole session without twisting a knob (2026-09-23).
  custom: { targets: ['channelSend', 'returnGain'], curve: 'linear' },
};

/**
 * How each persona rides the CHANNEL SENDS — the bulk of a dub mix.
 *
 * Owner 2026-12-05: "i rarely see the personas pull the channel sends ... isn't
 * that what a dub persona does mostly? pull faders?" Tubby, Scientist, Jammy,
 * Perry and Mad Professor spent most of a mix riding the echo/reverb sends up
 * and back in time; the overlays are the spice. So a send ride is the default
 * gesture (SEND_RIDE_SHARE) and each persona rides with its own hand:
 *
 * - everyBars: how often the hand goes out.
 * - bars: the whole journey (glide up, hold, glide back — see rideValueAt).
 *   One to two bars (owner 2026-12-05: sends sat above rest 0.63-0.67 of the time),
 *   rest at least two bars (everyBars counts from the ride's end). At least one bar: "when i do see the personas pull the channel sends its
 *   very rapid movements" (2026-12-05). A ride is a fader move, not a flick.
 * - curve: never 'step' on a send; a stepped send is the flick again.
 */
export const SEND_RIDES: Record<AutoDubPersonaId, { everyBars: number; bars: readonly number[]; curve: Exclude<RideCurve, 'step'> }> = {
  // Slow rides: up, sit, back over two bars, then two bars of rest.
  tubby: { everyBars: 2, bars: [2], curve: 'linear' },
  // Quick stabs into the echo, one bar out and back.
  scientist: { everyBars: 2, bars: [1], curve: 'ease' },
  // Wild: a channel at a time, never the same length twice running.
  perry: { everyBars: 2, bars: [1, 2], curve: 'ease' },
  // Lush swells.
  madProfessor: { everyBars: 2, bars: [2], curve: 'ease' },
  // Sparse and deliberate, like his firing.
  jammy: { everyBars: 3, bars: [2], curve: 'ease' },
  custom: { everyBars: 2, bars: [2], curve: 'linear' },
};

/**
 * The deck's master send as a ride: the ALL button plus the master fader in
 * DubDeckStrip, which write every channel send at once. Owner 2026-12-05: "i
 * have never seen the dub personas enable all for the master and pull it
 * up/down to send echoes". The ride value is how far the whole mix is thrown
 * (0 = every channel at its own send, 1 = every send at 100%, which is what
 * ALL does); `masterAllSends` turns it into the channel sends.
 */
export const MASTER_ALL_PARAM = 'dub.masterSendAll';

/** Every channel send for a master ride `v`, from the sends it started on.
 *  At 0 that is exactly the prior state, so a returned ride restores it. */
export function masterAllSends(prior: readonly number[], v: number): number[] {
  return prior.map((p) => p + (1 - p) * v);
}

/** How often (in bars) and how long a persona throws the whole mix. From
 *  `minBarsBetweenFires`, the persona's own rate: Perry every 4 bars, Jammy
 *  every 24, counted from the end of the last one. The persona's
 *  longest send ride, at least 2 bars so it glides too (was twice: 8 bars of
 *  every 12 above rest). */
export function masterAllRide(persona: AutoDubPersona): { everyBars: number; bars: number } {
  const id = (persona.id in SEND_RIDES ? persona.id : 'custom') as AutoDubPersonaId;
  return {
    everyBars: Math.max(6, Math.min(24, Math.round(8 * (persona.minBarsBetweenFires ?? 1)))),
    bars: Math.max(2, ...SEND_RIDES[id].bars),
  };
}

/** How often a ride goes to a channel send rather than a bus control. */
const SEND_RIDE_SHARE = 0.8;

/** The channels a performer rides: the rhythm section and the offbeat. */
const RIDDEN_ROLES: ReadonlySet<ChannelRole> = new Set<ChannelRole>(['percussion', 'bass', 'skank', 'chord']);

/** How long a ride takes, from how settled the persona is. */
function rideLength(persona: AutoDubPersona): number {
  // A steady hand travels further before it arrives; a jittery one does not
  // commit. `variance` is exactly that number and already tuned.
  const variance = persona.variance ?? 0;
  return Math.max(1, Math.round(8 - variance * 16));
}

/** How far from the resting value a ride may travel. */
function rideDepth(persona: AutoDubPersona, intensity: number): number {
  // Intensity is the performer's own "how busy am I" control, so it scales
  // the reach rather than a separate depth knob.
  const base = persona.intensityDefault ?? 0.5;
  return Math.max(0.15, Math.min(0.9, (base + intensity) / 2));
}

export interface RideTickCtx {
  bar: number;
  isNewBar: boolean;
  intensity: number;
  persona: AutoDubPersona;
  /** Bar the last ride started on, or the bar it came home on once it has:
   *  the cadence counts the REST after a ride, not from its start. */
  lastRideBar: number | null;
  /** Channels that exist, for a `channelSend` ride to pick from. */
  channelCount: number;
  /** Role per channel; send rides prefer drums, bass, skank and chord. */
  roles?: readonly ChannelRole[];
  /** Bar the last master ALL ride started on, or null if none yet. */
  lastMasterRideBar?: number | null;
  /** Parameters a ride is moving now. The master ride and the channel send
   *  rides write the same faders, so neither starts while the other is out. */
  ridingParams?: ReadonlySet<string>;
  /** Parameters the performer's own hand is on. A ride never fights it. */
  heldParams: ReadonlySet<string>;
  /** Current value per parameter, 0..1, for deciding where to ride TO. */
  currentValue: (param: string) => number | null;
}

/**
 * Decide whether to start a ride this tick, and what it should be.
 *
 * Returns null far more often than not — a performer whose hands are always
 * moving is not a performer, and REST is a real decision in this engine
 * (master plan, AI-05).
 */
export function chooseRide(ctx: RideTickCtx, rng: () => number): AutoDubRide | null {
  // Rides begin on a bar line. Starting one mid-bar is how a gesture ends up
  // arriving at a musically meaningless moment.
  if (!ctx.isNewBar) return null;

  const { persona } = ctx;
  const id = (persona.id in SEND_RIDES ? persona.id : 'custom') as AutoDubPersonaId;
  const send = SEND_RIDES[id];
  const riding = [...(ctx.ridingParams ?? [])];
  const sendsRiding = riding.some((p) => p === MASTER_ALL_PARAM || p.startsWith('dub.channelSend.'));

  // The whole mix into the echo, when its turn comes. Channel rides wait for
  // it: a due master ride lets the channel rides in flight land, then goes.
  const master = masterAllRide(persona);
  const lastMaster = ctx.lastMasterRideBar ?? null;
  // The rest between rides follows the intensity slider as the rest between
  // moves does: twice the persona's at 0, as tuned from 0.35 to 0.5, half at 1.
  const restScale = restScaleFor(ctx.intensity);
  // Cadence counts from the ride's end, so the channel rides get the bars between.
  if (ctx.channelCount > 0 && (lastMaster === null || ctx.bar - lastMaster >= master.bars + master.everyBars * restScale)) {
    if (sendsRiding || ctx.heldParams.has(MASTER_ALL_PARAM)) return null;
    if (rng() > Math.sqrt(Math.max(0, ctx.intensity))) return null;
    return { param: MASTER_ALL_PARAM, target: 1, bars: master.bars, curve: send.curve, returns: true };
  }

  if (ctx.lastRideBar !== null && ctx.bar - ctx.lastRideBar < send.everyBars * restScale) return null;
  // One hand on the sends. Overlapping rides on different channels kept a send
  // out 50-88% of every bar at intensity 0.35 (census 2026-12-05); the owner
  // heard sends "pushed to max most of the time" and never pulled back.
  if (sendsRiding) return null;

  // Intensity is the throttle: at zero the performer rests. Square root,
  // because riding the sends is the base activity rather than a special move:
  // at 0.35 the hand is out on most of its turns, not a third of them.
  if (rng() > Math.sqrt(Math.max(0, ctx.intensity))) return null;

  const config = RIDE_TARGETS[id];
  const ridesSend = rng() < SEND_RIDE_SHARE;
  const param = ridesSend
    ? resolveSend(ctx, rng)
    : resolveParam(config.targets[Math.floor(rng() * config.targets.length)] ?? config.targets[0], ctx, rng);
  if (!param) return null;

  // Never take a control the performer has a hand on, nor a send the master
  // ride is moving.
  if (ctx.heldParams.has(param)) return null;

  const current = ctx.currentValue(param);
  if (current === null) return null;

  const depth = rideDepth(persona, ctx.intensity);
  const isSend = param.startsWith('dub.channelSend.');
  return {
    param,
    target: rideDestination(current, depth, rng, param),
    bars: isSend ? send.bars[Math.floor(rng() * send.bars.length)] ?? send.bars[0] : rideLength(persona),
    curve: isSend ? send.curve : config.curve,
    // Every ride comes home: a send goes back to the channel's resting send,
    // a bus control to where the hand found it. A ride that keeps its end
    // position walks the desk into a corner (2026-09-23).
    returns: true,
  };
}

/** A send ride's channel: one of the rhythm section or the offbeat, if any. */
function resolveSend(ctx: RideTickCtx, rng: () => number): string | null {
  if (ctx.channelCount <= 0) return null;
  const ridden = ctx.roles?.flatMap((r, ch) => (ch < ctx.channelCount && RIDDEN_ROLES.has(r) ? [ch] : [])) ?? [];
  const ch = ridden.length > 0 ? ridden[Math.floor(rng() * ridden.length)] : Math.floor(rng() * ctx.channelCount);
  return `dub.channelSend.ch${ch}`;
}

/** A ride target becomes a concrete parameter path. */
function resolveParam(target: RideTarget, ctx: RideTickCtx, rng: () => number): string | null {
  if (target !== 'channelSend') return `dub.${target}`;
  if (ctx.channelCount <= 0) return null;
  return `dub.channelSend.ch${Math.floor(rng() * ctx.channelCount)}`;
}

/**
 * Where to ride to.
 *
 * Away from where it is, by up to `depth`, and always somewhere reachable.
 * A ride that lands on the value it started from is a hand that moved for
 * nothing.
 */
function rideDestination(current: number, depth: number, rng: () => number, param?: string): number {
  const headroomUp = 1 - current;
  const headroomDown = current;
  // Travel in whichever direction has room; prefer the roomier side so a
  // parameter already at an extreme rides back rather than pressing against
  // the rail.
  let up = headroomUp >= headroomDown ? rng() < 0.75 : rng() < 0.25;

  // A dub SEND is not symmetric, and it only ever rides UP.
  //
  // The send is the bus's INPUT. Riding it down does not make a gesture — it
  // takes away the signal the echo and the spring are working on, so every
  // move fired afterwards lands on less and less material. Measured twice on
  // 2026-09-23: `dub.channelSend.ch0 0.567 -> 0.129` and `ch2 0.567 -> 0.163`,
  // after which the owner reported hearing no throws at all and called the
  // personas passive. Turning a channel DOWN is a performer's decision with
  // its own moves (channelMute, versionDrop); it is not something a background
  // ride does to the input it depends on.
  //
  // The first fix only caught sends already below 0.35, which is why it did
  // not hold: 0.567 is a perfectly ordinary resting position and rode straight
  // down through it.
  if (param?.startsWith('dub.channelSend.')) up = true;
  const room = up ? headroomUp : headroomDown;
  const distance = Math.min(depth, room) * (0.5 + rng() * 0.5);
  const next = up ? current + distance : current - distance;
  return Math.max(0, Math.min(1, next));
}

/**
 * The ceiling a MACHINE-driven ride may take a parameter to.
 *
 * Lower than the performer's own reach on the wet return. Removing the return
 * governor on 2026-09-23 was right — it was holding the wet 18 dB down and
 * making every move inaudible — but nothing downstream now catches a return
 * ridden to 1.0 against an already-saturating bus. The machine should be more
 * cautious than the hand, not less.
 */
export const MACHINE_RIDE_CEILING: Readonly<Record<string, number>> = {
  'dub.returnGain': 0.85,
  'dub.echoIntensity': 0.9,
  // 20 + 0.25 * 980 = 265 Hz. The high-pass is the Big Knob, and sweeping it
  // up is the gesture — but the dub send exists to put LOW END into the echo,
  // so parking it high guts the bus. Measured at 410 Hz on 2026-09-23 with the
  // owner reporting "the desk is almost dead". Tubby's own position in the
  // character matrix is 100 Hz.
  'dub.hpfCutoff': 0.25,
};

/** Apply the machine's own ceiling to a ride target. */
export function clampRide(ride: AutoDubRide): AutoDubRide {
  const ceiling = MACHINE_RIDE_CEILING[ride.param];
  if (ceiling === undefined || ride.target <= ceiling) return ride;
  return { ...ride, target: ceiling };
}
