/**
 * d00Grid.ts - where the cells of an EdLib song (.d00) lie in its file, so an edit reaches the player.
 *
 * A D00 song is nine order lists that play sequences of words: effect words, then the note, rest, hold or cut they belong to, which
 * also says how many steps it lasts. `d00Layout` walks them exactly as AdPlug's player does (d00.cpp, Cd00Player::update and
 * rewind; the grid rows are the steps bbmp_edl.cpp counts) and compares every row with the grid the player gave. One difference: no layout.
 *
 * An edit rewrites the words of its row and keeps every length. A row inside a held note splits it. A sequence that needs more words
 * is copied to the end of the file and its pointer moved. The song is walked again with the edit in it, and every row that shows
 * something else then changes in the grid too (sharedCells).
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { adplugLayoutInfo } from './cmodGrid';
import { joEffectsOf } from './jesperOlsenCells';

const VOICES = 9, ROWS = 64, MAX_ROWS = 16384, END = 0xffff, LABEL = 'EdLib';
export const D00_FORMAT_ID = 'edlib';

type Kind = 'note' | 'rest' | 'hold' | 'cut';
/** One played event: the words `first`..`at` (the effects, then the event itself) of the sequence at file offset `start`. */
interface Played { ord: number; start: number; first: number; at: number; kind: Kind; steps: number; rhcnt: number; transpose: number; cvol: number; shown: Shown; /** The slide and vibrato words in force before and after it (0: none). */ before: Going; after: Going }
type Going = readonly [slide: number, vibrato: number];
interface Shown { note: number; instrument: number; effTyp: number; eff: number }
interface Walk {
  version: number; seqptr: number; rows: number;
  /** Per row and voice the played event (-1: the voice takes no step or has none) and the step of it. */
  event: Int32Array; step: Uint16Array; events: Played[];
}

const w16 = (d: Uint8Array, at: number): number => (at >= 0 && at + 2 <= d.length ? d[at] | d[at + 1] << 8 : END);
const gridNote = (typed: number): number => (Math.floor(typed / 12) & 7) * 12 + typed % 12 + 1;

