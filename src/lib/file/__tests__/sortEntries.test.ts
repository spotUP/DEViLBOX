import { describe, it, expect } from 'vitest';
import { sortEntries, toggleSort, formatFileSize, type SortState } from '../sortEntries';

interface Row { name: string; dir?: boolean; size?: number }
type K = 'name' | 'size';
const getters = { name: (r: Row) => r.name, size: (r: Row) => (r.dir ? undefined : r.size) };
const opts = { isFolder: (r: Row) => !!r.dir, tieBreak: 'name' as const };
const names = (rows: Row[]) => rows.map((r) => r.name);

const rows: Row[] = [
  { name: 'song10.mod', size: 300 },
  { name: 'Zeta', dir: true },
  { name: 'song2.mod', size: 100 },
  { name: 'alpha', dir: true },
  { name: 'Beta.xm' },
  { name: 'song1.MOD', size: 200 },
];

describe('sortEntries', () => {
  it('keeps folders first and sorts names naturally, case-insensitive', () => {
    expect(names(sortEntries(rows, { key: 'name', dir: 'asc' }, getters, opts)))
      .toEqual(['alpha', 'Zeta', 'Beta.xm', 'song1.MOD', 'song2.mod', 'song10.mod']);
    expect(names(sortEntries(rows, { key: 'name', dir: 'desc' }, getters, opts)))
      .toEqual(['Zeta', 'alpha', 'song10.mod', 'song2.mod', 'song1.MOD', 'Beta.xm']);
  });

  it('sorts by size both ways with missing sizes last', () => {
    expect(names(sortEntries(rows, { key: 'size', dir: 'asc' }, getters, opts)))
      .toEqual(['alpha', 'Zeta', 'song2.mod', 'song1.MOD', 'song10.mod', 'Beta.xm']);
    expect(names(sortEntries(rows, { key: 'size', dir: 'desc' }, getters, opts)))
      .toEqual(['alpha', 'Zeta', 'song10.mod', 'song1.MOD', 'song2.mod', 'Beta.xm']);
  });

  it('does not mutate the input', () => {
    const copy = [...rows];
    sortEntries(rows, { key: 'size', dir: 'desc' }, getters, opts);
    expect(rows).toEqual(copy);
  });
});

describe('toggleSort', () => {
  it('flips the active column and starts a new column ascending', () => {
    const s: SortState<K> = { key: 'name', dir: 'asc' };
    expect(toggleSort(s, 'name')).toEqual({ key: 'name', dir: 'desc' });
    expect(toggleSort({ key: 'name', dir: 'desc' } as SortState<K>, 'size')).toEqual({ key: 'size', dir: 'asc' });
  });
});

describe('formatFileSize', () => {
  it('formats bytes and leaves unknown sizes blank', () => {
    expect(formatFileSize(undefined)).toBe('');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
