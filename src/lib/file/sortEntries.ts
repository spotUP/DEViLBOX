/**
 * Shared column sorting and size formatting for every file / track list
 * (load dialog, Online search, DJ browsers). One comparator, one toggle rule,
 * one size format.
 */

export type SortDirection = 'asc' | 'desc';

export interface SortState<K extends string> {
  key: K;
  dir: SortDirection;
}

/** A column value: string (natural, case-insensitive), number, or missing. */
export type SortValue = string | number | null | undefined;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function isMissing(v: SortValue): v is null | undefined {
  return v === null || v === undefined || v === '';
}

/**
 * Sort a copy of `items` by the column `sort.key`. Folders (when `isFolder` is
 * given) always stay above files; rows without a value always sort last, in
 * both directions; ties fall back to the `tieBreak` column ascending.
 */
export function sortEntries<T, K extends string>(
  items: readonly T[],
  sort: SortState<K>,
  getters: Record<K, (item: T) => SortValue>,
  options: { isFolder?: (item: T) => boolean; tieBreak?: K } = {},
): T[] {
  const get = getters[sort.key];
  const tie = options.tieBreak ? getters[options.tieBreak] : undefined;
  const sign = sort.dir === 'asc' ? 1 : -1;
  const compare = (a: SortValue, b: SortValue): number =>
    typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b));

  return [...items].sort((a, b) => {
    if (options.isFolder) {
      const fa = options.isFolder(a), fb = options.isFolder(b);
      if (fa !== fb) return fa ? -1 : 1;
    }
    const va = get(a), vb = get(b);
    const ma = isMissing(va), mb = isMissing(vb);
    if (ma !== mb) return ma ? 1 : -1;
    const c = ma ? 0 : compare(va, vb) * sign;
    if (c !== 0 || !tie) return c;
    const ta = tie(a), tb = tie(b);
    return isMissing(ta) || isMissing(tb) ? 0 : compare(ta, tb);
  });
}

/** Header click: same column flips direction, a new column starts ascending. */
export function toggleSort<K extends string>(sort: SortState<K>, key: K): SortState<K> {
  return sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };
}

/** Bytes as B / KB / MB / GB; blank when the size is unknown. */
export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}
