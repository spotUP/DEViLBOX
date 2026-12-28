/**
 * What an instrument's volume envelope, panning envelope, fadeout and auto-vibrato do to one note, tick by tick, as
 * the player of the song does it. Follows libopenmpt, which plays XM and IT songs here: the order of a tick is
 * CSoundFile::ReadNote, the parts are ProcessVolumeEnvelope, ProcessInstrumentFade, ProcessPanningEnvelope,
 * ProcessSampleAutoVibrato and IncrementEnvelopePosition (third-party/openmpt-master/soundlib/Sndmix.cpp) and KeyOff
 * (Snd_fx.cpp), with the integer arithmetic of the source. Checked against the shipped libopenmpt in
 * keysSoundAsTheSong.test.ts.
 */
import type { AutoVibrato, EnvelopePoints } from '@typedefs/tracker';
import type { InstrumentConfig } from '@typedefs/instrument';

/** The settings of an instrument that act on a sounding note. */
export interface KeyNoteLaws {
  volume: EnvelopePoints | undefined;
  panning: EnvelopePoints | undefined;
  vibrato: AutoVibrato | undefined;
  /** What the fade loses per tick, of 65536. */
  fadeStep: number;
  /** 0 (left) to 255, 128 the middle. */
  pan: number;
  /** Impulse Tracker's order and end of envelopes instead of FastTracker 2's. */
  it: boolean;
}

interface EnvelopeState { pos: number; on: boolean }

/** One note between two ticks. */
export interface KeyNoteState {
  volume: EnvelopeState;
  panning: EnvelopeState;
  keyOff: boolean;
  /** IT ends the sustain one tick after the key-off. */
  keyWasOff: boolean;
  fading: boolean;
  fade: number;
  vibratoDepth: number;
  vibratoPos: number;
}

export interface KeyNoteTick { level: number; pan: number; periodChange: number }

const usable = (env: EnvelopePoints | undefined): env is EnvelopePoints => !!env?.enabled && env.points.length > 0;

export function keyNoteLaws(config: Pick<InstrumentConfig, 'metadata' | 'pan'>): KeyNoteLaws {
  const meta = config.metadata;
  const it = meta?.importedFrom === 'IT';
  const fadeout = meta?.fadeout ?? 0;
  return {
    volume: usable(meta?.originalEnvelope) ? meta.originalEnvelope : undefined,
    panning: usable(meta?.panningEnvelope) ? meta.panningEnvelope : undefined,
    vibrato: meta?.autoVibrato?.depth ? meta.autoVibrato : undefined,
    fadeStep: 2 * (it ? fadeout << 5 : fadeout), // ITTools.cpp: an .it file holds the fadeout divided by 32
    // The inverse of InstrumentConverter's (panning - 128) / 127 * 100.
    pan: Math.max(0, Math.min(255, Math.round(((config.pan ?? 0) / 100) * 127 + 128))),
    it,
  };
}

export const startKeyNote = (laws: KeyNoteLaws): KeyNoteState => ({
  volume: { pos: 0, on: !!laws.volume },
  panning: { pos: 0, on: !!laws.panning },
  keyOff: false, keyWasOff: false, fading: false, fade: 65536, vibratoDepth: 0, vibratoPos: 0,
});

/** The note after an edit of its instrument: it keeps its place, and an envelope runs from when it is switched on. */
export function editKeyNote(state: KeyNoteState, from: KeyNoteLaws, to: KeyNoteLaws): KeyNoteState {
  const env = (s: EnvelopeState, before: EnvelopePoints | undefined, after: EnvelopePoints | undefined): EnvelopeState =>
    (before === after ? { ...s } : { pos: s.pos, on: !!after });
  return { ...state, volume: env(state.volume, from.volume, to.volume), panning: env(state.panning, from.panning, to.panning) };
}

/** CSoundFile::KeyOff. */
export function keyOffNote(state: KeyNoteState, laws: KeyNoteLaws): void {
  state.keyOff = true;
  const loops = laws.volume?.loopStartPoint != null && laws.volume.loopEndPoint != null;
  if (!state.volume.on || ((!laws.it || loops) && laws.fadeStep > 0)) state.fading = true;
}

/** InstrumentEnvelope::GetValueFromPosition: 0 to `range`. */
function envelopeValue({ points }: EnvelopePoints, position: number, range: number): number {
  const UNIT = 1024; // 65536 / the envelope's maximum of 64
  const last = points.length - 1;
  let i = 0;
  while (i < last && position > points[i].tick) i++;
  const { tick, value: at } = points[i];
  let value = at * UNIT;
  if (position < tick) {
    const from = i > 0 ? points[i - 1] : { tick: 0, value: 0 };
    value = from.value * UNIT;
    if (tick > from.tick && position > from.tick) value += Math.trunc(((position - from.tick) * (at * UNIT - value)) / (tick - from.tick));
  }
  value = Math.max(0, Math.min(65536, value));
  return Math.floor((value * range + 32768) / 65536);
}

