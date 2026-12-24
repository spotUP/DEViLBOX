/**
 * NUADE-IN-PLACE-OTHER-FORMATS: a note edit in a TomyTracker, FashionTracker, DSC, EarAche or Fred song goes into the
 * playing module (nw_module_replace, nuade-wasm/patches/0020) instead of opening and catching up a second song.
 * So does one in the eleven formats of patches/0022 (Anders Oland to Synth Pack)
 * and the six of patches/0023 (Sonix to Maximum Effect)
 * and the six of patches/0024 (Pierre Adane to MCMD)
 * and the one of patches/0026 (Thomas Hermann)
 * and the five of patches/0027 (EMS to Music Maker)
 * and the eight of patches/0028 (Future Composer BSI to Mark Cooksey Old)
 * and the eight of patches/0029 (Professional Sound Artists to Wally Beben, the end of SONGS).
 *
 * Real Nuade.worklet.js and Nuade.wasm, compared sample by sample: up to the edited note the output is that of the
 * untouched song, from there on that of the edited song played from its start.
 * Three songs hold no note whose pitch can be heard ahead of the playhead (`silentPitch`): there the notes the player
 * reports for its voices are compared the same way, next to the output.
 * Cell places are those each player reads (third-party/nuade/players/<player>/).
 */
import { readdirSync } from 'node:fs';
import { describe, it, expect, beforeAll } from 'vitest';
import { loadSharedWorkletScripts, startWorklet, songBuffer, stereoOutputs, type WorkletMsg, type WorkletProc } from '../../__tests__/workletHarness';

const SECOND = 375; // quanta
const BEFORE = 3 * SECOND;
const AFTER = 9 * SECOND;

/** One changed note: its offset in the file and the new byte(s). */
type Edit = [at: number, bytes: number[]];

const word = (v: number) => [v >> 8, v & 0xff];

/** Every note of the patterns in the playing order, one step up. */
function tomyTracker(v: DataView): Edit[] {
  const out: Edit[] = [];
  const patterns = new Set(Array.from({ length: v.getUint16(0x1bc) }, (_, i) => v.getUint16(0x1c0 + i * 2)));
  for (const pattern of patterns) {
    for (let at = 0x2c0 + pattern; at < 0x2c0 + pattern + 0x400; at += 4) {
      const note = v.getUint8(at + 3);
      if (note > 0 && note < 72) out.push([at + 3, [note + 2]]);
    }
  }
  return out;
}

/** The notes of the first two order entries: 64 rows of 6 ticks at 50 Hz are 7.7 s each, so a later pattern is not heard in the run. */
function fashionTracker(v: DataView): Edit[] {
  let i = 0;
  while (v.getUint16(i) !== 0x2379) i += 2;
  const link = v.getUint32(i - 4);
  let patterns = 0, order = 0;
  for (i = 0; i < 0x1000; i += 2) {
    if (v.getUint32(i) === 0xc0fc0400) patterns = v.getUint32(i + 6) - link;
    if (v.getUint32(i) === 0x0c790400) order = v.getUint32(i + 0xc) - link;
  }
  const out: Edit[] = [];
  for (const pattern of new Set([v.getUint8(order), v.getUint8(order + 1)])) {
    for (let at = patterns + pattern * 0x400; at < patterns + (pattern + 1) * 0x400; at += 4) {
      const period = v.getUint16(at);
      if (period > 140 && period < 1000) out.push([at, word(period - 20)]);
    }
  }
  return out;
}

/** A DSC cell is the number of a sound; the sound holds the pitch. */
function dsc(v: DataView): Edit[] {
  const sounds = v.getUint8(2), lines = 12 + v.getUint8(3) * 6;
  const out: Edit[] = [];
  for (let at = lines; at < lines + v.getUint32(8) * 4; at++) {
    const sound = v.getUint8(at);
    if (sound < sounds) out.push([at, [(sound + 1) % sounds]]);
  }
  return out;
}

function earAche(v: DataView): Edit[] {
  const out: Edit[] = [];
  for (let at = 4 + v.getUint32(4); at < 4 + v.getUint32(8); at += 2) {
    const note = v.getUint8(at);
    if (note > 0 && note < 60) out.push([at, [note + 1]]);
  }
  return out;
}

/** Fred Editor with its replayer in front: the module header is found as convert_fred_final does. */
function fred(v: DataView): Edit[] {
  const init = v.getInt16(2) + 2;
  let header = 0, base = 0;
  for (let i = init; i < init + 120; i += 2) {
    if (!header && v.getUint16(i) === 0x123a && v.getUint16(i + 4) === 0xb001) header = i + 1 + v.getUint16(i + 2);
    if (!base && v.getUint16(i) === 0x47fa && v.getUint16(i + 4) === 0xd7fa) base = i + 2 + v.getInt16(i + 2);
  }
  const instruments = v.getInt32(header + 14) + base, tracks = v.getInt32(header + 18) + base;
  const out: Edit[] = [];
  for (let at = tracks; at < instruments;) {
    const code = v.getUint8(at);
    if (code > 0 && code < 0x47) out.push([at, [code + 1]]);
    at += code === 0x81 ? 4 : code === 0x82 || code === 0x83 ? 2 : 1;
  }
  return out;
}

/**
 * The eleven formats below keep their tables at places the player finds in the replayer code of each file; the numbers
 * in SONGS are what the player's own loader found in that file.
 */
const upTo = (note: number, last: number) => note < last ? note + 1 : note - 1;

/** Anders Oland: the "mdt" chunk holds the pattern table and the events. */
function andersOland(v: DataView): Edit[] {
  const base = v.getUint32(4) + 8, patterns = base + v.getInt16(base + 10);
  const end = base - 8 + v.getUint32(base - 4);
  const out: Edit[] = [];
  let first = end; // the table runs up to the lowest pattern
  for (let entry = patterns; entry < first; entry += 4) {
    const start = patterns + v.getUint32(entry);
    first = Math.min(first, start);
    for (let at = start; at < end && v.getUint8(at) !== 0xff;) {
      const flags = v.getUint8(at), long = (flags & 0xc0) !== 0;
      const has = long ? !(v.getUint8(at + 1) & 0x80) : !(flags & 0x20);
      const noteAt = at + (long ? 2 : 1);
      if (has) out.push([noteAt, [(v.getUint8(noteAt) & 0x80) | upTo(v.getUint8(noteAt) & 0x7f, 40)]]);
      at = noteAt + (has ? 1 : 0);
    }
  }
  return out;
}

/** Ashley Hogg: one pattern of notes with an instrument. */
const ashleyHogg = (pattern: number) => (v: DataView): Edit[] => {
  const out: Edit[] = [];
  for (let at = pattern; v.getUint8(at) < 0x80;) {
    const code = v.getUint8(at);
    if (code < 0x60) out.push([at, [code + 1]]);
    at += code === 0x62 ? 1 : code === 0x60 ? 3 : 2;
  }
  return out;
};

/** Core Design: the tables are given as offsets in memory, 0x20 less than in the file. */
const coreDesign = (songs: number, offsets: number, base: number) => (v: DataView): Edit[] => {
  const out: Edit[] = [];
  const starts = new Set<number>();
  for (let at = offsets; ; at += 2) {
    const start = v.getInt16(at + 0x20);
    if (start < 0 || base + start >= songs || starts.has(start)) break;
    starts.add(start);
  }
  for (const start of starts) {
    for (let at = base + start + 0x20; v.getUint8(at) !== 0xff;) {
      const code = v.getUint8(at);
      if (code < 0x7e) out.push([at, [upTo(code, 60)]]);
      at += code >= 0x80 ? (code < 0xc0 || code === 0xc2 ? 1 : 3) : code === 0x7e ? 4 : 2;
    }
  }
  return out;
};

/** David Hanney: "BLKn" chunks of rows, a row is note, instrument and effect of four voices. */
function davidHanney(v: DataView): Edit[] {
  const out: Edit[] = [];
  for (let at = 4; at + 8 <= v.byteLength; at += 8 + v.getUint32(at + 4)) {
    if (v.getUint32(at) >>> 8 !== 0x424c4b) continue;
    for (let cell = at + 10; cell < at + 10 + v.getUint16(at + 8) * 12; cell += 3) {
      const note = v.getUint8(cell);
      if (note >= 3) out.push([cell, [note + 1]]);
    }
  }
  return out;
}

