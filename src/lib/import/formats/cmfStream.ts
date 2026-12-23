/**
 * cmfStream.ts - Creative Music File (.cmf): the event stream read exactly as the player that sounds it reads it,
 * wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/cmf.cpp (CcmfPlayer). This decodes, it makes no sound.
 *
 * The song is one MIDI-like stream: a delta time, then an event, running status allowed. One player update() handles every
 * event up to the next delta that is not zero, and then waits that delta. The file names no OPL voice: the player gives each
 * note one as it starts (cmfNoteOn), so the voice a note is heard on can only be found by walking the stream.
 *
 * - 9x with velocity 0 is a note off. A note on for the note its MIDI channel already plays is a note off too, and the
 *   next velocity-0 event of that channel then starts a note at velocity 127 (iNotePlaying / bNoteFix).
 * - Nine melodic voices, or six and five drums (MIDI channels 12-16) once controller 0x67 turns percussion on.
 * - A melodic note takes the highest free voice, or the free voice that already holds its program; with none free it cuts
 *   the voice whose note started first. Its velocity is not used. A drum's velocity sets its level.
 */
export const CMF_MELODIC_VOICES = 9;
/** Grid columns of a song with percussion: voices 1-6, then bass drum, snare, tom-tom, cymbal, hi-hat. */
export const CMF_PERCUSSION_COLUMNS = 11;
/** The program of a MIDI channel before its first program change: silent. A voice keeps it as a byte, so it never matches. */
const NO_PROGRAM = -2;
/** The player's block number has three bits: notes from 108 up overflow it. */
export const CMF_NOTE_COUNT = 108;
const NONE = 255;
/** The longest song in public/data/songs has 3785 updates; a stream that never ends is cut here. */
const MAX_UPDATES = 200000;

export interface CmfNote {
  /** The note byte and velocity byte of the event that starts the note. */
  at: number;
  note: number;
  /** MIDI channel, 0-15. */
  channel: number;
  program: number;
  /** The program change byte in force, -1 when the channel had none. */
  programAt: number;
  /** Grid column: the OPL voice, 9 and 10 for the cymbal and the hi-hat. */
  column: number;
  drum: boolean;
  velocity: number;
  /** The update (1 = the first) that starts the note, and the one that ends it; the song's last when nothing does. */
  start: number;
  end: number;
  /** Note byte of the event that ends the note, -1 when it was cut by another note or by the song's end. */
  offAt: number;
  /** False for a note that still sounds when the song stops. */
  ended: boolean;
  /** Pitch offset in semitones when it starts: pitch bend and the transpose controllers. */
  bend: number;
  /** The note was turned on although its velocity byte is 0 (the player's duplicate-note fix). */
  fixed: boolean;
}

/** A pitch byte of a MIDI channel at a note it bends: when the note starts, and at each change while it sounds. */
export interface CmfPitchByte { update: number; column: number; kind: 'bendHigh' | 'bendLow' | 'tuneUp' | 'tuneDown'; at: number; value: number }

export interface CmfStream {
  notes: CmfNote[];
  pitch: CmfPitchByte[];
  updates: number;
  /** Player ticks from update k to the next one; index 0 is the wait before the first. */
  delays: number[];
  percussion: boolean;
}

export interface CmfHeader {
  instruments: number;
  instrumentCount: number;
  music: number;
  ticksPerQuarter: number;
  ticksPerSecond: number;
  title: string;
  composer: string;
}

const u16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);

/** CcmfPlayer::load, or null for a file it refuses. */
export function readCmfHeader(b: Uint8Array): CmfHeader | null {
  if (b.length < 40 || String.fromCharCode(...b.subarray(0, 4)) !== 'CTMF') return null;
  const version = u16(b, 4);
  if (version !== 0x100 && version !== 0x101) return null;
  const instruments = u16(b, 6), music = u16(b, 8);
  const text = (o: number): string => {
    if (o === 0 || o >= instruments) return '';
    const end = b.indexOf(0, o);
    return String.fromCharCode(...b.subarray(o, end < 0 ? b.length : end)).trim();
  };
  if (music >= b.length) return null;
  return {
    instruments, music, ticksPerQuarter: u16(b, 10), ticksPerSecond: u16(b, 12),
    instrumentCount: version === 0x100 ? b[36] : u16(b, 36),
    title: text(u16(b, 14)), composer: text(u16(b, 16)),
  };
}

const DRUM_VOICE: Record<number, number> = { 11: 6, 12: 7, 13: 8, 14: 8, 15: 7 };

