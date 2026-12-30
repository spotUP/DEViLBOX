import * as Tone from 'tone';

/**
 * The dry/wet mix of a Tone effect from two plain gains.
 *
 * Every Tone.Effect mixes through a Tone.CrossFade: a constant source holds the wet value, a wave shaper turns it into
 * a pan position, a panner works out the sine and the cosine of it for every sample, a splitter hands them to the two
 * gains, and the gains multiply sample by sample. That runs all the time, though the value moves only while somebody
 * turns the knob. One such mix took 8.9 us of each block in Chrome, the same two gains with fixed values 1.4 us
 * (offline bench, 2026-12-30), and "Duty Cycle" holds one per Tone effect.
 *
 * Here the two gains carry the values themselves. `wet` stays the same Tone.Signal with its whole timeline: each write
 * to it is worked out again as writes to the gains, a ramp as short straight pieces of the same curve. The wiring
 * never changes when the knob moves, so there is nothing that could click. A signal connected INTO `wet` cannot be
 * known in advance: that puts Tone's own control path back.
 */

/**
 * Straight pieces a ramp over the whole range is cut into: at most 0.0001 of the signal beside the true curve, and
 * 0.0008 in the last hundredth before wet 0, where Tone's table has its corner (see crossFadeGains).
 */
const PIECES = 64;
/** A value that approaches its target is followed this many time constants, then set (0.03 % left). */
const TARGET_CONSTANTS = 8;
const TARGET_PIECES = 256;

const SHAPER_POINTS = 1024;
const shaperPoint = (i: number): number => Math.fround(Math.abs((i / (SHAPER_POINTS - 1)) * 2 - 1) * 2 - 1);

/**
 * The gains Tone.CrossFade reaches at `wet`, its rounding included: GainToAudio is a table of 1024 points, read
 * between two of them, and has no point at 0. At wet 0 it therefore lets the effect through at -56 dB, as it did.
 */
export function crossFadeGains(wet: number): { dry: number; wet: number } {
  const at = Math.fround(0.5 * (Math.fround(wet) + 1) * (SHAPER_POINTS - 1));
  const i = Math.min(Math.floor(at), SHAPER_POINTS - 1);
  const part = Math.fround(at - i);
  const next = shaperPoint(Math.min(i + 1, SHAPER_POINTS - 1));
  const pan = Math.fround((1 - part) * shaperPoint(i) + part * next);
  const angle = (Math.max(-1, Math.min(1, pan)) * 0.5 + 0.5) * (Math.PI / 2);
  return { dry: Math.cos(angle), wet: Math.sin(angle) };
}

interface TimelineEvent { time: number; type: string; value: number; constant?: number }
/** Tone.CrossFade's own parts, private in its types. */
interface CrossFadeParts { _split?: AudioNode; _panner?: AudioNode; _g2a?: Tone.ToneAudioNode }

const WRITES = [
  'setValueAtTime', 'setRampPoint', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'exponentialRampTo',
  'linearRampTo', 'targetRampTo', 'exponentialApproachValueAtTime', 'setTargetAtTime', 'setValueCurveAtTime',
  'cancelScheduledValues', 'cancelAndHoldAtTime', 'rampTo', 'apply',
] as const;

/**
 * Make the crossfade inside `effect` two plain gains. False, and nothing changed, when it has none, or mixes in a
 * node of its own (the reverb, leanReverb.ts).
 */
export function withPlainCrossFade(effect: unknown): boolean {
  const { _dryWet: fader, setWetPathGain } = (effect ?? {}) as { _dryWet?: unknown; setWetPathGain?: unknown };
  if (!(fader instanceof Tone.CrossFade) || typeof setWetPathGain === 'function') return false;
  const { a, b, fade } = fader;
  const { _split: split, _panner: panner, _g2a: shaper } = fader as unknown as CrossFadeParts;
  const timeline = (fade as unknown as { _param?: { _events?: { _timeline?: TimelineEvent[] } } })._param?._events?._timeline;
  // Another Tone version with other insides: its own path stays.
  if (!split || !panner || !shaper || !timeline || fade.overridden) return false;

  let live = false;

  const follow = (): void => {
    if (live) return;
    const events = (fade as unknown as { _param: { _events: { _timeline: TimelineEvent[] } } })._param._events._timeline;
    const now = fade.context.currentTime;
    const start = crossFadeGains(fade.getValueAtTime(now));
    for (const [node, gain] of [[a, start.dry], [b, start.wet]] as const) {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(gain, now);
    }
    const lineTo = (value: number, time: number): void => {
      const gains = crossFadeGains(value);
      a.gain.linearRampToValueAtTime(gains.dry, time);
      b.gain.linearRampToValueAtTime(gains.wet, time);
    };
    /** The curve of `fade` from `from` to `to`, in `pieces`; its end is `last`. */
    const curve = (from: number, to: number, pieces: number, last: number): void => {
      for (let k = 1; k < pieces; k++) {
        const t = from + ((to - from) * k) / pieces;
        lineTo(fade.getValueAtTime(t), t);
      }
      lineTo(last, to);
    };
    let first = events.length;
    while (first > 0 && events[first - 1].time > now) first--;
    // From the event in force: a value on its way to a target goes on after `now`.
    for (let i = Math.max(0, first - 1); i < events.length; i++) {
      const event = events[i];
      const next = events[i + 1];
      const from = Math.max(now, event.time);
      if (event.type === 'setTargetAtTime') {
        const settled = event.time + (event.constant ?? 0) * TARGET_CONSTANTS;
        const to = next ? Math.min(next.time, settled) : settled;
        if (to > from && !(next && next.type.includes('Ramp'))) {
          if (event.time > now) lineTo(fade.getValueAtTime(event.time), event.time);
          curve(from, to, TARGET_PIECES, to === settled ? event.value : fade.getValueAtTime(to - 1e-6));
        }
      } else if (event.type === 'setValueAtTime' && event.time > now) {
        const gains = crossFadeGains(event.value);
        a.gain.setValueAtTime(gains.dry, event.time);
        b.gain.setValueAtTime(gains.wet, event.time);
      }
      if (next?.type.includes('Ramp') && next.time > now) {
        const span = Math.abs(next.value - fade.getValueAtTime(from));
        curve(from, next.time, next.type.startsWith('linear') ? Math.max(1, Math.ceil(span * PIECES)) : PIECES, next.value);
      }
    }
  };

  split.disconnect();
  panner.disconnect();
  fade.disconnect();
  follow();

  /** Tone's control path again, for a signal that drives `wet`. */
  const goLive = (): void => {
    if (live) return;
    live = true;
    for (const node of [a, b]) {
      node.gain.cancelScheduledValues(0);
      node.gain.setValueAtTime(0, fade.context.currentTime);
    }
    fade.connect(shaper);
    panner.connect(split);
    Tone.connect(split, a.gain, 0);
    Tone.connect(split, b.gain, 1);
  };

  const writable = fade as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of WRITES) {
    const write = writable[name];
    writable[name] = (...args: unknown[]) => {
      const result = write.apply(fade, args);
      follow();
      return result;
    };
  }
  const own = (name: 'value' | 'overridden', after: () => void): void => {
    const { get, set } = Object.getOwnPropertyDescriptor(Tone.Signal.prototype, name)!;
    Object.defineProperty(fade, name, {
      configurable: true, enumerable: true,
      get: () => get!.call(fade),
      set: (value: unknown) => { set!.call(fade, value); after(); },
    });
  };
  own('value', follow);
  // Tone's mark that a signal was connected into this one (connectSignal).
  own('overridden', () => { if (fade.overridden) goLive(); });
  return true;
}
