/**
 * Three-way merge of a shared song: base (the immutable share), mine (the author's current song)
 * and theirs (a reply). Pure: no stores. One rule everywhere (pick3): if one side left the base
 * value alone take the other side; if both made the same change take it; otherwise it is a conflict.
 *
 * Units: a pattern cell, the order list (whole), an instrument (whole, its samples with it).
 */
import type { Pattern, TrackerCell } from '@typedefs';
import type { InstrumentConfig } from '@typedefs/instrument';

export interface MergeSong {
  patterns: Pattern[];
  order: number[];
  instruments: InstrumentConfig[];
}

export type ConflictKey =
  | { kind: 'cell'; pattern: number; channel: number; row: number }
  | { kind: 'length'; pattern: number }
  /** A pattern only theirs has. Never a clash. */
  | { kind: 'pattern'; pattern: number }
  | { kind: 'order' }
  | { kind: 'instrument'; id: number };

export interface MergeConflict {
  /** Stable text form of the key, used to pick a side. */
  key: string;
  at: ConflictKey;
  label: string;
}

export type Side = 'mine' | 'theirs';

/** One place where theirs differs from mine and from the base: taken as it is, or a clash with the author's own edit. */
export interface MergeChange extends MergeConflict { clash: boolean }

export interface MergeResult {
  merged: MergeSong;
  /** The clashes among `changes`. */
  conflicts: MergeConflict[];
  /** Every change theirs brings, clashes included, in song order: patterns, order, instruments. */
  changes: MergeChange[];
  /** Changes taken from theirs without a clash (cells, order, instruments). */
  appliedFromTheirs: number;
}

const sortKeys = (_k: string, v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
    : v;
export const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a, sortKeys) === JSON.stringify(b, sortKeys);

/**
 * Is `mine` still the song `base` was shared from? True when at least half of the base's filled
 * cells are unchanged at the same place; merging into any other song would only damage it.
 */
export function isSameSong(base: MergeSong, mine: MergeSong): boolean {
  let filled = 0;
  let kept = 0;
  base.patterns.forEach((p, pi) => p.channels.forEach((c, ci) => c.rows.forEach((cell, r) => {
    if (!cell.note && !cell.instrument) return;
    filled++;
    const m = mine.patterns[pi]?.channels[ci]?.rows[r];
    if (m && m.note === cell.note && m.instrument === cell.instrument) kept++;
  })));
  return filled > 0 && kept * 2 >= filled;
}

type Pick3<T> = { value: T; conflict: boolean; fromTheirs: boolean };

function pick3<T>(base: T, mine: T, theirs: T): Pick3<T> {
  if (same(mine, theirs)) return { value: mine, conflict: false, fromTheirs: false };
  if (same(base, mine)) return { value: theirs, conflict: false, fromTheirs: true };
  if (same(base, theirs)) return { value: mine, conflict: false, fromTheirs: false };
  return { value: mine, conflict: true, fromTheirs: false };
}

export const conflictKeyText = (k: ConflictKey): string =>
  k.kind === 'cell' ? `cell:${k.pattern}:${k.channel}:${k.row}`
    : k.kind === 'order' ? 'order'
    : k.kind === 'instrument' ? `instrument:${k.id}`
    : `${k.kind}:${k.pattern}`;

/**
 * Merge. `picks` settles conflicts by key text; an unpicked conflict keeps mine. A side in place of
 * the map settles every conflict that way.
 * shortcut: a pattern is matched by index. Patterns only theirs added are appended at their index
 * when mine has no pattern there; when both added at the same index, mine stays. Upgrade if reply
 * authors need to insert patterns while the author does too.
 */
