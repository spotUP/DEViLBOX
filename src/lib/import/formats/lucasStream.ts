/**
 * lucasStream.ts - LucasArts AdLib song (.laa): the event stream read exactly as the player that sounds it reads it,
 * wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/mid.cpp (CmidPlayer, FILE_LUCAS and FILE_OLDLUCAS). This decodes,
 * it makes no sound.
 *
 * - Newer files are 'ADL', junk, then a MIDI file of one track; the sounds come as system exclusive messages (7D 10) for
 *   one MIDI channel each, or as program changes into the player's own General MIDI bank. Older files start with their size
 *   and 'AD'; they hold eight sounds, one for each of the MIDI channels 1-8.
 * - One player update() handles every event up to the next delta time that is not zero. The first update only reads the
 *   first delta time, and handles events when that is zero.
 * - Every 9x event, note off (velocity 0) or not, looks for a voice: the one free for the most events, else it cuts the
 *   voice whose note started first - also when it only ends a note. A note off ends every voice with its channel and note.
 * - The player plays stored note 25 as the chip's lowest note, so a stored note sounds an octave below its MIDI number.
 *   Notes below 25 take a voice and make no sound. Pitch bend and all controllers but the volume (7) are ignored.
 */
import { isRadFile } from './radFormat';
import { isHscFile } from './hscGrid';
import { isRolFile } from './rolGrid';
import { readCmfHeader } from './cmfStream';
import { midiOplProgram } from './midiOplBank';

export const LUCAS_VOICES = 9;
/** Stored notes the player sounds and the grid can name: 25 (block 0, C sharp) to 119 (B-7). */
export const LUCAS_LOWEST_NOTE = 25;
export const LUCAS_HIGHEST_NOTE = 119;
/** The longest song in public/data/songs has fewer than 20000 updates; a stream that never ends is cut here. */
const MAX_UPDATES = 200000;

export interface LucasHeader { old: boolean; music: number; end: number }

/** Where the sound of a MIDI channel is stored: a system exclusive message, a record of an older file, a program change, or nowhere (the player's program 0). */
export interface LucasSoundSource { kind: 'message' | 'record' | 'program' | 'none'; at: number }

export interface LucasNote {
  /** The note byte and velocity byte of the event that starts the note. */
  at: number;
  note: number;
  velocity: number;
  channel: number;
  sound: LucasSoundSource;
  /** Value byte of the volume controller in force, -1 when the channel had none (full volume). */
  volumeAt: number;
  /** Grid column: the OPL voice. */
  column: number;
  start: number;
  end: number;
  /** Note byte of the event that ends the note, -1 when another event cut it. */
  offAt: number;
  /** False for a note that still sounds when the song stops. */
  ended: boolean;
}

export interface LucasStream {
  notes: LucasNote[];
  /** Every place a sound was loaded from, in the order the player meets them. */
  sounds: LucasSoundSource[];
  updates: number;
  /** Microseconds in a quarter note at the first note. */
  tempo: number;
}

const text = (b: Uint8Array, at: number, s: string): boolean => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));

export function readLucasHeader(b: Uint8Array): LucasHeader | null {
  if (text(b, 0, 'ADL') && text(b, 24, 'MThd') && text(b, 38, 'MTrk')) {
    const length = b[42] * 0x1000000 + (b[43] << 16 | b[44] << 8 | b[45]);
    return { old: false, music: 46, end: Math.min(46 + length, b.length) };
  }
  const size = b[0] | b[1] << 8 | b[2] << 16;
  if (size === b.length && b[3] === 0 && text(b, 4, 'AD') && b.length > 0x98) return { old: true, music: 0x98, end: b.length };
  return null;
}

/** True for an AdPlug song whose grid is decoded from the file; the grids of the other types are captures of a playback. */
export const hasExactAdPlugGrid = (b: Uint8Array, filename: string): boolean => !!(readCmfHeader(b) ?? readLucasHeader(b)) || isHscFile(b, filename) || isRolFile(b, filename) || isRadFile(b);

/** Record bytes of an older file in register order. */
const RECORD = [3, 8, 4, 9, 5, 10, 6, 11, 7, 12, 2];
/** Message bytes come modulator first (20 40 60 80 E0), then carrier, then C0; each is two nibbles from offset 4. */
const MESSAGE = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9, 10];

/** The file bytes that hold a sound. Two sounds of one kind are swapped by copying them. */
export function lucasSoundBytes({ kind, at }: LucasSoundSource): number[] {
  if (kind === 'message') return Array.from({ length: 22 }, (_, i) => at + 4 + i);
  if (kind === 'record') return Array.from({ length: 11 }, (_, i) => at + 2 + i);
  return kind === 'program' ? [at] : [];
}