/** The song played to its end on no chip. Null: not a D00 file, or one that never comes to a note. */
function walk(d: Uint8Array, subsong: number): Walk | null {
  const jch = String.fromCharCode(...d.subarray(0, 6)) === 'JCH\x26\x02\x66';
  const version = jch ? d[7] : d[0], old = version <= 1, at = old ? 3 : 0x6b;
  if (jch ? version < 2 || version > 4 : version > 1) return null;
  const refresh = version === 0 ? 70 : old ? d[1] : d[8], subsongs = old ? d[2] : d[9];
  const seqptr = w16(d, at + 2), spfxptr = w16(d, 0x73), tune = w16(d, at) + subsong * 32;
  if (subsong >= subsongs || tune + 32 > d.length) return null;
  const voices = Array.from({ length: VOICES }, (_, i) => {
    const track = w16(d, tune + i * 2), on = track !== 0 && track + 4 <= d.length, cvol = d[tune + 18 + i] & 0x7f;
    return {
      speed: on ? w16(d, track) : 0, order: on ? track + 2 : -1, ordpos: 0, pattpos: 0, del: 0, rhcnt: 0, irhcnt: 0, transpose: 0,
      ended: false, vol: cvol, cvol, lastVol: -1, slide: 0, vib: 0, vibSpeed: 0, vibWord: 0, trigger: 0, inst: 0, special: -1, carried: 0, now: -1, step: 0,
    };
  });
  const event: number[] = [], step: number[] = [], events: Played[] = [];
  const most = 1200 * refresh;
  let rows = 0, reads = 0;

  const going = (v: typeof voices[number]): Going => [v.slide ? v.slide > 0 ? 0xd000 | v.slide : 0xe000 | -v.slide : 0, v.vib ? v.vibWord : 0];
  /** The next event of a voice; false when its order list gives none. */
  const read = (v: typeof voices[number]): boolean => {
    for (;;) {
      if (++reads > 4_000_000) return false;
      if (v.order < 0 || v.order + (v.ordpos + 1) * 2 > d.length) { v.ended = true; return false; }
      const entry = (i: number): number => w16(d, v.order + i * 2);
      let ord = entry(v.ordpos);
      if (ord === 0xfffe) { v.ended = true; return false; }
      if (ord === END) {
        v.ended = true;
        if (v.order + (v.ordpos + 2) * 2 > d.length) return false;
        v.ordpos = entry(v.ordpos + 1);
        continue;
      }
      if (ord >= 0x9000) { v.speed = ord & 0xff; ord = v.ordpos > 0 ? entry(v.ordpos - 1) : 0; v.ordpos++; } else if (ord >= 0x8000) {
        v.transpose = ord & 0x100 ? -(ord & 0xff) : ord & 0xff;
        if (v.order + (v.ordpos + 2) * 2 > d.length) { v.ended = true; return false; }
        ord = entry(++v.ordpos);
      }
      const pointer = seqptr + ord * 2, start = w16(d, pointer);
      if (pointer + 2 > d.length || start + 2 > d.length) { v.ended = true; return false; }
      let flags = 0;
      const before = going(v);
      for (let first = v.pattpos; ;) {
        if (!version) v.rhcnt = v.irhcnt;
        const word = w16(d, start + v.pattpos * 2);
        if (word === END) { v.pattpos = 0; v.ordpos++; break; }
        const index = v.pattpos++, high = word >> 8, low = word & 0xff, fx = word >> 12, value = word & 0xfff;
        let kind: Kind;
        if (version ? high < 0x40 : !fx) {
          kind = low === 0 || (low === 0x80 && version) ? 'rest' : low === 0x7e || low === 0x80 ? 'hold' : 'note';
          if (version) v.rhcnt = kind === 'note' ? high & 0x1f : high;
        } else if (fx === 6) { kind = 'cut'; v.rhcnt = value; } else {
          if (fx === 7) { v.vib = value >> 8; v.vibSpeed = value & 0xff; v.vibWord = word; v.trigger = value >> 9; flags |= 1; }
          if (fx === 8 && !version) v.irhcnt = value;
          if (fx === 9) v.vol = Math.min(63, (value & 63) + v.cvol);
          if (fx === 11 && version === 4) v.special = value === 0xfff ? -1 : value;
          if (fx === 12) { v.inst = value; v.special = -1; }
          if (fx === 13 || fx === 14) { v.slide = fx === 13 ? value : -value; flags |= 2; }
          continue;
        }
        const tie = kind === 'note' && (version ? high >= 0x20 : high === 1), typed = version && low > 0x80 ? low - 0x80 : low;
        if (kind === 'note') { if (!(flags & 1)) v.vib = 0; if (!(flags & 2)) v.slide = 0; }
        const shown: Shown = { note: kind === 'note' ? (typed === 0x7e ? 0 : gridNote(typed)) : kind === 'hold' ? 0 : NOTE_OFF_VALUE, instrument: 0, effTyp: 0, eff: 0 };
        if (kind === 'note' && !tie) {
          // A special effect names the instrument (d00.cpp Sspfx: 8 bytes, the instrument first).
          if (v.special >= 0 && spfxptr + v.special * 8 + 8 <= d.length) v.inst = w16(d, spfxptr + v.special * 8) & 0xfff;
          shown.instrument = v.inst + 1 & 0xff;
        }
        if (v.slide) { shown.effTyp = v.slide > 0 ? 1 : 2; shown.eff = Math.min(255, Math.abs(v.slide)); } else if (v.vib) { shown.effTyp = 4; shown.eff = (v.vib & 15) << 4 | Math.min(15, v.vibSpeed & 0xff); } else if (v.vol !== v.lastVol) { shown.effTyp = 0x0c; shown.eff = 63 - (v.vol & 63); }
        v.lastVol = v.vol;
        // The importer fills the instrument in on every row that shows something.
        if (shown.instrument) v.carried = shown.instrument; else if (shown.note || shown.effTyp || shown.eff) shown.instrument = v.carried;
        v.now = events.length;
        v.step = 0;
        events.push({ ord, start, first, at: index, kind, steps: v.rhcnt + 1, rhcnt: v.irhcnt, transpose: kind === 'note' && version && low > 0x80 ? 0 : v.transpose, cvol: v.cvol, shown, before, after: going(v) });
        return true;
      }
    }
  };

  for (let tick = 1; tick <= most; tick++) {
    for (const v of voices) if (v.vib) { if (v.trigger) v.trigger--; else { v.trigger = v.vib; v.vibSpeed = -v.vibSpeed; } }
    if (voices.some((v) => v.speed && (version < 3 ? v.del === 0 : v.del > 0x7f))) {
      if (rows === MAX_ROWS) break;
      rows++;
      for (let i = 0; i < VOICES; i++) { event.push(-1); step.push(0); }
    }
    for (const [i, v] of voices.entries()) {
      if (version < 3 ? v.del : v.del <= 0x7f) {
        if (version < 3) v.del--; else if (v.speed) v.del += v.speed; else v.ended = true;
        continue;
      }
      if (!v.speed) { v.ended = true; continue; }
      v.del = version < 3 ? v.speed : (v.del & 0x7f) + v.speed;
      if (v.rhcnt) { v.rhcnt--; v.step++; } else if (!read(v)) { v.now = -1; if (reads > 4_000_000) return null; }
      event[(rows - 1) * VOICES + i] = v.now;
      step[(rows - 1) * VOICES + i] = v.step;
    }
    if (voices.every((v) => v.ended)) break;
  }
  return events.length ? { version, seqptr, rows, event: Int32Array.from(event), step: Uint16Array.from(step), events } : null;
}