/** Walk the stream from `music` once, as rewind() and update() do. */
export function walkCmf(b: Uint8Array, music: number): CmfStream {
  const len = b.length;
  let p = music, command = 0, noteCount = 0, percussion = false, everPercussion = false, ended = false, update = 0;
  const notes: CmfNote[] = [], pitch: CmfPitchByte[] = [];
  const voices = Array.from({ length: CMF_MELODIC_VOICES }, () => ({ start: 0, note: -1, channel: -1, program: -1, playing: null as CmfNote | null }));
  const channels = Array.from({ length: 16 }, () => ({ program: NO_PROGRAM, programAt: -1, bend: 0, bendAt: -1, tune: 0, tuneAt: -1, playing: NONE, fix: false }));
  const drums = new Map<number, CmfNote>();

  const number = (): number => {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const next = p < len ? b[p++] : 0;
      v = (v << 7) | (next & 0x7f);
      if (!(next & 0x80)) break;
    }
    return v;
  };
  const finish = (n: CmfNote | null | undefined, offAt: number): void => { if (n) { n.end = update; n.offAt = offAt; n.ended = true; } };
  const showPitch = (ch: number, column: number, bend: boolean, tune: boolean): void => {
    const { bendAt, tuneAt } = channels[ch];
    if (bend) pitch.push({ update, column, kind: 'bendHigh', at: bendAt + 1, value: b[bendAt + 1] }, { update, column, kind: 'bendLow', at: bendAt, value: b[bendAt] });
    if (tune) pitch.push({ update, column, kind: b[tuneAt - 1] === 0x68 ? 'tuneUp' : 'tuneDown', at: tuneAt, value: b[tuneAt] });
  };
  /** cmfNoteUpdate: the sounding notes of the channel take the new pitch. */
  const pitchChanged = (ch: number, bend: boolean): void => {
    if (ch > 10 && percussion) { const d = drums.get(ch); if (d) showPitch(ch, d.column, bend, !bend); return; }
    for (let i = 0; i < free(); i++) if (voices[i].channel === ch && voices[i].start !== 0) showPitch(ch, i, bend, !bend);
  };
  const free = (): number => (percussion ? 6 : CMF_MELODIC_VOICES);

  const noteOn = (ch: number, at: number, velocity: number): void => {
    const c = channels[ch], note = b[at];
    const drum = ch > 10 && percussion;
    let voice = -1;
    if (drum) {
      voice = DRUM_VOICE[ch];
      finish(drums.get(ch), -1);
      // The drum's pitch write clears the key bit of a melodic note left on this voice from before percussion was on.
      finish(voices[voice].playing, -1);
      voices[voice].playing = null;
    } else {
      for (let i = free() - 1; i >= 0; i--) if (voices[i].start === 0) {
        voice = i;
        if (voices[i].program === c.program) break;
      }
      if (voice < 0) {
        voice = 0;
        for (let i = 1; i < free(); i++) if (voices[i].start < voices[voice].start) voice = i;
      }
      finish(voices[voice].playing, -1);
    }
    const n: CmfNote = {
      at, note, channel: ch, program: c.program, programAt: c.programAt, drum, velocity, start: update, end: -1, offAt: -1, ended: false,
      column: drum ? ch === 14 ? 9 : ch === 15 ? 10 : voice : voice, bend: c.bend + c.tune, fixed: b[at + 1] === 0,
    };
    notes.push(n);
    Object.assign(voices[voice], { start: ++noteCount, note, channel: ch, program: c.program & 0xff });
    // A pitch shown earlier in this update belongs to the note this one replaces.
    for (let i = pitch.length - 1; i >= 0 && pitch[i].update === update; i--) if (pitch[i].column === n.column) pitch.splice(i, 1);
    showPitch(ch, n.column, c.bend !== 0, c.tune !== 0);
    if (drum) drums.set(ch, n); else voices[voice].playing = n;
  };
  const noteOff = (ch: number, at: number): void => {
    const note = b[at];
    if (ch > 10 && percussion) {
      const v = voices[DRUM_VOICE[ch]];
      if (v.note !== note) return;
      finish(drums.get(ch), at);
      drums.delete(ch);
      v.start = 0;
      return;
    }
    const v = voices.slice(0, free()).find((x) => x.channel === ch && x.note === note && x.start !== 0);
    if (!v) return;
    v.start = 0;
    finish(v.playing, at);
    v.playing = null;
  };

  const event = (): void => {
    const next = p < len ? b[p++] : 0;
    if (next & 0x80) command = next; else p--;
    const ch = command & 0x0f, c = channels[ch];
    const kind = command & 0xf0;
    if (kind === 0xc0 || kind === 0xd0) {
      if (p >= len) return;
      if (kind === 0xc0) { c.program = b[p]; c.programAt = p; }
      p++;
    } else if (kind >= 0x80 && kind <= 0xe0) {
      if (p > len - 2) return;
      const at = p, x = b[p], y = b[p + 1];
      p += 2;
      if (kind === 0x80) noteOff(ch, at);
      else if (kind === 0x90) {
        let velocity = y;
        if (y && c.playing === x) { velocity = 0; c.fix = true; }
        else if (!y && c.fix) { velocity = 127; c.fix = false; }
        c.playing = velocity ? x : NONE;
        if (velocity) noteOn(ch, at, velocity); else noteOff(ch, at);
      } else if (kind === 0xb0) {
        if (x === 0x67) {
          percussion = y !== 0;
          everPercussion ||= percussion;
          if (!percussion) { for (const d of drums.values()) finish(d, -1); drums.clear(); }
        } else if (x === 0x68 || x === 0x69) { c.tune = (x === 0x68 ? y : -y) / 256; c.tuneAt = at + 1; pitchChanged(ch, false); }
      } else if (kind === 0xe0) { c.bend = (((y << 7) | x) - 8192) / 8192; c.bendAt = at; pitchChanged(ch, true); }
    } else if (command === 0xf0) {
      while (p < len && !(b[p++] & 0x80));
    } else if (command === 0xf1) { if (p < len) p++; }
    else if (command === 0xf2) { if (p < len - 1) p += 2; }
    else if (command === 0xf3) { if (p < len - 1) p++; }
    else if (command === 0xfc) ended = true;
    else if (command === 0xff && p < len && b[p++] === 0x2f) ended = true;
  };

  const delays = [number()];
  while (!ended && update < MAX_UPDATES) {
    update++;
    let delay = 0;
    while (!delay && !ended) {
      event();
      if (p >= len) ended = true;
      // The player goes on from the start of the stream here; the song has ended, so that is not heard.
      delay = ended ? 1 : number();
    }
    delays.push(delay);
  }
  for (const n of notes) if (n.end < 0) n.end = update;
  return { notes, pitch, updates: update, delays, percussion: everPercussion };
}
