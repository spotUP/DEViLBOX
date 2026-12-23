/**
 * HSC-Tracker (.hsc): the exact register writes of the real player (the shipped AdPlug WASM) in every player update, next
 * to what the grid's cells say, as loaded and after an edit of each kind. HSC_CORPUS=1 runs every song of the folder.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseModuleToSong } from '../../parseModuleToSong';
import { adplugModuleForPlay, exportHsc } from '@/lib/export/CmfExporter';
import { selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { NOTE_OFF_VALUE, noteValueName } from '@/lib/tracker/noteValue';
import { cmfEffectToString, HSC_EFFECT } from '../cmfEffectGlyphs';
import { HSC_FORMAT_ID, hscGrid, hscInstrumentRegisters, hscOrder, type HscGrid } from '../hscGrid';
import { adplugUpdates, editOnce, ROOT } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, 'public/data/songs/ad-lib/HSC AdLib Composer');
const every = (readdirSync(DIR, { recursive: true }) as string[]).filter((f) => /\.hsc$/i.test(f)).sort();
const PLAIN = '_unknown/rainyday.hsc';
const named = (name: string) => every.find((f) => path.basename(f) === name)!;
/** Songs that play a pattern after the 25th: the player's loader read half of the 50 patterns and played memory for the rest. */
const LATE = [named('2.hsc'), named('niterise.hsc')];
const SONGS = process.env.HSC_CORPUS ? every : [...new Set([PLAIN, named('3ds4fix.hsc'), named('dark.hsc'), ...LATE, ...every.filter((_, i) => i % 16 === 0)])];
const read = (f: string) => new Uint8Array(readFileSync(path.join(DIR, f)));
const load = (f: string) => parseModuleToSong(new File([read(f)], path.basename(f))) as Promise<TrackerSong>;

type Writes = Array<[number, number]>;
const OPERATOR = [0, 1, 2, 8, 9, 10, 16, 17, 18];
const TABLE = [363, 385, 408, 432, 458, 485, 514, 544, 577, 611, 647, 686];

/** The register writes the cells call for, update by update: cells, order list and the instrument table, no pattern bytes. */
function cellUpdates(bytes: Uint8Array, grid: HscGrid, updates: number): { writes: Writes[]; notes: number; rows: Set<string> } {
  const end = hscOrder(bytes);
  const table = Array.from({ length: 128 }, (_, i) => hscInstrumentRegisters(bytes, i));
  const voice = Array.from({ length: 9 }, (_, i) => ({ inst: i, slide: 0, freq: 0, high: 0 }));
  let position = 0, row = 0, speed = 2, del = 1, six = false, drums = 0, fade = 0, notes = 0;
  const rows = new Set<string>();
  const writes = Array.from({ length: updates }, (): Writes => {
    const out: Writes = [];
    const pitch = (ch: number, freq: number) => {
      voice[ch].high = voice[ch].high & 0xfc | freq >> 8 & 0xff;
      out.push([0xa0 + ch, freq & 0xff], [0xb0 + ch, voice[ch].high]);
    };
    const levels = (ch: number, carrier: number, modulator: number) => {
      const r = table[voice[ch].inst];
      out.push([0x43 + OPERATOR[ch], carrier | r[3] & 0xc0], [0x40 + OPERATOR[ch], r[10] & 1 ? modulator | r[2] & 0xc0 : r[2]]);
    };
    if (--del) return out;
    if (fade) fade--;
    if (position >= end.positions.length) {
      if (end.end === 0xff) position = 0; else { position = end.end & 0x7f; row = 0; }
    }
    const pattern = grid.positions[position];
    let leave = false;
    rows.add(`${position}:${row}`);
    for (let ch = 0; ch < 9; ch++) {
      const cell = grid.patterns[pattern].channels[ch].rows[row], s = voice[ch], op = OPERATOR[ch];
      if (cell.instrument) {
        s.inst = cell.instrument - 1;
        const r = table[s.inst];
        out.push([0xb0 + ch, 0], [0xc0 + ch, r[10]], [0x23 + op, r[1]], [0x20 + op, r[0]], [0x63 + op, r[5]], [0x60 + op, r[4]],
          [0x83 + op, r[7]], [0x80 + op, r[6]], [0xe3 + op, r[9]], [0xe0 + op, r[8]]);
        levels(ch, r[3] & 63, r[2] & 63);
        continue;
      }
      const r = table[s.inst], fx = cell.effTyp === HSC_EFFECT ? cell.eff : 0, low = fx & 15;
      if (cell.note) s.slide = 0;
      switch (fx >> 4) {
        case 0:
          if (low === 1) leave = true;
          if (low === 3) fade = 31;
          if (low === 5) six = true;
          if (low === 6) six = false;
          break;
        case 1: case 2: {
          const by = fx >> 4 === 1 ? low : -low;
          s.freq = s.freq + by & 0xffff;
          s.slide = (s.slide + by) << 24 >> 24;
          if (!cell.note) pitch(ch, s.freq);
          break;
        }
        case 6: out.push([0xc0 + ch, (r[10] & 1) + low * 2]); break;
        case 10: out.push([0x43 + op, low * 4 | r[3] & 0xc0]); break;
        case 11: out.push([0x40 + op, low * 4 | r[2] & 0xc0]); break;
        case 12: out.push([0x43 + op, low * 4 | r[3] & 0xc0]); if (r[10] & 1) out.push([0x40 + op, low * 4 | r[2] & 0xc0]); break;
        case 13: leave = true; position = low; break;
        case 15: speed = low + 1; break;
      }
      if (fade) levels(ch, fade * 2, fade * 2);
      if (!cell.note) continue;
      if (cell.note === NOTE_OFF_VALUE) { s.high &= ~32; out.push([0xb0 + ch, s.high]); continue; }
      notes++;
      const n = cell.note - 1;
      s.freq = TABLE[n % 12] + (bytes[s.inst * 12 + 11] >> 4) + s.slide & 0xffff;
      s.high = Math.floor(n / 12) << 2 | (six && ch > 5 ? 0 : 32);
      out.push([0xb0 + ch, 0]);
      pitch(ch, s.freq);
      if (six && ch > 5) {
        const [off, on] = [[16, 48], [1, 33], [2, 34]][ch - 6];
        out.push([0xbd, drums & ~off]);
        drums |= on;
      }
      if (six) out.push([0xbd, drums]);
    }
    del = speed;
    row = leave ? 0 : row + 1 & 63;
    if (!row) position = (position + 1) % 50;
    return out;
  });
  return { writes, notes, rows };
}

