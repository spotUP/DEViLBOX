/**
 * Custom Made native save (CustomMadeExporter.ts). Real songs in public/data/songs/custommade: unedited save is the loaded
 * file byte for byte; a changed note (in place) and a note typed inside a held note (track moved to the file end) read back.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'public/data/songs/custommade');
const SONGS = readdirSync(DIR).filter((f) => !f.startsWith('.'));

async function load(name: string, bytes: Uint8Array) {
  const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
  const song = await parseModuleToSong(new File([new Uint8Array(bytes)], name));
  const { setGridBaseline, baselineOf } = await import('@/lib/song/gridBaseline');
  setGridBaseline(baselineOf(song.patterns));
  return song;
}
async function save(song: Awaited<ReturnType<typeof load>>) {
  const { exportNativeSong, selectNativeExporter } = await import('@lib/export/nativeExportRouter');
  expect(selectNativeExporter(song)?.id).toBe('layoutExporter');
  const res = await exportNativeSong(song);
  if (!res) throw new Error('no native export');
  return { data: new Uint8Array(res.data), warnings: res.warnings, filename: res.filename };
}
/** First load imports the whole parser graph cold (about 25 s on a busy machine). */
const SLOW = 120_000;
const raw = (name: string) => new Uint8Array(readFileSync(join(DIR, name)));

describe('Custom Made native save', () => {
  it('has real songs', () => expect(SONGS.length).toBeGreaterThanOrEqual(4));

  for (const name of SONGS) {
    it(`unedited save is byte-exact: ${name}`, async () => {
      const bytes = raw(name);
      const song = await load(name, bytes);
      expect(song.uadePatternLayout?.formatId).toBe('customMade');
      const out = await save(song);
      expect(out.filename).toBe(name);
      expect(out.warnings).toEqual([]);
      expect(Buffer.compare(Buffer.from(out.data), Buffer.from(bytes))).toBe(0);
    }, SLOW);
  }

  const NAME = 'cm.viking_child';
  const find = (song: Awaited<ReturnType<typeof load>>, held: boolean) => {
    for (let p = 0; p < song.patterns.length; p++) for (let c = 0; c < 4; c++) {
      const rows = song.patterns[p].channels[c].rows;
      for (let r = 1; r < rows.length; r++) {
        if (!held && rows[r].note > 0) return { p, c, r, note: rows[r].note };
        if (held && rows[r].note === 0 && rows[r - 1].note > 0 && r + 1 < rows.length && rows[r + 1].note === 0) return { p, c, r, note: rows[r - 1].note };
      }
    }
    return null;
  };

  it('a changed note reads back', async () => {
    const song = await load(NAME, raw(NAME));
    const hit = find(song, false)!;
    expect(hit).not.toBeNull();
    const target = hit.note + 1;
    song.patterns[hit.p].channels[hit.c].rows[hit.r].note = target;
    const out = await save(song);
    expect(out.warnings).toEqual([]);
    expect(out.data.length).toBe(raw(NAME).length);
    const back = await load(NAME, out.data);
    expect(back.patterns[hit.p].channels[hit.c].rows[hit.r].note).toBe(target);
  }, SLOW);

  it('a note typed inside a held note reads back', async () => {
    const song = await load(NAME, raw(NAME));
    const hit = find(song, true)!;
    expect(hit).not.toBeNull();
    song.patterns[hit.p].channels[hit.c].rows[hit.r].note = hit.note;
    const out = await save(song);
    expect(out.warnings).toEqual([]);
    expect(out.data.length).toBeGreaterThan(raw(NAME).length);
    const back = await load(NAME, out.data);
    expect(back.patterns[hit.p].channels[hit.c].rows[hit.r].note).toBe(hit.note);
    expect(back.patterns[hit.p].channels[hit.c].rows[hit.r - 1].note).toBe(hit.note);
  }, SLOW);
});
