/**
 * SeanConnollyGrid.ts - the tick grid of the Sean Connolly sampler family (v2, "Surf Ninjas"), read as its player reads it
 * (third-party/nuade/players/seanconnolly/sc_module.c, sc_v2.c). The tables are the targets of `lea d16(pc)` slots of the
 * driver code (`entry = 2 + int16 at 2`, target = slot word address + its signed displacement); every slot of a role names
 * the same address, which identifies the build.
 *
 * A song is four stream offsets (16 bytes per subsong). At each event a voice reads its stream at its position: $FE ends
 * the voice, $FD n starts a volume fade of all voices, $Fx sets the speed, then $Cx transposition, $8x pattern repeats and
 * $6x/$7x instrument offset, and at last a pattern number (pattern = pattern data + u32(pattern table + n * 4)). In the
 * pattern: $FE start rate note is a slide, $FD n the arpeggio table, $FC a rest (the sound rings on), $FB hi lo the length
 * of a wave chunk, $FA / $F9 notes keep / restart the instrument, $F8 n the transposition of wave sequences, $Cx the
 * instrument, $8x the length, $6x/$7x how many times the next event repeats, otherwise a note. A note or a rest ends the
 * event and lasts speed * length ticks. $FF after an event ends the pattern; a $FF behind the pattern number in the stream
 * jumps to the position that follows it and clears the transposition and the instrument offset.
 *
 * One grid row is one tick. A cell holds the stored note; the voice's transposition is the layout's `playTranspose`
 * (docs/FORMAT_TYPED_NOTE_GRID.md). A repeated event and a repeated pattern show their note at every play, all on one
 * `noteBytes` offset. Proof: __tests__/seanConnollyTickExactNuade.test.ts.
 *
 * Edits: a note becomes another note or a rest in place, a rest becomes a note. A note typed while another one sounds cuts
 * that event in two with $8x lengths; the pattern grows, moves to the file end and its table entries follow it.
 * shortcut: v2 only, the v3 Sequencer builds have no grid; decode sc_v3.c when a v3 song turns up.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual, type UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { seanConnollyEncoder } from '@/engine/uade/encoders/SeanConnollyEncoder';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { SC_FX } from './commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from './paulRobothamGrid';

const NUM_CHANNELS = 4;
const CODE_LEN = 0xef6;
const SONG_BYTES = 16;
export const SEAN_CONNOLLY_ROWS_PER_PATTERN = 64;
const MAX_TICKS = 360000;
/** Longer than any joint loop of the song on disk. */
const MAX_JOINT_LOOP = 60000;
/** Commands one event may read before the walk calls the voice stuck. */
const COMMAND_LIMIT = 512;
/** Ticks before the first event: the speed counter starts at 4. */
const FIRST_EVENT_TICK = 3;
/** The highest note byte: $60 and up are commands. */
const MAX_NOTE_BYTE = 0x5f;
const REST = 0xfc;

type Role = 'songs' | 'instruments' | 'wave' | 'sampleBase' | 'sampleTable' | 'period' | 'waveSequences' | 'seqTable' | 'seqBase' | 'streams' | 'patternTable' | 'patternData';
/** The slots of the Surf Ninjas build (sco_surf_slots), by offset from the entry. */
const SLOTS: Array<[Role, number[]]> = [
  ['songs', [0x8, 0xc0]], ['instruments', [0x386, 0x428, 0xca2]], ['wave', [0x54e, 0x58c, 0x7b8, 0xd40, 0xe0a]],
  ['sampleBase', [0x5c0, 0x6c4, 0xd66, 0xed8]], ['sampleTable', [0x5c8, 0x6b8, 0xd6e, 0xed0]],
  ['period', [0x63e, 0x660, 0x7e6, 0x880, 0x8b2, 0x914, 0xad8, 0xc6a, 0xe1e]], ['waveSequences', [0x774, 0xde2]],
  ['seqTable', [0x82e]], ['seqBase', [0x836]], ['streams', [0x95e]], ['patternTable', [0xa98]], ['patternData', [0xaa0]],
];

const u16 = (b: Uint8Array, o: number): number => (o >= 0 && o + 1 < b.length ? (b[o] << 8) | b[o + 1] : 0);
const s16 = (b: Uint8Array, o: number): number => (u16(b, o) << 16) >> 16;
const u32 = (b: Uint8Array, o: number): number => (o >= 0 && o + 3 < b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : 0);

