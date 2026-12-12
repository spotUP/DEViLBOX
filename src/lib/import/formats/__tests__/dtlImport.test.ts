// @vitest-environment node
/**
 * Drum Traker (.dtl): all 15 Larry Tipton songs parse through dtl-wasm with the vendored DB.LIB, every track
 * finds its sound, the grid holds notes, and the native export of an unedited song is byte-identical to the file.
 * One typed note survives export + reload. Pitch and tempo match the measurement from db.exe (spec).
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseDtlFile, DTL_TRACKS, DTL_ROWS, DTL_CHANNELS } from '@/lib/import/formats/DtlParser';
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
      expect(p.channels.length).toBe(DTL_CHANNELS);
      expect(p.length).toBe(DTL_ROWS);
    }
    expect(notes(song)).toBeGreaterThan(0);
    expect(await save(song)).toEqual(raw);
  });

  it('bass beat plays at the measured Drum Blaster rate, note and step length', async () => {
    const name = 'bass beat.dtl';
    const song = (await parseDtlFile(new Uint8Array(readFileSync(join(DIR, name))), name, LIB))!;
    // vblastPlay: time constant 256 - floor(1000000 / 11000) = 256 - 90, so 1000000 / 90 Hz for every sound.
    for (const ins of song.instruments) expect(ins.sample?.sampleRate).toBe(11111);
    // Measure 0: DRUMROK1 (digital track 3) hits steps 4 and 12, as grid note 49 (sample at its own rate).
    const t3 = song.patterns[0].channels[3].rows;
    expect([4, 12].map((r) => t3[r].note)).toEqual([49, 49]);
    expect(t3.filter((c) => c.note).length).toBe(2);
    // Step = tempo (11) - adjustrate (6, DB.EXE on a 386) = 5 chunks of 166 bytes at 11111 Hz = 74.7 ms;
    // tracker step = speed * 2.5 / BPM.
    expect(song.initialSpeed).toBe(5);
    const stepMs = (song.initialSpeed * 2500) / song.initialBPM;
    expect(Math.abs(stepMs - (5 * 166 * 1000) / (1000000 / 90))).toBeLessThan(0.5);
    // FM channels (8-15) load muted; FM 8 carries notes 0x3C at steps 0, 2, 3, 8, 10, 11 as grid 49.
    const fm = song.patterns[0].channels[15];
    expect(fm.muted).toBe(true);
    expect(fm.rows.flatMap((c, r) => (c.note ? [r] : []))).toEqual([0, 2, 3, 8, 10, 11]);
  });

  it('guitar rock steps at DB.EXE-on-a-386 speed: tempo 13 - adjustrate 6 = 7 chunks', async () => {
    const name = 'guitar rock.dtl';
    const song = (await parseDtlFile(new Uint8Array(readFileSync(join(DIR, name))), name, LIB))!;
    expect(song.initialSpeed).toBe(7);
    const stepMs = (song.initialSpeed * 2500) / song.initialBPM;
    expect(Math.abs(stepMs - (7 * 166 * 1000) / (1000000 / 90))).toBeLessThan(0.5);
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