/** Player updates until the song has been round once, up to a limit. */
const UPDATES = 24_000;

async function compare(bytes: Uint8Array, file: string, updates = UPDATES): Promise<{ wrong: string | null; notes: number; rows: Set<string> }> {
  const grid = hscGrid(bytes, file)!;
  const cells = cellUpdates(bytes, grid, updates), player = await adplugUpdates(bytes, updates, 'song.hsc');
  const at = player.findIndex((w, i) => JSON.stringify(w) !== JSON.stringify(cells.writes[i]));
  return { wrong: at < 0 ? null : `update ${at + 1}: player ${JSON.stringify(player[at])}, cells ${JSON.stringify(cells.writes[at])}`, notes: cells.notes, rows: cells.rows };
}

const PLAYED = (c: TrackerCell) => c.note > 0 && c.note < 90 && !c.instrument;
const BLANK = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 };
const EDITS: Record<string, (c: TrackerCell) => TrackerCell | null> = {
  note: (c) => (PLAYED(c) ? { ...c, note: c.note + 1 } : null),
  'note off': (c) => (PLAYED(c) ? { ...c, note: NOTE_OFF_VALUE } : null),
  clear: (c) => (PLAYED(c) ? { ...c, ...BLANK } : null),
  'new note': (c) => (!c.note && !c.instrument && !c.effTyp ? { ...c, note: 37 } : null),
  effect: (c) => (PLAYED(c) ? { ...c, effTyp: HSC_EFFECT, eff: 0xa5 } : null),
  instrument: (c) => (c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
  'new instrument row': (c) => (PLAYED(c) ? { ...c, ...BLANK, instrument: 3 } : null),
};
const cellsOf = (song: Pick<TrackerSong, 'patterns'>) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff])));

afterEach(() => setGridBaseline(null));

describe('HSC-Tracker: the grid is what the player plays', () => {
  it('has the songs the test names', () => {
    expect(every).toHaveLength(236);
    expect(SONGS.every(Boolean)).toBe(true);
  });

  it.each(SONGS)('%s: every register write as loaded', async (file) => {
    const res = await compare(read(file), file);
    expect(res.wrong).toBeNull();
    expect(res.notes).toBeGreaterThan(0);
  }, 60_000);

  it('every register write after one edit of each kind, through the exporter and a reload', async () => {
    const made: Record<string, number> = {};
    for (const file of SONGS) for (const [kind, change] of Object.entries(EDITS)) {
      const song = await load(file);
      setGridBaseline(baselineOf(song.patterns));
      if (!editOnce(song, change)) continue;
      const out = await exportHsc(song), label = `${kind} in ${file}`;
      expect(out.warnings, label).toEqual([]);
      expect([...out.data].filter((b, i) => b !== read(file)[i]).length, label).toBeGreaterThan(0);
      expect(cellsOf({ patterns: hscGrid(out.data, file)!.patterns }), label).toEqual(cellsOf(song));
      expect((await compare(out.data, file, 3000)).wrong, label).toBeNull();
      expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data), label).toBe(0);
      made[kind] = (made[kind] ?? 0) + 1;
    }
    console.log('edits made', made, 'songs', SONGS.length);
    expect(Object.keys(made).sort()).toEqual(Object.keys(EDITS).sort());
  }, 600_000);

  it('plays a changed order list and a pattern added to the song', async () => {
    const file = LATE[1], song = await load(file), stored = song.patterns.length;
    setGridBaseline(baselineOf(song.patterns));
    const added = structuredClone(song.patterns[0]);
    added.id = 'added';
    for (const c of added.channels) for (const r of c.rows) Object.assign(r, BLANK);
    added.channels[0].rows[0].note = 49;
    song.patterns.push(added);
    song.songPositions = [stored, ...song.songPositions];
    const out = await exportHsc(song), grid = hscGrid(out.data, file)!;
    expect(out.warnings).toEqual([]);
    expect(grid.positions).toEqual(song.songPositions);
    expect(cellsOf(grid)).toEqual(cellsOf(song));
    const res = await compare(out.data, file);
    expect(res.wrong).toBeNull();
    expect((await adplugUpdates(out.data, 1, 'song.hsc'))[0]).toContainEqual([0xb0, expect.any(Number)]);
    expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data)).toBe(0);
  }, 60_000);
});

