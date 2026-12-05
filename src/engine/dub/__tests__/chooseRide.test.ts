import { describe, it, expect } from 'vitest';
import {
  chooseRide, clampRide, MACHINE_RIDE_CEILING, MASTER_ALL_PARAM, masterAllRide, masterAllSends, SEND_RIDES, type RideTickCtx,
} from '../chooseRide';
import { AUTO_DUB_PERSONAS } from '../AutoDubPersonas';
import { RideBook } from '../rideRunner';
import { performCensus, ROLES, RESTING_SEND } from './autoDubCensus';

/**
 * "the autodub doesn't move any sliders only buttons" (2026-09-23).
 *
 * AutoDub could fire and hold but never move a value over time, which for a
 * dub performer is the missing gesture rather than a missing feature — the
 * effects are on aux sends, so the work IS riding the sends and the return.
 *
 * These drive the decision directly, seeded, with no bus and no transport.
 */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
};
/** Always fires, on a channel send: gate passes, send share, mid channel and destination. */
const willRide = () => seq(0, 0, 0.5, 0.5);
/** Always fires, on a bus control: gate passes, past the send share, first target. */
const busRide = () => seq(0, 0.9, 0, 0.5, 0.5);

const ctx = (over: Partial<RideTickCtx> = {}): RideTickCtx => ({
  bar: 100,
  isNewBar: true,
  intensity: 1,
  persona: AUTO_DUB_PERSONAS.scientist,
  lastRideBar: null,
  // The master ALL ride is not due unless a test says so.
  lastMasterRideBar: 99,
  channelCount: 4,
  heldParams: new Set(),
  currentValue: () => 0.5,
  ...over,
});

describe('chooseRide — when the hand goes out', () => {
  it('rides', () => {
    // The whole point. If this returns null the feature does not exist.
    expect(chooseRide(ctx(), willRide())).not.toBeNull();
  });

  it('starts only on a bar line', () => {
    // Mid-bar is how a gesture arrives at a musically meaningless moment.
    expect(chooseRide(ctx({ isNewBar: false }), willRide())).toBeNull();
  });

  it('rests when intensity is zero', () => {
    // REST is a real decision in this engine, not a failed dice roll.
    expect(chooseRide(ctx({ intensity: 0 }), seq(0.5))).toBeNull();
  });

  it('waits out its own cadence before riding again', () => {
    const persona = AUTO_DUB_PERSONAS.jammy;    // SEND_RIDES.jammy.everyBars: 3
    expect(SEND_RIDES.jammy.everyBars).toBe(3);
    // The persona's cadence holds at the tuned intensity, 0.5.
    expect(chooseRide(ctx({ persona, intensity: 0.5, bar: 100, lastRideBar: 98 }), willRide())).toBeNull();
    expect(chooseRide(ctx({ persona, intensity: 0.5, bar: 100, lastRideBar: 97 }), willRide())).not.toBeNull();
  });

  it('halves the cadence at full intensity (restScaleFor)', () => {
    const persona = AUTO_DUB_PERSONAS.jammy;    // 3 bars at 0.5, 1.5 at 1
    expect(chooseRide(ctx({ persona, intensity: 1, bar: 100, lastRideBar: 98 }), willRide())).not.toBeNull();
    expect(chooseRide(ctx({ persona, intensity: 1, bar: 100, lastRideBar: 99 }), willRide())).toBeNull();
  });
});

describe('a ride never fights the performer', () => {
  it('will not take a parameter the hand is already on', () => {
    const held = new Set(['dub.returnGain', 'dub.echoIntensity']);
    // Scientist reaches for exactly those two, so every option is held.
    expect(chooseRide(ctx({ heldParams: held }), busRide())).toBeNull();
  });

  it('will not ride a value it cannot read', () => {
    // No reading means no idea where to ride FROM, so any target is a guess.
    expect(chooseRide(ctx({ currentValue: () => null }), willRide())).toBeNull();
  });
});

