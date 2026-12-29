/**
 * TD-3 / TB-303 step commands, shared by every 303-class synth.
 *
 * The tracker's four flag columns (flag1..flag4, each any command) carry the Behringer TD-3 (and TT-303) per-step commands:
 * 0 = none, 1 = accent, 2 = slide, 3 = mute, 4 = hammer, 5 = tie. TrackerReplayer parses them with
 * td3StepFlags, handles mute itself (channel gain to zero), releases the previous note on a
 * non-slide row and calls ToneEngine.triggerNoteAttack with accent, slide (the PREVIOUS row's
 * slide flag, which is what makes this note glide) and hammer. Tie, like slide, acts on the NEXT
 * row: that row's note and note-off are skipped, so the tied note sounds on with no new trigger.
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
  tie: boolean;
}

export const TD3_FLAG_ACCENT = 1;
export const TD3_FLAG_SLIDE = 2;
export const TD3_FLAG_MUTE = 3;
export const TD3_FLAG_HAMMER = 4;
/** Tie: this step's note keeps sounding through the next step (no retrigger, no release, same pitch). */
export const TD3_FLAG_TIE = 5;

/** The tracker cell keys of the flag columns, in screen order. */
export const TD3_FLAG_KEYS = ['flag1', 'flag2', 'flag3', 'flag4'] as const;
export type Td3FlagKey = typeof TD3_FLAG_KEYS[number];

/** Pixel width of the flag-column block: one glyph plus a 4px gap per column. */
export function td3FlagBlockWidth(charWidth: number): number {
  return TD3_FLAG_KEYS.length * (charWidth + 4);
}

/** The flag column under x, measured from the left edge of the flag block. */
export function td3FlagColumnAt(xInBlock: number, charWidth: number): Td3FlagKey {
  const i = Math.floor(xInBlock / (charWidth + 4));
  return TD3_FLAG_KEYS[Math.max(0, Math.min(TD3_FLAG_KEYS.length - 1, i))];
}

/** Whether a cell carries the flag columns (any of them set, even to 0). */
export function hasTd3FlagColumns(cell: Partial<Record<Td3FlagKey, number>> | undefined): boolean {
  return !!cell && TD3_FLAG_KEYS.some((k) => cell[k] !== undefined);
}

/** Whether any flag column of a cell holds command `f`. */
export function cellHasTd3Flag(cell: Partial<Record<Td3FlagKey, number>> | undefined, f: number): boolean {
  return !!cell && TD3_FLAG_KEYS.some((k) => cell[k] === f);
}

/**
 * Cell update that toggles command `f`: clears every column holding it, or writes it into `key`
 * (each command's own column in the step grids: accent flag1, slide flag2, mute flag3, hammer flag4).
 */
export function td3FlagToggle(cell: Partial<Record<Td3FlagKey, number>> | undefined, f: number, key: Td3FlagKey): Partial<Record<Td3FlagKey, number>> {
  if (!cellHasTd3Flag(cell, f)) return { [key]: f };
  return Object.fromEntries(TD3_FLAG_KEYS.filter((k) => cell?.[k] === f).map((k) => [k, 0]));
}

/** Decode the tracker flag columns of one row (pass flag1..flag4). */
export function td3StepFlags(...flags: Array<number | undefined>): Td3StepFlags {
  const has = (f: number) => flags.includes(f);
  return { accent: has(TD3_FLAG_ACCENT), slide: has(TD3_FLAG_SLIDE), mute: has(TD3_FLAG_MUTE), hammer: has(TD3_FLAG_HAMMER), tie: has(TD3_FLAG_TIE) };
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
const TD3_LEGATO_SYNTHS: ReadonlySet<string> = new Set(['TB303', 'Buzz3o3', 'Buzz3o3DF', 'ReRebirth303', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303', 'LemusTB303']);

/** Synths whose keyboard play slides when a key is pressed while another is held (303 legato, as a TD-3 over MIDI). */
export function isTd3LegatoSynth(synthType: string | undefined): boolean {
  return synthType !== undefined && TD3_LEGATO_SYNTHS.has(synthType);
}

/**
 * The synth's own legato option (Atek303 Auto Legato, MiniTone303 Legato Slide): switched off, a key pressed while
 * another is held starts a new note. The engine cannot decide this, because a key's slide reaches it as a TD-3 slide step.
 */
export function liveKeysSlide(i: { synthType?: string; atek303?: Record<string, number>; miniTone303?: Record<string, number> } | undefined): boolean {
  const option = i?.synthType === 'Atek303' ? i.atek303?.autoLegato : i?.synthType === 'MiniTone303' ? i.miniTone303?.legato : undefined;
  return option === undefined || option >= 0.5;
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