describe('HSC-Tracker: loading, saving and refusals', () => {
  it('opens with its own grid and saves unedited byte-identical', async () => {
    for (const file of SONGS) {
      const song = await load(file);
      expect(song.uadePatternLayout?.formatId, file).toBe(HSC_FORMAT_ID);
      expect(selectNativeExporter(song)?.id, file).not.toBe('adPlug');
      expect(song.instruments.every((i) => i.name === ''), file).toBe(true);
      setGridBaseline(baselineOf(song.patterns));
      const out = await exportHsc(song);
      expect(Buffer.compare(out.data, read(file)), file).toBe(0);
      expect(out.warnings, file).toEqual([]);
    }
  }, 120_000);

  it('names note 1 C-0 and shows the effect byte with a letter of its own', () => {
    expect(noteValueName(1)).toBe('C-0');
    expect(cmfEffectToString(HSC_EFFECT, 0xf5)).toBe('HF5');
  });

  it('keeps a pause byte the player also reads as a pause until the note is changed', () => {
    const bytes = read(PLAIN).slice();
    bytes.set([97, 0xa1], 1587);
    const { patterns, layout } = hscGrid(bytes, PLAIN)!, cell = patterns[0].channels[0].rows[0];
    expect(cell.note).toBe(NOTE_OFF_VALUE);
    expect(layout.effectPatches!(0, 0, 0, { ...cell, eff: 0xa2 }).patches).toEqual([[1587, 97], [1588, 0xa2]]);
  });

  it('gets its layout back from a saved session, with the edited cell kept', async () => {
    const song = await load(PLAIN);
    const patterns = structuredClone(song.patterns), baseline = baselineOf(patterns);
    patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find(PLAYED)!.note++;
    const restored = await restoreFromStoredBytes({
      patterns, instruments: song.instruments, order: song.songPositions, bpm: song.initialBPM, speed: song.initialSpeed,
      metadata: { name: song.name }, originalModuleData: null,
      engine: { adplugFileData: song.adplugFileData, adplugFileName: song.adplugFileName },
    } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
    expect(restored.reason).toBeUndefined();
    expect((restored.song.engine as unknown as TrackerSong).uadePatternLayout?.formatId).toBe(HSC_FORMAT_ID);
    expect(cellsOf(restored.song)).toEqual(cellsOf({ patterns }));
    expect(cellsOf(restored.song)).not.toEqual(cellsOf(song));
  });

  it('refuses what a cell cannot hold, with the reason, and leaves the file alone', async () => {
    const song = await load(PLAIN), empty = { ...song.patterns[0].channels[0].rows[0], ...BLANK };
    const refusal = (cell: Partial<TrackerCell>, p = 0, r = 0, ch = 0) => song.uadePatternLayout!.effectPatches!(p, r, ch, { ...empty, ...cell }).refusal;
    expect(refusal({ note: 30, instrument: 2 })).toMatch(/instrument on a row of its own/);
    expect(refusal({ instrument: 2, effTyp: HSC_EFFECT, eff: 0xa1 })).toMatch(/instrument on a row of its own/);
    expect(refusal({ instrument: 129 })).toBe('HSC-Tracker has 128 instruments');
    expect(refusal({ note: 30, volume: 20 })).toMatch(/no volume column/);
    expect(refusal({ note: 30, effTyp: 1, eff: 5 })).toMatch(/not an effect of HSC-Tracker/);
    expect(refusal({ effTyp: HSC_EFFECT, eff: 1, effTyp2: HSC_EFFECT, eff2: 2 })).toMatch(/one effect in a row/);
    expect(refusal({ note: 30 }, 50)).toBe('HSC-Tracker holds 50 patterns');
    expect(refusal({ note: 30 }, 0, 64)).toMatch(/64 rows/);
    expect(refusal({ note: 30 }, 0, 0, 9)).toBe('HSC-Tracker has 9 voices');
    expect(refusal({ note: 96 })).toBeNull();
    expect(refusal({}, 50)).toBeNull();

    setGridBaseline(baselineOf(song.patterns));
    const at = song.patterns[0].channels[0].rows;
    at[0] = { ...empty, note: 30, instrument: 2 };
    song.songPositions = Array.from({ length: 51 }, () => 0);
    const out = await exportHsc(song);
    expect(out.warnings).toHaveLength(2);
    expect(out.warnings.join()).toMatch(/50 positions, the song has 51/);
    expect(Buffer.compare(out.data, read(PLAIN))).toBe(0);
  });
});
