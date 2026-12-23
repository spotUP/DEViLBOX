/**
 * SCUMMGrid.ts - the tick grid of the SCUMM four-voice music driver ("Quad": Zak McKracken), read as the driver reads it
 * (third-party/nuade/players/scumm/scumm.c, scm_module.c). A module is the driver's code with its song behind it; the
 * operands of the code place the instrument records, the envelopes and four event lists.
 *
 * An event is 16 bytes: time, pitch offset, duration, voice, instrument, 6 bytes the driver never reads. Every tick each
 * list plays its events whose time has come. A note's period is the first word of the instrument's pitch envelope plus the
 * pitch offset; it stops after `duration` ticks, or at the voice's next note. A pitch offset of $FFFF ends the list at its
 * own time: the list starts over in the same tick, but at the first list's end the driver stops for good. The song is one
 * pass of the first list; it does not loop, and notes that still sound there are held.
 *
 * One grid row is one tick; the note off is where the driver switches the voice off. Proof:
 * __tests__/scummTickExactNuade.test.ts. The two-voice drivers and the restarting four-voice one have no song on disk to
 * prove a grid with: they get none.
 *
 * Edits: the lists are written anew. A list that grew moves to the file end and the code's operands follow it.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { scummEncoder } from '@/engine/uade/encoders/SCUMMEncoder';
import { noteToPeriod, periodToGridNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE, noteValueToPitch } from '@/lib/tracker/noteValue';
import { carrierRows, emptyCell } from './SeanConnollyGrid';

export const SCUMM_ROWS_PER_PATTERN = 64;
const EVENT_BYTES = 16;
const NUM_CHANNELS = 4;
const END = 0xffff;
const MAX_TRACK_EVENTS = 0x1000;
/** Entry address: every operand counts from it. */
const ENTRY = 4;
const RECORD = { bytes: 32, pitchEnvelope: 0x0c };
const ENVELOPE_BYTES = 512;

interface ScummVersion { name: string; length: number; hash: bigint; bra: boolean; opBytes: 2 | 4; ops: number[] }

/** `ops`: the operands' offsets in the code: records, envelopes, the first event list, and each later list from the one before. */
const SCUMM_VERSIONS: ScummVersion[] = [
  { name: 'Duo restarting', length: 0x43c, hash: 0x5ab476c2fa848124n, bra: false, opBytes: 4, ops: [10, 16, 22, 160, 246, 332] },
  { name: 'Duo rewinding', length: 0x44e, hash: 0x48b8b327d3613dc8n, bra: false, opBytes: 4, ops: [10, 16, 22, 170, 256, 342] },
  { name: 'Duo stopping', length: 0x436, hash: 0xa7ae5be0566a63c3n, bra: false, opBytes: 4, ops: [10, 16, 22, 154, 240, 326] },
  { name: 'Quad', length: 0x490, hash: 0xf020e68461d9414en, bra: false, opBytes: 4, ops: [10, 16, 22, 166, 252, 338] },
  { name: 'Quad restart', length: 0x45e, hash: 0xffc48efee2e8e3a3n, bra: true, opBytes: 2, ops: [10, 14, 18, 142, 222, 302] },
];
/** The version whose grid is proven against the player. */
const PROVEN = 'Quad';

const u16 = (b: Uint8Array, o: number): number => (o >= 0 && o + 1 < b.length ? (b[o] << 8) | b[o + 1] : 0);
const s16 = (b: Uint8Array, o: number): number => (u16(b, o) << 16) >> 16;
const s32 = (b: Uint8Array, o: number): number => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];

