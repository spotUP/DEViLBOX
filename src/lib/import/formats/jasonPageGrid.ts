/**
 * jasonPageGrid.ts - the Jason Page tracker grid, read from the module's own track lists and pattern bytes.
 *
 * Read from the Wanted Team eagleplayer third-party/uade-3.05/amigasrc/players/wanted_team/JasonPage/src/Jason Page_v5.s,
 * "new format" (word 0 = 2, the word at the pattern base & 0x0F00 != 0x0F00: Initialize_2_1, Initialize_2_2, Play_2):
 *   - Header words are offsets from the module start: +8 speed table, +12..+26 eight per-voice track index tables,
 *     +28..+42 eight per-voice track bases, +44 pattern offset table, +46 pattern data base. Subsong 0, voice v: its
 *     track list starts at base[v] + the word at index[v] (lbC001548). The speed is the low byte of the speed table's
 *     first word.
 *   - lbC001824 (sequencer): a global counter runs the sequencer once every speed + 1 frames (it starts at 0, so the
 *     first frame reads). Per voice a byte counter ($5A) counts those steps down; at -1 it reloads from the duration
 *     ($5B, starts 0) and reads. One grid row = one sequencer step, so the song speed is speed + 1.
 *   - Track word: high byte FF song end (every voice stops), FE / FC jump to entry (low byte), FD skip, else a pattern
 *     number with the low byte as transpose.
 *   - Pattern bytes (position is a byte, it wraps at 256): below 0x40 a note, ends the step (one more byte, the slide
 *     speed, when the instrument is 0x77: portamento); 0x40..0x7F duration & 0x3F (counter and duration); 0x80..0xF8
 *     instrument & 0x7F; F9 FA FB FD wait, end the step; FC [arg] and FE [hi lo] end the step; FF ends the pattern
 *     (next track entry, same step). Pitch: (note + transpose), clamped to 0x54 when at or above it (signed byte),
 *     indexes the player's period table (in the eagleplayer, not the module): lbW0002A0 for the Graftgold replayer,
 *     lbW001334 for Virocop's.
 *
 * A cell holds the note as stored; the track word's transpose goes beside it (`playTranspose`, docs/FORMAT_TYPED_NOTE_GRID.md).
 * Proof against the running player: __tests__/jasonPageTickExactNuade.test.ts.
 *
 * Not shown in the grid: the slide (FE), the hold volume (FC) and the slide speed of a portamento note. No song in
 * public/data/songs has them; their bytes are kept.
 *
 * Layers as markCookseyGrid.ts (docs/FORMAT_COMMAND_STREAM_GRID.md): `blockRows` carry every pattern a voice reaches,
 * byte-exact from its start to the last byte the replayer reads (its FF), one carrier cell per byte (cutoff = 1,
 * period = byte). A note byte is played from every track entry that reaches it, so `placements` lists each one with
 * the transpose in force.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual } from '@/engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';

export const JASON_PAGE_ROWS_PER_PATTERN = 64;
// A runaway guard only (sequencer steps).
const MAX_STEPS = 100000;
const READ_LIMIT = 4096;
const MAX_NOTE_BYTE = 0x3f;
const PORTA_INSTRUMENT = 0x77;
const LEGATO_INSTRUMENT = 0x78; // Graftgold: notes of this instrument change the pitch only
const REST = 0xf9;

/** lbW0002A0, the period table of the Graftgold replayer. */
const PERIODS_GRAFTGOLD = [
  0xeee, 0xe17, 0xd4d, 0xc8e, 0xbd9, 0xb2f, 0xa8e, 0x9f7, 0x967, 0x8e0, 0x861, 0x7e8, 0x777, 0x70b,
  0x6a6, 0x647, 0x5ec, 0x597, 0x547, 0x4fb, 0x4b3, 0x470, 0x430, 0x3f4, 0x3bb, 0x385, 0x353, 0x323,
  0x2f6, 0x2cb, 0x2a3, 0x27d, 0x25a, 0x238, 0x218, 0x1fa, 0x1dd, 0x1c3, 0x1a9, 0x191, 0x17b, 0x165,
  0x151, 0x13e, 0x12d, 0x11c, 0x10c, 0xfd, 0xee, 0xe1, 0xd4, 0xc8, 0xbd, 0xb3, 0xa8, 0x9f,
  0x96, 0x8e, 0x86, 0x7e, 0x77, 0x70, 0x6a, 0x64, 0x5e, 0x59, 0x54, 0x4f, 0x4b, 0x47,
  0x43, 0x3f, 0x3b, 0x38, 0x35, 0x32, 0x2f, 0x2c, 0x2a, 0x27, 0x25, 0x23, 0x21, 0x1f,
];

