/**
 * TD-3 / TB-303 step commands, shared by every 303-class synth.
 *
 * The tracker's two flag columns carry the Behringer TD-3 (and TT-303) per-step commands:
 * 0 = none, 1 = accent, 2 = slide, 3 = mute, 4 = hammer. TrackerReplayer parses them with
 * td3StepFlags, handles mute itself (channel gain to zero), releases the previous note on a
 * non-slide row and calls ToneEngine.triggerNoteAttack with accent, slide (the PREVIOUS row's
 * slide flag, which is what makes this note glide) and hammer.
 *
 * A synth honours the commands by mapping them as DB303 does:
 *  - accent: velocity at or above the engine's accent threshold, plain notes below it;
 *  - slide: legato (no envelope restart) with pitch glide;
 *  - hammer: legato without pitch glide (TT-303 extension);
 *  - neither: a hard retrigger that restarts the envelopes.
 */

export interface Td3StepFlags {
  accent: boolean;
  slide: boolean;
  mute: boolean;
  hammer: boolean;
}

export const TD3_FLAG_ACCENT = 1;
export const TD3_FLAG_SLIDE = 2;
export const TD3_FLAG_MUTE = 3;
export const TD3_FLAG_HAMMER = 4;

/** Decode the two tracker flag columns of one row. */
export function td3StepFlags(flag1?: number, flag2?: number): Td3StepFlags {
  const has = (f: number) => flag1 === f || flag2 === f;
  return { accent: has(TD3_FLAG_ACCENT), slide: has(TD3_FLAG_SLIDE), mute: has(TD3_FLAG_MUTE), hammer: has(TD3_FLAG_HAMMER) };
}

/** How a note joins the one before it. Values match the bass303_synth_note_on `mode` argument. */
export const Td3Articulation = { Retrigger: 0, Slide: 1, Hammer: 2 } as const;
export type Td3Articulation = typeof Td3Articulation[keyof typeof Td3Articulation];

export function td3Articulation(slide: boolean, hammer: boolean): Td3Articulation {
  if (hammer) return Td3Articulation.Hammer;
  return slide ? Td3Articulation.Slide : Td3Articulation.Retrigger;
}

/**
 * MIDI velocity (0..127) for a 0..1 velocity and the accent flag, for an engine that accents
 * from `accentThreshold` up: an accented note reaches the threshold, a plain note stays below it.
 * DB303 uses 100, Bass303 (LOOM-8 acid_run) 112.
 */
export function td3Velocity(velocity: number, accent: boolean, accentThreshold: number): number {
  const v = Math.floor(velocity * 127);
  if (accent && v < accentThreshold) return 127;
  if (!accent && v >= accentThreshold) return accentThreshold - 1;
  return v;
}

/**
 * Every 303-class synth type whose triggerAttack takes the slide flag. TB303 covers the DB303 and JC303 engines.
 * The SID 303s are GoatTracker instruments (GTUltraSynth), legato per set slot: useNoteInput isLegatoInstrument.
 */
const TD3_LEGATO_SYNTHS: ReadonlySet<string> = new Set(['TB303', 'Buzz3o3', 'Buzz3o3DF', 'ReRebirth303', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303']);

/** Synths whose keyboard play slides when a key is pressed while another is held (303 legato, as a TD-3 over MIDI). */
export function isTd3LegatoSynth(synthType: string | undefined): boolean {
  return synthType !== undefined && TD3_LEGATO_SYNTHS.has(synthType);
}

/**
 * A synth that takes the TD-3 step commands on its attack, in DB303's triggerAttack signature.
 * ToneEngine hands such a synth accent, slide and hammer instead of the generic velocity boost
 * and Tone.js frequency glide (applySlideAndAccent), which do nothing for a WASM voice.
 */
export interface Td3Voice {
  readonly td3StepCommands: true;
  triggerAttack(note: string | number, time?: number, velocity?: number, accent?: boolean, slide?: boolean, hammer?: boolean): unknown;
}

export function isTd3Voice(synth: unknown): synth is Td3Voice {
  return typeof synth === 'object' && synth !== null && (synth as { td3StepCommands?: unknown }).td3StepCommands === true;
}
