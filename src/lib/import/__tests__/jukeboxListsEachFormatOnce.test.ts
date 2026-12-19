/**
 * "it lists duplicate songs, many dupes are separate modland entries"
 * (2026-12-19). A format with a second registry key was listed again as a
 * Modland row, and copies of one song under two names were both offered.
 * Checked against the committed index (public/data/songs/index.json).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { FORMAT_REGISTRY } from '../formatRegistryData';
import { MODLAND_FORMAT, MODLAND_SONG, canonicalFormatKey } from '../formatIdentity';

interface Row { id: string; label: string; formatKey: string | null; subformat?: string; dir: string; files: string[] }
interface Index {
  entries: Row[];
  gaps: Array<{ formatKey: string; label: string; modlandFormat?: string; modlandSong?: string }>;
  aliases?: Record<string, string>;
}
const index = JSON.parse(readFileSync(process.env.SONG_INDEX ?? 'public/data/songs/index.json', 'utf8')) as Index;

const repeats = (values: string[]): string[] => values.filter((v, i) => values.indexOf(v) !== i);

describe('the jukebox lists each format and each song once', { timeout: 300000 }, () => {
  it('has one row for each format, and one for each Furnace chip', () => {
    const keys = index.entries.flatMap((e) => (e.formatKey
      ? [canonicalFormatKey(e.formatKey) + (e.dir.startsWith('/data/songs/furnace/') && e.subformat ? `/${e.subformat}` : '')]
      : []));
    expect(repeats([...keys, ...index.gaps.map((g) => canonicalFormatKey(g.formatKey))])).toEqual([]);
  });

  it('gives no two rows the same label', () => {
    expect(repeats([...index.entries, ...index.gaps].map((r) => r.label.toLowerCase()))).toEqual([]);
  });

  it('offers no song twice for one format', () => {
    // Some song folders are not in git (nsf), so a missing file is not compared.
    const songs = index.entries.flatMap((e) => e.files.filter((f) => existsSync(`public${f}`)).map((f) => ({
      path: `public${f}`, group: `${e.formatKey && canonicalFormatKey(e.formatKey)}/${statSync(`public${f}`).size}` })));
    expect(songs.length).toBeGreaterThan(500);
    // Only songs of one format and one size can be the same, so only those are read.
    const sameSize = new Set(repeats(songs.map((s) => s.group)));
    expect(repeats(songs.filter((s) => sameSize.has(s.group)).map((s) => (
      `${s.group}/${createHash('sha1').update(readFileSync(s.path)).digest('hex')}`)))).toEqual([]);
  });

  it('still lists every registry format, with or without a local song', () => {
    const listed = new Set([...index.entries, ...index.gaps].flatMap((r) => (r.formatKey ? [r.formatKey] : [])));
    const missing = FORMAT_REGISTRY.map((f) => canonicalFormatKey(f.key)).filter((k) => !listed.has(k));
    expect([...new Set(missing)]).toEqual([]);
  });

  it('names the Modland format of a row, and sends merged rows to a listed row', () => {
    for (const g of index.gaps) {
      expect(g.modlandFormat).toBe(MODLAND_FORMAT[g.formatKey]);
      expect(g.modlandSong).toBe(MODLAND_SONG[g.formatKey]);
      if (g.modlandSong) expect(g.modlandSong).toContain(`/${g.modlandFormat}/`);
    }
    const ids = new Set([...index.entries.map((e) => e.id), ...index.gaps.map((g) => `modland-${g.formatKey}`)]);
    expect(index.aliases?.['modland-uade_ah']).toBe(index.entries.find((e) => e.formatKey === 'ashleyHogg')?.id);
    expect(Object.entries(index.aliases ?? {}).filter(([from, to]) => ids.has(from) || !ids.has(to))).toEqual([]);
  });

  it('gives Speedy A1 System its own row, and keeps verdicts given to its old Modland row', () => {
    const row = index.entries.find((e) => e.formatKey === 'sonicArrangerSas');
    expect(row?.files).toEqual(['/data/songs/speedy-a1-system/digital voyage.sas']);
    expect(index.aliases?.['modland-sonicArrangerSas']).toBe(row?.id);
    expect(index.aliases?.['modland-inStereo1']).toBe('instereo!');
  });
});
