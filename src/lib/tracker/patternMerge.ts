/**
 * An undo step holds whole patterns. When the other person of a session has edited the song since the step was
 * recorded, only the difference between its two sides may go back in, into the same pattern wherever it stands now.
 */
import type { Pattern } from '@typedefs';

export const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Where the pattern `id` stands: at `index` if that is it (or no id is known), else wherever it moved; -1 when it is gone. */
export function patternPlace(patterns: Pattern[], index: number, id: string | undefined): number {
  return id === undefined || patterns[index]?.id === id ? index : patterns.findIndex((p) => p.id === id);
}

/** `now` with every field that differs between `from` and `to` set to `to`, unless someone changed it since `from`. */
function mergeFields<T extends object>(now: T, from: T, to: T, ownMerge = ''): T {
  const out = { ...now };
  let changed = false;
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)]) as Set<keyof T & string>) {
    if (key === ownMerge || sameJson(from[key], to[key]) || !sameJson(now[key], from[key])) continue;
    if (to[key] === undefined) delete out[key];
    else out[key] = to[key];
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