const NOTHING: Shown = { note: 0, instrument: 0, effTyp: 0, eff: 0 };
const isBlank = (cell: TrackerCell): boolean => !cell.note && !cell.instrument && !cell.volume && !joEffectsOf(cell).length;
const fxOf = (word: number): number => word >> 12;

/** What the grid shows on a row. */
const shownAt = (w: Walk, slot: number): Shown => (w.event[slot] < 0 || w.step[slot] ? NOTHING : w.events[w.event[slot]].shown);

function layoutOf(d: Uint8Array, w: Walk, instruments: number, positions: readonly number[], subsong: number): UADEPatternLayout {
  const { version } = w, patterns = Math.ceil(w.rows / ROWS);
  const inside = (p: number, r: number, v: number): boolean => p >= 0 && r < ROWS && v < VOICES && p * ROWS + r < w.rows;
  const slotOf = (p: number, r: number, v: number): number => (p * ROWS + r) * VOICES + v;

  /** The sequences played (start, end) and the lengths each event is played with. */
  const sequences = new Map<number, number>(), lengths = new Map<number, Set<number>>();
  for (const ev of w.events) {
    const word = ev.start + ev.at * 2;
    lengths.set(word, (lengths.get(word) ?? new Set()).add(ev.rhcnt));
    if (sequences.has(ev.start)) continue;
    let end = ev.start;
    while (w16(d, end) !== END) end += 2;
    sequences.set(ev.start, end);
  }

  /** The words of an event that lasts `steps`; what one word cannot count goes on as holds. */
  const lasting = (kind: Kind, word: number, steps: number, rhcnt: number): number[] => {
    if (!version) return kind === 'cut' ? [0x6000 | steps - 1] : steps - 1 === rhcnt ? [word] : [0x8000 | steps - 1, word, 0x8000 | rhcnt];
    if (kind === 'cut') return [0x6000 | steps - 1];
    const tie = kind === 'note' ? word & 0x2000 : 0, most = kind === 'note' ? 0x20 : 0x40, out = [Math.min(steps, most) - 1 << 8 | tie | word & 0xff];
    for (let left = steps - most; left > 0; left -= 0x40) out.push(Math.min(left, 0x40) - 1 << 8 | 0x7e);
    return out;
  };

  /** The effect words in front of an event with the typed effect in them, or why it cannot be stored. */
  const effectWords = (words: number[], cell: TrackerCell, kind: Kind, cvol: number, [slide, vibrato]: Going): number[] | string => {
    const typ = cell.effTyp ?? 0, eff = cell.eff ?? 0, without = (...fx: number[]) => words.filter((x) => !fx.includes(fxOf(x)));
    // A rest or a hold goes on with the slide and the vibrato before it; a note starts without them.
    const stop = kind === 'note' || !slide ? [] : [0xd000], still = kind === 'note' || !vibrato ? [] : [0x7000];
    if (!typ && !eff) return [...without(7, 9, 13, 14), ...stop, ...still];
    if (typ === 1 || typ === 2) return eff ? [...without(13, 14), (typ === 1 ? 0xd000 : 0xe000) | eff] : `a slide of 0 is no slide in ${LABEL}`;
    if (typ === 4) return eff >> 4 ? [...without(7, 13, 14), ...stop, 0x7000 | eff >> 4 << 8 | eff & 15] : `a vibrato of depth 0 is no vibrato in ${LABEL}`;
    if (typ !== 0x0c) return `${LABEL} has slide up, slide down, vibrato and volume here, not this effect`;
    if (eff > 63 - cvol) return `the loudest volume of this voice is ${63 - cvol} (hexadecimal ${(63 - cvol).toString(16).toUpperCase()})`;
    return [...without(7, 9, 13, 14), ...stop, ...still, 0x9000 | 63 - eff - cvol];
  };

  /** The words of the edited cell's sequence with the edit in them; null: nothing to write. */
  const rewrite = (module: Uint8Array, p: number, r: number, v: number, cell: TrackerCell): { ev: Played; words: number[]; before: number[] } | string | null => {
    if (!inside(p, r, v)) return isBlank(cell) ? null : v >= VOICES ? `${LABEL} has ${VOICES} voices` : r >= ROWS ? `a pattern of this grid has ${ROWS} rows` : 'the song ends before this row; an EdLib song cannot be made longer here';
    // A cell without an instrument names none: the voice keeps the one it has.
    const slot = slotOf(p, r, v), was = shownAt(w, slot);
    const noted = cell.note !== was.note, voiced = !!cell.instrument && cell.instrument !== was.instrument, effected = (cell.effTyp ?? 0) !== was.effTyp || (cell.eff ?? 0) !== was.eff;
    if (cell.volume) return `${LABEL} has no volume column`;
    if (joEffectsOf({ ...cell, effTyp: 0, eff: 0 }).length) return `this grid shows one effect of an ${LABEL} row`;
    if (!noted && !voiced && !effected) return null;
    if (w.event[slot] < 0) return 'this voice takes no step on this row';
    if (noted && cell.note === 1) return `the lowest note of ${LABEL} is C#0`;
    if (noted && (cell.note < 0 || cell.note > NOTE_OFF_VALUE)) return `${LABEL} has no such note`;
    if ((cell.instrument ?? 0) > instruments) return `this song has ${instruments} instruments`;
    const ev = w.events[w.event[slot]], step = w.step[slot], end = sequences.get(ev.start)!;
    if (!version && (step || ev.kind === 'cut') && lengths.get(ev.start + ev.at * 2)!.size > 1) return 'the song plays these words with different lengths';
    const before: number[] = [];
    for (let o = ev.start; o < end; o += 2) before.push(w16(module, o));
    const stored = before[ev.at], storedNote = !step && ev.kind === 'note';
    let kind: Kind = step ? 'hold' : ev.kind, main = step ? 0x7e : stored;
    if (noted) {
      kind = !cell.note ? 'hold' : cell.note === NOTE_OFF_VALUE ? 'rest' : 'note';
      // A note keeps its tie and its lock against the transpose of the order list.
      main = kind === 'hold' ? 0x7e : kind === 'rest' ? 0 : storedNote ? stored & (version ? 0x2080 : 0x0f00) | cell.note - 1 : cell.note - 1;
    }
    let words = step ? [] : before.slice(ev.first, ev.at);
    if (voiced) {
      if (storedNote && (version ? stored & 0x2000 : stored >> 8 === 1)) return 'a tied note goes on with the instrument of the note before it';
      const others = words.filter((x) => fxOf(x) !== 12 && !(version === 4 && fxOf(x) === 11));
      words = [0xc000 | cell.instrument - 1, ...others];
    }
    const going = step ? ev.after : ev.before, wasNote = !step && ev.kind === 'note';
    if (!effected && noted && (kind === 'note') !== wasNote && !words.some((x) => [7, 13, 14].includes(fxOf(x)))) {
      // The row shows what goes on through a rest or a hold; a note needs words for it, and a note taken out must not let it in.
      if (kind === 'note') words = [...words, ...(was.effTyp === 1 || was.effTyp === 2 ? [going[0]] : was.effTyp === 4 ? [going[1]] : [])];
      else words = [...words, ...(going[0] ? [0xd000] : []), ...(going[1] ? [0x7000] : [])];
    }
    if (effected) {
      const next = effectWords(words, cell, kind, ev.cvol, going);
      if (typeof next === 'string') return next;
      words = next;
    }
    const steps = ev.steps - step;
    // The words a row already has stay as they are; only a new event counts its steps anew.
    const event = !step && (!noted || ((kind === 'note') === (ev.kind === 'note') && ev.kind !== 'cut')) ? [noted ? (version ? stored & 0x1f00 : 0) | main : stored] : lasting(kind, main, steps, ev.rhcnt);
    // A note counts to 32 steps, a rest or a hold to 64, so an unchanged count always fits its own kind.
    const head = step ? version ? lasting(ev.kind, stored, step, ev.rhcnt) : ev.kind === 'cut' ? [0x6000 | step - 1] : [0x8000 | step - 1, stored] : [];
    // `lasting` gives the next event its length again only when it had to change it.
    const tail = !version && step && ev.kind !== 'cut' && event.length === 1 && kind !== 'cut' ? [0x8000 | ev.rhcnt] : [];
    return { ev, before, words: [...before.slice(0, step ? ev.at : ev.first), ...head, ...words, ...tail, ...event, ...before.slice(ev.at + 1)] };
  };

  /** The module with a rewritten sequence, or why there is no room. */
  const placed = (module: Uint8Array, { ev, words, before }: { ev: Played; words: number[]; before: number[] }): Uint8Array | string => {
    if (words.length === before.length && words.every((x, i) => x === before[i])) return module;
    const end = sequences.get(ev.start)!, put = (out: Uint8Array, at: number, list: number[]) => list.forEach((x, i) => { out[at + i * 2] = x & 0xff; out[at + i * 2 + 1] = x >> 8; });
    if (words.length === before.length) { const out = module.slice(); put(out, ev.start, words); return out; }
    for (const [start, stop] of sequences) if (start !== ev.start && start < end + 2 && stop >= ev.start) return 'another sequence of the song is made of the same words';
    if (words.length < before.length) { const out = module.slice(); put(out, ev.start, [...words, END]); return out; }
    // At the end of the file already (moved by an earlier edit): it grows there. Else a copy; the 0 ends the song's text, which reads on to the file end.
    const own = end + 2 === module.length, at = own ? ev.start : module.length + 1;
    if (at > 0xfffe) return 'an EdLib file holds sequences in its first 64 KB, and it is full';
    const out = new Uint8Array(at + words.length * 2 + 2);
    out.set(own ? module.subarray(0, at) : module);
    put(out, at, [...words, END]);
    if (!own) for (const ord of new Set(w.events.filter((e) => e.start === ev.start).map((e) => e.ord))) put(out, w.seqptr + ord * 2, [at]);
    return out;
  };

  const layout: UADEPatternLayout = {
    formatId: D00_FORMAT_ID, patternDataFileOffset: 0, bytesPerCell: 2, rowsPerPattern: ROWS, numChannels: VOICES, numPatterns: patterns, moduleSize: d.length,
    encodeCell: () => { throw new Error(`${LABEL} cells are written through growCell`); },
    getCellFileOffset: (p, r, v) => {
      const slot = inside(p, r, v) ? slotOf(p, r, v) : -1, e = slot < 0 || w.step[slot] ? -1 : w.event[slot];
      return e < 0 ? -1 : w.events[e].start + w.events[e].at * 2;
    },
    effectPatches: (p, r, v, cell) => {
      const next = rewrite(d, p, r, v, cell);
      if (!next) return { patches: [], refusal: null, noteUnchanged: true };
      const module = typeof next === 'string' ? next : placed(d, next);
      if (typeof next === 'string' || typeof module === 'string') return { patches: [], refusal: module as string, noteUnchanged: true };
      // growCell writes every edit: what a row shows depends on the rows before it, so each edit is measured on the ones already in.
      return { patches: [], refusal: null, noteUnchanged: true };
    },
    growCell: (module, p, r, v, cell) => {
      const next = rewrite(module, p, r, v, cell);
      return !next ? module : typeof next === 'string' ? next : placed(module, next);
    },
    relayout: (module) => {
      const next = walk(module, subsong);
      return next ? layoutOf(module, next, instruments, positions, subsong) : undefined;
    },
    propagateSharedCells: true,
    // Every row that shows something else once the edit is in: other plays of the words, and rows the instrument, volume or effect goes on to.
    sharedCells: (p, r, v, was, cell) => {
      const own = slotOf(p, r, v), played = (c: TrackerCell): Walk | null => {
        const next = rewrite(d, p, r, v, c), module = next === null ? d : typeof next === 'string' ? next : placed(d, next);
        return typeof module === 'string' ? null : module === d ? w : walk(module, subsong);
      };
      const now = played(cell), before = played(was) ?? w, out: ReturnType<NonNullable<UADEPatternLayout['sharedCells']>> = [];
      if (!now || now === before || now.rows !== before.rows) return out;
      for (let slot = 0; slot < now.event.length; slot++) {
        const a = shownAt(before, slot), b = shownAt(now, slot), values: Partial<TrackerCell> = {};
        if (slot === own || a === b) continue;
        if (a.note !== b.note) values.note = b.note;
        if (a.instrument !== b.instrument) values.instrument = b.instrument;
        if (a.effTyp !== b.effTyp || a.eff !== b.eff) { values.effTyp = b.effTyp; values.eff = b.eff; }
        if (Object.keys(values).length) out.push({ pattern: Math.floor(slot / VOICES / ROWS), row: Math.floor(slot / VOICES) % ROWS, channel: slot % VOICES, values });
      }
      return out;
    },
    playTranspose: (p, r, v) => { const e = inside(p, r, v) ? w.event[slotOf(p, r, v)] : -1; return e < 0 ? 0 : w.events[e].transpose; },
  };
  adplugLayoutInfo.set(layout, { label: LABEL, positions });
  return layout;
}