/** Desire: the order table points at the tracks of commands and notes; `first` is the entry of the first voice. */
const desire = (orders: number, first: number) => (v: DataView): Edit[] => {
  const args: Record<number, number> = { 0x80: 1, 0x81: 1, 0x84: 1, 0x85: 5, 0x86: 1, 0x87: 2, 0x88: 1, 0x8a: 1, 0x8b: 1, 0x8c: 1, 0x8f: 2 };
  const out: Edit[] = [];
  const tracks = new Set([0, 1, 2, 3].map((voice) => v.getUint16(orders + (first + voice) * 2)));
  for (const track of tracks) {
    for (let at = track; at < track + 0x100 && v.getUint8(at) !== 0x8d; at++) {
      const code = v.getUint8(at);
      if (code >= 0x80) at += args[code] ?? 0;
      else if (code > 0) out.push([at, [upTo(code, 60)]]);
    }
  }
  return out;
};

/** Dynamic Synthesizer: 48 words a pattern, numbered from 1 in the track lists. */
const dynamicSynthesizer = (tracks: number, end: number, first: number) => (v: DataView): Edit[] => {
  const out: Edit[] = [];
  for (const pattern of new Set(new Uint8Array(v.buffer, tracks, end - tracks))) {
    if (!pattern) continue;
    const start = first + (pattern - 1) * 0x60;
    for (let at = start; at < start + 0x60; at += 2) {
      const note = v.getUint8(at);
      if (note > 0 && note < 0x80) out.push([at, [upTo(note, 60)]]);
    }
  }
  return out;
};

/** Leggless Music Editor: events of words, led by a word of flags. */
function leggless(v: DataView): Edit[] {
  const table = 0x28 + v.getUint32(0x2c), data = 0x28 + v.getUint32(0x30);
  const out: Edit[] = [];
  for (let n = table; n < data; n += 4) {
    const start = data + v.getUint32(n);
    for (let at = start; ;) {
      const flags = v.getUint16(at);
      if (flags & 0x8000 && at !== start) break;
      at += 2;
      if (flags & 1) { at += 2; continue; }
      if (flags & 2) at += 2;
      if (flags & 0x10) at += 4 + (v.getUint16(at) - 1) * 2;
      if (flags & 4) at += 6;
      out.push([at + 2, word(upTo(v.getUint16(at + 2), 36))]);
      at += 4;
    }
  }
  return out;
}

/** Maniacs of Noise: the notes of the first subsong's four tracks. */
const maniacs = (songs: number, gyroscope: boolean) => (v: DataView): Edit[] => {
  const patterns = new Set<number>();
  for (let voice = 0; voice < 4; voice++) {
    if (v.getUint16(songs + voice * 2) === 0) continue; // an unused voice
    for (let at = songs + v.getUint16(songs + voice * 2); at + 2 <= v.byteLength; at += 2) {
      const entry = v.getUint16(at);
      if (entry >> 8 === 0xf5 || entry >> 8 === 0xf6) break;
      if (entry < 0xf000) patterns.add(songs + entry);
    }
  }
  const args: Record<number, number> = gyroscope ? { 0xfe: 1, 0xfd: 1, 0xfc: 2, 0xfb: 3 } : { 0x81: 1, 0x82: 1, 0x83: 2, 0x84: 3, 0x85: 1, 0x86: 2, 0x87: 1, 0x88: 1, 0x89: 1 };
  const out: Edit[] = [];
  for (const pattern of patterns) {
    for (let at = pattern; v.getUint8(at) !== (gyroscope ? 0xff : 0x80); at++) {
      const code = v.getUint8(at), skip = args[code];
      if (skip === undefined && code > 0 && code < 0x80) out.push([at, [upTo(code, 60)]]);
      at += skip ?? 1;
    }
  }
  return out;
};

/** Mark Cooksey: the streams of the first subsong's four voices, and every sequence they call. */
const markCooksey = (subsongs: number, sequences: number) => (v: DataView): Edit[] => {
  const args: Record<number, number> = { 0x60: 3, 0x63: 1, 0x64: 2, 0x65: 3, 0x69: 1, 0x6b: 0 };
  const out: Edit[] = [];
  const seen = new Set<number>();
  const streams = [0, 4, 8, 12].filter((n) => v.getUint32(subsongs + n) !== 0).map((n) => subsongs + n + v.getUint32(subsongs + n));
  for (const stream of streams) { // grows while it is walked
    for (let at = stream; !seen.has(at);) {
      seen.add(at);
      const code = v.getUint8(at) & 0x7f;
      if (code === 0x64 || code === 0x65) {
        const entry = sequences + v.getUint8(at + 1) * 2;
        streams.push(entry + v.getInt16(entry));
      }
      if (code >= 0x66 && code <= 0x68) break;
      if (code >= 0x60) { at += 1 + (args[code] ?? 0); continue; }
      out.push([at, [(v.getUint8(at) & 0x80) | upTo(code, 48)]]);
      at += 4;
    }
  }
  return out;
};

/** Mark II: the sequences of the first song rows, 32 steps each. */
const markII = (rows: number, sequences: number) => (v: DataView): Edit[] => {
  const out: Edit[] = [];
  const used = new Set(Array.from({ length: 12 * 4 }, (_, i) => v.getUint8(rows + i * 2)));
  for (const sequence of used) {
    for (let at = sequences + sequence * 0x80; at < sequences + (sequence + 1) * 0x80; at += 4) {
      const note = v.getUint8(at + 1);
      if (note > 0 && note < 0x80) out.push([at + 1, [upTo(note, 60)]]);
    }
  }
  return out;
};

/** Synth Pack with note lists: events of note, volume, instrument, effect, row and parameter. */
function synthPack(v: DataView): Edit[] {
  let end = 0;
  for (let at = 0x50c; at < 0x60c; at += 2) end = Math.max(end, v.getUint16(at));
  const out: Edit[] = [];
  for (let at = 0x60c; at < 0x50c + end; at += 6) {
    const note = v.getUint8(at);
    if (note > 0 && v.getUint8(at + 1) !== 0) out.push([at, [upTo(note, 60)]]);
  }
  return out;
}

/** Sonix words: a note and its velocity, or a command from 0x80 up. The tracks end at 0xffff. */
function sonixTrack(v: DataView, start: number, end: number): Edit[] {
  const out: Edit[] = [];
  for (let at = start; at + 2 <= end && v.getUint16(at) !== 0xffff; at += 2) {
    const note = v.getUint8(at);
    if (note > 0 && note < 0x80 && v.getUint8(at + 1) > 0) out.push([at, [upTo(note, 90)]]);
  }
  return out;
}

/** Sonix as IFF SMUS: one TRAK chunk for each track. */
function sonixSmus(v: DataView): Edit[] {
  const out: Edit[] = [];
  for (let at = 12; at + 8 <= v.byteLength;) {
    const size = v.getUint32(at + 4);
    if (v.getUint32(at) === 0x5452414b) out.push(...sonixTrack(v, at + 8, at + 8 + size));
    at += 8 + size + (size & 1);
  }
  return out;
}

/** Sonix SNX: four track lengths, the tracks from 0x14. */
function sonixSnx(v: DataView): Edit[] {
  const out: Edit[] = [];
  let at = 0x14;
  for (let track = 0; track < 4; track++) {
    const end = at + v.getUint32(track * 4);
    out.push(...sonixTrack(v, at, end));
    at = end;
  }
  return out;
}

/** Sonix TINY: four track places at 0x30. */
function sonixTiny(v: DataView): Edit[] {
  const starts = [0, 1, 2, 3].map((track) => v.getUint32(0x30 + track * 4));
  return starts.flatMap((start) => sonixTrack(v, start, Math.min(v.byteLength, ...starts.filter((other) => other > start))));
}