/** IncrementEnvelopePosition. True when the envelope has run past its last point. */
function advance(state: KeyNoteState, s: EnvelopeState, env: EnvelopePoints, laws: KeyNoteLaws, isPanning: boolean): boolean {
  if (!s.on) return false;
  const tickOf = (i: number): number => env.points[Math.min(i, env.points.length - 1)].tick;
  const { sustainPoint: sustain, loopStartPoint: loopStart, loopEndPoint: loopEnd } = env;
  const last = tickOf(env.points.length - 1);

  if (laws.it) {
    let start = last, end = last, ended = false;
    if (sustain !== null && !state.keyWasOff) { start = tickOf(sustain); end = start + 1; }
    else if (loopStart !== null && loopEnd !== null) { start = tickOf(loopStart); end = tickOf(loopEnd) + 1; }
    else ended = s.pos > end;
    if (s.pos >= end) s.pos = start;
    s.pos++;
    return ended;
  }

  let position = s.pos + 1, ended = false;
  if (loopStart !== null && loopEnd !== null) {
    // Sustain point on the loop end: the release leaves the loop.
    const escapes = loopEnd === sustain && state.keyOff;
    if (position === tickOf(loopEnd) && !escapes) position = tickOf(loopStart);
  }
  if (sustain !== null && !state.keyOff) {
    if (position === tickOf(sustain) + 1) {
      position = tickOf(sustain);
      if (isPanning) s.on = false; // FastTracker 2: a panning envelope that reached its sustain point stays there
    }
  } else if (position > last) {
    position = last;
    ended = true;
  }
  s.pos = position;
  return ended;
}

function volumeEnvelopeEnded(state: KeyNoteState, laws: KeyNoteLaws, env: EnvelopePoints): void {
  if (laws.it || state.keyOff) state.fading = true;
  if (laws.it && env.points[env.points.length - 1].value === 0) state.fade = 0;
}

/** ITSinusTable (Tables.cpp). */
const SINE = Array.from({ length: 256 }, (_, i) => Math.round(64 * Math.sin((i * Math.PI) / 128)) || 0);

/** ProcessSampleAutoVibrato, the FastTracker 2 part: the change of the period. An .it importer stores no vibrato. */
function vibratoChange(state: KeyNoteState, { type, sweep, depth, rate }: AutoVibrato): number {
  const full = depth * 256;
  let now = full;
  if (sweep > 0) {
    now = state.vibratoDepth;
    if (!state.keyOff && now <= full) state.vibratoDepth = now += Math.trunc(full / sweep);
    if (now > full) now = full;
    else if (state.keyOff) now = Math.trunc(full / sweep); // key-off before the sweep is through
  }
  state.vibratoPos = (state.vibratoPos + rate) & 0xff;
  const pos = state.vibratoPos, half = pos >> 1;
  const wave = type === 'square' ? (pos & 128 ? 64 : -64)
    : type === 'rampDown' ? ((0x40 + half) & 0x7f) - 0x40 // the period rises, so the pitch falls
      : type === 'rampUp' ? ((0x40 - half) & 0x7f) - 0x40
        : -SINE[pos];
  return Math.trunc(Math.trunc((wave * now) / 256) / 64);
}

/** Play one tick of the note: what it sounds like, and `state` moved on to the next tick. */
export function tickKeyNote(state: KeyNoteState, laws: KeyNoteLaws): KeyNoteTick {
  const move = (): void => {
    if (laws.volume && advance(state, state.volume, laws.volume, laws, false)) volumeEnvelopeEnded(state, laws, laws.volume);
    if (laws.panning) advance(state, state.panning, laws.panning, laws, true);
  };
  if (laws.it) move();
  const at = (s: EnvelopeState): number => (laws.it ? s.pos - 1 : s.pos);

  let level = laws.volume ? envelopeValue(laws.volume, at(state.volume), 256) / 256 : 1;
  if (state.fading) {
    state.fade = Math.max(0, state.fade - laws.fadeStep);
    level *= state.fade / 65536;
  }
  let pan = laws.pan;
  if (laws.panning) {
    const swing = envelopeValue(laws.panning, at(state.panning), 64) - 32;
    pan = Math.max(0, Math.min(256, pan + Math.trunc((swing * (pan >= 128 ? 256 - pan : pan)) / 32)));
  }
  const periodChange = laws.vibrato ? vibratoChange(state, laws.vibrato) : 0;
  if (!laws.it) move();
  state.keyWasOff = state.keyOff;
  return { level, pan, periodChange };
}

/**
 * What still ends a released note: 'silence' the fade or the envelope brings it to zero, 'end' nothing more happens
 * once the envelope has run out, 'never' the envelope loops for ever.
 */
export function releaseEnds(laws: KeyNoteLaws): 'silence' | 'end' | 'never' {
  if (laws.fadeStep > 0) return 'silence';
  const env = laws.volume;
  const loops = env && env.loopStartPoint !== null && env.loopEndPoint !== null && (laws.it || env.loopEndPoint !== env.sustainPoint);
  return loops ? 'never' : 'end';
}

/** The envelope of a released note has no more points to run through. */
export const envelopeRanOut = (state: KeyNoteState, laws: KeyNoteLaws): boolean =>
  !laws.volume || state.volume.pos >= laws.volume.points[laws.volume.points.length - 1].tick;

/**
 * Left and right gain of a pan. XM songs play with FastTracker 2's square root law (PanningMode::FT2Panning), IT ones
 * with a linear one; both scaled so the middle keeps the level a key without pan has.
 */
export function panGains(pan: number, it: boolean): [number, number] {
  if (it) return [(256 - pan) / 128, pan / 128];
  const p = Math.min(pan, 255);
  return [Math.sqrt((256 - p) / 128), Math.sqrt(p / 128)];
}