/** The 11 registers of a sound, in the order of midiOplProgram. */
export function lucasSoundRegisters({ kind, at }: LucasSoundSource, byteAt: (offset: number) => number): number[] {
  if (kind === 'record') return RECORD.map((o) => byteAt(at + o));
  if (kind !== 'message') return midiOplProgram(kind === 'program' ? byteAt(at) : 0);
  return MESSAGE.map((o, reg) => {
    const v = (byteAt(at + 4 + o * 2) << 4) + byteAt(at + 5 + o * 2) & 0xff;
    if (reg === 2 || reg === 3) return 0xff - (v & 0x3f);
    return reg >= 4 && reg <= 7 ? 0xff - v : v;
  });
}

/** Walk the stream once, as rewind() and update() do. */
export function walkLucas(b: Uint8Array, header: LucasHeader): LucasStream {
  const byte = (o: number): number => (o < b.length ? b[o] : 0);
  let p = header.music, status = 0, update = 0, tempo = header.old ? 250000 : 500000;
  const notes: LucasNote[] = [], sounds: LucasSoundSource[] = [];
  const load = (kind: LucasSoundSource['kind'], at: number): LucasSoundSource => { const s = { kind, at }; sounds.push(s); return s; };
  const channels = Array.from({ length: 16 }, (_, c) => ({
    sound: header.old && c < 8 ? load('record', 0x19 + c * 16) : { kind: 'none', at: -1 } as LucasSoundSource, volumeAt: -1,
  }));
  const voices = Array.from({ length: LUCAS_VOICES }, () => ({ channel: -1, note: 0, age: 0, playing: null as LucasNote | null }));

  const number = (): number => {
    let v = 0, next;
    do { next = byte(p++); v = (v << 7 | next & 0x7f) & 0x0fffffff; } while (next & 0x80);
    return v;
  };
  const finish = (voice: number, offAt: number): void => {
    const n = voices[voice].playing;
    if (n) { n.end = update; n.offAt = offAt; n.ended = true; }
    voices[voice].playing = null;
  };
  const oldest = (free: boolean): number => {
    let age = 0, found = -1;
    voices.forEach((v, i) => { if ((!free || v.channel < 0) && v.age > age) { age = v.age; found = i; } });
    return found;
  };
  const noteOff = (channel: number, at: number): void => voices.forEach((v, i) => {
    if (v.channel !== channel || v.note !== byte(at)) return;
    finish(i, at);
    v.channel = -1;
  });
  const noteOn = (channel: number, at: number): void => {
    for (const v of voices) v.age++;
    let voice = oldest(true);
    if (voice < 0) { voice = oldest(false); finish(voice, -1); }
    const velocity = byte(at + 1);
    if (!velocity) { noteOff(channel, at); return; }
    const c = channels[channel];
    if (c.sound.kind === 'none' && !sounds.some((s) => s.kind === 'none')) sounds.push(c.sound);
    const n: LucasNote = { at, note: byte(at), velocity, channel, sound: c.sound, volumeAt: c.volumeAt, column: voice, start: update, end: -1, offAt: -1, ended: false };
    notes.push(n);
    voices[voice] = { channel, note: n.note, age: 0, playing: n };
  };

  /** The player's loop counter: what the last loop of this update left in it decides one byte of a message below. */
  let counter = 0;
  const event = (): void => {
    if (byte(p) >= 0x80) status = byte(p++);
    const kind = status & 0xf0, channel = status & 0x0f;
    if (kind === 0x80 || kind === 0x90) {
      p += 2;
      counter = 9;
      if (kind === 0x80) noteOff(channel, p - 2); else noteOn(channel, p - 2);
    } else if (kind === 0xb0) {
      if (byte(p) === 7) channels[channel].volumeAt = p + 1;
      p += 2;
    } else if (kind === 0xc0) channels[channel].sound = load('program', p++);
    else if (kind === 0xd0) p++;
    else if (kind === 0xa0 || kind === 0xe0) p += 2;
    else if (status === 0xf0 || status === 0xf7) {
      const length = number();
      if (byte(p + length) === 0xf7) counter = 1;
      if (byte(p) === 0x7d && byte(p + 1) === 0x10 && byte(p + 2) < 16) {
        channels[byte(p + 2)].sound = load('message', p);
        counter = 11;
      }
      p += length;
      if (counter === 1) p++;
    } else if (status === 0xf2) p += 2;
    else if (status === 0xf3) p++;
    else if (status === 0xff) {
      const type = byte(p++), length = number();
      if (type !== 0x51) counter = length;
      else if (notes.length === 0) { tempo = 0; for (let i = 0; i < length; i++) tempo = tempo * 256 + byte(p + i); }
      p += length;
    }
  };

  let wait = number();
  while (p < header.end && update < MAX_UPDATES) {
    update++;
    counter = 0;
    while (wait === 0 && p < header.end) {
      event();
      if (p < header.end) wait = number();
    }
    wait = 0;
  }
  for (const n of notes) if (n.end < 0) n.end = update;
  return { notes, sounds, updates: update, tempo };
}