/** SunTronic: the step table and the address the file is linked at; four pattern places a step. */
const sunTronic = (build: 'A' | 'B' | 'C', table: number, link: number) => (v: DataView): Edit[] => {
  const stride = build === 'C' ? 16 : 20;
  const starts = new Set<number>();
  for (let step = table; v.getUint32(step) !== 0 && v.getUint32(step) !== 0xffffffff; step += stride) {
    for (let voice = 0; voice < 4; voice++) starts.add(v.getUint32(step + voice * 4) - link);
  }
  const sorted = [...starts].sort((a, b) => a - b);
  const out: Edit[] = [];
  sorted.slice(0, -1).forEach((start, i) => {
    for (let at = start; at < sorted[i + 1]!;) {
      const item = v.getUint8(at);
      if (item >= (build === 'C' ? 0xc4 : 0xb8)) out.push([at, [item === 0xff ? 0xfe : item + 1]]);
      const two = build === 'A' && (item === 0x93 || item === 0x97 || item === 0x9b);
      const one = item === 0x92 || item === 0x94 || (item >= 0x98 && item <= 0x9c);
      at += two ? 3 : one ? 2 : 1;
    }
  });
  return out;
};

/** Richard Joseph: seven sections from offset 8, each a length and its data; the last one holds the patterns. */
function richardJoseph(v: DataView): Edit[] {
  let at = 8;
  for (let section = 0; section < 6; section++) at += 4 + v.getUint32(at);
  const end = at + 4 + v.getUint32(at);
  const skip: Record<number, number> = { 0x82: 2, 0x83: 2, 0x84: 2, 0x85: 3, 0x86: 6 };
  const out: Edit[] = [];
  for (at += 4; at < end;) {
    const note = v.getUint8(at);
    if (note < 0x80) out.push([at, [note < 70 ? note + 2 : note - 2]]);
    at += skip[note] ?? 1;
  }
  return out;
}

/** Scott Johnston: three header bytes, rows of four cells (note, instrument, command). */
function scottJohnston(v: DataView): Edit[] {
  const out: Edit[] = [];
  for (let at = 3; at + 3 <= v.byteLength; at += 3) {
    const note = v.getUint8(at);
    if (note > 0 && note < 39) out.push([at, [upTo(note, 38)]]);
  }
  return out;
}

/**
 * Special FX: a table of words, each counted from its own place. A length follows a note unless one length is fixed.
 * That mode goes on into the next pattern, so a command right behind a note is what shows it here.
 */
const specialFx = (table: number) => (v: DataView): Edit[] => {
  const params: Record<number, number> = { 0x84: 1, 0x88: 2, 0x89: 2, 0x8b: 3, 0x8d: 1, 0x8f: 1, 0x90: 1 };
  const starts = new Set<number>();
  let first = v.byteLength; // the table runs up to the lowest pattern behind it
  for (let entry = table; entry < first; entry += 2) {
    const start = entry + v.getInt16(entry);
    if (start > table) first = Math.min(first, start);
    if (start > table && start < v.byteLength - 1) starts.add(start); // an unused entry can point anywhere
  }
  const sorted = [...starts].sort((a, b) => a - b);
  const out: Edit[] = [];
  sorted.slice(0, -1).forEach((start, i) => {
    let fixed = false;
    for (let at = start; at < sorted[i + 1]! && v.getUint8(at) !== 0x80;) {
      const code = v.getUint8(at);
      if (code < 0x80) out.push([at, [upTo(code, 70)]]);
      if (code === 0x84) fixed = true;
      if (code === 0x85) fixed = false;
      const length = fixed || v.getUint8(at + 1) >= 0x80 ? 0 : 1;
      at += 1 + (code < 0x80 || code === 0x87 ? length : params[code] ?? 0);
    }
  });
  return out;
};

/** Maximum Effect: records, position lists, and patterns of events (a note or none, commands, a duration). */
function maximumEffect(v: DataView): Edit[] {
  const out = new Map<number, Edit>();
  for (let list = 0; list < 4; list++) {
    for (let entry = v.getUint32(4 + list * 4); entry && v.getUint32(entry); entry += 6) {
      let at = v.getUint32(entry);
      for (let event = v.getUint16(entry + 4); event > 0; event--) {
        const note = v.getUint16(at);
        if (note & 0x8000) {
          const step = (note & 0xfe) < 70 ? 2 : -2;
          out.set(at, [at, word(note + step)]);
          at += 2;
        }
        for (; !(v.getUint16(at) & 0x8000); at += 2) {
          if ([4, 5, 7, 8].includes(v.getUint8(at))) at += 2;
        }
        at += 2;
      }
    }
  }
  return [...out.values()];
}

/** The periods Pierre Adane's tracks are written in. */
const PA_PERIODS = [
  0x358, 0x328, 0x2fa, 0x2d0, 0x2a6, 0x280, 0x25c, 0x23a, 0x21a, 0x1fc, 0x1e0, 0x1c5,
  0x1ac, 0x194, 0x17d, 0x168, 0x153, 0x140, 0x12e, 0x11d, 0x10d, 0x0fe, 0x0f0, 0x0e2,
  0x0d6, 0x0ca, 0x0be, 0x0b4, 0x0aa, 0x0a0, 0x097, 0x08f, 0x087, 0x07f, 0x078, 0x071,
];

/** Four lists of track offsets; a track is 64 rows of entries [0xff rows] period, instrument + effect, parameter. */
function pierreAdane(v: DataView): Edit[] {
  const out = new Map<number, Edit>();
  const length = v.getUint16(6) - v.getUint16(4);
  for (let list = 0; list < 4; list++) {
    for (let entry = 0; entry < length; entry += 2) {
      let at = v.getUint16(v.getUint16(list * 2) + entry);
      if (at === 0) break;
      for (let row = 0, rows = 1; row < 64 && at + 4 <= v.byteLength; row += rows, at += 4) {
        if (v.getUint8(at) === 0xff) {
          rows = Math.max(1, v.getUint8(at + 1));
          at += 2;
        }
        const note = PA_PERIODS.indexOf(v.getUint16(at));
        if (note >= 0) out.set(at, [at, word(PA_PERIODS[upTo(note, 35)]!)]);
      }
    }
  }
  return [...out.values()];
}

/** Packed MED blocks: tracks, lines - 1, then runs of literal bytes (< 0x80) or zeros; three bytes per cell, the note first. */
function octamedMmdc(v: DataView): Edit[] {
  const out: Edit[] = [];
  for (let block = 0; block < v.getUint16(v.getUint32(8) + 0x1f8); block++) {
    let at = v.getUint32(v.getUint32(0x10) + block * 4);
    const size = v.getUint8(at) * (v.getUint8(at + 1) + 1) * 3;
    at += 2;
    for (let produced = 0; produced < size;) {
      const run = v.getUint8(at++);
      if (run >= 0x80) {
        produced += 0x100 - run;
        continue;
      }
      for (let i = 0; i <= run; i++, at++, produced++) {
        const byte = v.getUint8(at);
        if (produced % 3 === 0 && (byte & 0x3f) > 0) out.push([at, [(byte & 0xc0) | upTo(byte & 0x3f, 0x3f)]]);
      }
    }
  }
  return out;
}

/** Four track lists of pattern numbers up to 0xff; in a pattern a byte below 0x80 is a note, one from 0xe0 a command & 7. */
function infogrames(v: DataView): Edit[] {
  const base = v.getInt16(v.getUint16(0) - 2);
  const out = new Map<number, Edit>();
  for (let voice = 0; voice < 4; voice++) {
    for (let track = base + v.getInt16(base + 6 + voice * 2); v.getUint8(track) !== 0xff; track++) {
      let at = base + v.getInt16(base + 16 + v.getUint8(track) * 2);
      for (let byte = v.getUint8(at); byte !== 0xff; byte = v.getUint8(++at)) {
        if (byte > 0 && byte < 0x80) out.set(at, [at, [upTo(byte, 0x7f)]]);
        if (byte >= 0xe0 && (byte & 7) < 3) at++;
      }
    }
  }
  return [...out.values()];
}