/** lbW001334, the period table of Virocop's replayer. */
const PERIODS_VIROCOP = [
  0x6b0, 0x650, 0x5f4, 0x5a0, 0x54c, 0x500, 0x4b8, 0x474, 0x434, 0x3f8,
  0x3c0, 0x38a, 0x358, 0x328, 0x2fa, 0x2d0, 0x2a6, 0x280, 0x25c, 0x23a,
  0x21a, 0x1fc, 0x1e0, 0x1c5, 0x1ac, 0x194, 0x17d, 0x168, 0x153, 0x140,
  0x12e, 0x11d, 0x10d, 0xfe, 0xf0, 0xe2, 0xd6, 0xca, 0xbe, 0xb4, 0xa9,
  0xa0, 0x97, 0x8e, 0x86, 0x7f, 0x78, 0x71, 0x6b, 0x65, 0x5f, 0x5a, 0x54,
  0x50, 0x4b, 0x47, 0x43, 0x3f, 0x3c, 0x38, 0x35, 0x32, 0x2f, 0x2d, 0x2a,
  0x28, 0x25, 0x23, 0x21, 0x1f, 0x1e, 0x1c, 0x1a, 0x19, 0x17, 0x16, 0x15,
  0x14, 0x12, 0x11, 0x10, 15, 15, 14,
];

const u16 = (b: Uint8Array, o: number): number => (o >= 0 && o + 1 < b.length ? (b[o] << 8) | b[o + 1] : 0);
const s8 = (v: number): number => (v << 24) >> 24;

/** Pitch (1 = C-0) a note byte plays at under a transpose, as lbC001912 computes the period; null when it reads past the table or below the grid's notes. */
export function jasonPagePitch(byte: number, transpose: number, graftgold: boolean): number | null {
  const sum = (byte + transpose) & 0xff;
  const period = (graftgold ? PERIODS_GRAFTGOLD : PERIODS_VIROCOP)[s8(sum) >= 0x54 ? 0x54 : sum & 0x7f];
  return period ? noteValueToPitch(periodToGridNote(period)) : null;
}

/** The typed note of a note byte, and the semitones the track's transpose adds when it plays; null = no pitch. A byte that is no grid note by itself shows the note heard. */
export function jasonPageTypedNote(byte: number, transpose: number, graftgold: boolean): { note: number; playTranspose: number } | null {
  const heard = jasonPagePitch(byte, transpose, graftgold);
  if (heard === null) return null;
  const pitch = jasonPagePitch(byte, 0, graftgold) ?? heard;
  return { note: pitchToNoteValue(pitch), playTranspose: heard - pitch };
}

export interface JasonPageTables { tracks: number[]; patTable: number; patBase: number; speed: number; graftgold: boolean }

/** The module's tables for subsong 0. graftgold: patterns start with a flagged byte (jp_module.c PATTERN_FLAG_MASK), jp_seq.c graftgold_pattern syntax; else the Virocop syntax of Play_2. */
export function findJasonPageTables(buf: Uint8Array): JasonPageTables | null {
  if (buf.length < 0x40 || u16(buf, 0) !== 2) return null;
  const patBase = u16(buf, 46);
  if (patBase <= 0 || patBase >= buf.length) return null;
  const patTable = u16(buf, 44);
  const tracks = [0, 1, 2, 3].map(v => u16(buf, 28 + 2 * v) + u16(buf, u16(buf, 12 + 2 * v)));
  if (patTable <= 0 || patTable >= buf.length || tracks.some(t => t <= 0 || t + 1 >= buf.length)) return null;
  return { tracks, patTable, patBase, speed: u16(buf, u16(buf, 8)) & 0xff, graftgold: (u16(buf, patBase) & 0x0f00) === 0x0f00 };
}

