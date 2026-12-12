// @vitest-environment node
/**
 * Drum Traker (.dtl): all 15 Larry Tipton songs parse through dtl-wasm with the vendored DB.LIB, every track
 * finds its sound, the grid holds notes, and the native export of an unedited song is byte-identical to the file.
 * One typed note survives export + reload.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseDtlFile, DTL_TRACKS, DTL_ROWS } from '@/lib/import/formats/DtlParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const ROOT = process.cwd();
const DIR = join(ROOT, 'public/data/songs/ad-lib/Drum Traker/Larry Tipton');
const LIB = new Uint8Array(readFileSync(join(DIR, 'db.lib')));
const SONGS = readdirSync(DIR).filter((f) => f.endsWith('.dtl')).sort();

beforeAll(() => {
  // The browser build fetches dtl-wasm from BASE_URL; here the fetch is answered from public/dtl.
  vi.stubGlobal('fetch', async (url: string) => {
    const m = /dtl\/(Dtl\.(?:js|wasm))$/.exec(String(url));
    if (!m) throw new Error(`unexpected fetch in test: ${url}`);
    return new Response(readFileSync(join(ROOT, 'public/dtl', m[1])), { status: 200 });
  });
});

const notes = (s: TrackerSong) => s.patterns.reduce((n, p) => n + p.channels.reduce((m, c) => m + c.rows.filter((r) => r.note > 0).length, 0), 0);
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('dtl');
  const res = (await exportNativeSong(s))!;
  return res.data;
};

describe('Drum Traker .dtl', () => {
  it('finds all 15 songs', () => expect(SONGS.length).toBe(15));

  it.each(SONGS)('%s parses with all sounds and exports byte-identical', async (name) => {
    const raw = new Uint8Array(readFileSync(join(DIR, name)));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const song = (await parseDtlFile(raw, name, LIB))!;
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(song.instruments.length).toBe(DTL_TRACKS);
    expect(song.patterns.length).toBe((raw[0x1b] | (raw[0x1c] << 8)) + 1);
    for (const p of song.patterns) {
      expect(p.channels.length).toBe(DTL_TRACKS);
      expect(p.length).toBe(DTL_ROWS);
    }
    expect(notes(song)).toBeGreaterThan(0);
    expect(await save(song)).toEqual(raw);
  });

  it('a typed note survives export and reload', async () => {
    const name = 'bass beat.dtl';
    const raw = new Uint8Array(readFileSync(join(DIR, name)));
    const song = (await parseDtlFile(raw, name, LIB))!;
    const cell = song.patterns[0].channels[3].rows[5];
    const typed = cell.note === 49 ? 51 : 49;
    cell.note = typed;
    cell.instrument = 4;
    const back = (await parseDtlFile(await save(song), name, LIB))!;
    expect(back.patterns[0].channels[3].rows[5].note).toBe(typed);
    expect(notes(back)).toBe(notes(song));
  });
});