/** The layout of a D00 song, or undefined when the walk does not give the player's own grid. */
export function d00Layout(d: Uint8Array, patterns: readonly Pattern[], instruments: number, positions: readonly number[], subsong: number): UADEPatternLayout | undefined {
  const w = walk(d, subsong), refuse = (why: string): undefined => { console.warn(`[AdPlug] ${LABEL}: ${why}; edits are not written`); return undefined; };
  if (!w) return refuse('the song cannot be followed');
  if (Math.ceil(w.rows / ROWS) !== patterns.length) return refuse(`${w.rows} rows, the player has ${patterns.length} patterns`);
  for (let row = 0; row < patterns.length * ROWS; row++) for (let v = 0; v < VOICES; v++) {
    const cell = patterns[Math.floor(row / ROWS)].channels[v].rows[row % ROWS], slot = row * VOICES + v;
    const e = row < w.rows && !w.step[slot] ? w.event[slot] : -1, s = e < 0 ? undefined : w.events[e].shown;
    if (cell.note !== (s?.note ?? 0) || (cell.instrument ?? 0) !== (s?.instrument ?? 0) || (cell.effTyp ?? 0) !== (s?.effTyp ?? 0) || (cell.eff ?? 0) !== (s?.eff ?? 0)) {
      return refuse(`pattern ${Math.floor(row / ROWS)}, row ${row % ROWS}, voice ${v + 1} is not what the player holds`);
    }
  }
  return layoutOf(d, w, instruments, [...positions], subsong);
}