/** Pattern pointers in the program's one hunk (file offset 0x20): a note byte and its rate, or a command from 0x80 with `args` bytes. */
const riffRaff = (patterns: number, args: number[]) => (v: DataView): Edit[] => {
  const hunk = 0x20;
  const out = new Map<number, Edit>();
  for (let link = patterns, first = Infinity; link < first; link += 4) {
    const pattern = v.getUint32(hunk + link);
    if (pattern <= patterns || pattern >= v.byteLength - hunk) break;
    first = Math.min(first, pattern);
    for (let at = hunk + pattern; v.getUint8(at) !== 0xff;) {
      const byte = v.getUint8(at);
      if (byte < 0x80) out.set(at, [at, [byte > 1 ? byte - 1 : byte + 1]]);
      at += byte < 0x80 ? 2 : 1 + (args[byte - 0x80] ?? 0);
    }
  }
  return [...out.values()];
};
const RIFF_LOOPING = [1, 2, 2, 1, 0, 0, 1, 1, 2, 0, 1];
const RIFF_ONE_SHOT = [1, 0, 0, 2, 2, 1, 0, 0, 1, 1, 2, 0, 1];

/** Four tracks of 12-byte entries up to a byte from 0xfe; a stream of command words with their parameters and modifiers, up to 0xff. */
function synthDream(v: DataView): Edit[] {
  const WORDS = [0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 5, 3, 4, 1, 6, 6]; // by command
  const DURATION_FIRST = [5, 10, 11, 12, 14, 16, 17];
  const NOTE_FIRST = [2, 8, 9, 13];
  const parameters = (modifier: number) => (modifier === 0x26 || modifier === 0x28 ? 0 : 4);
  const isModifier = (value: number) => value >= 0x24 && value <= 0x2e;
  const out = new Map<number, Edit>();
  for (let voice = 0; voice < 4; voice++) {
    for (let entry = v.getUint32(0xc + voice * 4); v.getUint8(entry) < 0xfe; entry += 12) {
      let at = v.getUint32(entry);
      while (v.getUint8(at) !== 0xff) {
        const value = v.getUint16(at);
        const command = value / 2;
        if (isModifier(value)) {
          at += 4 + parameters(value);
        } else {
          const note = at + (DURATION_FIRST.includes(command) ? 4 : 2);
          if (note > at + 2 || NOTE_FIRST.includes(command)) out.set(note, [note, word(upTo(v.getUint16(note), 60))]);
          at += 2 + WORDS[command]! * 2;
        }
        while (isModifier(v.getUint16(at))) at += 2 + parameters(v.getUint16(at));
      }
    }
  }
  return [...out.values()];
}

/** Two tables of 64-byte sequences behind the header, then the patterns: rows of a note (1 ends the pattern) and an info byte. */
function mcmd(v: DataView): Edit[] {
  const out: Edit[] = [];
  const size = v.getUint16(12);
  const patterns = 0x12 + 64 * (v.getUint16(4) + v.getUint16(6));
  for (let pattern = 0; pattern < v.getUint16(8); pattern++) {
    for (let at = patterns + pattern * size, row = 0; row < size; row += 2) {
      const byte = v.getUint8(at + row);
      if ((byte & 0x7f) === 1) break;
      if ((byte & 0x7f) > 1) out.push([at + row, [byte + ((byte & 0x7f) > 2 ? -1 : 1)]]);
    }
  }
  return out;
}

/** A pointer table per voice, one pattern per position; rows of a note (index and octave nibble, 0xc0 and up a command), an instrument and flags. */
const thomasHermann = (start: number) => (v: DataView): Edit[] => {
  const out = new Map<number, Edit>();
  for (let step = 0; step < 9; step++) {
    const position = (start + step) & 0xff;
    for (let voice = 0; voice < 4; voice++) {
      const pattern = v.getUint32(0x40 + voice * 0x400 + position * 4) - v.getUint32(0x2e);
      for (let row = 0; row <= v.getUint8(0x29); row++) {
        const at = pattern + row * 3;
        const note = v.getUint8(at);
        if (note < 0xc0) out.set(at, [at, [note < 0xb0 ? note + 0x10 : note - 0x10]]);
      }
    }
  }
  return [...out.values()];
};

/** ProTracker cells: 64 rows of 4 voices from 0x13a, in the patterns the position list at 6 names. */
function ems(v: DataView): Edit[] {
  const patterns = new Set(Array.from({ length: v.getUint16(2) }, (_, i) => v.getUint8(6 + i)));
  const cells = [...patterns].flatMap((pattern) => Array.from({ length: 256 }, (_, i) => 0x13a + pattern * 1024 + i * 4));
  // Another period of the same song is one the player knows.
  const periods = [...new Set(cells.map((at) => v.getUint16(at)))].filter((period) => period > 0);
  return cells
    .filter((at) => v.getUint16(at) > 0)
    .map((at) => [at, word(periods[(periods.indexOf(v.getUint16(at)) + 1) % periods.length]!)]);
}

/** 256 positions with a pattern pointer per voice; 3-byte cells of octave and note nibbles, with 2-byte codes 0x90 and 0x92 for runs of cells. */
function speedySystem(v: DataView): Edit[] {
  let base = 0x12;
  while (v.getUint32(base) !== 0x1190) base += 2;
  const out = new Map<number, Edit>();
  for (let position = 0; position < 256; position++) {
    for (let voice = 0; voice < 4; voice++) {
      let at = base + v.getInt32(base + voice * 0x400 + position * 4);
      for (let row = 0; row < 16 && at >= base && at + 3 < v.byteLength;) {
        const byte = v.getUint8(at);
        if (byte === 0x90 || byte === 0x92) {
          row += Math.max(1, v.getUint8(at + 1));
          at += 2;
          continue;
        }
        const note = byte & 0xf;
        if (byte < 0x50 && byte > 0xf && note > 0 && note < 13) out.set(at, [at, [note < 12 ? byte + 1 : byte - 1]]);
        at += 3;
        row++;
      }
    }
  }
  return [...out.values()];
}

/** Tables of self-relative pointers to songs, tracks, instruments and waves; a track is a 16-byte header and pairs of note or command and a parameter. */
function medley(v: DataView): Edit[] {
  const bases = [4, 8, 12, 16].map((at) => at + v.getUint32(at));
  const targets = bases.map((base) =>
    Array.from({ length: v.getUint8(base - 1) + 1 }, (_, i) => base + i * 4).flatMap((at) => (v.getUint32(at) ? [at + v.getUint32(at)] : [])));
  const starts = [...targets.flat(), ...bases.map((base) => base - 2), v.byteLength];
  return targets[1]!.flatMap((track) => {
    const out: Edit[] = [];
    const end = Math.min(...starts.filter((start) => start > track));
    for (let at = track + 0x10; at + 1 < end; at += 2) {
      const note = v.getUint8(at);
      if (note > 0 && note < 0x7e) out.push([at, [note + 1]]);
    }
    return out;
  });
}

/** Four order lists of pattern offsets; a pattern is a run of commands with a note behind command 0, in the old layout (header at 0x202) a run of notes and commands from 0x80. */
const paulShields = (voices: number) => (v: DataView): Edit[] => {
  const old = voices === 0x202;
  // Parameter bytes of the order codes 0xffe8, 0xffec, ...; 0 ends the list.
  const orders = old ? [0, 0, 4, 4, 2, 2] : [4, 2, 0, 0, 4, 2];
  const ends = old ? [0x90] : [0x0c, 0x3c, 0x2c, 0x30];
  const [rest, slide] = old ? [0x80, 0x84] : [0x10, 0x20];
  const plain = old ? [0x94, 0x98, 0x9c, 0xa4] : [];
  const duration = (at: number) => at + (v.getUint8(at) === 0 ? 3 : 1);
  const out = new Map<number, Edit>();
  for (let voice = 0; voice < 4; voice++) {
    let order = v.getUint16(voices + voice * 4 + 2);
    for (;;) {
      const entry = v.getUint16(order);
      order += 2;
      if (entry >= 0xffe8) {
        const skip = orders[(entry - 0xffe8) / 4]!;
        if (skip === 0) break;
        order += skip;
        continue;
      }
      if (entry & 0x8000) order += 2;
      for (let at = entry & 0x7fff; !ends.includes(v.getUint8(at));) {
        const command = v.getUint8(at++);
        if (old ? command < 0x80 : command === 0) {
          const note = old ? at - 1 : at;
          out.set(note, [note, [v.getUint8(note) + 1]]);
          at = duration(note + 1);
        } else if (command === rest) at = duration(at);
        else if (command === slide) at = duration(at + 2);
        else if (!plain.includes(command)) at++;
      }
    }
  }
  return [...out.values()];
};