export type ScV2Tables = Record<Role, number>;

export function seanConnollyV2Tables(b: Uint8Array): ScV2Tables | null {
  if (b.length < 0x1000 || b[0] !== 0x60 || b[1] !== 0) return null;
  const entry = 2 + s16(b, 2);
  if (entry < 0 || entry + CODE_LEN > b.length) return null;
  const found: Partial<ScV2Tables> = {};
  for (const [role, slots] of SLOTS) for (const at of slots) {
    const target = entry + at + s16(b, entry + at);
    if (target < entry + CODE_LEN || target > b.length) return null;
    if ((found[role] ??= target) !== target) return null;
  }
  return found as ScV2Tables;
}

/** Subsongs of a v2 module (sc_module.c find_subsongs, sampler_single_subsong); 0 when it is not one. */
export function seanConnollySubsongCount(b: Uint8Array): number {
  const t = seanConnollyV2Tables(b);
  if (!t) return 0;
  const endOffset = u32(b, t.seqTable - 4), extra = (endOffset - u32(b, t.seqTable - 8)) | 0;
  const form = u32(b, t.sampleBase + endOffset) === 0x464f524d;
  const size = form ? endOffset + u32(b, t.sampleBase + endOffset + 4) + 8 : endOffset + (extra > 10 ? 4 : extra);
  const count = size === 0xbf2 || size === 0x12 ? 1 : Math.floor((t.streams - t.songs) / SONG_BYTES);
  return count >= 1 && count <= 128 ? count : 0;
}

/** Records between the instrument table and the next table (sc_module.c sco_module_instrument_count). */
export function seanConnollyInstrumentCount(b: Uint8Array, t: ScV2Tables): number {
  const end = Math.min(b.length, ...Object.values(t).filter((at) => at > t.instruments));
  return Math.min(256, Math.floor((end - t.instruments) / 16));
}

export interface ScSample { pcm: Uint8Array; loopStart: number; loopLength: number }

/** The sample of instrument record `index` (sc_v2.c sc2_instrument_pcm), null for a swept or sequenced wave. */
export function seanConnollySample(b: Uint8Array, t: ScV2Tables, index: number): ScSample | null {
  const record = t.instruments + index * 16;
  const type = b[record] & 0xf;
  if (type === 0 || type === 3) return null;
  const entry = t.sampleTable + b[record + 15] * 4;
  const start = t.sampleBase + u32(b, entry), body = start + 0x68;
  const svx = u32(b, start + 8) === 0x38535658;
  const oneshot = u16(b, start + 0x16), repeat = u16(b, start + 0x1a);
  const size = svx ? oneshot + repeat : t.sampleBase + u32(b, entry + 4) - 2 - body;
  if (size <= 0 || body + size > b.length) return null;
  const loops = svx && s16(b, start + 0x1a) > 4;
  return { pcm: b.slice(body, body + size), loopStart: loops ? oneshot : 0, loopLength: loops ? repeat : 0 };
}

/** The pitch (1 = C-0) a note byte plays under a transpose, from the module's period table; null for a period of 0. */
function pitchOf(b: Uint8Array, t: ScV2Tables, byte: number, transpose: number): number | null {
  const period = u16(b, t.period + (((byte + transpose) * 2) & 0xff));
  return period > 0 ? periodToPitch(period) : null;
}

export interface ScPlacement {
  voice: number; tick: number;
  /** File offset of the note byte. */
  offset: number;
  /** The typed grid note: the sounding note minus `transpose`. */
  note: number;
  transpose: number;
  /** note - stored byte. */
  delta: number;
  /** 1-based. */
  instrument: number;
}
export interface ScEffect { voice: number; tick: number; slot: number; effTyp: number; value: number }

