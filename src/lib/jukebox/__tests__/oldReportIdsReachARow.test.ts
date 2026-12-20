/**
 * Reports keep the row id they were filed under. Folders were renamed and the formats/ folder was split
 * up, so 28 of 160 saved reports pointed at rows the jukebox no longer had and were not shown (2026-12-19).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';

const index = JSON.parse(readFileSync('public/data/songs/index.json', 'utf8')) as {
  entries: { id: string }[]; gaps: { formatKey: string }[]; aliases: Record<string, string>;
};
const listed = new Set([...index.entries.map((e) => e.id), ...index.gaps.map((g) => `modland-${g.formatKey}`)]);

describe('reports filed under a removed row id', () => {
  it.each([
    ['formats-musicLine', 'musicline-editor'],
    ['formats-organya', 'organya'],
    ['formats-paulRobotham', 'paul-robotham'],
    ['formats-speedySystem', 'speedy-system'],
    ['formats-SUNTronicTunes-suntronic', 'suntronic-suntronic'],
    ['packed_etc', 'packed-etc'],
    ['pmd', 'pmd-piyoPiyo'],
    ['composer-670-cdfm', 'composer-670-cdfm-cdfm67'],
    ['deflemask-DevEd-dmf', 'deflemask-DevEd'],
    ['modland-uade_emsv6', 'ems-emsv6'],
  ])('%s is shown on %s', (from, to) => {
    expect(index.aliases[from]).toBe(to);
    expect(listed.has(to)).toBe(true);
  });

  // Their rows held an instrument bank, source text with drum samples, and 7z archives: hidden on the owner's decision.
  it.each([
    ["ad-lib-Ken's AdLib Music-paulRobotham", "ad-lib-Ken's AdLib Music-unknown"],
    ['nsf-Music Source Code-dsm', 'nsf-Music Source Code'],
    ['nsf-WAV Files-ufo', 'nsf-WAV Files'],
  ])('%s has no row, because %s holds no song', (from, hidden) => {
    expect(listed.has(hidden)).toBe(false);
    expect(index.aliases[from]).toBeUndefined();
  });

  it('no alias points at a row that does not exist', () => {
    expect(Object.entries(index.aliases).filter(([, to]) => !listed.has(to))).toEqual([]);
  });
});