/** The song chunk: position lists of words (999 ends one), then patterns of 3-byte events; 0xff ends a pattern, 0xfe or the end of the file the last one. */
const musicMaker = (song: number, voices: 4 | 8) => (v: DataView): Edit[] => {
  const marker = song + (voices === 4 ? 0x16 : 0x1a);
  let at = song + 0x1e + (v.getUint8(marker) === 0xfe ? v.getUint16(song + (voices === 4 ? 0x1e : 0x1c)) : 0);
  let lists: number = voices;
  if (voices === 8) {
    at += 0xe2 + 8;
    lists = Array.from({ length: 8 }, (_, track) => (v.getUint8(song + 0x17) >> track) & 1).reduce((a, b) => a + b);
  }
  for (; lists > 0; at += 2) if (v.getUint16(at) === 0x3e7) lists--;
  const out: Edit[] = [];
  while (at < v.byteLength && v.getUint8(at) !== 0xfe) {
    for (; at + 2 < v.byteLength && v.getUint8(at) !== 0xff; at += 3) {
      const first = v.getUint8(at);
      const note = v.getUint8(at + 1);
      if (first > 0 && first < 0xf0) out.push([at + 1, [(note & 0x3f) > 1 ? note - 1 : note + 1]]);
    }
    at++;
  }
  return out;
};

/** Four sequences of 256 bytes at 4 (0xfc and 0xfd take an argument, 0xfe and 0xff end one), then the patterns, 0xff ends one. */
function fcBsi(v: DataView): Edit[] {
  const out = new Map<number, Edit>();
  for (let voice = 0; voice < 4; voice++) {
    for (let i = 0; i < 256; i++) {
      const entry = v.getUint8(4 + voice * 256 + i);
      if (entry >= 0xfe) break;
      if (entry >= 0xfc) i++;
      if (entry >= 0x40) continue;
      const pattern = 0x404 + entry * 256;
      for (let at = pattern; at < pattern + 256 && v.getUint8(at) !== 0xff; at++) {
        const note = v.getUint8(at);
        if (note < 0x30) out.set(at, [at, [note === 0x2f ? note - 1 : note + 1]]);
      }
    }
  }
  return [...out.values()];
}

/** Rows of a pattern at 29, orders at 159 behind their count, then the patterns of a byte per voice: the note in bits 1 to 7. */
function glueMon(v: DataView): Edit[] {
  const size = v.getUint8(29) * 4;
  const orders = v.getUint8(158);
  const out = new Map<number, Edit>();
  for (let i = 0; i < orders; i++) {
    const pattern = 159 + orders + v.getUint8(159 + i) * size;
    for (let at = pattern; at < Math.min(pattern + size, v.byteLength); at++) {
      const b = v.getUint8(at);
      if (b >> 1 < 47) out.set(at, [at, [b + 2]]);
    }
  }
  return [...out.values()];
}

/** Order list of a word per voice at 0x10, patterns of 16 cells of 3 bytes at 0x1010; first byte: octave and note 1 to 13. */
function speedyA1(v: DataView): Edit[] {
  const out = new Map<number, Edit>();
  for (let order = 0x10; order < 0x1010; order += 2) {
    const pattern = v.getUint16(order);
    if (pattern === 0xffff) break;
    for (let row = 0; row < 16; row++) {
      const at = 0x1010 + pattern * 0x30 + row * 3;
      if (at >= v.byteLength) break;
      const b = v.getUint8(at);
      const note = b & 0x0f;
      if (b < 0x50 && note >= 1 && note <= 13) out.set(at, [at, [note >= 12 ? b - 1 : b + 1]]);
    }
  }
  return [...out.values()];
}

/** A word per voice and row behind the tempo; second byte: octave and note 1 to 12. */
function quartet(v: DataView): Edit[] {
  const out: Edit[] = [];
  for (let at = 2; at + 1 < v.byteLength; at += 2) {
    const instrument = v.getUint8(at);
    const b = v.getUint8(at + 1);
    const note = b & 0x0f;
    if (v.getUint16(at) === 0xffff || instrument === 0 || b === 0xfe) continue;
    if (note >= 1 && note <= 12) out.push([at + 1, [note === 12 ? b - 1 : b + 1]]);
  }
  return out;
}

/** Instruments of 40 bytes, pattern records of 6, the song table, then the patterns of 4 notes of 8 bytes per row. */
function jamCracker(v: DataView): Edit[] {
  let at = 6 + v.getUint16(4) * 40;
  const rows = Array.from({ length: v.getUint16(at) }, (_, i) => v.getUint16(at + 2 + i * 6));
  at += 2 + rows.length * 6;
  const song = Array.from({ length: v.getUint16(at) }, (_, i) => v.getUint16(at + 2 + i * 2));
  at += 2 + song.length * 2;
  const starts = rows.map((_, i) => at + rows.slice(0, i).reduce((a, b) => a + b, 0) * 32);
  return [...new Set(song)].flatMap((pattern) =>
    Array.from({ length: rows[pattern]! * 4 }, (_, i) => starts[pattern]! + i * 8)
      .filter((note) => v.getUint8(note) >= 1 && v.getUint8(note) < 36)
      .map((note): Edit => [note, [v.getUint8(note) + 1]]));
}

/** Positions of 14 bytes at 0x50 (track, two transposes per voice), then tracks of 4-byte entries behind 'patt': note, instrument, argument, duration in rows of 32. */
function puma(v: DataView): Edit[] {
  const positions = v.getUint16(12) + 1;
  const tracks: number[] = [];
  for (let at = 0x50 + positions * 14; at + 4 <= v.byteLength; at += 4) {
    if (v.getUint32(at) === 0x70617474) tracks.push(at + 4);
  }
  const out = new Map<number, Edit>();
  for (let i = 0; i < positions; i++) {
    for (let voice = 0; voice < 4; voice++) {
      let at = tracks[v.getUint8(0x50 + i * 14 + voice * 3)]!;
      for (let row = 0; row < 32; at += 4) {
        const note = v.getUint8(at);
        if (note !== 0) out.set(at, [at, [note > 2 ? note - 2 : note + 2]]);
        row += Math.max(1, v.getUint8(at + 3));
      }
    }
  }
  return [...out.values()];
}

/** Argument bytes per command (pr_module.c, pr_command_arg_count); the others take none. */
const PR_ARGUMENTS: Record<number, number> = { 1: 1, 7: 1, 8: 1, 9: 1, 11: 1, 12: 1, 13: 1, 14: 1, 15: 1, 19: 1, 20: 1, 21: 1, 22: 2, 24: 1 };

/** A stream per voice from the longs at 8: a note (0x7f a tie) and its duration, or a command and its arguments; 0 ends it. */
function paulRobotham(v: DataView): Edit[] {
  const out: Edit[] = [];
  for (let voice = 0; voice < v.getUint16(0); voice++) {
    for (let at = v.getUint32(8 + voice * 4); at < v.byteLength && v.getUint8(at) !== 0;) {
      const b = v.getUint8(at);
      if (b & 0x80) {
        at += 1 + (PR_ARGUMENTS[b & 0x1f] ?? 0);
        continue;
      }
      if (b < 60) out.push([at, [b > 1 ? b - 1 : b + 1]]);
      at += 2;
    }
  }
  return out;
}

const MCO_COMMANDS = ['note', 'two', 'one', 'one', 'one', 'one', 'end', 'call', 'end', 'one', 'none', 'callTransposed', 'none', 'end'] as const;

/** Behind the 0x1c bytes of an Atari program header: streams of commands (number * 4) from the subsong table at 8, sub-sequences by number. */
function markCookseyOld(v: DataView): Edit[] {
  const base = 0x1c;
  const sequences = v.getUint32(base);
  const out = new Map<number, Edit>();
  const walked = new Set<number>();
  const walk = (start: number): void => {
    if (walked.has(start)) return;
    walked.add(start);
    for (let at = base + start; at < v.byteLength;) {
      const command = MCO_COMMANDS[v.getUint8(at++) / 4];
      if (command === undefined || command === 'end') return;
      if (command === 'note') out.set(at, [at, [v.getUint8(at) + 2]]);
      if (command === 'call') walk(v.getUint32(base + sequences + v.getUint8(at) * 4));
      if (command === 'callTransposed') walk(v.getUint32(base + sequences + v.getUint8(at + 1) * 4));
      at += { note: 2, two: 2, callTransposed: 2, call: 1, one: 1, none: 0 }[command];
    }
  };
  for (let voice = 0; voice < 4; voice++) walk(v.getUint32(base + 8 + voice * 4));
  return [...out.values()];
}

