/**
 * An undo step holds whole patterns, curves and instruments. When the other person of a session has edited the song since the step was
 * recorded, only the difference between its two sides may go back in, into the same pattern wherever it stands now.
 */
import type { Pattern } from '@typedefs';
import { toTypedJson } from '@/lib/persistence/typedJson';

export const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Where the pattern `id` stands: at `index` if that is it (or no id is known), else wherever it moved; -1 when it is gone. */
export function patternPlace(patterns: Pattern[], index: number, id: string | undefined): number {
  return id === undefined || patterns[index]?.id === id ? index : patterns.findIndex((p) => p.id === id);
}

const isPlain = (v: unknown): v is Record<string, unknown> => Object.prototype.toString.call(v) === '[object Object]';
/** As sameJson, with the content of buffers. */
const sameValue = (a: unknown, b: unknown): boolean => a === b || sameJson(toTypedJson(a), toTypedJson(b));

/** What names an item of a list (a curve, a modulator, an effect: `id`; a curve point: `row`; a modulation route: both ends). */
function itemKey(item: unknown): string | null {
  if (!isPlain(item)) return null;
  const key = item.id ?? (item.sourceId === undefined ? item.row : `${String(item.sourceId)}>${String(item.parameter)}`);
  return key === undefined ? null : String(key);
}

/** The items by name; null when one has none or two share one. */
function byKey(list: unknown[]): Map<string, unknown> | null {
  const map = new Map(list.map((item) => [itemKey(item) ?? '', item]));
  return map.size === list.length && !map.has('') ? map : null;
}

/** Items the step added, removed, moved or changed; an item someone changed since is not removed, one they removed stays away. */
function mergeNamed(now: Map<string, unknown>, from: Map<string, unknown>, to: Map<string, unknown>): unknown[] {
  const names = [...now.keys()].join() === [...from.keys()].join() ? [...to.keys()] : [...now.keys()];
  const kept = [...now.keys()].filter((k) => !names.includes(k) && !sameValue(now.get(k), from.get(k)));
  const added = [...to.keys()].filter((k) => !from.has(k) && !now.has(k) && !names.includes(k));
  for (const k of added) names.splice([...to.keys()].indexOf(k), 0, k);
  const out = [...names, ...kept].flatMap((k) => {
    if (!now.has(k)) return [to.get(k)];
    if (!from.has(k)) return [now.get(k)];
    if (!to.has(k)) return sameValue(now.get(k), from.get(k)) ? [] : [now.get(k)];
    return [mergeValue(now.get(k), from.get(k), to.get(k))];
  });
  // Points of a curve run by row.
  return out.every((i) => isPlain(i) && i.id === undefined && typeof i.row === 'number')
    ? (out as Array<{ row: number }>).sort((a, b) => a.row - b.row) : out;
}

/** `now` with the step `from` -> `to` applied, down to single fields and list items; what someone changed since `from` stays. */
export function mergeValue<T>(now: T, from: T, to: T): T {
  if (isPlain(now) && isPlain(from) && isPlain(to)) return mergeFields(now, from, to);
  if (Array.isArray(now) && Array.isArray(from) && Array.isArray(to)) {
    const [n, f, t] = [byKey(now), byKey(from), byKey(to)];
    if (n && f && t) return mergeNamed(n, f, t) as T;
    if (now.length === from.length && from.length === to.length) return mergeList<unknown>(now, from, to, mergeValue) as T;
  }
  return sameValue(from, to) || !sameValue(now, from) ? now : to;
}

function mergeFields<T extends object>(now: T, from: T, to: T, ownMerge = ''): T {
  const out = { ...now };
  let changed = false;
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)]) as Set<keyof T & string>) {
    if (key === ownMerge || from[key] === to[key]) continue;
    const value = mergeValue(now[key], from[key], to[key]);
    if (sameValue(value, now[key])) continue;
    if (value === undefined) delete out[key];
    else out[key] = value;
    changed = true;
  }
  return changed ? out : now; // an untouched row keeps its reference: the sync layer sends only new ones
}

/** Item by item; the length goes to that of `to`, unless someone changed it since `from`. */
function mergeList<T>(now: T[], from: T[], to: T[], merge: (now: T, from: T, to: T) => T): T[] {
  const resize = now.length === from.length;
  return Array.from({ length: resize ? to.length : now.length }, (_, i) => {
    if (i < now.length && i < from.length && i < to.length) return merge(now[i], from[i], to[i]);
    return resize ? to[i] : now[i];
  });
}

/** `now` with the step `from` -> `to` applied, and everything else in it kept. */
export function mergePattern(now: Pattern, from: Pattern, to: Pattern): Pattern {
  return {
    ...mergeFields(now, from, to, 'channels'),
    channels: mergeList(now.channels, from.channels, to.channels, (ch, chFrom, chTo) => ({
      ...mergeFields(ch, chFrom, chTo, 'rows'),
      rows: mergeList(ch.rows, chFrom.rows, chTo.rows, (row, rowFrom, rowTo) => mergeFields(row, rowFrom, rowTo)),
    })),
  };
}

/** The step takes away rows (the whole pattern without `to`) that no longer read as it left them. */
export function dropsChangedRows(now: Pattern | undefined, from: Pattern, to?: Pattern): boolean {
  const end = to?.length ?? 0;
  return !!now && end < from.length && now.channels.some((ch, c) => !sameJson(ch.rows.slice(end), from.channels[c]?.rows.slice(end)));
}

/** Rows `row`.. of pattern `from` that an edit put in pattern `to`, starting there at row `at`. */
export interface RowMove { from: string; row: number; count: number; to: string; at: number }

/** Rows that went from one pattern and stand at the end of another after the edit: a split, a join, or the undo of one. */
export function movedRows(patterns: Pattern[], prevPatterns: Pattern[]): RowMove[] {
  const now = new Map(patterns.map((p) => [p.id, p]));
  const prev = new Map(prevPatterns.map((p) => [p.id, p]));
  const gained = patterns.flatMap((p) => (p.length > (prev.get(p.id)?.length ?? 0) ? [{ p, count: p.length - (prev.get(p.id)?.length ?? 0) }] : []));
  return prevPatterns.flatMap((p) => {
    const lost = p.length - (now.get(p.id)?.length ?? 0);
    for (const g of lost > 0 ? gained : []) {
      const count = Math.min(lost, g.count);
      const move: RowMove = { from: p.id, row: p.length - count, count, to: g.p.id, at: g.p.length - count };
      if (g.p.channels.every((ch, c) => c >= p.channels.length || sameJson(ch.rows.slice(move.at), p.channels[c].rows.slice(move.row)))) return [move];
    }
    return [];
  });
}
