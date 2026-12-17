/** The firmware browser list: search, category and sort (filterVibeFirmwares). */
import { describe, it, expect } from 'vitest';
import { filterVibeFirmwares, vibeFirmwareKind, type VibeFirmwareEntry } from '../vibeFirmwareParams';

const fw = (id: string, name: string, author: string, kind?: string): VibeFirmwareEntry =>
  ({ id, name, author, kind, licence: 'MIT', sourceUrl: 'https://example.org', builtin: false });
const list = [fw('sloop', 'SLOOP', 'Ann', 'groove'), fw('amb', 'AMB-1', 'Charles Vestal'), fw('x0x', 'X0X', 'Bo', 'drums'), fw('dev1', 'boot', 'Ann', 'dev')];
const ids = (l: VibeFirmwareEntry[]) => l.map((f) => f.id);

describe('filterVibeFirmwares', () => {
  it('keeps hub order with no filter and leaves the input alone when sorting', () => {
    expect(ids(filterVibeFirmwares(list, { query: '', kind: 'all', sort: 'hub' }))).toEqual(['sloop', 'amb', 'x0x', 'dev1']);
    expect(ids(filterVibeFirmwares(list, { query: '', kind: 'all', sort: 'name' }))).toEqual(['amb', 'dev1', 'sloop', 'x0x']);
    expect(ids(list)).toEqual(['sloop', 'amb', 'x0x', 'dev1']);
  });
  it('searches name, maker and id without case', () => {
    expect(ids(filterVibeFirmwares(list, { query: ' vestal ', kind: 'all', sort: 'hub' }))).toEqual(['amb']);
    expect(ids(filterVibeFirmwares(list, { query: 'ANN', kind: 'all', sort: 'hub' }))).toEqual(['sloop', 'dev1']);
    expect(ids(filterVibeFirmwares(list, { query: 'dev1', kind: 'all', sort: 'hub' }))).toEqual(['dev1']);
  });
  it('counts a missing or unlisted kind as other', () => {
    expect(list.map(vibeFirmwareKind)).toEqual(['groove', 'other', 'drums', 'other']);
    expect(ids(filterVibeFirmwares(list, { query: '', kind: 'other', sort: 'hub' }))).toEqual(['amb', 'dev1']);
    expect(ids(filterVibeFirmwares(list, { query: 'x', kind: 'groove', sort: 'hub' }))).toEqual([]);
  });
});