/** Rows of four cells of 4 bytes, the note first; 64 rows to a pattern. */
const psa = (orders: number, patterns: number) => (v: DataView): Edit[] => {
  const out: Edit[] = [];
  const numbers = new Set(Array.from({ length: (patterns - orders) / 2 }, (_, i) => v.getUint16(orders + i * 2)));
  for (const number of numbers) {
    for (let at = patterns + number * 0x400; at < Math.min(patterns + (number + 1) * 0x400, v.byteLength); at += 4) {
      const note = v.getUint8(at);
      if (note > 0 && note < 35) out.push([at, [note + 1]]);
    }
  }
  return out;
};

/** Steps of 6 bytes, the note first with its tie flag, behind 12 bytes for each position. */
function musicalEnlightenment(v: DataView): Edit[] {
  const steps = 0x1aaa + v.getUint16(0x1a84) * 12;
  const out: Edit[] = [];
  for (let at = steps; at < steps + v.getUint16(0x1a86) * 6; at += 6) {
    const note = v.getUint8(at) & 0x7f;
    if (note > 0 && note < 36) out.push([at, [v.getUint8(at) + 1]]);
  }
  return out;
}

/** Notes with their rest; the commands 0xfb to 0xfe have an operand, the others end the pattern. */
const howieDavies = (table: number, count: number) => (v: DataView): Edit[] => {
  const hunk = 0x20;
  const out: Edit[] = [];
  for (let pattern = 0; pattern < count; pattern++) {
    for (let at = hunk + v.getUint32(hunk + table + pattern * 4); at < v.byteLength; at += 2) {
      const note = v.getUint8(at);
      if (note >= 0x80 && (note < 0xfb || note === 0xff)) break;
      if (note < 0x7f) out.push([at, [note + 1]]);
    }
  }
  return out;
};

/** Operand bytes of the commands 0x80 to 0x8f; undefined ends the stream. 1 jumps and 2 calls, both from their operand on. */
const PS_OPERANDS = [1, 4, 4, undefined, 2, 0, 4, 1, 2, 1, undefined, undefined, undefined, undefined, 1, undefined];

const paulSummers = (songs: number) => (v: DataView): Edit[] => {
  const out = new Map<number, Edit>();
  const walked = new Set<number>();
  const walk = (start: number): void => {
    for (let at = start; at > 0 && at < v.byteLength && !walked.has(at);) {
      walked.add(at);
      const note = v.getUint8(at);
      if (note < 0x80) {
        if (note > 0 && note < 0x7f) out.set(at, [at, [note + 1]]);
        at += 2;
        continue;
      }
      const command = note & 15;
      const operands = PS_OPERANDS[command];
      if (operands === undefined) return;
      if (command === 1 || command === 2) walk(at + 1 + v.getInt32(at + 1));
      if (command === 1) return;
      at += 1 + operands;
    }
  };
  for (let voice = 0; voice < 4; voice++) walk(songs + v.getUint32(songs + 20 + voice * 4));
  return [...out.values()];
};

/** The events of Steve Barrett and Wally Beben: optional tempo, wave, envelope, duration and command bytes, then the note. */
function optionalByteEvents(v: DataView, start: number, songCommand: boolean, out: Edit[]): void {
  for (let at = start; at < v.byteLength; at++) {
    let byte = v.getUint8(at);
    if (byte >= 0xfe || (songCommand && byte === 0xfc)) return;
    if (byte > 0xef) byte = v.getUint8(++at);
    if (byte > 0xdf) byte = v.getUint8(++at);
    if (byte === 0xff) return;
    if (byte > 0xbf) byte = v.getUint8(++at);
    if (byte === 0xff) return;
    if (byte > 0x7f) byte = v.getUint8(++at);
    if (byte >= 0x7a && byte < 0x80) {
      at += byte === 0x7b ? 3 : byte > 0x7d ? 1 : 2;
      byte = v.getUint8(at);
    }
    if (byte < 0x5f) out.push([at, [byte + 1]]);
  }
}

const steveBarrett = (songs: number, patterns: number) => (v: DataView): Edit[] => {
  const out: Edit[] = [];
  const numbers = new Set<number>();
  for (let voice = 0; voice < 4; voice++) {
    for (let at = v.getInt16(songs + voice * 2) - 6; v.getUint8(at) !== 0xff; at++) {
      if (v.getUint8(at) < 0x80) numbers.add(v.getUint8(at));
    }
  }
  for (const number of numbers) optionalByteEvents(v, v.getUint16(patterns + number * 2) - 6, false, out);
  return out;
};

const wallyBeben = (patterns: number, count: number) => (v: DataView): Edit[] => {
  const out: Edit[] = [];
  for (let i = 0; i < count; i++) optionalByteEvents(v, v.getUint32(patterns + i * 4), true, out);
  return out;
};

/** Behind the 0x20 bytes of a hunk header: track lists of (stream, transposition), streams of 4 byte commands, a note in the low byte. */
const beathoven = (tracks: number[], arpeggio: number) => (v: DataView): Edit[] => {
  const hunk = 0x20;
  const out = new Map<number, Edit>();
  for (const track of tracks) {
    for (let entry = hunk + track; v.getUint32(entry) !== 0; entry += 8) {
      for (let at = hunk + v.getUint32(entry); v.getUint16(at) !== 0;) {
        const command = v.getUint16(at);
        if (command < 0x7f) out.set(at + 1, [at + 1, [command + 1]]);
        at += command === 0x80 ? 6 : command === arpeggio ? 6 + v.getUint16(at + 4) * 2 : 4;
      }
    }
  }
  return [...out.values()];
};

/** Tracks of words from the subsong table on, pointers from the original load address. A note is followed by its duration. */
function mikeDavies(v: DataView): Edit[] {
  const load = 0x1230e;
  const out = new Map<number, Edit>();
  const walked = new Set<number>();
  const walk = (start: number): void => {
    for (let at = start; at > 0 && at < v.byteLength && !walked.has(at);) {
      walked.add(at);
      const code = v.getUint16(at);
      if (code === 0x94 || code === 0xff || code === 0xfe) return; // end, restart, stop
      if (code < 0x7f) out.set(at + 1, [at + 1, [code + 1]]);
      if (code === 0x95) walk(v.getUint32(at + 6) - load);
      at += code === 0x95 ? 10 : code < 0x80 || code === 0x9e ? 4 : 2; // call, note or loop start
    }
  };
  for (let voice = 0; voice < 4; voice++) walk(v.getUint32(0x62c + voice * 4) - load);
  return [...out.values()];
}

interface Extra {
  companion?: string;
  /** A directory beside the song; every file in it goes to the player. */
  folder?: string;
  subsong?: number;
  /** Quanta played before the edit, for a song too short for BEFORE, or one that starts no new note in the seconds after it (newtek). */
  before?: number;
  /** How many of the notes are tried (default 150): more where few of them play in the run. */
  tries?: number;
  /**
   * The pitch of the later notes cannot be heard, so the notes of the voices are traced instead of the output.
   * Measured: with a changed later note, loaded fresh, the player reports that note at its time and the output does not
   * change (bob4e: silent after 16.2 s). The instruments of the two nobuddiesland songs hold 0xfc bytes in the pitch,
   * arpeggio and waveform fields, and the output is a constant level; UADE agrees on jigsaw (correlation 0.996,
   * tools/nuade/nuade-compare.json).
   */
  silentPitch?: boolean;
}