export function mergeSongs(base: MergeSong, mine: MergeSong, theirs: MergeSong, picks: ReadonlyMap<string, Side> | Side = new Map()): MergeResult {
  const changes: MergeChange[] = [];
  const sideOf = (key: string): Side | undefined => (typeof picks === 'string' ? picks : picks.get(key));
  const settle = <T,>(at: ConflictKey, label: string, b: T, m: T, t: T): T => {
    const r = pick3(b, m, t);
    const key = conflictKeyText(at);
    if (r.conflict || r.fromTheirs) changes.push({ key, at, label, clash: r.conflict });
    return r.conflict && sideOf(key) === 'theirs' ? t : r.value;
  };

  const patterns: Pattern[] = mine.patterns.map((mp, pi) => {
    const bp = base.patterns[pi];
    const tp = theirs.patterns[pi];
    if (!tp) return mp;
    const length = settle<number | undefined>({ kind: 'length', pattern: pi }, `Pattern ${pi}, length`, bp?.length, mp.length, tp.length) ?? mp.length;
    const channels = mp.channels.map((mc, ci) => {
      const rows: TrackerCell[] = [];
      for (let r = 0; r < length; r++) {
        const cell = settle<TrackerCell | undefined>(
          { kind: 'cell', pattern: pi, channel: ci, row: r },
          `Pattern ${pi}, channel ${ci + 1}, row ${r}`,
          bp?.channels[ci]?.rows[r], mc.rows[r], tp.channels[ci]?.rows[r],
        );
        if (cell) rows.push(cell);
      }
      return same(rows, mc.rows) ? mc : { ...mc, rows };
    });
    return channels.every((c, ci) => c === mp.channels[ci]) && length === mp.length ? mp : { ...mp, length, channels };
  });
  for (let pi = mine.patterns.length; pi < theirs.patterns.length; pi++) {
    if (pi < base.patterns.length) continue;
    patterns.push(theirs.patterns[pi]);
    const at: ConflictKey = { kind: 'pattern', pattern: pi };
    changes.push({ key: conflictKeyText(at), at, label: `Pattern ${pi}, added`, clash: false });
  }

  const order = settle<number[]>({ kind: 'order' }, 'Pattern order', base.order, mine.order, theirs.order);

  const ids = [...new Set([...base.instruments, ...mine.instruments, ...theirs.instruments].map((i) => i.id))];
  const by = (list: InstrumentConfig[], id: number) => list.find((i) => i.id === id);
  const instruments: InstrumentConfig[] = [];
  for (const id of ids) {
    const chosen = settle<InstrumentConfig | undefined>({ kind: 'instrument', id }, `Instrument ${id}`, by(base.instruments, id), by(mine.instruments, id), by(theirs.instruments, id));
    if (chosen) instruments.push(chosen);
  }

  return { merged: { patterns, order, instruments }, ...count(changes) };
}

const count = (changes: MergeChange[]): Pick<MergeResult, 'changes' | 'conflicts' | 'appliedFromTheirs'> => {
  const conflicts = changes.filter((c) => c.clash).map(({ key, at, label }) => ({ key, at, label }));
  return { changes, conflicts, appliedFromTheirs: changes.length - conflicts.length };
};

/** The replies to one share, oldest first, with the song as it was shared. */
export interface ReplyGroup { base: MergeSong; replies: MergeSong[] }

/**
 * Merge every reply into mine in one go. Inside a share the replies are folded oldest first and the
 * later reply wins where two changed the same place; the folded result then meets mine once, so a
 * clash with the author's own edit is reported once and `picks` settles it (unpicked keeps mine).
 * shortcut: replies to two different shares of the same song are merged share after share, so where
 * both shares changed one place it is reported as a clash and not settled by age. Upgrade if authors
 * share one song several times and get replies on each.
 */
export function mergeReplies(mine: MergeSong, groups: readonly ReplyGroup[], picks: ReadonlyMap<string, Side> = new Map()): MergeResult {
  let merged = mine;
  const changes = new Map<string, MergeChange>();
  for (const g of groups) {
    if (g.replies.length === 0) continue;
    const theirs = g.replies.reduce((earlier, later) => mergeSongs(g.base, earlier, later, 'theirs').merged);
    const r = mergeSongs(g.base, merged, theirs, picks);
    merged = r.merged;
    for (const c of r.changes) changes.set(c.key, { ...c, clash: c.clash || !!changes.get(c.key)?.clash });
  }
  return { merged, ...count([...changes.values()]) };
}

/** Where a change sits, named for the author: its label and the first song position that plays its pattern. */
export function changePlace(change: MergeConflict, order: readonly number[]): string {
  if (!('pattern' in change.at)) return change.label;
  const position = order.indexOf(change.at.pattern);
  return `${change.label}, ${position < 0 ? 'not in the song order' : `song position ${position}`}`;
}

/** The changed cells of one pattern, for marking them in a pattern grid. */
export const cellMarks = (changes: readonly MergeChange[], pattern: number): { row: number; channel: number; clash: boolean }[] =>
  changes.flatMap((c) => (c.at.kind === 'cell' && c.at.pattern === pattern ? [{ row: c.at.row, channel: c.at.channel, clash: c.clash }] : []));

/** Which of `count` channels a compare pane shows: at most `size` next to each other, `focus` among them. */
export function channelWindow(count: number, focus: number, size: number): { first: number; last: number; mask: boolean[] } {
  const first = Math.max(0, Math.min(focus - (size >> 1), count - size));
  const last = Math.min(count, first + size) - 1;
  return { first, last, mask: Array.from({ length: count }, (_, i) => i >= first && i <= last) };
}