function fnv64(b: Uint8Array, start: number, length: number, zero: number[], opBytes: number): bigint {
  const c = b.slice(start, start + length);
  for (const o of zero) c.fill(0, o, o + opBytes);
  let x = 0xcbf29ce484222325n;
  for (const v of c) x = ((x ^ BigInt(v)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return x;
}

export interface ScummTables { version: string; records: number; envelopes: number; lists: number[]; /** File offsets of the lists' operands. */ operands: number[] }

/** Where the driver finds its song, or null for a file that is none of the known versions. */
export function scummTables(buf: Uint8Array): ScummTables | null {
  const bra = buf.length > 8 && u16(buf, 4) === 0x6000;
  const entry = bra ? 6 + s16(buf, 6) : 4;
  for (const v of SCUMM_VERSIONS) {
    if (v.bra !== bra || entry < 0 || entry + v.length > buf.length) continue;
    if (fnv64(buf, entry, v.length, v.ops, v.opBytes) !== v.hash) continue;
    const val = v.ops.map((o) => (v.opBytes === 4 ? s32(buf, entry + o) : s16(buf, entry + o)));
    const lists = [ENTRY + val[2]];
    for (let i = 0; i < 3; i++) lists.push(lists[i] + val[3 + i]);
    return { version: v.name, records: ENTRY + val[0], envelopes: ENTRY + val[1], lists, operands: v.ops.slice(2).map((o) => entry + o) };
  }
  return null;
}

/** One event of a list. `time`: the tick of the list's pass it plays at. */
interface ListEvent { at: number; time: number; offset: number; duration: number; voice: number; instrument: number }
interface EventList { start: number; events: ListEvent[]; /** Ticks of one pass. */ ticks: number }

function readList(b: Uint8Array, start: number): EventList | null {
  const events: ListEvent[] = [];
  let time = 0;
  for (let p = start; start >= 0 && p + EVENT_BYTES <= b.length && events.length < MAX_TRACK_EVENTS; p += EVENT_BYTES) {
    time = Math.max(time, s16(b, p));
    if (u16(b, p + 2) === END) return time > 0 ? { start, events, ticks: time } : null;
    const voice = u16(b, p + 6);
    if (voice >= NUM_CHANNELS) return null;
    events.push({ at: p, time, offset: u16(b, p + 2), duration: s16(b, p + 4), voice, instrument: u16(b, p + 8) });
  }
  return null;
}

/** The word the driver adds to an instrument's pitch offsets when a note starts. */
const pitchBase = (b: Uint8Array, t: ScummTables, instrument: number): number => {
  const envelope = u16(b, t.records + instrument * RECORD.bytes + RECORD.pitchEnvelope);
  // the driver indexes with a 16-bit register
  return u16(b, t.envelopes + (((envelope * ENVELOPE_BYTES) << 16) >> 16));
};

export interface ScummPlacement { voice: number; tick: number; list: number; event: ListEvent; period: number; note: number }
export interface ScummGrid { patterns: Pattern[]; layout: UADEVariablePatternLayout; placements: ScummPlacement[]; lists: EventList[]; ticks: number }

export function buildScummGrid(buf: Uint8Array): ScummGrid | null {
  const t = scummTables(buf);
  if (t?.version !== PROVEN) return null;
  const lists = t.lists.map((start) => readList(buf, start));
  if (!lists.every((l) => l !== null)) return null;
  const blocks = lists.map((l) => ({ start: l.start, size: (l.events.length + 1) * EVENT_BYTES })).sort((a, c) => a.start - c.start);
  if (blocks.some((x, i) => i > 0 && blocks[i - 1].start + blocks[i - 1].size > x.start)) return null;

  // the driver looks at the first list first, and does nothing more once it has ended
  const ticks = lists[0].ticks;
  // two notes of one voice in one tick: the later list's stops the other before it sounds
  const byCell = new Map<number, ScummPlacement>();
  lists.forEach((l, list) => {
    for (let pass = 0; pass < ticks; pass += l.ticks) for (const event of l.events) {
      const tick = pass + event.time;
      if (tick >= ticks) break;
      const period = (pitchBase(buf, t, event.instrument) + event.offset) & 0xffff;
      byCell.set(tick * NUM_CHANNELS + event.voice, { voice: event.voice, tick, list, event, period, note: periodToGridNote(period) });
    }
  });
  const placements = [...byCell.values()].sort((a, c) => a.tick - c.tick || a.voice - c.voice);

  const R = SCUMM_ROWS_PER_PATTERN;
  const patterns: Pattern[] = Array.from({ length: Math.ceil(ticks / R) }, (_, p) => {
    const length = Math.min(R, ticks - p * R);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
        id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
        rows: Array.from({ length }, emptyCell),
      })),
    };
  });
  const cellAt = (tick: number, voice: number): TrackerCell | undefined => patterns[Math.floor(tick / R)]?.channels[voice].rows[tick % R];
  for (const pl of placements) Object.assign(cellAt(pl.tick, pl.voice)!, { note: pl.note, instrument: pl.event.instrument + 1 });
  for (let voice = 0; voice < NUM_CHANNELS; voice++) {
    const own = placements.filter((pl) => pl.voice === voice);
    own.forEach((pl, i) => {
      // the count is tested after it went down: a duration below 1 still sounds for one tick
      const off = pl.tick + Math.max(1, pl.event.duration);
      if (off < (own[i + 1]?.tick ?? ticks)) cellAt(off, voice)!.note = NOTE_OFF_VALUE;
    });
  }

  const trackMap = patterns.map(() => Array.from({ length: NUM_CHANNELS }, () => -1));
  const noteBytes: NonNullable<UADEVariablePatternLayout['noteBytes']> = [];
  for (const pl of placements) {
    const pattern = Math.floor(pl.tick / R);
    if (trackMap[pattern][pl.voice] < 0) trackMap[pattern][pl.voice] = blocks.findIndex((x) => x.start === lists[pl.list].start);
    if (pl.note !== 0) noteBytes.push({ pattern, channel: pl.voice, row: pl.tick % R, offset: pl.event.at + 2, note: pl.note });
  }
  const layout: UADEVariablePatternLayout = {
    formatId: 'scumm', numChannels: NUM_CHANNELS, numFilePatterns: blocks.length, rowsPerPattern: patterns.map((p) => p.length),
    moduleSize: buf.length, encoder: scummEncoder,
    filePatternAddrs: blocks.map((x) => x.start), filePatternSizes: blocks.map((x) => x.size),
    trackMap,
    blockRows: blocks.map((x) => carrierRows(buf, x.start, x.size)),
    noteBytes, propagateSharedCells: true,
  };
  return { patterns, layout, placements, lists, ticks };
}