interface Voice {
  stream: number; pos: number; patternPos: number; tick: number; speed: number; length: number; hold: number;
  transpose: number; instrumentOffset: number; repeat: number; instrument: number;
  noRetrigger: number; arpTable: number; chunk: number; sequenceTranspose: number;
}
/** One event as a voice plays it, with what an edit needs to write it anew. */
interface PatternEvent {
  /** `slide`: the note of a $FE command, read without looking for commands. */
  kind: 'note' | 'slide' | 'rest';
  /** File offsets of the note or rest byte and of the start of its pattern, and the pattern's number. */
  offset: number; pattern: number; index: number;
  ticks: number; speed: number; length: number;
  /** Plays of this byte that still follow ($6x/$7x), and where that command is. */
  held: number; holdOps: number[];
  /** The pattern ends behind it. */
  last: boolean;
  setsLength: boolean; setsInstrument: boolean;
  /** 0-based, and the offset the stream adds to the pattern's instrument numbers. */
  instrument: number; instrumentOffset: number; transpose: number;
}
/** `rep`: which play of a repeated event this is. */
export interface ScEvent extends PatternEvent { voice: number; tick: number; rep: number }
interface Sink {
  note: (offset: number) => void;
  event?: (event: PatternEvent) => void;
  effect: (effTyp: number, value: number) => void;
  pattern: (start: number, end: number) => void;
}

/** One event of a voice (sequence_advance, pattern_run, event_end); its length in ticks, or 0 when the voice ends. */
function step(b: Uint8Array, t: ScV2Tables, w: Voice, sink: Sink): number {
  const at = (pos: number): number => b[w.stream + pos] ?? 0;
  const next = (): number => at((w.pos = (w.pos + 1) & 0xff));
  let byte = at(w.pos);
  if (byte === 0xfe) return 0;
  if (byte === 0xfd) {
    sink.effect(SC_FX.fade, at(w.pos + 1));
    w.pos = (w.pos + 2) & 0xff;
    byte = at(w.pos);
  }
  if ((byte & 0xf0) === 0xf0) { w.speed = byte & 0xf; byte = next(); }
  for (let guard = 0; ; guard++) {
    if (guard === COMMAND_LIMIT) return 0;
    if ((byte & 0xc0) === 0xc0) { w.transpose = byte & 0x3f; byte = next(); }
    if ((byte & 0x80) === 0x80) { w.repeat = byte & 0x3f; byte = next(); }
    if ((byte & 0x60) !== 0x60) break;
    w.instrumentOffset = byte & 0x1f;
    byte = next();
  }
  const jumps = at(w.pos + 1) === 0xff, target = at(w.pos + 2);
  const pattern = t.patternData + u32(b, t.patternTable + (byte & 0x7f) * 4);
  let kind: PatternEvent['kind'] = 'note', setsLength = false, setsInstrument = false;
  const holdOps: number[] = [];
  for (let guard = 0; ; guard++) {
    if (guard === COMMAND_LIMIT || pattern + w.patternPos >= b.length) return 0;
    const p = pattern + w.patternPos, op = b[p], arg = b[p + 1] ?? 0;
    let size = 1;
    if (op === 0xfe) {
      sink.effect(SC_FX.slideStart, arg);
      sink.effect(SC_FX.slideRate, b[p + 2] ?? 0);
      w.patternPos = (w.patternPos + 3) & 0xff;
      sink.note(pattern + w.patternPos);
      kind = 'slide';
      break;
    } else if (op === 0xfd) { w.arpTable = arg; sink.effect(SC_FX.arpeggioTable, arg); size = 2; }
    else if (op === 0xfc) { kind = 'rest'; break; }
    else if (op === 0xfb) {
      w.chunk = (arg << 8) | (b[p + 2] ?? 0);
      sink.effect(SC_FX.chunkHigh, w.chunk >> 8);
      sink.effect(SC_FX.chunkLow, w.chunk & 0xff);
      size = 3;
    } else if (op === 0xfa) { w.noRetrigger = 1; sink.effect(SC_FX.keepInstrument, 0); }
    else if (op === 0xf9) { w.noRetrigger = 0; sink.effect(SC_FX.restartInstrument, 0); }
    else if (op === 0xf8) { w.sequenceTranspose = arg; sink.effect(SC_FX.sequenceTranspose, arg); size = 2; }
    else if ((op & 0xc0) === 0xc0) { w.instrument = ((op & 0x3f) + w.instrumentOffset) & 0xff; setsInstrument = true; }
    else if (op & 0x80) { w.length = op - 0x7f; setsLength = true; }
    else if ((op & 0x60) === 0x60) { w.hold = (op - 0x5d) & 0x3f; holdOps.push(p); }
    else { sink.note(p); break; }
    w.patternPos = (w.patternPos + size) & 0xff;
  }
  const speed = w.speed || 256, ticks = speed * w.length, offset = pattern + w.patternPos;
  sink.event?.({
    kind, offset, pattern, index: byte & 0x7f, ticks, speed, length: w.length, held: w.hold, holdOps, last: b[pattern + ((w.patternPos + 1) & 0xff)] === 0xff,
    setsLength, setsInstrument, instrument: w.instrument, instrumentOffset: w.instrumentOffset, transpose: w.transpose,
  });
  if (w.hold) { w.hold--; return ticks; }
  w.patternPos = (w.patternPos + 1) & 0xff;
  if (b[pattern + w.patternPos] === 0xff) {
    sink.pattern(pattern, pattern + w.patternPos + 1);
    w.patternPos = 0;
    if (w.repeat) w.repeat--;
    else {
      w.pos = (w.pos + 1) & 0xff;
      if (jumps) { w.pos = target; w.transpose = w.instrumentOffset = 0; }
    }
  } else sink.pattern(pattern, pattern + w.patternPos);
  return ticks;
}