const SONGS: [player: string, file: string, notes: (v: DataView) => Edit[], extra?: Extra][] = [
  ['tomytracker', 'tomy-tracker/inconvenient intro.sg', tomyTracker],
  ['tomytracker', 'tomy-tracker/irrepressible intro.sg', tomyTracker],
  ['fashiontracker', 'fashion-tracker/ivory tover ii.ex', fashionTracker],
  ['dsc', "digital-sonix-and-chrome/David Hanlon/dragon'sbreath title.dsc", dsc],
  ['earache', 'earache/bladerunner.ea', earAche],
  ['earache', 'earache/skythebest.ea', earAche],
  ['fred_np', 'fredmon/bomb jack.fred', fred],
  ['fred_np', 'fredmon/fireworks ii.fred', fred],
  ['fred_np', 'fredmon/fuzzball-title.fred', fred],
  ['fred_np', 'fredmon/rebels.fred', fred],
  ['andersoland', 'anders-oland/primemover_01.hot', andersOland],
  ['andersoland', 'anders-oland/primemover_09.hot', andersOland],
  ['ashleyhogg', 'ashley-hogg/ash.nobby_the_aardvark', ashleyHogg(0x952), { before: 20 }],
  ['coredesign', 'core-design/dynamite_dux.core', coreDesign(0x1348, 0x158e, 0xb78)],
  ['coredesign', 'core-design/rick dangerous.core', coreDesign(0xef8, 0x10f6, 0xaec)],
  ['davidhanney', 'david-hanney/tearaway_thomas.dh', davidHanney],
  ['desire', 'desire/batmanreturns.dsr', desire(0x974, 0x41), { subsong: 1 }],
  ['dynamicsynthesizer', 'dynamic-synthesizer/dns.ptc', dynamicSynthesizer(0xdac, 0xeec, 0x1a8c), { companion: 'smp.ptc' }],
  ['legglessmusiceditor', 'leggless-music-editor/the punisher gameover.lme', leggless],
  ['maniacsofnoise', 'maniacs-of-noise/gyroscope.mon', maniacs(0x838, true)],
  ['maniacsofnoise', 'maniacs-of-noise/dragonwars-combat.mon', maniacs(0xcee, false)],
  ['markcooksey', 'mark-cooksey/mighty bombjack.mc', markCooksey(0x6a4, 0x3b1c)],
  ['markcooksey', 'mark-cooksey/grand_national-title.mc', markCooksey(0x602, 0x1e20)],
  ['markii', 'mark-ii/astarrsonix.mk2', markII(0x5ba, 0xcfa)],
  ['synthpack', 'synth-pack/centerbase_soft.osp', synthPack, { companion: 'smp.set' }],
  ['sonix', 'iff-smus/Petri Alanko/Radiokomppi/Radiokomppi.smus', sonixSmus, { folder: 'Instruments' }],
  ['sonix', 'sonix/snx/A-10 Tank Killer/winning.snx', sonixSnx, { folder: 'instruments' }],
  ['sonix', 'sonix/tiny/Where in Europe is Carmen Sandiego/tiny.ingame 17', sonixTiny, { folder: 'Instruments' }],
  ['suntronic', 'suntronic/msx-intro.sun', sunTronic('A', 0x9aa, 0x50208)],
  ['suntronic', 'suntronic/msx-cracktro 2.sun', sunTronic('B', 0x69c, 0x50914)],
  ['suntronic', 'suntronic/msx-cracktro.sun', sunTronic('C', 0x518, 0x108)],
  ['richardjoseph', 'richard-joseph/Richard Joseph/aquatic games.sng', richardJoseph, { companion: 'aquatic games.ins' }],
  ['richardjoseph', 'richard-joseph/cannon fodder (intro).sng', richardJoseph, { companion: 'cannon fodder (intro).ins' }],
  ['scottjohnston', 'scott-johnston/sjs.awesome', scottJohnston, { companion: 'smp.awesome' }],
  ['specialfx', 'special-fx/Jonathan Dunn/battlecommand title.jd', specialFx(0x15ca6)],
  ['specialfx', 'special-fx/Matthew Cannon/elf title.jd', specialFx(0x19ef6)],
  ['specialfx', 'special-fx/Jonathan Dunn/wildwheels title.jd', specialFx(0x16e80)],
  ['maximumeffect', 'maximum-effect/MAX.DinosaurDetective music1', maximumEffect, { companion: 'SMP.DinosaurDetective music1' }],
  ['pierreadane', 'pierre-adane-packer/Pierre-Eric Loriaux/Pang/pang - ingame 01.pap', pierreAdane, { companion: 'smp.set' }],
  ['pierreadane', 'pierre-adane-packer/Pierre-Eric Loriaux/Ivanhoe/ivanhoe - level1 (forest).pap', pierreAdane, { companion: 'smp.set' }],
  ['mmdc', 'octamed-mmdc/Richard Joseph/knightmare - title.mmdc', octamedMmdc],
  ['mmdc', 'octamed-mmdc/Ratt/captain planet and the planeteers - title.mmdc', octamedMmdc],
  ['infogrames', 'infogrames/bob4e.dum', infogrames, { companion: 'bob4.ins', silentPitch: true }],
  ['infogrames', 'infogrames/ranx.dum', infogrames, { companion: 'ranx.ins' }],
  ['infogrames', 'infogrames/advantage tennis-intro.dum', infogrames, { companion: 'advantage tennis-intro.ins' }],
  ['riffraff', 'riff-raff/bombfusion.riff', riffRaff(0xa76, RIFF_ONE_SHOT)],
  ['riffraff', 'riff-raff/sidewinder2.riff', riffRaff(0xa10, RIFF_LOOPING)],
  ['synthdream', 'synth-dream/sdr.nobuddiesland jigsaw', synthDream, { companion: 'smp.nobuddiesland jigsaw', silentPitch: true }],
  ['synthdream', 'synth-dream/sdr.monsterbusiness 1', synthDream, { companion: 'smp.set' }],
  ['synthdream', 'synth-dream/sdr.nobuddiesland end 2', synthDream, { companion: 'smp.nobuddiesland end 2', silentPitch: true }],
  ['mcmd', 'mcmd/ep-trmonsterbusiness.mcmd', mcmd],
  ['mcmd', 'mcmd/Zymox/ep-bbsintro91.mcmd', mcmd],
  ['mcmd', 'mcmd/Zymox/ep-crenchantedland.mcmd', mcmd],
  ['thomashermann', 'thomas-hermann/Thomas Hermann/thm.blueangel69', thomasHermann(0x11), { companion: 'smp.blueangel69' }],
  ['thomashermann', 'thomas-hermann/Thomas Hermann/thm.nightdawn', thomasHermann(0xff), { companion: 'smp.nightdawn' }],
  ['ems', 'ems/je taime.ems', ems],
  ['ems', 'ems/ballade.song.ems', ems],
  ['speedysystem', 'speedy-system/pauker_rap_2.ss', speedySystem],
  ['medley', 'medley/combat.mso', medley],
  ['medley', 'medley/imploder4.mso', medley],
  ['paulshields', 'paul-shields/jug-hiscore.ps', paulShields(0x204)],
  ['paulshields', 'paul-shields/amigasoccer-1.ps', paulShields(0xa4)],
  ['paulshields', 'paul-shields/amnios-highscore.ps', paulShields(0x202)],
  ['musicmaker', 'music-maker-4v/easystyleofmsx.mm4', musicMaker(0x18, 4)],
  ['musicmaker', 'musicmaker-v8/house2.mm8', musicMaker(0x18, 8)],
  ['musicmaker', 'musicmaker-v8/old/- unknown/moveback.sdata', musicMaker(0, 4), { companion: 'moveback.ip' }],
  ['fcbsi', 'future-composer-bsi/newtek.bsi', fcBsi, { before: 500 }],
  ['fcbsi', 'future-composer-bsi/song.bsi', fcBsi],
  ['gluemon', 'gluemon/gnu-song.glue', glueMon],
  ['gluemon', 'gluemon/memphis.glue', glueMon],
  ['speedya1system', 'speedy-a1-system/digital voyage.sas', speedyA1],
  ['quartet', 'quartet/qpa.DemoMusic', quartet, { companion: 'SMP.DemoMusic' }],
  ['jamcracker', 'jamcracker/freehand-spreadtro.jam', jamCracker],
  ['jamcracker', 'jamcracker/analogue_vibes.jam', jamCracker],
  ['pumatracker', 'pumatracker/liquid kids - lv1a.puma', puma],
  ['pumatracker', 'pumatracker/st-castle.puma', puma],
  ['paulrobotham', 'paul-robotham/dawnpatrol-sad.dat', paulRobotham, { companion: 'mdtest.ssd' }],
  ['markcooksey_old', 'mark-cooksey-old/mco.overlander', markCookseyOld],
  ['professionalsoundartists', 'professional-sound-artists/test module.psa', psa(0x286, 0x2a6)],
  ['professionalsoundartists', 'professional-sound-artists/the punisher - title.psa', psa(0x200, 0x222)],
  ['musicalenlightenment', 'the-musical-enlightenment/64 conversion.tme', musicalEnlightenment],
  ['howiedavies', 'howie-davies/blazing thunder.hd', howieDavies(0x15398, 80), { tries: 485 }],
  ['paulsummers', 'paul-summers/everton fc - jingles.snk', paulSummers(0xc82), { before: SECOND }], // the jingle ends after 3.3 s
  ['mikedavies', 'mike-davies/strider.md', mikeDavies],
  ['stevebarrett', 'steve-barrett/street fighter.sb', steveBarrett(0xb98, 0xbc0)],
  ['beathoven', 'beathoven-synthesizer/beathoven_smallest.bss', beathoven([0x678, 0x690, 0x7a0, 0x7b8], 0x81)],
  ['beathoven', 'beathoven-synthesizer/tristar cracktro.bss', beathoven([0x8c6a, 0x8c5a, 0x8c7a, 0x8c9a], 0x84)],
  ['wallybeben', 'wally-beben/wicked.wb', wallyBeben(0xea4, 87)],
];