export function encodeJasonPageStream(rows: TrackerCell[]): Uint8Array {
  return Uint8Array.from(rows, c => (c.period ?? 0) & 0xff);
}

export interface JasonPagePlacement {
  voice: number; tick: number;
  /** File offset of the stored note byte. */
  offset: number;
  note: number;
  /** Semitones the player adds to the cell's note here. */
  playTranspose: number;
  transpose: number;
  /** Grid note minus the stored byte. */
  delta: number;
  instrument: number;
  /** Bytes of the command: 2 for a portamento note and its speed. */
  size: number;
}

/** A row on which the voice reads a one-byte rest: a note byte fits in its place. */
export interface JasonPageRest { voice: number; tick: number; offset: number; transpose: number; instrument: number; /** On some play of this byte a note would be a portamento note, which takes one more byte. */ porta: boolean; /** Some play of this byte comes before the voice's first instrument byte: a note here plays instrument 1 on the first pass and the song's last one after the loop. */ unset: boolean }

export interface JasonPageGrid {
  patterns: Pattern[];
  voices: number;
  speed: number;
  filePatternAddrs: number[];
  filePatternSizes: number[];
  trackMap: number[][];
  blockRows: TrackerCell[][];
  placements: JasonPagePlacement[];
  rests: JasonPageRest[];
  graftgold: boolean;
  ticks: number;
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

interface Voice { track: number; idx: number; pat: number; pos: number; transpose: number; counter: number; dur: number; instr: number; instrSet: boolean; loopStep: number }

/** Build the grid of subsong 0 of a Jason Page module; null when it is not one the walk can read. */
export function buildJasonPageGrid(buf: Uint8Array, sourceFile: string): JasonPageGrid | null {
  const t = findJasonPageTables(buf);
  if (!t) return null;

  // Pattern start -> one past the last byte the replayer read from it.
  const blockEnd = new Map<number, number>();
  const placements: JasonPagePlacement[] = [];
  const rests: JasonPageRest[] = [];
  const timelines: TrackerCell[][] = [[], [], [], []];
  const voices: Voice[] = t.tracks.map(track => ({ track, idx: 0, pat: -1, pos: 0, transpose: 0, counter: 0, dur: 0, instr: 0, instrSet: false, loopStep: -1 }));

  /** One sequencer step of one voice; false when the song ended (track FF) or the data cannot be read. */
  const step = (v: number, w: Voice, tick: number): boolean => {
    w.counter = s8(w.counter - 1);
    if (w.counter >= 0) return true;
    w.counter = w.dur;
    for (let guard = 0; guard < READ_LIMIT; guard++) {
      if (w.pat < 0) {
        const at = w.track + w.idx;
        if (at + 1 >= buf.length) return false;
        const hi = buf[at];
        w.transpose = s8(buf[at + 1]);
        if (hi === 0xff) return false;
        if (hi === 0xfe || hi === 0xfc) {
          const target = buf[at + 1] * 2;
          if (target <= w.idx && w.loopStep < 0) w.loopStep = tick;
          w.idx = target;
          continue;
        }
        if (hi === 0xfd) { w.idx += 2; continue; }
        const pat = t.patBase + u16(buf, t.patTable + hi * 2);
        if (pat >= buf.length) return false;
        w.pat = pat;
        if (!blockEnd.has(pat)) blockEnd.set(pat, pat);
      }
      const at = w.pat + w.pos;
      if (at >= buf.length) return false;
      const b = buf[at];
      let size = 1;
      let endsStep = true;
      const porta = !t.graftgold && w.instr === PORTA_INSTRUMENT;
      const instrument = w.instr < (t.graftgold ? LEGATO_INSTRUMENT : PORTA_INSTRUMENT) ? w.instr + 1 : 0;
      if (b < 0x40) {
        if (porta) size = 2;
        const typed = jasonPageTypedNote(b, w.transpose, t.graftgold);
        if (typed) {
          timelines[v][tick] = { ...emptyCell(), note: typed.note, instrument };
          placements.push({ voice: v, tick, offset: at, ...typed, transpose: w.transpose, delta: typed.note - b, instrument, size });
        }
      } else if (b < 0x80) { w.dur = b & 0x3f; w.counter = w.dur; endsStep = false; }
      else if (b < REST || (t.graftgold && b > REST && b < 0xfe)) { w.instr = b & 0x7f; w.instrSet = true; endsStep = false; }
      else if (b === 0xfc && !t.graftgold) size = 2;
      else if (b === 0xfe) size = 3;
      else if (b !== 0xff) rests.push({ voice: v, tick, offset: at, transpose: w.transpose, instrument, porta, unset: !w.instrSet });
      blockEnd.set(w.pat, Math.max(blockEnd.get(w.pat) ?? 0, Math.min(at + size, buf.length)));
      if (b === 0xff) { w.pat = -1; w.pos = 0; w.idx += 2; continue; }
      w.pos = (w.pos + size) & 0xff;
      if (endsStep) return true;
    }
    return false;
  };

  let ticks = 0;
  for (let tick = 0; tick < MAX_STEPS; tick++) {
    if (!voices.every((w, v) => step(v, w, tick))) { ticks = tick; break; }
    if (voices.every(w => w.loopStep >= 0)) { ticks = Math.max(...voices.map(w => w.loopStep)); break; }
    ticks = tick + 1;
  }
  ticks = Math.max(ticks, 1);
  const kept = placements.filter(pl => pl.tick < ticks);
  if (kept.length === 0) return null;

  // One byte serves every play of its row, so what one play cannot take none can.
  const unset = new Set(rests.filter(r => r.unset).map(r => r.offset));
  const porta = new Set(rests.filter(r => r.porta).map(r => r.offset));
  const slides = new Set(placements.filter(pl => pl.size > 1).map(pl => pl.offset));
  for (const r of rests) { r.unset = unset.has(r.offset); r.porta = porta.has(r.offset); }
  for (const pl of placements) if (slides.has(pl.offset)) pl.size = 2;

  const addrs = [...blockEnd.keys()];
  const sizes = addrs.map(a => blockEnd.get(a)! - a);
  const blockRows = addrs.map((a, i) => Array.from(buf.subarray(a, a + sizes[i]), byte => ({ ...emptyCell(), cutoff: 1, period: byte })));

  const R = JASON_PAGE_ROWS_PER_PATTERN;
  const numPatterns = Math.ceil(ticks / R);
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, p) => ({
    id: `pattern-${p}`, name: `Pattern ${p}`, length: R,
    channels: timelines.map((line, ch) => ({
      id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
      volume: 100, pan: (ch === 0 || ch === 3) ? -50 : 50, instrumentId: null, color: null,
      rows: Array.from({ length: R }, (_, r) => ({ ...(p * R + r < ticks ? line[p * R + r] ?? emptyCell() : emptyCell()) })),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
      originalChannelCount: 4, originalPatternCount: blockRows.length, originalInstrumentCount: 0,
    },
  }));
  // Each voice's block at a pattern's first note: the pattern a cell there was read from.
  const blockAt: number[][] = [[], [], [], []];
  for (const pl of kept) {
    const block = addrs.findIndex((a, i) => pl.offset >= a && pl.offset < a + sizes[i]);
    const p = Math.floor(pl.tick / R);
    if (blockAt[pl.voice][p] === undefined && block >= 0) blockAt[pl.voice][p] = block;
  }
  const trackMap = patterns.map((_, p) => [0, 1, 2, 3].map(v => blockAt[v][p] ?? -1));
  return { patterns, voices: 4, speed: t.speed, filePatternAddrs: addrs, filePatternSizes: sizes, trackMap, blockRows, placements: kept, rests: rests.filter(r => r.tick < ticks), graftgold: t.graftgold, ticks };
}

export interface JasonPageEditResult { data: Uint8Array; patched: number; warnings: string[] }

/**
 * Write the grid's note edits into the module, each in the one byte the voice reads on that row, so no pattern changes
 * length: a changed note becomes the note byte (0..0x3F) of that note nearest the stored one, a removed note becomes a
 * rest, and a note typed on a rest takes the place of the rest byte. The instrument is a separate byte that changes the
 * stream's state for every later note, so a typed note plays with the instrument in force. exportedEditRefusal.ts looks
 * a cell up by the warning's place.
 */
export function applyJasonPageGridEdits(source: Uint8Array, edited: readonly Pattern[]): JasonPageEditResult {
  const base = buildJasonPageGrid(source, '');
  const out = new Uint8Array(source);
  const warnings: string[] = [];
  if (!base) return { data: out, patched: 0, warnings: ['the module is not a Jason Page module this grid can read'] };
  const R = JASON_PAGE_ROWS_PER_PATTERN;
  const at = (x: { voice: number; tick: number }): string => `${x.voice}:${x.tick}`;
  const placed = new Map(base.placements.map(pl => [at(pl), pl]));
  const rests = new Map(base.rests.map(r => [at(r), r]));
  const wanted = new Map<number, Array<{ byte: number; refuse: (why: string) => void }>>();
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const was = base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell();
    if (cellFieldsEqual(cell, was)) return;
    const refuse = (why: string): void => { warnings.push(`Jason Page voice ${v + 1}, pattern ${p}, row ${r}: ${why}; it is not written`); };
    const tick = p * R + r;
    const pl = placed.get(`${v}:${tick}`);
    const rest = rests.get(`${v}:${tick}`);
    const note = cell.note ?? 0;
    const instrument = cell.instrument ?? 0;
    if (!cellFieldsEqual({ ...cell, note: was.note, instrument: was.instrument }, was)) return refuse('this grid writes notes only, no volume and no effect');
    const slot = pl ?? rest;
    if (!slot) return refuse(tick >= base.ticks ? 'the song ends before this row' : 'the voice waits on this row, and a note would make its pattern longer');
    if (note === 0) {
      if (instrument !== 0 && instrument !== pl?.instrument) return refuse('an instrument needs a note');
      if (pl && pl.size > 1) return refuse('a slide note cannot be removed, its speed byte follows it');
      if (!pl) return;
      wanted.set(slot.offset, [...(wanted.get(slot.offset) ?? []), { byte: REST, refuse }]);
      return;
    }
    if (rest?.unset) return refuse('this rest is also played before the voice has an instrument');
    if (rest?.porta) return refuse('a note of the slide instrument needs a speed byte, and the pattern has no room for it');
    if (instrument !== slot.instrument) {
      return refuse(slot.instrument ? `the voice plays instrument ${slot.instrument} here, set by an earlier byte of the pattern` : 'the voice changes only the pitch here, without an instrument');
    }
    if (note === was.note) return;
    const stored = pl ? source[pl.offset] : 0;
    let best = -1;
    for (let b = 0; b <= MAX_NOTE_BYTE; b++) {
      if (jasonPageTypedNote(b, slot.transpose, base.graftgold)?.note === note && (best < 0 || Math.abs(b - stored) < Math.abs(best - stored))) best = b;
    }
    if (best < 0) return refuse(note === 97 ? 'the format has no note off' : 'the note is outside the range of the pattern bytes');
    wanted.set(slot.offset, [...(wanted.get(slot.offset) ?? []), { byte: best, refuse }]);
  })));
  let patched = 0;
  for (const [offset, edits] of wanted) {
    if (edits.every(e => e.byte === edits[0].byte)) { out[offset] = edits[0].byte; patched++; }
    else edits.forEach(e => e.refuse('the cells that play this pattern byte were edited to different notes'));
  }
  return { data: out, patched, warnings };
}