/** When a voice first repeats: it is in the state of tick `first` again `cycle` ticks later, or has ended before `first`. */
function loopSpan(b: Uint8Array, t: ScV2Tables, w: Voice): { first: number; cycle: number; loops: boolean } {
  const none = (): void => undefined;
  const seen = new Map<string, number>();
  while (w.tick < MAX_TICKS) {
    const key = Object.values({ ...w, tick: 0 }).join();
    const first = seen.get(key);
    if (first !== undefined) return { first, cycle: w.tick - first, loops: true };
    seen.set(key, w.tick);
    const d = step(b, t, w, { note: none, effect: none, pattern: none });
    if (d === 0) break;
    w.tick += d;
  }
  return { first: w.tick + 1, cycle: 1, loops: false };
}

export const gcd = (a: number, c: number): number => (c === 0 ? a : gcd(c, a % c));
export const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

export function carrierRows(b: Uint8Array, start: number, size: number): TrackerCell[] {
  const rows: TrackerCell[] = [];
  for (let p = start; p < start + size;) {
    const n = Math.min(3, start + size - p);
    rows.push({
      note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
      cutoff: n, period: b[p], pan: n > 1 ? b[p + 1] : 0, resonance: n > 2 ? b[p + 2] : 0,
    } as TrackerCell);
    p += n;
  }
  return rows;
}

export interface ScGrid {
  patterns: Pattern[];
  layout: UADEVariablePatternLayout;
  placements: ScPlacement[];
  /** Every event of the grid, voice by voice in time order. */
  events: ScEvent[];
  effects: ScEffect[];
  ticks: number;
  /** The tick the song goes on at after its last row. */
  loopTick: number;
  /** Ticks after which every voice repeats together. */
  jointLoop: number;
  /** Notes below the grid's lowest octave: they have no cell. */
  unnamedNotes: number;
  /** Commands past the fifth effect column: they are not shown. */
  hiddenEffects: number;
}

const freshVoice = (buf: Uint8Array, t: ScV2Tables, subsong: number, v: number): Voice => ({
  stream: t.streams + u32(buf, t.songs + subsong * SONG_BYTES + v * 4), pos: 0, patternPos: 0, tick: FIRST_EVENT_TICK, speed: 6, length: 1,
  hold: 0, transpose: 0, instrumentOffset: 0, repeat: 0, instrument: 0, noRetrigger: 0, arpTable: 0, chunk: 0, sequenceTranspose: 0,
});

/** Appends `event` of a voice to `list`. */
function pushEvent(list: ScEvent[], voice: number, tick: number, event: PatternEvent): void {
  const before = list[list.length - 1];
  list.push({ ...event, voice, tick, rep: before?.voice === voice && before.held > 0 ? before.rep + 1 : 0 });
}