interface Nw {
  _nw_position(): number;
  _nw_player_id(): number;
  _nw_snapshot(frame: number, out: number): number;
  _nw_loop_open(...a: number[]): number;
  _nw_module_replace(ptr: number, len: number): number;
  _malloc(n: number): number;
  _free(p: number): void;
  HEAPU8: Uint8Array;
  UTF8ToString(p: number): string;
}

/** nw_snapshot: a 10-word header, then 5 words for each voice, the note first. */
const SNAPSHOT_HEAD = 10;
const SNAPSHOT_VOICE = 5;
const SNAPSHOT_WORDS = SNAPSHOT_HEAD + 64 * SNAPSHOT_VOICE;

describe('a note edit goes into the playing module', () => {
  let rig: { proc: WorkletProc; send: (m: unknown) => Promise<void>; posted: WorkletMsg[] };
  let nw: Nw;
  let opens = 0;
  let snapshot = 0;
  beforeAll(async () => {
    loadSharedWorkletScripts();
    rig = await startWorklet('nuade', 'Nuade');
    nw = (rig.proc as unknown as { module: Nw }).module;
    snapshot = nw._malloc(SNAPSHOT_WORDS * 4);
    const open = nw._nw_loop_open;
    nw._nw_loop_open = (...a) => { opens++; return open(...a); };
  }, 60_000);

  const play = (quanta: number) => {
    const heard: Float32Array[] = [];
    const at: number[] = [];
    const shown: Float32Array[] = [];
    for (let q = 0; q < quanta; q++) {
      const out = stereoOutputs(9);
      rig.proc.process([], out);
      heard.push(Float32Array.of(...out[0]![0]!, ...out[0]![1]!));
      at.push(nw._nw_position());
      nw._nw_snapshot(at[q]!, snapshot);
      const words = new Int32Array(nw.HEAPU8.buffer, snapshot, SNAPSHOT_WORDS);
      shown.push(Float32Array.from({ length: 4 }, (_, voice) => words[SNAPSHOT_HEAD + voice * SNAPSHOT_VOICE]!));
    }
    return { heard, at, shown };
  };
  const start = async (bytes: ArrayBuffer, player: string, file: string, { companion, folder, subsong }: Extra = {}): Promise<void> => {
    const dir = `public/data/songs/${file.slice(0, file.lastIndexOf('/'))}`;
    const names = companion ? [companion] : folder ? readdirSync(`${dir}/${folder}`).map((name) => `${folder}/${name}`) : [];
    const companions = names.map((name) => ({ name, data: songBuffer(`${dir}/${name}`) }));
    await rig.send({ type: 'loadModule', bytes: bytes.slice(0), playerId: player, fileName: file.split('/').pop(), subsong, companions });
    await rig.send({ type: 'play' });
    rig.posted.length = 0;
    opens = 0;
  };
  const differ = (a: Float32Array[], b: Float32Array[]) => a.findIndex((q, i) => q.some((s, k) => s !== b[i]![k]));
  const replace = (bytes: Uint8Array): number => {
    const ptr = nw._malloc(bytes.length);
    nw.HEAPU8.set(bytes, ptr);
    const done = nw._nw_module_replace(ptr, bytes.length);
    nw._free(ptr);
    return done;
  };

  describe.each(SONGS)('%s: %s', (player, file, notes, extra) => {
    const before = extra?.before ?? BEFORE;
    const trace = extra?.silentPitch ? 'shown' : 'heard';
    const song = () => songBuffer(`public/data/songs/${file}`);
    let plain: ReturnType<typeof play>;
    beforeAll(async () => {
      await start(song(), player, file, extra);
      expect(nw.UTF8ToString(nw._nw_player_id())).toBe(player);
      plain = play(before + AFTER);
      expect(plain.heard.some((q) => q.some((s) => s !== 0)), 'the song sounds').toBe(true);
    }, 60_000);

    it('plays the changed note, and every sample before it as in the untouched song', async () => {
      const all = notes(new DataView(song()));
      expect(all.length).toBeGreaterThan(0);
      // A note that is first played between 0.2 s (less in a short song) after the edit and 1 s before the end of the run.
      let wanted: ReturnType<typeof play> | undefined;
      let edited: ArrayBuffer = song();
      let first = -1;
      const tries = Math.min(all.length, extra?.tries ?? 150);
      for (let n = 0; n < tries && !wanted; n++) {
        const [at, bytes] = all[Math.floor((n * all.length) / tries)]!;
        edited = song();
        new Uint8Array(edited).set(bytes, at);
        await start(edited, player, file, extra);
        const run = play(before + AFTER);
        first = differ(run[trace], plain[trace]);
        if (first > before + Math.min(before, SECOND / 5) && first < before + AFTER - SECOND) wanted = run;
      }
      expect(wanted, 'a note ahead of the playhead').toBeDefined();

      await start(song(), player, file, extra);
      play(before);
      await rig.send({ type: 'swapModule', bytes: edited.slice(0) });
      const got = play(AFTER);
      expect(opens, 'no second song was opened').toBe(0);
      expect(rig.posted.filter((m) => m.type === 'swapDone')).toHaveLength(1);
      expect(rig.posted.filter((m) => m.type === 'error')).toEqual([]);
      expect(got.at).toEqual(plain.at.slice(before));
      expect(differ(got[trace], plain[trace].slice(before)), 'the first changed quantum').toBe(first - before);
      expect(differ(got[trace], wanted![trace].slice(before)), 'the edited notes play').toBe(-1);
      expect(differ(got.heard, wanted!.heard.slice(before)), 'the edited song plays').toBe(-1);
    }, 120_000);

    it('cannot be heard when the same bytes are written again and again', async () => {
      await start(song(), player, file, extra);
      const same = new Uint8Array(song());
      const heard: Float32Array[] = [];
      for (let q = 0; q < before + AFTER; q += 7) {
        expect(replace(same)).toBe(1);
        heard.push(...play(7).heard);
      }
      expect(differ(heard.slice(0, plain.heard.length), plain.heard)).toBe(-1);
    }, 60_000);

    it('refuses a module of another size or format, and plays on', async () => {
      await start(song(), player, file, extra);
      play(before);
      const bytes = new Uint8Array(song());
      const longer = new Uint8Array(bytes.length + 4);
      longer.set(bytes);
      expect(replace(longer), 'another size').toBe(0);
      expect(replace(bytes.slice(0, -4)), 'another size').toBe(0);
      expect(replace(new Uint8Array(bytes.length)), 'another format').toBe(0);
      expect(differ(play(AFTER).heard, plain.heard.slice(before))).toBe(-1);
    }, 60_000);
  });
});
