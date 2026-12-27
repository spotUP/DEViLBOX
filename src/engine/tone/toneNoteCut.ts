/**
 * toneNoteCut - hard retrigger for Tone.js based instruments (FT2 note semantics).
 *
 * A raw note on a tracker channel cuts the note that channel was playing: the old note fades out over a few
 * milliseconds that end where the new note starts, and the new note's envelopes start from zero. A Tone envelope that
 * is still sounding when the next attack arrives starts that attack from its current value (Envelope.triggerAttack
 * shortens the attack by the distance already covered), and a PolySynth voice's release tail plays on under the new
 * voice. Both make a raw note sound legato. Slides and tone portamento must not come here: they keep the old note.
 *
 * The cut ramps every envelope of the instrument (amplitude, filter, modulation) to zero with a linear ramp of
 * CUT_RAMP_SECONDS that ends at `time`. Envelope.triggerRelease reads `release` and `releaseCurve` when it is called,
 * so the cut swaps them in for the one call and restores them. Oscillators are left running: a stop at `time` would
 * collide with the start the new note schedules at the same moment.
 *
 * Which envelopes: a factory wrapper that hides several Tone nodes (WobbleBass: three PolySynths, unison voices and a
 * shared filter envelope) lists them with `registerCutTargets`; otherwise the probe's voice source (toneVoiceProbe
 * `voiceSourceOf`) is walked. The walk is duck typed over Tone's instrument shapes (Synth, MonoSynth, FMSynth/AMSynth,
 * DuoSynth, PolySynth with its private `_activeVoices`).
 */
import * as Tone from 'tone';
import { voiceSourceOf } from './toneVoiceProbe';

/** Length of the fade that cuts the old note (seconds). Short enough to read as a retrigger, long enough not to click. */
export const CUT_RAMP_SECONDS = 0.003;

/**
 * How far ahead of its ramp a PolySynth cut is queued (seconds). Context timeouts fire on the ticker, so they run late
 * by up to one tick; the lead keeps the ramp start in the future. See cutToneNote.
 */
export const POLY_CUT_LEAD_SECONDS = 0.02;

const cutTargets = new WeakMap<object, object[]>();

/** Tag a factory wrapper with every Tone node whose envelopes a hard retrigger must cut. Returns the wrapper. */
export function registerCutTargets<T extends object>(wrapper: T, targets: object[]): T {
  cutTargets.set(wrapper, targets);
  return wrapper;
}

/** Keys of Tone instruments that hold an envelope or a sub-voice (Synth/MonoSynth, ModulationSynth, DuoSynth). */
const CHILD_KEYS = ['envelope', 'filterEnvelope', 'modulationEnvelope', '_carrier', '_modulator', 'voice0', 'voice1'] as const;

/** A Tone PolySynth (duck typed on its private voice list). */
interface PolyLike {
  _activeVoices: Array<{ voice?: unknown }>;
  now(): number;
  context: { setTimeout(fn: () => void, timeout: number): number };
}

function isPoly(node: object): node is PolyLike {
  return Array.isArray((node as Record<string, unknown>)._activeVoices);
}

/**
 * Every Tone Envelope reachable from `node` (a FrequencyEnvelope is an Envelope). A PolySynth is not walked: it goes
 * to `polys`, because its voices for a future note do not exist yet (see cutToneNote).
 */
export function cutEnvelopesOf(
  node: object, out: Tone.Envelope[] = [], seen = new Set<object>(), polys: PolyLike[] = [],
): Tone.Envelope[] {
  if (seen.has(node)) return out;
  seen.add(node);
  if (node instanceof Tone.Envelope) {
    out.push(node);
    return out;
  }
  if (isPoly(node)) {
    polys.push(node);
    return out;
  }
  const record = node as Record<string, unknown>;
  for (const key of CHILD_KEYS) {
    const child = record[key];
    if (child && typeof child === 'object') cutEnvelopesOf(child, out, seen, polys);
  }
  return out;
}