/** The grid and layout of `subsong` (0-based) of a v2 module, or null when it is not one or plays no note. */
export function buildSeanConnollyGrid(buf: Uint8Array, sourceFile = '', subsong = 0): ScGrid | null {
  const t = seanConnollyV2Tables(buf);
  if (!t || subsong < 0 || subsong >= seanConnollySubsongCount(buf)) return null;
  const R = SEAN_CONNOLLY_ROWS_PER_PATTERN;
  const fresh = (v: number): Voice => freshVoice(buf, t, subsong, v);
  const channels = Array.from({ length: NUM_CHANNELS }, (_, v) => v);
  const spans = channels.map((v) => loopSpan(buf, t, fresh(v)));
  const first = Math.max(...spans.map((s) => s.first));
  // Every voice ended: the replayer starts the song again on the next tick. Else the loop start moves to a pattern border.
  let loopTick = 0, ticks = first, jointLoop = first;
  if (spans.some((s) => s.loops)) {
    loopTick = Math.ceil(first / R) * R;
    jointLoop = spans.reduce((l, s) => (l / gcd(l, s.cycle)) * s.cycle, 1);
    // shortcut: voices whose loops meet only after MAX_JOINT_LOOP show one turn of the longest loop, a longer pattern list when a song needs them
    ticks = loopTick + (jointLoop <= MAX_JOINT_LOOP ? jointLoop : Math.max(...spans.map((s) => s.cycle)));
  }

  const placements: ScPlacement[] = [];
  const events: ScEvent[] = [];
  const effects: ScEffect[] = [];
  const ranges = new Map<number, number>();
  let unnamedNotes = 0, hiddenEffects = 0;
  const timelines: TrackerCell[][] = channels.map(() => []);
  for (const voice of channels) {
    const w = fresh(voice);
    const cellAt = (): TrackerCell => (timelines[voice][w.tick] ??= emptyCell());
    let slot = 0;
    const sink: Sink = {
      note: (offset) => {
        const byte = buf[offset] ?? 0;
        const pitch = pitchOf(buf, t, byte, w.transpose);
        const note = pitch === null ? 0 : pitchToNoteValue(pitch - w.transpose);
        if (note === 0 || note >= NOTE_OFF_VALUE) { unnamedNotes++; return; }
        Object.assign(cellAt(), { note, instrument: w.instrument + 1 });
        placements.push({ voice, tick: w.tick, offset, note, transpose: w.transpose, delta: note - byte, instrument: w.instrument + 1 });
      },
      effect: (effTyp, value) => {
        if (slot >= EFFECT_SLOTS.length) { hiddenEffects++; return; } // shortcut: five commands per row, more columns when a song reads more
        const [typ, val] = EFFECT_SLOTS[slot];
        cellAt()[typ] = effTyp;
        cellAt()[val] = value;
        effects.push({ voice, tick: w.tick, slot: slot++, effTyp, value });
      },
      event: (event) => pushEvent(events, voice, w.tick, event),
      pattern: (start, end) => { ranges.set(start, Math.max(end, ranges.get(start) ?? 0)); },
    };
    while (w.tick < ticks) {
      slot = 0;
      const d = step(buf, t, w, sink);
      if (d === 0) { cellAt().note = NOTE_OFF_VALUE; break; }
      w.tick += d;
    }
  }
  if (!placements.length) return null;

  // Patterns that share bytes are one block.
  const blocks: Array<{ start: number; end: number }> = [];
  for (const [start, end] of [...ranges].sort((a, c) => a[0] - c[0])) {
    const last = blocks[blocks.length - 1];
    if (last && start < last.end) last.end = Math.max(last.end, end);
    else blocks.push({ start, end: Math.min(end, buf.length) });
  }

  const patterns: Pattern[] = Array.from({ length: Math.ceil(ticks / R) }, (_, p) => {
    const length = Math.min(R, ticks - p * R);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: timelines.map((line, ch) => ({
        id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
        volume: 100, pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
        rows: Array.from({ length }, (_, r) => line[p * R + r] ?? emptyCell()),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
        originalChannelCount: NUM_CHANNELS, originalPatternCount: blocks.length, originalInstrumentCount: seanConnollyInstrumentCount(buf, t),
      },
    };
  });
  const trackMap = patterns.map(() => channels.map(() => -1));
  // over the whole length of an event: a note typed inside it plays under it too
  const transposes = new Uint8Array(ticks * NUM_CHANNELS);
  for (const e of events) for (let k = e.tick; k < Math.min(ticks, e.tick + e.ticks); k++) transposes[k * NUM_CHANNELS + e.voice] = e.transpose;
  for (const pl of placements) {
    const p = Math.floor(pl.tick / R);
    if (trackMap[p][pl.voice] < 0) trackMap[p][pl.voice] = blocks.findIndex((x) => pl.offset >= x.start && pl.offset < x.end);
  }
  const layout: UADEVariablePatternLayout = {
    formatId: 'seanConnolly', numChannels: NUM_CHANNELS, numFilePatterns: blocks.length, rowsPerPattern: R,
    moduleSize: buf.length, encoder: seanConnollyEncoder,
    filePatternAddrs: blocks.map((x) => x.start), filePatternSizes: blocks.map((x) => x.end - x.start),
    trackMap,
    blockRows: blocks.map((x) => carrierRows(buf, x.start, x.end - x.start)),
    propagateSharedCells: true,
    playTranspose: (pattern, row, channel) => transposes[(pattern * R + row) * NUM_CHANNELS + channel] ?? 0,
    noteBytes: placements.map((pl) => ({ pattern: Math.floor(pl.tick / R), channel: pl.voice, row: pl.tick % R, offset: pl.offset, note: pl.note, base: pl.delta })),
    // `at` names one play of a repeated byte; plays under another speed, instrument or instrument offset show a typed note elsewhere or with another number
    holds: events.filter((e) => e.tick < ticks).map((e) => ({
      pattern: Math.floor(e.tick / R), channel: e.voice, row: e.tick % R, span: Math.min(e.ticks, ticks - e.tick) - 1, at: e.offset * 64 + e.rep, standalone: e.kind === 'rest',
      transpose: 0, soundTranspose: (e.instrumentOffset * 64 + e.instrument) * 512 + e.speed, instrument: e.instrument + 1,
    })),
  };
  return { patterns, layout, placements, events, effects, ticks, loopTick, jointLoop, unnamedNotes, hiddenEffects };
}

/** Every play of every pattern byte in all tunes: a pattern that changes changes in all of them. */
function allPlays(b: Uint8Array, t: ScV2Tables): { plays: Map<number, ScEvent[]>; lengthKept: Set<number>; instrumentKept: Set<number> } {
  const plays = new Map<number, ScEvent[]>();
  /** Bytes whose next event takes over their length or instrument. */
  const lengthKept = new Set<number>(), instrumentKept = new Set<number>();
  const none = (): void => undefined;
  for (let subsong = 0; subsong < seanConnollySubsongCount(b); subsong++) for (let voice = 0; voice < NUM_CHANNELS; voice++) {
    const { first, cycle, loops } = loopSpan(b, t, freshVoice(b, t, subsong, voice));
    const w = freshVoice(b, t, subsong, voice);
    const list: ScEvent[] = [];
    // one event past the loop: what the last one hands over
    for (let past = false; !past;) {
      past = loops && w.tick >= first + cycle;
      const d = step(b, t, w, { note: none, effect: none, pattern: none, event: (event) => pushEvent(list, voice, w.tick, event) });
      if (d === 0) break;
      w.tick += d;
      if (w.tick >= MAX_TICKS) break;
    }
    list.forEach((e, i) => {
      const at = plays.get(e.offset);
      if (at) at.push(e); else plays.set(e.offset, [e]);
      if (i === 0 || e.rep > 0) return;
      if (!e.setsLength) lengthKept.add(list[i - 1].offset);
      if (!e.setsInstrument) instrumentKept.add(list[i - 1].offset);
    });
  }
  return { plays, lengthKept, instrumentKept };
}

/** A note typed where the module stores a rest or lets a note sound: `unit` lengths into play `rep` of the event. */
interface Added { rep: number; unit: number; byte: number; instrument: number | null; refuse: (why: string) => void }

/** The bytes an event becomes with `added` notes in it: those before its first command byte and those for its note byte. Or why not. */
function splitEvent(byte: number, added: Added[], at: number, all: ReturnType<typeof allPlays>): { before: number[]; bytes: number[] } | string {
  const plays = all.plays.get(at)!;
  const { length, rep, held, last } = plays[0];
  if (plays.some((e) => e.length !== length)) return 'the event it falls in plays with several lengths';
  const own = new Set(plays.map((e) => e.instrument - e.instrumentOffset));
  const before: number[] = [], bytes: number[] = [];
  let nowLength = length, now: number | null = null;
  const set = (to: number[], wantLength: number, want: number | null): boolean => {
    if (wantLength !== nowLength) to.push(0x7f + (nowLength = wantLength));
    if (want !== now) {
      const back = [...own][0];
      if (want === null && (own.size > 1 || back < 0 || back > 0x3f)) return false;
      to.push(0xc0 | (want ?? back));
      now = want;
    }
    return true;
  };
  for (let play = 0; play < rep + held + 1; play++) {
    const inside = added.filter((a) => a.rep === play).sort((a, c) => a.unit - c.unit);
    const parts = inside[0]?.unit === 0 ? inside : [{ unit: 0, byte, instrument: null }, ...inside];
    for (const [i, part] of parts.entries()) {
      if (!set(bytes.length ? bytes : before, (parts[i + 1]?.unit ?? length) - part.unit, part.instrument)) return 'the event it falls in plays with several instruments';
      bytes.push(part.byte);
    }
  }
  if (last) {
    // no command can follow the last event of a pattern: the next pattern has to bring its own
    if (nowLength !== length && all.lengthKept.has(at)) return 'it falls in the last event of a pattern, whose length the next pattern goes on with';
    if (now !== null && all.instrumentKept.has(at)) return 'it falls in the last event of a pattern, whose instrument the next pattern goes on with';
  } else if (!set(bytes, length, null)) return 'the event it falls in plays with several instruments';
  return { before, bytes };
}

/** `data` with the notes of `added` (by event byte) written; a pattern that grows moves to the file end. */
function writeAdded(source: Uint8Array, data: Uint8Array, t: ScV2Tables, added: Map<number, Added[]>): { data: Uint8Array; patched: number } {
  const all = allPlays(source, t);
  const split = new Map<number, { before: number[]; bytes: number[] }>();
  const refuseAll = (at: number, why: string): void => { for (const a of added.get(at)!) a.refuse(why); split.delete(at); };
  for (const [at, list] of added) {
    const made = splitEvent(data[at], list, at, all);
    if (typeof made === 'string') refuseAll(at, made); else split.set(at, made);
  }
  const inPlace = (at: number): boolean => split.get(at)!.before.length === 0 && split.get(at)!.bytes.length === 1;
  const grown = (start: number): number[] | null => {
    let end = -1;
    const put = new Map<number, number[]>(), dropped = new Set<number>();
    for (const [at, plays] of all.plays) {
      const e = plays.find((x) => x.pattern === start && x.rep === 0);
      if (!e) continue;
      if (e.last) end = at + 2;
      const made = split.get(at);
      if (!made || inPlace(at)) continue;
      const head = e.kind === 'slide' ? at - 3 : at;
      if (head !== at) put.set(head, [...made.before, data[head]]);
      put.set(at, head === at ? [...made.before, ...made.bytes] : made.bytes);
      e.holdOps.forEach((p) => dropped.add(p));
    }
    const out: number[] = [];
    for (let p = start; p < end; p++) if (!dropped.has(p)) out.push(...(put.get(p) ?? [data[p]]));
    return end > 0 && out.length <= 256 ? out : null;
  };
  const startsOf = (at: number): number[] => [...new Set(all.plays.get(at)!.map((e) => e.pattern))];
  for (const at of [...split.keys()]) if (!inPlace(at) && startsOf(at).some((start) => !grown(start))) refuseAll(at, 'the pattern would grow past its 256 bytes');
  for (const [at, made] of split) if (inPlace(at)) data[at] = made.bytes[0];

  const moved = new Map([...split.keys()].filter((at) => !inPlace(at)).flatMap(startsOf).map((start) => [start, grown(start)!]));
  const out = new Uint8Array(data.length + [...moved.values()].reduce((n, x) => n + x.length, 0));
  out.set(data);
  const table = new DataView(out.buffer);
  let end = data.length;
  for (const [start, bytes] of moved) {
    out.set(bytes, end);
    const entries = new Set([...all.plays.values()].flatMap((plays) => plays.filter((e) => e.pattern === start).map((e) => e.index)));
    for (const index of entries) table.setUint32(t.patternTable + index * 4, end - t.patternData);
    end += bytes.length;
  }
  return { data: out, patched: split.size };
}

/**
 * The module with the grid's note edits, and a warning for every edit the module cannot store (SeanConnollyExporter.ts writes
 * this). exportedEditRefusal.ts looks a cell up by the warning's place.
 */
export function applySeanConnollyGridEdits(source: Uint8Array, edited: readonly Pattern[], subsong = 0): { data: Uint8Array; patched: number; warnings: string[] } {
  const base = buildSeanConnollyGrid(source, '', subsong);
  const data = new Uint8Array(source);
  if (!base) return { data, patched: 0, warnings: ['the module is not a Sean Connolly module this grid can read'] };
  const R = SEAN_CONNOLLY_ROWS_PER_PATTERN;
  const warnings: string[] = [];
  const wanted = new Map<number, Set<number>>();
  const added = new Map<number, Added[]>();
  const t = seanConnollyV2Tables(source)!;
  const placed = new Map(base.placements.map((pl) => [pl.tick * NUM_CHANNELS + pl.voice, pl]));
  const slides = new Set(base.events.filter((e) => e.kind === 'slide').map((e) => e.offset));
  // the period table is chromatic: every note byte is the same distance from its pitch
  const lowest = noteValueToPitch(base.placements[0].note)! - source[base.placements[0].offset];
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const refuse = (why: string): void => { warnings.push(`Sean Connolly voice ${v + 1}, pattern ${p}, row ${r}: ${why}; it is not written`); };
    const was = base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell();
    const tick = p * R + r;
    const pl = placed.get(tick * NUM_CHANNELS + v);
    const note = cell.note ?? 0;
    /** The byte that plays the typed note under `transpose`, or null after a refusal. */
    const byteOf = (transpose: number): number | null => {
      const pitch = noteValueToPitch(note);
      const byte = pitch === null ? -1 : pitch - lowest;
      if (pitch === null) refuse('the player has no note off');
      else if (byte < 0 || byte > MAX_NOTE_BYTE) refuse(`note ${note} is outside the stored range`);
      else if (pitchOf(source, t, byte, transpose) !== pitch + transpose) refuse('the player has no such note for this step');
      else return byte;
      return null;
    };
    if (pl) {
      const removed = note === 0;
      if (note !== pl.note) {
        const byte = removed ? REST : byteOf(pl.transpose);
        if (removed && slides.has(pl.offset)) refuse('a slide needs its note');
        else if (byte !== null) wanted.set(pl.offset, (wanted.get(pl.offset) ?? new Set<number>()).add(byte));
      }
      const instrument = removed && !cell.instrument ? was.instrument : cell.instrument;
      if (!cellFieldsEqual({ ...cell, note: was.note, instrument }, was)) refuse('only the note of this cell can change');
      return;
    }
    if (cellFieldsEqual(cell, was)) return;
    const e = base.events.find((x) => x.voice === v && tick >= x.tick && tick < x.tick + x.ticks);
    if (!e || note === 0 || was.note !== 0 || !cellFieldsEqual({ ...cell, note: 0, instrument: was.instrument }, was) || (e.tick === tick && e.kind !== 'rest')) {
      refuse('the module has no note stored for this');
      return;
    }
    const unit = (tick - e.tick) / e.speed;
    if (!Number.isInteger(unit)) { refuse(`this voice can start a note only every ${e.speed} rows, counted from row ${e.tick % R} of pattern ${Math.floor(e.tick / R)}`); return; }
    const other = cell.instrument && cell.instrument !== e.instrument + 1;
    const instrument = other ? cell.instrument - 1 - e.instrumentOffset : null;
    if (instrument !== null && (instrument < 0 || instrument > 0x3f)) { refuse(`this pattern cannot select instrument ${cell.instrument}`); return; }
    const byte = byteOf(e.transpose);
    if (byte === null) return;
    const list = added.get(e.offset) ?? [];
    added.set(e.offset, list);
    const same = list.find((a) => a.rep === e.rep && a.unit === unit);
    if (!same) list.push({ rep: e.rep, unit, byte, instrument, refuse });
    else if (same.byte !== byte || same.instrument !== instrument) refuse('another play of this pattern has a different note here');
  })));
  let patched = 0;
  for (const [offset, bytes] of wanted) {
    if (bytes.size === 1) { data[offset] = [...bytes][0]; patched++; }
    else warnings.push(`pattern byte ${offset}: cells that play it were edited to different values; not written`);
  }
  if (!added.size) return { data, patched, warnings };
  const grown = writeAdded(source, data, t, added);
  return { data: grown.data, patched: patched + grown.patched, warnings };
}