/**
 * The test that matters most.
 *
 * The likeliest way to get riding wrong is to build one behaviour with a
 * multiplier per persona. Then Tubby and Perry differ only in how OFTEN they
 * move, which is not what distinguishes them — Tubby is decisive and stepped,
 * Perry lurches. The master plan's DSP-08 matrix already draws that line.
 */
describe('personas ride differently in KIND, not just degree', () => {
  const ride = (id: keyof typeof AUTO_DUB_PERSONAS) =>
    chooseRide(ctx({ persona: AUTO_DUB_PERSONAS[id] }), willRide());
  const busRideFor = (id: keyof typeof AUTO_DUB_PERSONAS) =>
    chooseRide(ctx({ persona: AUTO_DUB_PERSONAS[id] }), busRide());

  it('Tubby steps the Big Knob where the others glide', () => {
    expect(busRideFor('tubby')?.curve).toBe('step');
    expect(busRideFor('scientist')?.curve).toBe('ease');
    expect(busRideFor('perry')?.curve).toBe('ease');
  });

  it('a send ride never steps: a stepped send is a flick, not a fader move', () => {
    for (const id of Object.keys(AUTO_DUB_PERSONAS) as Array<keyof typeof AUTO_DUB_PERSONAS>) {
      const r = ride(id)!;
      expect(r.param, id).toMatch(/^dub\.channelSend\./);
      expect(r.curve, id).not.toBe('step');
    }
  });

  it('they reach for different bus controls', () => {
    // Tubby goes for the Big Knob; Scientist for the return.
    expect(busRideFor('tubby')?.param).toBe('dub.hpfCutoff');
    expect(busRideFor('scientist')?.param).toBe('dub.returnGain');
    expect(busRideFor('madProfessor')?.param).toBe('dub.returnGain');
  });

  it('send rides go to the rhythm section and the offbeat', () => {
    const roles = ['lead', 'pad', 'skank', 'lead'] as const;
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const got = chooseRide(ctx({ roles: [...roles] }), seq(0, 0, r, 0.5, 0.5))!;
      expect(got.param).toBe('dub.channelSend.ch2');
    }
  });

  it('a settled hand travels longer than a jittery one', () => {
    // From `variance`, which the personas already carry: Perry 0.35, Tubby 0.
    // Compared on the persona's set of lengths: Perry picks 1 or 2 bars per ride,
    // so one draw can equal Tubby's fixed 2.
    const mean = (id: 'perry' | 'tubby') => SEND_RIDES[id].bars.reduce((a, b) => a + b, 0) / SEND_RIDES[id].bars.length;
    expect(mean('perry'), 'Perry does not commit').toBeLessThan(mean('tubby'));
  });

  it('every persona can ride — none is silently excluded', () => {
    for (const id of Object.keys(AUTO_DUB_PERSONAS) as Array<keyof typeof AUTO_DUB_PERSONAS>) {
      expect(ride(id), id).not.toBeNull();
    }
  });
});