/**
 * Ramp one envelope to zero, ending at `time`. When the ramp can no longer start in time, it starts at the audio
 * clock's current time; `minRamp` then keeps it from collapsing into a click (only safe where the new note plays on
 * another voice). The floor is `immediate()`, not `now()`: `now()` adds the context lookAhead (100 ms live), which
 * would push the ramp past `time`, so the old note kept sounding over the new attack and then dropped in 3 ms.
 */
function cutEnvelope(env: Tone.Envelope, time: number, minRamp = 0): void {
  const start = Math.max(time - CUT_RAMP_SECONDS, env.immediate());
  const release = env.release;
  const releaseCurve = env.releaseCurve;
  try {
    env.releaseCurve = 'linear';
    env.release = Math.max(time - start, minRamp);
    env.triggerRelease(start);
  } finally {
    env.release = release;
    env.releaseCurve = releaseCurve;
  }
}

/** Cut every voice a PolySynth holds (released voices too: their tails are what overlaps the new note). */
function cutPolyVoices(poly: PolyLike, time: number): void {
  for (const entry of poly._activeVoices) {
    if (!entry.voice || typeof entry.voice !== 'object') continue;
    const envelopes: Tone.Envelope[] = [];
    cutEnvelopesOf(entry.voice, envelopes);
    for (const env of envelopes) cutEnvelope(env, time, CUT_RAMP_SECONDS);
  }
}

/**
 * Cut the note a Tone instrument is playing so that it is silent at `time` (a context time, the new note's attack).
 *
 * A plain envelope is cut at once: its automation for the old note is already scheduled. A PolySynth defers every
 * future attack and release on its context clock (PolySynth._scheduleEvent runs them on a ticker once `now()` reaches
 * their time), and the replayer schedules rows up to 0.25 s ahead, so the voice of the previous note may not exist
 * yet when this is called. The cut joins the same queue POLY_CUT_LEAD_SECONDS before its ramp: late enough that the
 * previous note's voice exists (its attack, a row earlier, is queued before it), early enough that the ticker runs it
 * before the ramp must start. A cut queued at `time` itself always ran at or after `time`, so the old voice sounded
 * over the new attack. The old note's release at `time` runs after the cut and holds the envelope at `time`
 * (cancelAndHoldAtTime), where the ramp has already reached zero.
 */
export function cutToneNote(instrument: object, time: number): void {
  const roots = cutTargets.get(instrument) ?? [voiceSourceOf(instrument)];
  const envelopes: Tone.Envelope[] = [];
  const polys: PolyLike[] = [];
  const seen = new Set<object>();
  for (const root of roots) cutEnvelopesOf(root, envelopes, seen, polys);
  for (const env of envelopes) cutEnvelope(env, time);
  for (const poly of polys) {
    const delay = time - CUT_RAMP_SECONDS - POLY_CUT_LEAD_SECONDS - poly.now();
    if (delay <= 0) cutPolyVoices(poly, time);
    else poly.context.setTimeout(() => cutPolyVoices(poly, time), delay);
  }
}

/**
 * Release one note on a Tone-built instrument with the arguments it takes. A Tone voice, and a stand-in or wrapper that
 * says `kind` 'mono' or 'noise', takes (time); every other wrapper takes (note, time) as a PolySynth does. A time in
 * the note slot releases nothing on the second kind, or releases at once instead of at the time.
 */
export function releaseToneNote(instrument: unknown, note: string | undefined, time: number): void {
  const synth = instrument as { kind?: string; triggerRelease?(...args: unknown[]): void };
  const takesTimeOnly = synth.kind === 'mono' || synth.kind === 'noise'
    || [Tone.Synth, Tone.MonoSynth, Tone.DuoSynth, Tone.FMSynth, Tone.AMSynth, Tone.MetalSynth, Tone.NoiseSynth, Tone.PluckSynth]
      .some((voice) => instrument instanceof voice);
  if (takesTimeOnly) synth.triggerRelease?.(time);
  else synth.triggerRelease?.(note, time);
}