/** The period of `note` in the tuning of a period that plays `like`: the songs tune their samples with it. 0 for none. */
function periodLike(period: number, like: number, note: number): number {
  const from = noteValueToPitch(like), to = noteValueToPitch(note);
  if (from === null || to === null) return 0;
  const tuned = Math.round(period * 2 ** ((from - to) / 12));
  return periodToGridNote(tuned) === note ? tuned : noteToPeriod(note);
}

/**
 * The module with the grid's edits, and a warning for every edit it cannot store (SCUMMExporter.ts writes this;
 * exportedEditRefusal.ts looks a cell up by the warning's place).
 */
export function applyScummGridEdits(source: Uint8Array, edited: readonly Pattern[]): { data: Uint8Array; patched: number; warnings: string[] } {
  const grid = buildScummGrid(source);
  if (!grid) return { data: new Uint8Array(source), patched: 0, warnings: ['the module is not a SCUMM module this grid can read'] };
  const t = scummTables(source)!;
  const R = SCUMM_ROWS_PER_PATTERN;
  const warnings: string[] = [];
  /** An event with its list's place, as the edits leave it; `at` -1 is a new event. */
  interface Item extends ListEvent { list: number; gone?: boolean }
  const items: Item[] = grid.lists.flatMap((l, list) => l.events.map((e) => ({ ...e, list })));
  const itemAt = new Map(items.map((e) => [e.at, e]));
  const wanted = new Map<string, string>();
  const offs: Array<{ voice: number; tick: number; refuse: (why: string) => void }> = [];
  const offsGone: Array<{ voice: number; tick: number }> = [];
  let patched = 0;
  // the driver keeps one note per instrument: a second voice with it would take the first one's note over
  const voiceOf = new Map(grid.placements.map((pl) => [pl.event.instrument, pl.voice]));
  const wasAt = new Map(grid.placements.map((pl) => [pl.tick * NUM_CHANNELS + pl.voice, pl]));
  edited.forEach((pat, p) => pat.channels.forEach((chn, voice) => chn.rows.forEach((cell, row) => {
    const was = grid.patterns[p]?.channels[voice]?.rows[row] ?? emptyCell();
    const note = cell.note ?? 0, instrument = cell.instrument ?? 0;
    const tick = p * R + row;
    const refuse = (why: string): void => { warnings.push(`SCUMM voice ${voice + 1}, pattern ${p}, row ${row}: ${why}; it is not written`); };
    for (const k of ['volume', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const) if ((cell[k] ?? 0) !== (was[k] ?? 0)) { refuse('the module stores a note, its instrument and its length, nothing else'); return; }
    if (note === was.note && instrument === was.instrument) return;
    const pl = wasAt.get(tick * NUM_CHANNELS + voice);
    if (!pl && note === 0) {
      if (was.note === NOTE_OFF_VALUE) offsGone.push({ voice, tick }); else refuse('an instrument without a note is not stored');
      return;
    }
    if (note === NOTE_OFF_VALUE) {
      if (pl) refuse('a note starts here; a note off fits on a later row'); else offs.push({ voice, tick, refuse });
      return;
    }
    // the event as the grid shows it: the voice's note nearest to this row gives a new one its list, tuning and length
    const near = pl ?? grid.placements.filter((x) => x.voice === voice).reduce<ScummPlacement | null>((best, x) => (!best || x.tick <= tick ? x : best), null);
    if (!near) { refuse('no event list plays this voice'); return; }
    const time = tick % grid.lists[near.list].ticks;
    const to = note === 0 ? near.event.instrument : instrument === 0 ? near.event.instrument : instrument - 1;
    const like = to === near.event.instrument ? near : grid.placements.find((x) => x.event.instrument === to);
    if (!like || voiceOf.get(to) !== voice) { refuse(`instrument ${to + 1} does not play on this voice`); return; }
    // the same event at another pass of its list
    const key = `${near.list}:${time}:${voice}`, want = `${note}:${to}`;
    const already = wanted.get(key);
    if (already !== undefined) { if (already !== want) refuse('another play of this event has a different note here'); return; }
    if (!pl && items.filter((x) => x.list === near.list).length >= MAX_TRACK_EVENTS - 1) { refuse('the event list is full'); return; }
    let offset = 0;
    if (note !== 0) {
      offset = pl && note === was.note && to === pl.event.instrument ? pl.event.offset : periodLike(like.period, like.note, note) - pitchBase(source, t, to);
      if (offset <= 0 || offset >= END) { refuse(`note ${note} has no period`); return; }
    }
    wanted.set(key, want);
    patched++;
    if (pl) Object.assign(itemAt.get(pl.event.at)!, note === 0 ? { gone: true } : { offset, instrument: to });
    else {
      // inside a sounding note it lasts to that note's off, the one the grid shows
      const left = near.tick + near.event.duration - tick;
      items.push({ at: -1, time, offset, duration: near.tick < tick && left > 0 ? left : Math.max(1, near.event.duration), voice, instrument: to, list: near.list });
    }
  })));

  // lengths last: a note off belongs to the note that sounds there after the other edits
  const loop = (item: Item): number => grid.lists[item.list].ticks;
  const sounding = (voice: number, tick: number): { item: Item; since: number } | null => {
    let best: { item: Item; since: number } | null = null;
    for (const item of items) {
      if (item.gone || item.voice !== voice) continue;
      const since = (tick - item.time) - Math.floor((tick - item.time) / loop(item)) * loop(item);
      if (since > 0 && since <= tick && (!best || since < best.since)) best = { item, since };
    }
    return best;
  };
  for (const { voice, tick } of offsGone) {
    const on = sounding(voice, tick);
    // the note's own off, not one a new or removed note left behind
    if (!on || Math.max(1, on.item.duration) !== on.since) continue;
    // no note off: the note lasts until the voice's next note
    const rest = Math.min(...items.filter((x) => !x.gone && x.voice === voice).map((x) => loop(x) - (((tick - x.time) % loop(x)) + loop(x)) % loop(x)));
    on.item.duration = Math.min(0x7fff, on.since + rest);
    patched++;
  }
  for (const { voice, tick, refuse } of offs) {
    const on = sounding(voice, tick);
    if (!on) refuse('no note sounds here');
    else if (on.since > Math.max(1, on.item.duration)) refuse('the note stops earlier; remove its note off first');
    else { on.item.duration = on.since; patched++; }
  }
  if (patched === 0) return { data: new Uint8Array(source), patched, warnings };

  // each list in play order, the end record as it was
  const starts = t.lists.slice();
  const put: Array<{ at: number; bytes: Uint8Array }> = [];
  let end = (source.length + 1) & ~1;
  grid.lists.forEach((l, list) => {
    const own = items.filter((e) => e.list === list && !e.gone).sort((a, c) => a.time - c.time || (a.at < 0 ? 1 : c.at < 0 ? -1 : a.at - c.at));
    const bytes = new Uint8Array((own.length + 1) * EVENT_BYTES);
    const view = new DataView(bytes.buffer);
    own.forEach((e, i) => {
      if (e.at >= 0) bytes.set(source.subarray(e.at, e.at + EVENT_BYTES), i * EVENT_BYTES);
      else { view.setInt16(i * EVENT_BYTES, e.time); view.setUint16(i * EVENT_BYTES + 6, e.voice); }
      view.setUint16(i * EVENT_BYTES + 2, e.offset);
      view.setInt16(i * EVENT_BYTES + 4, e.duration);
      view.setUint16(i * EVENT_BYTES + 8, e.instrument);
    });
    const endRecord = l.start + l.events.length * EVENT_BYTES;
    bytes.set(source.subarray(endRecord, endRecord + EVENT_BYTES), own.length * EVENT_BYTES);
    // a list that got shorter leaves its old last bytes behind the new end record, which nothing reads
    if (own.length > l.events.length) { starts[list] = end; end += bytes.length; }
    put.push({ at: starts[list], bytes });
  });
  const data = new Uint8Array(put.some((x) => x.at >= source.length) ? end : source.length);
  data.set(source);
  for (const x of put) data.set(x.bytes, x.at);
  const code = new DataView(data.buffer);
  if (starts.some((s, i) => s !== t.lists[i])) starts.forEach((s, i) => code.setInt32(t.operands[i], s - (i === 0 ? ENTRY : starts[i - 1])));
  return { data, patched, warnings };
}