describe('where a ride goes', () => {
  it('lands somewhere other than where it started', () => {
    // A hand that moves and changes nothing has not performed.
    const r = chooseRide(ctx(), willRide())!;
    expect(r.target).not.toBe(0.5);
  });

  it('stays inside 0..1 from either extreme', () => {
    for (const current of [0, 0.02, 0.98, 1]) {
      const r = chooseRide(ctx({ currentValue: () => current }), willRide());
      expect(r!.target, `from ${current}`).toBeGreaterThanOrEqual(0);
      expect(r!.target, `from ${current}`).toBeLessThanOrEqual(1);
    }
  });

  it('rides back off a rail rather than pressing against it', () => {
    // At 1.0 there is no room up, so a bus control must travel down.
    const r = chooseRide(ctx({ currentValue: () => 1 }), busRide())!;
    expect(r.target).toBeLessThan(1);
  });

  it('always takes a whole number of bars, at least one', () => {
    for (const id of Object.keys(AUTO_DUB_PERSONAS) as Array<keyof typeof AUTO_DUB_PERSONAS>) {
      const r = chooseRide(ctx({ persona: AUTO_DUB_PERSONAS[id] }), willRide())!;
      expect(Number.isInteger(r.bars), id).toBe(true);
      expect(r.bars, id).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('the machine is more cautious than the hand', () => {
  it('clamps the wet return below what a performer may reach', () => {
    // Removing the return governor was right — it held the wet 18 dB down and
    // made every move inaudible — but nothing downstream now catches a return
    // ridden to 1.0 against an already-saturating bus.
    const clamped = clampRide({ param: 'dub.returnGain', target: 1, bars: 4, curve: 'ease', returns: true });
    expect(clamped.target).toBe(MACHINE_RIDE_CEILING['dub.returnGain']);
    expect(clamped.target).toBeLessThan(1);
  });

  it('leaves a target already under the ceiling alone', () => {
    const ride = { param: 'dub.returnGain', target: 0.4, bars: 4, curve: 'ease' as const, returns: true };
    expect(clampRide(ride)).toEqual(ride);
  });

  it('does not clamp what it has no ceiling for', () => {
    const ride = { param: 'dub.channelSend.ch0', target: 1, bars: 2, curve: 'ease' as const, returns: false };
    expect(clampRide(ride).target).toBe(1);
  });
});

/**
 * What comes home and what does not.
 */
describe('which rides return', () => {
  const rideFor = (persona: keyof typeof AUTO_DUB_PERSONAS) =>
    chooseRide(ctx({ persona: AUTO_DUB_PERSONAS[persona] }), willRide())!;

  it('a bus parameter is borrowed, not taken', () => {
    // The bus tone belongs to the mix. A hand that moves it gives it back.
    expect(chooseRide(ctx({ persona: AUTO_DUB_PERSONAS.tubby }), busRide())!.returns, 'hpfCutoff').toBe(true);
    expect(chooseRide(ctx({ persona: AUTO_DUB_PERSONAS.scientist }), busRide())!.returns, 'returnGain').toBe(true);
  });

  it("every send ride comes back to the channel's resting send, even from closed", () => {
    // A pulled fader goes back to where the channel sits in the mix; leaving
    // sends open is how the desk walked itself into a corner.
    for (const current of [0.05, 0.3]) {
      const r = chooseRide(ctx({ persona: AUTO_DUB_PERSONAS.jammy, currentValue: () => current }), willRide())!;
      expect(r.param).toMatch(/^dub\.channelSend\./);
      expect(r.returns, `from ${current}`).toBe(true);
    }
    expect(rideFor('jammy').returns).toBe(true);
  });
});

/**
 * A send that is already closed has nothing to give.
 */
describe('a dub send is not a symmetric control', () => {
  it('rides a send UP from ANY resting position, never down', () => {
    // The send is the bus's input. Riding it down takes away the signal the
    // echo and the spring work on, so every move fired afterwards lands on
    // less material. Measured 2026-09-23: `ch0 0.567 -> 0.129` and
    // `ch2 0.567 -> 0.163`, after which no throw could be heard at all.
    //
    // 0.567 is the case the first fix missed: it only forced the direction
    // for sends already below 0.35, and an ordinary resting send rode straight
    // down through it.
    for (const current of [0, 0.1, 0.3, 0.5, 0.567, 0.8]) {
      const r = chooseRide(ctx({
        persona: AUTO_DUB_PERSONAS.jammy,      // reaches for channelSend
        currentValue: () => current,
      }), willRide())!;
      expect(r.param).toMatch(/^dub\.channelSend\./);
      expect(r.target, `from ${current}`).toBeGreaterThan(current);
    }
  });
});

/**
 * "i have never seen the dub personas enable all for the master and pull it
 * up/down to send echoes" (2026-12-05).
 */
describe('the master ALL ride', () => {
  it('goes out when due, all the way to ALL, and comes back', () => {
    const r = chooseRide(ctx({ lastMasterRideBar: null }), willRide())!;
    expect(r.param).toBe(MASTER_ALL_PARAM);
    expect(r.target).toBe(1);
    expect(r.returns).toBe(true);
    expect(r.curve).not.toBe('step');
  });

  it('waits for channel rides in flight to land, then goes', () => {
    const riding = new Set(['dub.channelSend.ch1']);
    expect(chooseRide(ctx({ lastMasterRideBar: null, ridingParams: riding }), willRide())).toBeNull();
  });

  it('holds the channel sends while it is out', () => {
    const riding = new Set([MASTER_ALL_PARAM]);
    expect(chooseRide(ctx({ ridingParams: riding }), willRide())).toBeNull();
  });

  it('writes every send up together and restores each one exactly', () => {
    const prior = [0.3, 0, 0.8];
    expect(masterAllSends(prior, 0)).toEqual(prior);
    expect(masterAllSends(prior, 1)).toEqual([1, 1, 1]);
    const half = masterAllSends(prior, 0.5);
    half.forEach((v, ch) => expect(v).toBeGreaterThanOrEqual(prior[ch]));
  });

  it("comes round at the persona's own rate, Perry often and Jammy rarely", () => {
    const every = (id: keyof typeof AUTO_DUB_PERSONAS) => masterAllRide(AUTO_DUB_PERSONAS[id]).everyBars;
    expect(every('perry')).toBeLessThan(every('scientist'));
    expect(every('scientist')).toBeLessThan(every('jammy'));
    for (const id of Object.keys(AUTO_DUB_PERSONAS) as Array<keyof typeof AUTO_DUB_PERSONAS>) {
      const m = masterAllRide(AUTO_DUB_PERSONAS[id]);
      expect(m.everyBars, id).toBeLessThanOrEqual(24);
      expect(m.bars, id).toBeGreaterThanOrEqual(2);
    }
  });
});

/**
 * "the personas are pushing the channel sends to max most of the time and
 * they dont pull them back" (2026-12-05).
 */
describe('a send ride comes home', () => {
  it('returns a send sitting above its resting level to that resting level', () => {
    // AutoDub passes the RESTING send (the move baseline), not the live value
    // a move is holding up, so the ride's start point is where it lands.
    const r = clampRide(chooseRide(ctx({ persona: AUTO_DUB_PERSONAS.jammy, currentValue: () => 0.2 }), willRide())!);
    expect(r.param).toMatch(/^dub\.channelSend\./);
    expect(r.returns).toBe(true);
    const book = new RideBook();
    book.start(r, 0.2, 100, 0);
    const [out] = book.tick({ bar: 100 + r.bars + 1, nowMs: 1, heldParams: new Set() });
    expect(out).toEqual({ kind: 'done', param: r.param, value: 0.2 });
  });

  it('keeps one hand on the sends: no new ride while a send or the master is out', () => {
    for (const riding of ['dub.channelSend.ch1', MASTER_ALL_PARAM]) {
      expect(chooseRide(ctx({ persona: AUTO_DUB_PERSONAS.jammy, ridingParams: new Set([riding]) }), willRide())).toBeNull();
    }
  });

  it('leaves the sends at rest for a real share of the time', () => {
    // Before: some send was above resting 50-90% of every sixteenth at
    // intensity 0.35 (tubby 0.85, madProfessor 0.88). Owner 2026-12-05: under 0.50 for every persona.
    for (const id of Object.keys(SEND_RIDES) as (keyof typeof SEND_RIDES)[]) {
      for (const seed of [1, 2, 3]) {
        const c = performCensus(id, seed, 0.35, ROLES, 64);
        expect(c.sendsOutFraction, `${id} seed ${seed}`).toBeLessThan(0.5);
        c.finalSends.forEach((v) => expect(v).toBeCloseTo(RESTING_SEND, 6));
      }
    }
  });
});
